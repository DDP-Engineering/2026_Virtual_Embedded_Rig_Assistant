import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { storedWorkbenchConfig, veraError } from "@vera/shared";
import Database from "better-sqlite3";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { EmbeddingPort } from "../knowledge/embedding.js";
import type { DocumentProcessor } from "../knowledge/ingest.js";
import { createDocumentProcessor } from "../knowledge/processor.js";
import { selectDocuments } from "../knowledge/selection.js";
import { DocumentViewer } from "../knowledge/viewer.js";
import { ReplayGateway } from "../llm/replay.js";
import { PluginStore } from "../plugins/store.js";
import { SessionService } from "../sessions/service.js";
import { SettingsService } from "../settings/service.js";
import { SkillCatalog } from "../skills/catalog.js";
import { DocumentsRepository } from "../storage/repos/documents.js";
import { acquireGuard } from "./guard.js";
import { createIgnoreRules } from "./ignore.js";

let WorkbenchService: typeof import("./service.js").WorkbenchService;
let parseConfig: typeof import("./service.js").parseConfig;
beforeAll(async () => {
  expect(existsSync(new URL("./service.ts", import.meta.url)), "workbench lifecycle service exists").toBe(
    true,
  );
  ({ WorkbenchService, parseConfig } = await import("./service.js"));
});
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
async function harness() {
  const root = await mkdtemp(join(tmpdir(), "vera-wb-"));
  roots.push(root);
  const folder = join(root, "bench");
  await mkdir(join(folder, ".vera"), { recursive: true });
  const events: unknown[] = [];
  const files = {
    read: async (path: string) => {
      try {
        return await readFile(path, "utf8");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw e;
      }
    },
    writeAtomic: async (path: string, text: string) => {
      await writeFile(path, text);
    },
    backup: async () => true,
  };
  const paths = { userData: root, settings: join(root, "settings.json"), logs: join(root, "logs") };
  const settings = new SettingsService({ files, paths, uuid: randomUUID, changed: () => {} });
  await settings.load();
  const host = {
    userData: root,
    files,
    settings,
    appVersion: "0.0.0",
    now: () => new Date("2026-10-11T00:00:00Z"),
    pid: process.pid,
    token: randomUUID,
    changed: (event: unknown) => {
      events.push(event);
    },
  };
  return { root, folder, host, events, settings, paths, service: new WorkbenchService(host) };
}

it("compares recent-workbench folders without case on Windows only", async () => {
  const { folderKey } = await import("./service.js");
  expect(folderKey("D:\\Temp\\wb", "win32")).toBe(folderKey("D:\\TEMP\\wb", "win32"));
  expect(folderKey("/home/a/WB", "linux")).not.toBe(folderKey("/home/a/wb", "linux"));
});
it("round-trips the workbench memory override and rejects retired repository handles", async () => {
  const h = await harness();
  const snapshot = await h.service.create(h.folder, "Bench");
  expect(snapshot.config.memory).toBeUndefined();
  await h.service.updateConfig({ memory: "on" }, snapshot.config.id);
  const notes = h.service.memoryNotes();
  const note = notes.create({ title: "CAN", body: "Bus rate", tags: [] }, { kind: "user" });
  await h.service.close();
  expect(() => notes.get(note.id)).toThrow(expect.objectContaining({ code: "CONFLICT" }));
  expect((await h.service.open(h.folder)).config.memory).toBe("on");
  expect(h.service.memoryNotes().get(note.id)).toEqual(note);
  await h.service.updateConfig({ memory: "inherit" }, snapshot.config.id);
  await h.service.close();
  expect((await h.service.open(h.folder)).config.memory).toBe("inherit");
  await h.service.close();
});
it.runIf(process.platform === "win32")(
  "lists a workbench once when its recent entry differs from the opened folder in case",
  async () => {
    const h = await harness();
    const created = await h.service.create(h.folder, "Bench");
    await h.service.close();
    const entry = { id: created.config.id, name: "Bench", lastOpened: "2026-10-01T00:00:00.000Z" };
    await h.settings.update({
      recentWorkbenches: [
        { ...entry, folder: created.folder.toUpperCase() },
        { ...entry, folder: created.folder.toLowerCase() },
      ],
    });
    await h.service.open(created.folder.toLowerCase());
    expect(h.settings.get().settings.recentWorkbenches.map((e) => e.folder)).toEqual([created.folder]);
    await h.service.close();
  },
);
it("discards a rejected staged open without publishing it or changing the active workbench", async () => {
  const h = await harness();
  const original = await h.service.create(h.folder, "Original");
  const other = new WorkbenchService(h.host);
  const folder = join(h.root, "other");
  try {
    await mkdir(folder);
    const { config } = await other.create(folder, "Other");
    await other.close();
    const previous = h.settings.get().settings.recentWorkbenches;
    const events = h.events.length;
    let staged: Database.Database | undefined;
    await expect(
      h.service.open(folder, (snapshot, db) => {
        expect(snapshot.config.id).toBe(config.id);
        expect(db?.open).toBe(true);
        expect(h.service.getSnapshot()).toEqual(original);
        staged = db;
        throw veraError("NOT_FOUND");
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(staged?.open).toBe(false);
    expect(h.service.getSnapshot()).toEqual(original);
    expect(h.settings.get().settings.recentWorkbenches).toEqual(previous);
    expect(h.events).toHaveLength(events);
    expect((await other.open(folder)).readOnly).toBe(false);
    await other.close();
    const database = join(folder, ".vera", "vera.db");
    const lock = join(folder, ".vera", "lock");
    await writeFile(lock, JSON.stringify({ app: "test", pid: Number.MAX_SAFE_INTEGER, since: "2026-11-23" }));
    const read = h.host.files.read;
    const removeDuringAcquire = vi.spyOn(h.host.files, "read").mockImplementation(async (path) => {
      if (path === lock) await rm(database, { force: true });
      return read(path);
    });
    try {
      await expect(h.service.open(folder, vi.fn())).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(removeDuringAcquire).toHaveBeenCalledWith(lock);
    } finally {
      removeDuringAcquire.mockRestore();
    }
    await expect(h.service.open(folder, vi.fn())).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(existsSync(database)).toBe(false);
  } finally {
    await other.close();
    await h.service.close();
  }
});

it("reads fresh validated config without catalog discovery while getConfig retains warnings", async () => {
  const h = await harness();
  try {
    const { config } = await h.service.create(h.folder, "Initial");
    const fresh = { ...config, name: "Fresh disk name", plugins: { enabled: ["ghost"] } };
    await writeFile(join(h.folder, ".vera/workbench.yaml"), JSON.stringify(storedWorkbenchConfig(fresh)));
    const names = vi.spyOn(SkillCatalog.prototype, "names"),
      ids = vi.spyOn(PluginStore.prototype, "ids"),
      load = vi.spyOn(PluginStore.prototype, "load");
    try {
      const read = await h.service.readConfig();
      expect(read).toEqual(fresh);
      expect(h.service.getSnapshot().config).toEqual(fresh);
      expect(names).not.toHaveBeenCalled();
      expect(ids).not.toHaveBeenCalled();
      expect(load).not.toHaveBeenCalled();
      const ordinary = await h.service.getConfig();
      expect(ordinary.config).toEqual(read);
      expect(ordinary.warnings).toContainEqual({ code: "UNKNOWN_NAME", path: "plugins.enabled.ghost" });
      expect(names).toHaveBeenCalledOnce();
      expect(ids).toHaveBeenCalled();
      expect(load).toHaveBeenCalled();
    } finally {
      for (const spy of [names, ids, load]) spy.mockRestore();
    }
  } finally {
    await h.service.close();
  }
});

it("releases the replacement guard when the previous indexer cannot stop", async () => {
  const h = await harness();
  const processor: DocumentProcessor = Object.assign(async () => ({ status: "failed" as const }), {
    release: vi.fn().mockRejectedValueOnce(Error("indexer refused shutdown")),
  });
  const active = new WorkbenchService(h.host, processor);
  const replacement = join(h.root, "replacement");
  try {
    await mkdir(replacement);
    await h.service.create(replacement, "Replacement");
    await h.service.close();
    const original = await active.create(h.folder, "Original");
    let staged: Database.Database | undefined;
    await expect(
      active.open(replacement, (_snapshot, db) => {
        staged = db;
      }),
    ).rejects.toThrow("indexer refused shutdown");
    expect(staged?.open).toBe(false);
    expect(active.getSnapshot()).toEqual(original);
    expect((await h.service.open(replacement)).readOnly).toBe(false);
  } finally {
    await active.close();
    await h.service.close();
  }
});

it("rejects invalid and changed-identity current config without changing the snapshot", async () => {
  const h = await harness();
  await expect(h.service.readConfig()).rejects.toMatchObject({ code: "NOT_FOUND" });
  try {
    const snapshot = await h.service.create(h.folder, "Valid");
    const path = join(h.folder, ".vera/workbench.yaml");
    for (const [patch, code] of [
      [{ format: 2 }, "INVALID"],
      [{ name: 123 }, "INVALID"],
      [{ id: "wb_01J00000000000000000000001" }, "CONFLICT"],
    ] as const) {
      await writeFile(path, JSON.stringify({ ...storedWorkbenchConfig(snapshot.config), ...patch }));
      await expect(h.service.readConfig()).rejects.toMatchObject({ code });
      expect(h.service.getSnapshot()).toEqual(snapshot);
    }
  } finally {
    await h.service.close();
  }
  await expect(h.service.readConfig()).rejects.toMatchObject({ code: "NOT_FOUND" });
});

// The Windows development host lacks the privilege needed for file symlinks.
it.skipIf(process.platform === "win32")(
  "rejects file-symlink current config without changing the snapshot",
  async () => {
    const h = await harness();
    try {
      const snapshot = await h.service.create(h.folder, "Valid");
      const path = join(h.folder, ".vera/workbench.yaml");
      const outside = join(h.root, "outside.yaml");
      await writeFile(outside, JSON.stringify(storedWorkbenchConfig(snapshot.config)));
      await rm(path);
      await symlink(outside, path);
      await expect(h.service.readConfig()).rejects.toMatchObject({ code: "DENIED" });
      expect(h.service.getSnapshot()).toEqual(snapshot);
    } finally {
      await h.service.close();
    }
  },
);

it("validates both registered embedding model IDs in workbench YAML", () => {
  const yaml = "format: 1\nid: wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C\nname: Board\nembeddings:\n  model: ";
  expect(parseConfig(`${yaml}Xenova/bge-small-en-v1.5`).embeddings.model).toBe("Xenova/bge-small-en-v1.5");
  expect(parseConfig(`${yaml}Xenova/multilingual-e5-small`).embeddings.model).toBe(
    "Xenova/multilingual-e5-small",
  );
  expect(() => parseConfig(`${yaml}Xenova/unknown`)).toThrow(expect.objectContaining({ code: "INVALID" }));
});

it("writes snake_case workbench YAML and validates the stored key names", async () => {
  const h = await harness();
  const path = join(h.folder, ".vera/workbench.yaml");
  try {
    await h.service.create(h.folder, "Review W9", {
      config: {
        docs: { maxFiles: 8100, maxFileMB: 40 },
        embeddings: { model: "Xenova/bge-small-en-v1.5", chunkSize: 800, overlap: 100 },
        advanced: { programTimeout: 900, textFileMB: 30 },
      },
    });
    const raw = await readFile(path, "utf8");
    for (const field of [
      "max_files: 8100",
      "max_file_mb: 40",
      "chunk_size: 800",
      "program_timeout: 900",
      "text_file_mb: 30",
    ])
      expect(raw).toContain(field);
    expect(raw).not.toMatch(/\b(maxFiles|maxFileMB|chunkSize|programTimeout|textFileMB):/);
    expect(parseConfig(raw)).toMatchObject({
      docs: { maxFiles: 8100, maxFileMB: 40 },
      embeddings: { chunkSize: 800 },
      advanced: { programTimeout: 900, textFileMB: 30 },
    });
    await writeFile(path, raw.replace("  max_files: 8100", "  max_files: 8100\n  externalFlag: true"));
    await h.service.close();
    await h.service.open(h.folder);
    await h.service.updateConfig({ docs: { maxFiles: 8500 } });
    const updated = await readFile(path, "utf8");
    expect(updated).toContain("max_files: 8500");
    expect(updated).toContain("externalFlag: true");
    for (const [invalid, key] of [
      [updated.replace("max_files: 8500", "maxFiles: 8500"), "docs.maxFiles"],
      [updated.replace("max_files: 8500", "max_files: invalid"), "docs.max_files"],
    ] as const)
      expect(() => parseConfig(invalid)).toThrow(
        expect.objectContaining({ code: "INVALID", params: expect.objectContaining({ path: key }) }),
      );
  } finally {
    await h.service.close();
  }
});

it("measures storage only for the open workbench", async () => {
  const h = await harness();
  try {
    const { config } = await h.service.create(h.folder, "Storage");
    const result = await h.service.storageSize(config.id);
    expect(result.workbenchId).toBe(config.id);
    expect(result.bytes).toBeGreaterThan(0);
    await expect(h.service.storageSize("wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0D")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await h.service.close();
    await expect(h.service.storageSize(config.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  } finally {
    await h.service.close();
  }
});

// REQ-FUNC-0278c7ba: Desktop matches an open request to a runtime by the folder open would use.
it("locates the canonical folder open uses without opening it", async () => {
  const h = await harness();
  const { folder } = await h.service.create(h.folder, "Locate");
  await h.service.close();
  expect(await h.service.locate(join(h.folder, "..", "bench"))).toBe(folder);
  await expect(h.service.locate("relative/bench")).rejects.toMatchObject({ code: "INVALID" });
  await expect(h.service.locate(join(h.root, "missing"))).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(h.service.getConfig()).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(existsSync(join(h.folder, ".vera/lock"))).toBe(false);
});

it("keeps viewer byte reads confined in Bypass even with an additional-folder grant", async () => {
  const h = await harness();
  try {
    const { config } = await h.service.create(h.folder, "Bytes", {
      config: { agent: { permission_mode: "bypass" } },
    });
    const sibling = join(h.root, "outside");
    await mkdir(sibling);
    await writeFile(join(sibling, "secret.bin"), "outside");
    const grant = await h.service.chooseAdditionalFolder(sibling, config.id);
    await h.service.updateConfig({}, config.id, [], { add: [grant.id] });
    await mkdir(join(h.folder, "ignored"));
    await writeFile(join(h.folder, ".vera/.veraignore"), "ignored/\n");
    await writeFile(join(h.folder, "ignored/raw.bin"), Buffer.from([0, 255, 65]));
    const source = await h.service.readBytes(config.id, "ignored/raw.bin", 1, 2);
    expect(source).toMatchObject({ path: "ignored/raw.bin", offset: 1, size: 3 });
    expect(source.bytes.subarray(source.offset - source.start, source.offset - source.start + 2)).toEqual(
      Buffer.from([255, 65]),
    );
    expect(await h.service.statEntry(config.id, "ignored/raw.bin")).toMatchObject({ type: "file", size: 3 });
    for (const path of ["../outside/secret.bin", join(sibling, "secret.bin")])
      await expect(h.service.readBytes(config.id, path, 0, 1)).rejects.toMatchObject({ code: "DENIED" });
    await expect(
      h.service.readBytes("wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0D", "ignored/raw.bin", 0, 1),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await h.service.close();
    await expect(h.service.readBytes(config.id, "ignored/raw.bin", 0, 1)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  } finally {
    await h.service.close();
  }
});

it("reports Rendered only for current indexed extraction and excludes ignored or stale sources", async () => {
  const h = await harness();
  try {
    const { config } = await h.service.create(h.folder, "Viewer capabilities");
    const path = "ordinary.md",
      text = "# Heading\nReadable source.\n";
    await writeFile(join(h.folder, path), text);
    const properties = await h.service.statEntry(config.id, path);
    expect(properties).toMatchObject({ rendered: false });
    const rows = new DocumentsRepository(h.service.getDatabase());
    const doc = rows.save({
      path,
      kind: "markdown",
      sha256: createHash("sha256").update(text).digest("hex"),
      bytes: Buffer.byteLength(text),
      mtime: properties.modified,
      pages: null,
      status: "indexed",
      error: null,
      indexedAt: null,
    });
    expect(await h.service.statEntry(config.id, path)).toMatchObject({ rendered: false });
    rows.replaceChunks(doc.id, [], {
      extraction: {
        kind: "markdown",
        sections: [{ slug: "heading", path: ["Heading"], text, start: 1, end: 2 }],
      },
    });
    expect(await h.service.statEntry(config.id, path)).toMatchObject({ rendered: true });
    await writeFile(join(h.folder, ".vera/.veraignore"), "ordinary.md\n");
    expect(await h.service.statEntry(config.id, path)).toMatchObject({ rendered: false });
    await writeFile(join(h.folder, ".vera/.veraignore"), "");
    await writeFile(join(h.folder, path), "Changed source with a different size.");
    expect(await h.service.statEntry(config.id, path)).toMatchObject({ rendered: false });
    await expect(h.service.statEntry("wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0D", path)).rejects.toMatchObject({
      code: "CONFLICT",
    });
  } finally {
    await h.service.close();
  }
});

it("saves configuration across reopen while retaining extensions and TERM grants", async () => {
  const h = await harness();
  try {
    const { config } = await h.service.create(h.folder, "Extensions");
    const sibling = join(h.root, "additional");
    await mkdir(sibling);
    const grant = await h.service.chooseAdditionalFolder(sibling, config.id);
    await h.service.updateConfig({}, config.id, [], { add: [grant.id] });
    await h.service.allowCommandPrefix("npm test", config.id);
    await h.service.close();
    const yaml = join(h.folder, ".vera/workbench.yaml");
    await writeFile(yaml, `${await readFile(yaml, "utf8")}\nvendor:\n  retained: true\n`);
    await h.service.open(h.folder);
    await h.service.updateConfig({ name: "Renamed" }, config.id);
    await h.service.close();
    const reopened = (await h.service.open(h.folder)).config;
    expect(reopened).toMatchObject({
      format: 1,
      name: "Renamed",
      vendor: { retained: true },
      additional_folders: [sibling],
      agent: { allowed_commands: ["npm test"] },
    });
    const before = await readFile(yaml, "utf8");
    await expect(
      h.service.updateConfig({ privacy: { mask: { display: "on" } } } as never, config.id),
    ).rejects.toMatchObject({ code: "INVALID" });
    expect(await readFile(yaml, "utf8")).toBe(before);
  } finally {
    await h.service.close();
  }
});

// REQ-DATA-f0170301, REQ-SEC-f0170306
it("stages explicit folder identities and preserves grants across unrelated save and restart", async () => {
  const h = await harness();
  try {
    const { config } = await h.service.create(h.folder, "Folders");
    const sibling = join(h.root, "secret-folder");
    await mkdir(sibling);
    const grant = await h.service.chooseAdditionalFolder(sibling, config.id);
    expect(h.service.getSnapshot().config.additional_folders).toEqual([]);
    await h.service.updateConfig({}, config.id, [], { add: [grant.id] });
    await h.service.allowCommandPrefix("npm test", config.id);
    await h.service.updateConfig({ name: "Renamed" }, config.id);
    await h.service.close();
    expect((await h.service.open(h.folder)).config.additional_folders).toEqual([sibling]);
    expect(await h.service.listAdditionalFolders(config.id)).toEqual([{ id: grant.id, path: sibling }]);
    await expect(
      h.service.updateConfig({}, config.id, [], { remove: ["0".repeat(64)] }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await h.service.updateConfig({}, config.id, [], { remove: [grant.id] });
    expect(h.service.getSnapshot().config.additional_folders).toEqual([]);
    expect(h.service.getSnapshot().config.agent.allowed_commands).toEqual(["npm test"]);
  } finally {
    await h.service.close();
  }
});
// REQ-DATA-4a830b9a
it("persists eligible user command prefixes across restart and removal without losing other config", async () => {
  const h = await harness();
  try {
    const { config } = await h.service.create(h.folder, "Commands");
    await h.service.allowCommandPrefix("npm test", config.id);
    await h.service.allowCommandPrefix("npm test", config.id);
    const grants = await h.service.listCommandPrefixes(config.id);
    expect(grants).toEqual([{ id: expect.stringMatching(/^[0-9a-f]{64}$/), prefix: "npm test" }]);
    await expect(h.service.updateConfig({}, config.id, ["0".repeat(64)])).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(h.service.updateConfig({}, undefined, [grants[0]?.id as string])).rejects.toMatchObject({
      code: "INVALID",
    });
    await h.service.updateConfig({ description: "Kept" });
    await h.service.close();
    const reopened = await h.service.open(h.folder);
    expect(reopened.config.agent.allowed_commands).toEqual(["npm test"]);
    expect(reopened.config.format).toBe(1);
    expect(reopened.config.description).toBe("Kept");
    await expect(h.service.allowCommandPrefix("git push --force", config.id)).rejects.toMatchObject({
      code: "INVALID",
    });
    await expect(h.service.allowCommandPrefix("git", "wb_other")).rejects.toMatchObject({ code: "CONFLICT" });
    await h.service.updateConfig(
      { agent: { model: null } },
      config.id,
      grants.map((grant) => grant.id),
    );
    await h.service.close();
    expect((await h.service.open(h.folder)).config.agent.allowed_commands).toEqual([]);
  } finally {
    await h.service.close();
  }
});
it("rejects a 101st user command grant with a typed error", async () => {
  const h = await harness();
  try {
    const { config } = await h.service.create(h.folder, "Bounded grants");
    await h.service.updateConfig({
      agent: { allowed_commands: Array.from({ length: 100 }, (_, index) => `npm test${index}`) },
    });
    await expect(h.service.allowCommandPrefix("npm next", config.id)).rejects.toMatchObject({
      code: "INVALID",
    });
    expect(await h.service.listCommandPrefixes(config.id)).toHaveLength(100);
  } finally {
    await h.service.close();
  }
});
it("persists interface preferences per workbench across fresh service instances without changing content", async () => {
  const h = await harness();
  let service = h.service;
  try {
    const first = await service.create(h.folder, "First");
    await service.updatePinned("Keep instructions");
    await writeFile(join(h.folder, "source.txt"), "Keep source");
    expect(first.config.interface.git_status).toBe(false);
    await service.updateConfig(
      { interface: { right_panel_tabs: ["docs", "plan"], git_status: true } },
      first.config.id,
    );
    await service.updateConfig({ name: "Renamed" });
    await service.close();
    service = new WorkbenchService(h.host);
    const secondFolder = join(h.root, "second");
    await mkdir(secondFolder);
    const second = await service.create(secondFolder, "Second", {
      config: { interface: { right_panel_tabs: [] } },
    });
    expect(second.config.interface.right_panel_tabs).toEqual([]);
    expect(second.config.interface.git_status).toBe(false);
    await service.close();
    service = new WorkbenchService(h.host);
    const reopened = await service.open(h.folder);
    expect(reopened.config.interface.right_panel_tabs).toEqual(["docs", "plan"]);
    expect(reopened.config.interface.git_status).toBe(true);
    expect(reopened.config.agent).toEqual(first.config.agent);
    expect(reopened.config.tools).toEqual(first.config.tools);
    expect((await service.getPinned()).content).toBe("Keep instructions");
    expect(await readFile(join(h.folder, "source.txt"), "utf8")).toBe("Keep source");
    await service.close();
    expect((await service.open(secondFolder)).config.interface.right_panel_tabs).toEqual([]);
  } finally {
    await service.close();
  }
});

it("persists chat detail independently across workbench save and reopen", async () => {
  const h = await harness();
  try {
    const created = await h.service.create(h.folder, "Chat bench");
    expect(created.config.chat.detail).toBe("normal");
    await h.service.updateConfig({ chat: { detail: "minimal" } });
    await h.service.updateConfig({ name: "Renamed" });
    await h.service.close();
    expect((await h.service.open(h.folder)).config.chat.detail).toBe("minimal");
    await h.service.updateConfig({ chat: { detail: "verbose" } });
    await h.service.close();
    expect((await h.service.open(h.folder)).config.chat.detail).toBe("verbose");
  } finally {
    await h.service.close();
  }
});
// REQ-DATA-4e15c1c3
it("persists the prompt role across save and reopen and writes none until it is chosen", async () => {
  const h = await harness();
  try {
    await h.service.create(h.folder, "Profile bench");
    await h.service.updateConfig({ name: "Renamed" });
    expect(await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8")).not.toContain("prompt_role");
    await h.service.updateConfig({ agent: { prompt_role: "tester" } });
    await h.service.close();
    expect((await h.service.open(h.folder)).config.agent.prompt_role).toBe("tester");
    await h.service.updateConfig({ agent: { permission_mode: "read-only" } });
    await h.service.close();
    expect((await h.service.open(h.folder)).config.agent.prompt_role).toBe("tester");
  } finally {
    await h.service.close();
  }
});
// REQ-DATA-27aa1ed7
it("persists Environment context across save and reopen and writes none until one is chosen", async () => {
  const h = await harness();
  try {
    await h.service.create(h.folder, "Environment bench");
    await h.service.updateConfig({ name: "Renamed" });
    expect(await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8")).not.toContain(
      "environment_context",
    );
    await h.service.updateConfig({ agent: { environment_context: true } });
    await h.service.close();
    expect((await h.service.open(h.folder)).config.agent.environment_context).toBe(true);
  } finally {
    await h.service.close();
  }
});
it("creates project metadata only inside .vera and reopens it", async () => {
  const h = await harness();
  try {
    const created = await h.service.create(h.folder, "Current layout");
    expect(existsSync(join(h.folder, ".vera/workbench.yaml"))).toBe(true);
    expect(existsSync(join(h.folder, ".vera/WORKBENCH.md"))).toBe(true);
    expect(existsSync(join(h.folder, ".vera/skills"))).toBe(true);
    for (const name of ["docs", "workbench.yaml", "WORKBENCH.md", "skills"])
      expect(existsSync(join(h.folder, name))).toBe(false);
    await h.service.updatePinned("Project context");
    await h.service.updateConfig({ name: "Updated" });
    await h.service.close();
    expect((await h.service.open(h.folder)).config.id).toBe(created.config.id);
    expect((await h.service.getPinned()).content).toBe("Project context");
    expect(await readdir(h.folder)).toEqual([".vera"]);
  } finally {
    await h.service.close();
  }
});
it.each(["file", "directory"])("leaves user-owned docs %s unchanged on create and open", async (kind) => {
  const h = await harness();
  const docs = join(h.folder, "docs");
  if (kind === "directory") await mkdir(docs);
  const path = kind === "file" ? docs : join(docs, "notes.md");
  await writeFile(path, "User content");
  try {
    await h.service.create(h.folder, "User-owned documents");
    await h.service.close();
    await h.service.open(h.folder);
    expect(await readFile(path, "utf8")).toBe("User content");
    expect((await readdir(h.folder)).sort()).toEqual([".vera", "docs"]);
    if (kind === "directory") expect(await readdir(docs)).toEqual(["notes.md"]);
  } finally {
    await h.service.close();
  }
});
it("persists registered workbench pinning and rejects unregistered folders", async () => {
  const h = await harness();
  try {
    await h.service.create(h.folder, "Pinned board");
    expect((await h.service.recent(undefined, { folder: h.folder, value: true }))[0]?.pinned).toBe(true);
    await h.service.close();
    await h.service.open(h.folder);
    expect((await h.service.recent())[0]?.pinned).toBe(true);
    expect((await h.service.recent(undefined, { folder: h.folder, value: false }))[0]?.pinned).toBe(false);
    await expect(h.service.recent(undefined, { folder: h.root, value: true })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  } finally {
    await h.service.close();
  }
});
it("moves a workbench only within its pinned group and keeps its place when opened", async () => {
  const h = await harness();
  const folders: string[] = [];
  for (const n of [0, 1, 2, 3]) {
    const folder = join(h.root, `move${n}`);
    await mkdir(folder);
    await h.service.create(folder, `Move${n}`);
    folders.push(folder);
  }
  await h.service.close();
  const names = async () => (await h.service.recent()).map((e) => e.name);
  // Created last first; pin the two oldest so the stored order is Move3, Move2, Move1*, Move0*.
  await h.service.recent(undefined, { folder: folders[1] as string, value: true });
  await h.service.recent(undefined, { folder: folders[0] as string, value: true });
  expect(await names()).toEqual(["Move3", "Move2", "Move1", "Move0"]);
  const move = (n: number, offset: -1 | 1) =>
    h.service.recent(undefined, undefined, { folder: folders[n] as string, offset });
  // The second pinned entry moves up over the first pinned one, across the unpinned ones.
  expect((await move(0, -1)).map((e) => e.name)).toEqual(["Move3", "Move2", "Move0", "Move1"]);
  // The first unpinned entry has no unpinned neighbour above it.
  expect((await move(3, -1)).map((e) => e.name)).toEqual(["Move3", "Move2", "Move0", "Move1"]);
  expect((await move(3, 1)).map((e) => e.name)).toEqual(["Move2", "Move3", "Move0", "Move1"]);
  // The last pinned entry cannot move further down.
  expect((await move(1, 1)).map((e) => e.name)).toEqual(["Move2", "Move3", "Move0", "Move1"]);
  await expect(h.service.recent(undefined, undefined, { folder: h.root, offset: 1 })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  // Opening a listed workbench updates it in place; a new folder goes first.
  h.host.now = () => new Date("2026-10-12T00:00:00Z");
  await h.service.open(folders[3] as string);
  await h.service.close();
  const entries = await h.service.recent();
  expect(entries.map((e) => e.name)).toEqual(["Move2", "Move3", "Move0", "Move1"]);
  expect(entries[1]?.lastOpened).toBe("2026-10-12T00:00:00.000Z");
  await h.service.create(h.folder, "Fresh");
  await h.service.close();
  expect(await names()).toEqual(["Fresh", "Move2", "Move3", "Move0", "Move1"]);
  // The order survives a settings reload.
  const settings = new SettingsService({
    files: h.host.files,
    paths: h.paths,
    uuid: randomUUID,
    changed: () => {},
  });
  await settings.load();
  expect((await new WorkbenchService({ ...h.host, settings }).recent()).map((e) => e.name)).toEqual([
    "Fresh",
    "Move2",
    "Move3",
    "Move0",
    "Move1",
  ]);
});
it("opens the current workbench format unchanged and refuses another format without runtime or recent writes", async () => {
  const h = await harness();
  const file = join(h.folder, ".vera/workbench.yaml");
  const current = await readFile(resolve("tests/fixtures/app-data/workbench.yaml"), "utf8");
  await writeFile(file, current);
  const opened = await h.service.open(h.folder);
  expect(opened.config).toMatchObject({ format: 1, extension: "kept" });
  await h.service.close();
  expect(await readFile(file, "utf8")).toBe(current);
  // Format 1 is the only format during development (AGENTS.md).
  const other = current.replace("format: 1", "format: 2");
  await writeFile(file, other);
  const beforeSettings = await readFile(h.paths.settings, "utf8");
  await expect(h.service.open(h.folder)).rejects.toMatchObject({ code: "INVALID" });
  expect(await readFile(file, "utf8")).toBe(other);
  expect(await readFile(h.paths.settings, "utf8")).toBe(beforeSettings);
  expect(existsSync(join(h.folder, ".vera/lock"))).toBe(false);
});
it("persists skill activation per workbench while sharing user instructions in the profile", async () => {
  const h = await harness();
  try {
    const a = await h.service.create(h.folder, "A");
    await h.service.saveSkill(a.config.id, "user", "personal");
    await h.service.toggleSkill(a.config.id, "personal", false);
    await h.service.close();
    const other = join(h.root, "other");
    await mkdir(other);
    const b = await h.service.create(other, "B");
    expect(
      (await h.service.listSkills(b.config.id)).find((skill) => skill.name === "personal"),
    ).toMatchObject({ source: "user", enabled: true });
    expect((await h.service.openSkill(b.config.id, "user", "personal")).content).toContain("name: personal");
    await h.service.close();
    await h.service.open(h.folder);
    expect(
      (await h.service.listSkills(a.config.id)).find((skill) => skill.name === "personal"),
    ).toMatchObject({ source: "user", enabled: false });
  } finally {
    await h.service.close();
  }
});
it("manages skills exclusively with stale hash, ownership and current workbench admission", async () => {
  const h = await harness();
  try {
    const wb = await h.service.create(h.folder, "Skills");
    const created = await h.service.saveSkill(wb.config.id, "workbench", "reader");
    expect(created.content).toContain("name: reader");
    await expect(h.service.saveSkill(wb.config.id, "workbench", "reader")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const edited = await h.service.saveSkill(
      wb.config.id,
      "workbench",
      "reader",
      created.content.replace("Describe", "Read"),
      created.sha256,
    );
    await expect(
      h.service.saveSkill(wb.config.id, "workbench", "reader", "lost", created.sha256),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await h.service.openSkill(wb.config.id, "workbench", "reader")).toEqual(edited);
    await h.service.saveSkill(wb.config.id, "user", "personal");
    expect(
      (await h.service.listSkills(wb.config.id))
        .filter((s) => s.name !== "create-plugin")
        .map((s) => s.source),
    ).toEqual(["user", "workbench"]);
    await h.service.toggleSkill(wb.config.id, "reader", false);
    expect((await h.service.getConfig()).warnings).not.toContainEqual({
      code: "UNKNOWN_NAME",
      path: "skills.disabled.reader",
    });
    expect(
      (await h.service.skillCatalog(wb.config.id).metadata())
        .filter((s) => s.name !== "create-plugin")
        .map((s) => s.name),
    ).toEqual(["personal"]);
    const external = await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8");
    await writeFile(join(h.folder, ".vera/workbench.yaml"), external.replace("- reader", "- personal"));
    expect(
      (await h.service.skillCatalog(wb.config.id).metadata())
        .filter((s) => s.name !== "create-plugin")
        .map((s) => s.name),
    ).toEqual(["reader"]);
    await expect(h.service.listSkills("wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const lockPath = join(h.folder, ".vera/lock"),
      original = await readFile(lockPath, "utf8");
    try {
      await writeFile(
        lockPath,
        JSON.stringify({ pid: process.pid, token: "foreign", app: "0", since: "2026-10-13" }),
      );
      await expect(h.service.saveSkill(wb.config.id, "user", "denied")).rejects.toMatchObject({
        code: "DENIED",
      });
    } finally {
      await writeFile(lockPath, original);
    }
    const oldCatalog = h.service.skillCatalog(wb.config.id);
    await h.service.close();
    await h.service.open(h.folder);
    await expect(oldCatalog.metadata()).rejects.toMatchObject({ code: "CONFLICT" });
  } finally {
    await h.service.close();
  }
});
it("create/open roundtrip writes validating YAML/template/runtime and preserves existing content", async () => {
  const h = await harness();
  await writeFile(join(h.folder, ".vera/WORKBENCH.md"), "my pinned content");
  await writeFile(join(h.folder, "existing.txt"), "user data");
  const created = await h.service.create(h.folder, "Board");
  expect(created.config.id).toMatch(/^wb_[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
  expect(parseConfig(await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8"))).toEqual(created.config);
  expect(await readFile(join(h.folder, ".vera/WORKBENCH.md"), "utf8")).toBe("my pinned content");
  expect(await readFile(join(h.folder, ".vera/.gitignore"), "utf8")).toBe(
    "*\n!.gitignore\n!workbench.yaml\n!WORKBENCH.md\n!.veraignore\n!skills/\n!skills/**\n",
  );
  expect(existsSync(join(h.folder, "docs"))).toBe(false);
  expect(existsSync(join(h.folder, ".vera/skills"))).toBe(true);
  await expect(h.service.create(h.folder, "Other")).rejects.toMatchObject({ code: "CONFLICT" });
  await h.service.close();
  expect(existsSync(join(h.folder, ".vera/lock"))).toBe(false);
  const opened = await h.service.open(h.folder);
  expect(opened.config).toEqual(created.config);
  expect(opened.readOnly).toBe(false);
  await h.service.close();
  expect(await readFile(join(h.folder, "existing.txt"), "utf8")).toBe("user data");
});
// REQ-FUNC-28ad0001 REQ-UX-28ad0003
it("scopes document reads and reindex to identity/current ownership and serializes close", async () => {
  const h = await harness();
  try {
    const opened = await h.service.create(h.folder, "Docs");
    expect(await h.service.listDocuments(opened.config.id)).toEqual([]);
    await expect(h.service.listDocuments("wb_00000000000000000000000000")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(h.service.reindexDocuments("wb_00000000000000000000000000")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    let release: () => void = () => {};
    const read = h.service.readDocuments(
      opened.config.id,
      async () =>
        new Promise((done) => {
          release = () => done("source");
        }),
    );
    await expect.poll(() => release.toString().includes('done("source")')).toBe(true);
    let closed = false;
    const closing = h.service.close().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    release();
    expect(await read).toBe("source");
    await closing;
    await expect(h.service.listDocuments(opened.config.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  } finally {
    await h.service.close();
  }
});
function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it("replays a hybrid search and citation while the live workbench publishes more documents", async () => {
  const h = await harness();
  const scanning = deferred();
  const select = deferred();
  const followup = deferred();
  let selections = 0;
  const middleStarted = deferred();
  const middle = deferred();
  const lastStarted = deferred();
  const last = deferred();
  const rankStarted = deferred();
  const rankResume = deferred();
  const embeddings: EmbeddingPort = {
    modelId: "partial-fixture",
    embed: async (_root, texts) =>
      texts.map(() => Float32Array.from({ length: 384 }, (_, index) => Number(index === 0))),
    rank: async (_root, _key, rows) =>
      (typeof rows === "function" ? rows() : (rows ?? [])).map(({ id }) => ({ id, score: 1 })),
    release: async () => {},
  };
  const generate = createDocumentProcessor(async () => ({ kind: "pdf", pages: [] }), embeddings);
  const process: DocumentProcessor = async (input) => {
    if (input.path === "docs/b.txt") {
      middleStarted.resolve();
      await middle.promise;
    }
    if (input.path === "docs/c.txt") {
      lastStarted.resolve();
      await last.promise;
    }
    return generate(input);
  };
  process.select = async (input) => {
    if (++selections === 1) {
      scanning.resolve();
      await select.promise;
    } else {
      await followup.promise;
    }
    return selectDocuments(input);
  };
  const workbench = new WorkbenchService(h.host, process);
  let session: SessionService | undefined;
  let indexing: Promise<void> | undefined;
  try {
    await mkdir(join(h.folder, "docs"));
    await writeFile(
      join(h.folder, "docs/a.txt"),
      "PUBLISHED_TOKEN powers the board. usage partial hybrid fake-search-secret\n",
    );
    await writeFile(join(h.folder, "docs/b.txt"), "Concurrent publication.\n");
    await writeFile(join(h.folder, "docs/c.txt"), "PENDING_TOKEN has not published.\n");
    const { config } = await workbench.create(h.folder, "Partial docs");
    const db = workbench.getDatabase();
    const phase = () => workbench.documentIndexPhase(config.id, db);
    indexing = workbench.reindexDocuments();
    await scanning.promise;
    expect(phase()).toBe("scanning");
    expect(await workbench.searchDocuments(config.id, "PENDING_TOKEN")).toMatchObject({
      coverage: "partial",
      usage: { mode: null, reason: "index-not-ready" },
      results: [],
    });
    select.resolve();
    await middleStarted.promise;
    expect(phase()).toBe("indexing");
    expect(await workbench.searchDocuments(config.id, "PENDING_TOKEN")).toMatchObject({
      coverage: "partial",
      usage: { mode: "keyword" },
      results: [],
    });

    const scripts = join(h.root, "scripts");
    await mkdir(scripts);
    await writeFile(
      join(scripts, "ingest.jsonl"),
      [
        JSON.stringify({ toolCalls: [{ name: "search_docs", args: { query: "PUBLISHED_TOKEN" } }] }),
        JSON.stringify({ text: "The board is powered [[docs/a.txt#L1-L1]]." }),
      ].join("\n"),
    );
    const rank = embeddings.rank.bind(embeddings);
    const ranking = vi.spyOn(embeddings, "rank").mockImplementationOnce(async (...args) => {
      const hits = await rank(...args);
      rankStarted.resolve();
      await rankResume.promise;
      return hits;
    });
    session = new SessionService({
      db,
      root: h.folder,
      embeddings,
      documentIndexPhase: phase,
      gateway: new ReplayGateway({ dir: scripts, now: () => Date.now() }),
      clock: { now: () => new Date(), sleep: async () => {} },
      model: () => "replay/ingest",
      prompt: () => "system",
    });
    await session.waitReady();
    const created = session.create();
    await session.send(created.id, "Find the board power source");
    await rankStarted.promise;
    middle.resolve();
    await lastStarted.promise;
    rankResume.resolve();
    expect(await session.waitIdle(created.id)).toEqual({ stopReason: "end" });
    expect(ranking).toHaveBeenCalledTimes(2);
    const saved = session.get(created.id).snapshot;
    const raw = JSON.stringify(saved);
    expect(raw).toContain('"valid":true');
    expect(raw).toContain("docs/a.txt#L1-L1");
    const tool = saved.items.find((item) => item.kind === "tool" && item.name === "search_docs");
    expect(tool).toMatchObject({
      kind: "tool",
      status: "ok",
      documentSearch: { coverage: "partial", usage: { mode: "hybrid" } },
    });
    expect(raw).toContain("fake-search-secret");
    expect(JSON.parse(tool && "summary" in tool ? (tool.summary ?? "") : "")).toMatchObject({
      coverage: "partial",
      usage: { mode: "hybrid" },
      results: [{ ref: "docs/a.txt#L1-L1" }, { ref: "docs/b.txt#L1-L1" }],
    });
    expect(new DocumentsRepository(db).get("docs/c.txt")?.status).toBe("pending");

    workbench.refreshDocuments();
    last.resolve();
    await indexing;
    expect(phase()).toBe("scanning");
    followup.resolve();
    await expect.poll(phase, { timeout: 5000 }).toBe("settled");
    expect(await workbench.searchDocuments(config.id, "NO_MATCH_TOKEN")).toMatchObject({
      coverage: "complete",
      usage: { mode: "keyword" },
      results: [],
    });
    expect(session.get(created.id).snapshot).toEqual(saved);
    await session.close();
    session = undefined;
    const sibling = join(h.root, "other-bench");
    await mkdir(sibling);
    const other = await workbench.create(sibling, "Other docs");
    expect(phase).toThrow(expect.objectContaining({ code: "CONFLICT" }));
    await expect(workbench.searchDocuments(config.id, "PUBLISHED_TOKEN")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await workbench.searchDocuments(other.config.id, "PUBLISHED_TOKEN")).toMatchObject({
      results: [],
    });
  } finally {
    select.resolve();
    followup.resolve();
    middle.resolve();
    last.resolve();
    rankResume.resolve();
    await indexing?.catch(() => {});
    await session?.close();
    await workbench.close();
    await h.settings.close();
  }
}, 15_000);

it("retries Files source validation and reports repeated publication as unavailable", async () => {
  const h = await harness();
  try {
    const { config } = await h.service.create(h.folder, "Files conflicts");
    const db = h.service.getDatabase();
    const rows = new DocumentsRepository(db);
    const root = h.folder;
    const processor = createDocumentProcessor(async () => ({ kind: "pdf", pages: [] }));
    const signal = new AbortController().signal;
    await mkdir(join(root, "docs"));
    const publish = async (path: string, text: string) => {
      await writeFile(join(root, path), text);
      const sha256 = createHash("sha256").update(text).digest("hex");
      const result = await processor({ root, path, sha256, kind: "text", signal, assertWritable: () => {} });
      const mtime = (await stat(join(root, path))).mtime.toISOString();
      db.transaction(() => {
        const row = rows.save({
          path,
          sha256,
          kind: "text",
          bytes: Buffer.byteLength(text),
          mtime,
          pages: null,
          status: "indexed",
          error: null,
          indexedAt: null,
        });
        rows.replaceChunks(row.id, result.chunks ?? [], result.derived);
      })();
    };
    await publish("docs/a.txt", "MATCH_TOKEN old");
    const currentBounds = DocumentViewer.prototype.currentBounds;
    const bounds = vi.spyOn(DocumentViewer.prototype, "currentBounds").mockImplementationOnce(async function (
      this: DocumentViewer,
      ...args
    ) {
      const current = await currentBounds.apply(this, args);
      rows.remove("docs/a.txt");
      await publish("docs/b.txt", "MATCH_TOKEN new");
      return current;
    });
    await expect(h.service.searchDocuments(config.id, "MATCH_TOKEN")).resolves.toMatchObject({
      results: [{ ref: "docs/b.txt#L1-L1", snippet: "MATCH_TOKEN new" }],
      usage: { mode: "keyword" },
    });
    expect(bounds).toHaveBeenCalledTimes(2);
    bounds.mockClear().mockImplementation(async function (this: DocumentViewer, ...args) {
      const current = await currentBounds.apply(this, args);
      db.prepare("UPDATE meta SET value=CAST(value AS INTEGER)+1 WHERE key='keyword_epoch'").run();
      return current;
    });
    await expect(h.service.searchDocuments(config.id, "MATCH_TOKEN")).resolves.toMatchObject({
      results: [],
      coverage: "unknown",
      usage: { mode: null, reason: "revision-conflict" },
    });
    expect(bounds).toHaveBeenCalledTimes(3);
    const controller = new AbortController();
    const reason = Error("Files search cancelled");
    bounds.mockClear().mockImplementationOnce(async function (this: DocumentViewer, ...args) {
      const current = await currentBounds.apply(this, args);
      controller.abort(reason);
      return current;
    });
    await expect(h.service.searchDocuments(config.id, "MATCH_TOKEN", controller.signal)).rejects.toBe(reason);
    expect(bounds).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
    await h.service.close();
  }
});

// REQ-FUNC-4b36dede
it("lists up to the resolved Docs panel results", async () => {
  const h = await harness();
  try {
    const opened = await h.service.create(h.folder, "Many hits"),
      path = "docs/many.md";
    const text = Array.from({ length: 30 }, (_, i) => `# Part ${i}\nMANY_HITS_TOKEN section ${i}\n`).join("");
    await mkdir(join(h.folder, "docs"));
    await writeFile(join(h.folder, path), text);
    const sha256 = createHash("sha256").update(text).digest("hex");
    const result = await createDocumentProcessor(async () => {
      throw Error("No PDF expected");
    })({
      root: h.folder,
      path,
      kind: "markdown",
      sha256,
      signal: new AbortController().signal,
      assertWritable: () => {},
    });
    const rows = new DocumentsRepository(h.service.getDatabase());
    const doc = rows.save({
      path,
      kind: "markdown",
      sha256,
      bytes: Buffer.byteLength(text),
      mtime: (await stat(join(h.folder, path))).mtime.toISOString(),
      pages: null,
      status: "indexed",
      error: null,
      indexedAt: null,
    });
    rows.replaceChunks(doc.id, result.chunks ?? [], result.derived);
    expect((result.chunks ?? []).length).toBeGreaterThanOrEqual(30);
    expect((await h.service.searchDocuments(opened.config.id, "MANY_HITS_TOKEN")).results).toHaveLength(20);
    await h.service.updateConfig({ advanced: { docsResults: 60 } });
    expect((await h.service.searchDocuments(opened.config.id, "MANY_HITS_TOKEN")).results).toHaveLength(30);
  } finally {
    await h.service.close();
  }
});
it("Docs search verifies current source hash/status/kind/locator and rejects edited, replaced or binary text", async () => {
  const h = await harness();
  try {
    const opened = await h.service.create(h.folder, "Current docs"),
      path = "docs/current.md";
    const text = "# Supply\nCURRENT_DOC_TOKEN123 3.3 V\n# Reset\nCURRENT_DOC_TOKEN123 assert reset\n";
    await mkdir(join(h.folder, "docs"));
    await writeFile(join(h.folder, path), text);
    const sha256 = createHash("sha256").update(text).digest("hex");
    const result = await createDocumentProcessor(async () => {
      throw Error("No PDF expected");
    })({
      root: h.folder,
      path,
      kind: "markdown",
      sha256,
      signal: new AbortController().signal,
      assertWritable: () => {},
    });
    const rows = new DocumentsRepository(h.service.getDatabase());
    const doc = rows.save({
      path,
      kind: "markdown",
      sha256,
      bytes: Buffer.byteLength(text),
      mtime: (await stat(join(h.folder, path))).mtime.toISOString(),
      pages: null,
      status: "indexed",
      error: null,
      indexedAt: null,
    });
    rows.replaceChunks(doc.id, result.chunks ?? [], result.derived);
    expect((await h.service.searchDocuments(opened.config.id, "CURRENT_DOC_TOKEN123")).results).toHaveLength(
      2,
    );
    const source = join(h.folder, path);
    const timestamp = new Date("2026-11-17T00:00:00Z");
    await utimes(source, timestamp, timestamp);
    rows.save({ ...doc, mtime: timestamp.toISOString() });
    const search = () => h.service.searchDocuments(opened.config.id, "CURRENT_DOC_TOKEN123");
    expect((await search()).results).toHaveLength(2);
    expect((await search()).results).toHaveLength(2);
    await writeFile(source, text.replaceAll("CURRENT", "REVISED"));
    await utimes(source, timestamp, timestamp);
    expect((await search()).results).toEqual([]);
    await writeFile(join(h.folder, path), "# Supply\nChanged source\n");
    expect((await h.service.searchDocuments(opened.config.id, "CURRENT_DOC_TOKEN123")).results).toEqual([]);
    await writeFile(join(h.folder, "replacement.md"), "# Replacement\nDifferent bytes\n");
    await rename(join(h.folder, "replacement.md"), join(h.folder, path));
    expect((await h.service.searchDocuments(opened.config.id, "CURRENT_DOC_TOKEN123")).results).toEqual([]);
    await writeFile(join(h.folder, path), text);
    rows.save({ ...doc, status: "pending" });
    expect((await h.service.searchDocuments(opened.config.id, "CURRENT_DOC_TOKEN123")).results).toEqual([]);
    const binary = Buffer.from([0, 1, 2, 3]);
    await writeFile(join(h.folder, path), binary);
    rows.save({ ...doc, sha256: createHash("sha256").update(binary).digest("hex"), bytes: binary.length });
    expect((await h.service.searchDocuments(opened.config.id, "CURRENT_DOC_TOKEN123")).results).toEqual([]);
    await writeFile(join(h.folder, path), text);
    rows.save(doc);
    await writeFile(join(h.folder, ".vera/.veraignore"), `${path}\n`);
    expect((await h.service.searchDocuments(opened.config.id, "CURRENT_DOC_TOKEN123")).results).toEqual([]);
  } finally {
    await h.service.close();
  }
});
// REQ-FUNC-73136b97
it("Docs search lists hits from a headingless docx with its #h= ref and drops them once the source changes", async () => {
  const h = await harness();
  try {
    const opened = await h.service.create(h.folder, "Plain docs"),
      path = "docs/notes.docx";
    const bytes = await readFile(
      new URL("../../../../../tests/fixtures/documents/office/plain.docx", import.meta.url),
    );
    await mkdir(join(h.folder, "docs"));
    await writeFile(join(h.folder, path), bytes);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const result = await createDocumentProcessor(async () => {
      throw Error("No PDF expected");
    })({
      root: h.folder,
      path,
      kind: "document",
      sha256,
      signal: new AbortController().signal,
      assertWritable: () => {},
    });
    const rows = new DocumentsRepository(h.service.getDatabase());
    const doc = rows.save({
      path,
      kind: "document",
      sha256,
      bytes: bytes.length,
      mtime: (await stat(join(h.folder, path))).mtime.toISOString(),
      pages: null,
      status: "indexed",
      error: null,
      indexedAt: null,
    });
    rows.replaceChunks(doc.id, result.chunks ?? [], result.derived);
    expect((await h.service.searchDocuments(opened.config.id, "SWD clock")).results).toMatchObject([
      { ref: "docs/notes.docx#h=", path },
    ]);
    await writeFile(join(h.folder, path), bytes.subarray(0, bytes.length - 1));
    expect((await h.service.searchDocuments(opened.config.id, "SWD clock")).results).toEqual([]);
  } finally {
    await h.service.close();
  }
});

it("serializes pinned and config application saves through the exposed workbench write queue", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  const queue = h.service.getWriteQueue();
  let release: () => void = () => {};
  let held = false;
  const first = queue.run(async () => {
    held = true;
    await new Promise<void>((done) => {
      release = done;
    });
  });
  await expect.poll(() => held).toBe(true);
  let saved = false;
  const pinned = h.service.updatePinned("queued pinned").then(() => {
    saved = true;
  });
  const config = h.service.updateConfig({ name: "Queued board" });
  await new Promise<void>((done) => setTimeout(done, 20));
  expect(saved).toBe(false);
  expect(await readFile(join(h.folder, ".vera/WORKBENCH.md"), "utf8")).not.toBe("queued pinned");
  release();
  await Promise.all([first, pinned, config]);
  expect(h.service.getWriteQueue()).toBe(queue);
  expect(await readFile(join(h.folder, ".vera/WORKBENCH.md"), "utf8")).toBe("queued pinned");
  expect(parseConfig(await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8")).name).toBe(
    "Queued board",
  );
  await h.service.close();
});

it("database lifetime follows owned open, same-folder reopen, close and failed replacement", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  expect(existsSync(join(h.folder, ".vera/vera.db"))).toBe(true);
  const first = h.service.getDatabase();
  first.exec("CREATE TABLE retained(x); INSERT INTO retained VALUES (1)");
  await h.service.open(h.folder);
  expect(h.service.getDatabase()).toBe(first);
  const second = join(h.root, "second");
  await mkdir(join(second, ".vera"), { recursive: true });
  await writeFile(
    join(second, ".vera/workbench.yaml"),
    await readFile(join(h.folder, ".vera/workbench.yaml")),
  );
  h.host.settings.update = async () => {
    throw new Error("recent failed");
  };
  await expect(h.service.open(second)).rejects.toThrow("recent failed");
  expect(existsSync(join(second, ".vera/lock"))).toBe(false);
  expect(h.service.getDatabase()).toBe(first);
  expect(first.prepare("SELECT x FROM retained").pluck().get()).toBe(1);
  const replacement = new Database(join(second, ".vera/vera.db"));
  replacement.pragma("locking_mode=EXCLUSIVE");
  replacement.exec("BEGIN EXCLUSIVE; COMMIT;");
  replacement.close();
  await h.service.close();
  expect(first.open).toBe(false);
});
// REQ-REL-e939f88a
it("a database in another format is refused before writes, releases the lock it took and retains previous", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  const first = h.service.getDatabase();
  const second = join(h.root, "second");
  await mkdir(join(second, ".vera"), { recursive: true });
  await writeFile(
    join(second, ".vera/workbench.yaml"),
    await readFile(join(h.folder, ".vera/workbench.yaml")),
  );
  const file = join(second, ".vera/vera.db");
  const db = new Database(file);
  db.exec(
    "CREATE TABLE meta(key TEXT PRIMARY KEY,value TEXT NOT NULL); INSERT INTO meta VALUES ('schema_version','99')",
  );
  db.close();
  await writeFile(
    join(second, ".vera/lock"),
    JSON.stringify({ pid: 999999, app: "newer", since: "now", token: "untouched" }),
  );
  const original = await readFile(file);
  const settings = await readFile(h.paths.settings);
  await expect(h.service.open(second)).rejects.toMatchObject({ code: "INVALID" });
  expect(await readFile(file)).toEqual(original);
  // The dead owner's lock was taken over for the check, then released.
  expect(existsSync(join(second, ".vera/lock"))).toBe(false);
  expect(existsSync(`${file}-wal`)).toBe(false);
  expect(await readFile(h.paths.settings)).toEqual(settings);
  expect(h.service.getDatabase()).toBe(first);
  await h.service.close();
});
it("lost token reopen and close preserve every live-owner runtime byte while disposing prior storage", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  const first = h.service.getDatabase();
  first.exec("CREATE TABLE retained(x); INSERT INTO retained VALUES(123)");
  await writeFile(
    join(h.folder, ".vera/lock"),
    JSON.stringify({ pid: process.pid, app: "other", since: "now", token: "replacement" }),
  );
  const files = ["vera.db", "vera.db-wal", "vera.db-shm", "lock"];
  const before = await Promise.all(files.map((f) => readFile(join(h.folder, ".vera", f))));
  expect((await h.service.open(h.folder)).readOnly).toBe(true);
  expect(first.open).toBe(false);
  expect(h.service.getDatabase().prepare("SELECT x FROM retained").pluck().get()).toBe(123);
  expect(await Promise.all(files.map((f) => readFile(join(h.folder, ".vera", f))))).toEqual(before);
  await h.service.close();
  expect(await Promise.all(files.map((f) => readFile(join(h.folder, ".vera", f))))).toEqual(before);
});
it("reclaims a stale lock when its PID has been reused and the native guard is free", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  await h.service.close();
  const path = join(h.folder, ".vera", "lock");
  await writeFile(path, JSON.stringify({ pid: process.pid, app: "other", since: "now", token: "stale" }));
  expect((await h.service.open(h.folder)).readOnly).toBe(false);
  expect(await readFile(path, "utf8")).not.toContain('"token":"stale"');
  await h.service.close();
});
it("failed prior-lock unlink leaves prior storage usable and releases replacement storage/token", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  const first = h.service.getDatabase();
  const second = join(h.root, "second");
  await mkdir(join(second, ".vera"), { recursive: true });
  await writeFile(
    join(second, ".vera/workbench.yaml"),
    await readFile(join(h.folder, ".vera/workbench.yaml")),
  );
  const lockPath = join(h.folder, ".vera/lock");
  const original = await readFile(lockPath, "utf8");
  const read = h.host.files.read;
  h.host.files.read = async (path) => {
    const result = await read(path);
    if (path === lockPath) {
      await rm(lockPath);
      await mkdir(lockPath);
      h.host.files.read = read;
    }
    return result;
  };
  await expect(h.service.open(second)).rejects.toThrow();
  expect(h.service.getDatabase()).toBe(first);
  expect(first.open).toBe(true);
  expect(first.prepare("SELECT value FROM meta WHERE key='schema_version'").pluck().get()).toBe("1");
  expect(existsSync(join(second, ".vera/lock"))).toBe(false);
  await rm(lockPath, { recursive: true });
  await writeFile(lockPath, original);
  await h.service.close();
});
it("live owner opens a WAL snapshot readonly and leaves source bytes intact, absent DB creates nothing", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  h.service.getDatabase().exec("CREATE TABLE data(x); INSERT INTO data VALUES (123)");
  const files = ["vera.db", "vera.db-wal", "vera.db-shm", "lock"];
  const before = await Promise.all(files.map((f) => readFile(join(h.folder, ".vera", f))));
  const reader = new WorkbenchService({ ...h.host, pid: process.pid + 1 });
  const snapshot = await reader.open(h.folder);
  expect(snapshot.readOnly).toBe(true);
  expect(reader.documentIndexPhase(snapshot.config.id, reader.getDatabase())).toBe("read-only");
  expect(reader.documentIndexStatus(snapshot.config.id, reader.getSnapshot().indexLease)).toMatchObject({
    state: "read-only",
    progress: null,
  });

  expect(await reader.searchDocuments(snapshot.config.id, "missing")).toEqual({
    coverage: "unknown",
    usage: { mode: null, reason: "index-not-ready" },
    results: [],
  });
  expect(reader.getDatabase().prepare("SELECT x FROM data").pluck().get()).toBe(123);
  expect(() => reader.getDatabase().exec("INSERT INTO data VALUES (1)")).toThrow();
  await reader.close();
  expect(await Promise.all(files.map((f) => readFile(join(h.folder, ".vera", f))))).toEqual(before);
  await h.service.close();
  await rm(join(h.folder, ".vera/vera.db"));
  await writeFile(
    join(h.folder, ".vera/lock"),
    JSON.stringify({ pid: process.pid, app: "owner", since: "now" }),
  );
  const liveGuard = await acquireGuard(h.folder);
  if (!liveGuard) throw Error("Expected the simulated live owner to acquire its guard");
  try {
    expect((await reader.open(h.folder)).readOnly).toBe(true);
    expect(existsSync(join(h.folder, ".vera/vera.db"))).toBe(false);
    expect(() => reader.getDatabase()).toThrow();
    await reader.close();
  } finally {
    await liveGuard();
  }
});
it("creates the specified English template and rejects malformed YAML with line and another format before writes", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Test board");
  await h.service.close();
  expect(await readFile(join(h.folder, ".vera/WORKBENCH.md"), "utf8")).toContain(
    "## Device under test\nBoard, MCU, revision, key parts.",
  );
  await rm(join(h.folder, ".vera"), { recursive: true });
  await mkdir(join(h.folder, ".vera"));
  const other = "format: 2\nid: wb_01K00000000000000000000000\nname: Other\n";
  await writeFile(join(h.folder, ".vera/workbench.yaml"), other);
  await expect(h.service.open(h.folder)).rejects.toMatchObject({ code: "INVALID" });
  expect(existsSync(join(h.folder, ".vera/lock"))).toBe(false);
  expect(await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8")).toBe(other);
  await writeFile(join(h.folder, ".vera/workbench.yaml"), "format: 1\nname: [broken\n");
  await expect(h.service.open(h.folder)).rejects.toMatchObject({
    code: "INVALID",
    messageKey: "errors.YAML_INVALID",
    params: { line: 3 },
  });
});
it("recreates its missing lock on both write paths without reopening the workbench", async () => {
  const h = await harness();
  const { config } = await h.service.create(h.folder, "Board");
  const database = h.service.getDatabase();
  const lock = join(h.folder, ".vera/lock");
  const before = await readFile(lock, "utf8");
  const other = new WorkbenchService(h.host);
  try {
    await rm(lock);
    expect((await other.open(h.folder)).readOnly).toBe(true);
    await expect(other.updatePinned("foreign update")).rejects.toMatchObject({ code: "DENIED" });
    expect(existsSync(lock)).toBe(false);
    await other.close();

    h.host.now = () => new Date("2026-10-12T00:00:00Z");
    await h.service.updatePinned("owner update", config.id);
    expect(await readFile(join(h.folder, ".vera/WORKBENCH.md"), "utf8")).toBe("owner update");
    expect(await readFile(lock, "utf8")).toBe(before);

    await rm(lock);
    expect(() => h.service.assertSessionWritable()).not.toThrow();
    expect(await readFile(lock, "utf8")).toBe(before);
    expect(h.service.getDatabase()).toBe(database);

    const foreign = JSON.stringify({ ...JSON.parse(before), token: "foreign" });
    await writeFile(lock, foreign);
    await expect(h.service.updatePinned("rejected update")).rejects.toMatchObject({ code: "DENIED" });
    expect(await readFile(lock, "utf8")).toBe(foreign);

    await rm(lock);
    expect((await h.service.open(h.folder)).readOnly).toBe(false);
    expect(await readFile(lock, "utf8")).toBe(before);
  } finally {
    await other.close();
    await h.service.close();
  }
  expect(existsSync(lock)).toBe(false);
});
it("leaves a missing marker absent while releasing its guard", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  const lock = join(h.folder, ".vera/lock");
  const reading = deferred();
  const proceed = deferred();
  const read = h.host.files.read;
  const spy = vi.spyOn(h.host.files, "read").mockImplementation(async (path) => {
    if (path === lock) {
      reading.resolve();
      await proceed.promise;
    }
    return read(path);
  });
  const closing = h.service.close();
  try {
    await reading.promise;
    await rm(lock);
    expect(() => h.service.assertSessionWritable()).toThrow(expect.objectContaining({ code: "DENIED" }));
    expect(existsSync(lock)).toBe(false);
  } finally {
    proceed.resolve();
    await closing;
    spy.mockRestore();
  }
});
it.runIf(process.platform !== "win32")(
  "refuses to create a lock in a replacement metadata directory",
  async () => {
    const h = await harness();
    await h.service.create(h.folder, "Board");
    const metadata = join(h.folder, ".vera");
    const old = join(h.folder, ".vera-original");
    try {
      await rename(metadata, old);
      try {
        await mkdir(metadata);
        expect(() => h.service.assertSessionWritable()).toThrow(expect.objectContaining({ code: "DENIED" }));
        expect(existsSync(join(metadata, "lock"))).toBe(false);
      } finally {
        await rm(metadata, { recursive: true, force: true });
        await rename(old, metadata);
      }
    } finally {
      await h.service.close();
    }
  },
);
it("takes over dead lock, respects live owner without mutations, and closes only owned token", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  await h.service.close();
  const lock = join(h.folder, ".vera/lock");
  await writeFile(lock, JSON.stringify({ pid: 987654, app: "0.0.0", since: "2020-01-01T00:00:00Z" }));
  expect((await h.service.open(h.folder)).readOnly).toBe(false);
  expect(JSON.parse(await readFile(lock, "utf8"))).toMatchObject({
    pid: process.pid,
    token: expect.any(String),
  });
  const other = new WorkbenchService(h.host);
  const before = await readFile(lock, "utf8");
  expect((await other.open(h.folder)).readOnly).toBe(true);
  await other.close();
  expect(await readFile(lock, "utf8")).toBe(before);
  await writeFile(
    lock,
    JSON.stringify({ pid: process.pid, app: "0.0.0", since: "2026-10-11", token: "replacement" }),
  );
  await h.service.close();
  expect(JSON.parse(await readFile(lock, "utf8")).token).toBe("replacement");
});
it("concurrent opens have one writer, guard contention is conservative, malformed locks are replaced", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  await h.service.close();
  const services = Array.from({ length: 5 }, () => new WorkbenchService(h.host));
  const opened = await Promise.all(services.map((s) => s.open(h.folder)));
  expect(opened.filter((s) => !s.readOnly)).toHaveLength(1);
  await Promise.all(services.map((s) => s.close()));
  await mkdir(join(h.folder, ".vera/lock.guard"));
  expect(await h.service.open(h.folder)).toMatchObject({ readOnly: false });
  await h.service.close();
  await rm(join(h.folder, ".vera/lock.guard"), { recursive: true });
  // A crash between creating and writing the lock leaves it empty; a damaged one may hold anything.
  for (const damaged of ["", "invalid", '{"pid":"1"}']) {
    await writeFile(join(h.folder, ".vera/lock"), damaged);
    expect(await h.service.open(h.folder)).toMatchObject({ readOnly: false });
    expect(JSON.parse(await readFile(join(h.folder, ".vera/lock"), "utf8"))).toMatchObject({
      pid: process.pid,
    });
    await h.service.close();
  }
});
it("reassesses same-folder ownership on reopen", async () => {
  const h = await harness();
  const writer = h.service;
  const first = await writer.create(h.folder, "Board");
  const reader = new WorkbenchService(h.host);
  expect((await reader.open(h.folder)).readOnly).toBe(true);
  await writer.close();
  expect((await reader.open(h.folder)).readOnly).toBe(false);
  await reader.updatePinned("writer after reopen");
  await writeFile(
    join(h.folder, ".vera/lock"),
    JSON.stringify({ pid: process.pid, app: "0.0.0", since: "2026-10-11", token: "replacement" }),
  );
  expect((await reader.open(h.folder)).readOnly).toBe(true);
  await expect(reader.updatePinned("denied")).rejects.toMatchObject({ code: "DENIED" });
  await reader.close();
  expect(JSON.parse(await readFile(join(h.folder, ".vera/lock"), "utf8")).token).toBe("replacement");
  expect(first.config.id).toBe(h.settings.get().settings.recentWorkbenches[0]?.id);
});
it("takes over a crashed child process lock after OS coordination is released", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  await h.service.close();
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import { acquireGuard } from ${JSON.stringify(new URL("./guard.ts", import.meta.url).href)};
    import { writeFile } from "node:fs/promises";
    const release = await acquireGuard(${JSON.stringify(h.folder)});
    await writeFile(${JSON.stringify(join(h.folder, ".vera/lock"))}, JSON.stringify({pid:process.pid,app:"0.0.0",since:"2026-10-11",token:"child"}));
    process.send(Boolean(release));
  `,
    ],
    { stdio: ["ignore", "pipe", "pipe", "ipc"] },
  );
  const exited = once(child, "exit");
  let error = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    error += chunk.toString();
  });
  try {
    const ready = once(child, "message");
    await Promise.race([
      ready,
      exited.then(() => {
        throw new Error(error);
      }),
    ]);
    expect(await acquireGuard(h.folder)).toBeUndefined();
    expect((await h.service.open(h.folder)).readOnly).toBe(true);
    child.kill("SIGKILL");
    await exited;
    expect((await h.service.open(h.folder)).readOnly).toBe(false);
    await h.service.updatePinned("recovered after process death");
    await h.service.close();
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
      await exited;
    }
  }
});
it("permanent ignores reject casing variants even when negated", async () => {
  const ignored = createIgnoreRules("!.VERA/\n!.GIT/\n!NODE_MODULES/\n");
  for (const path of [".VERA/lock", ".GIT/config", "NODE_MODULES/a.js", "src/.Vera/file"])
    expect(ignored(path)).toBe(true);
  const h = await harness();
  await h.service.create(h.folder, "Board");
  for (const dir of [".GIT", "NODE_MODULES"]) {
    await mkdir(join(h.folder, dir));
    await writeFile(join(h.folder, dir, "secret.txt"), "excluded");
  }
  await writeFile(join(h.folder, ".vera/.veraignore"), "!.GIT/\n!NODE_MODULES/\n");
  expect((await h.service.files("secret")).paths).toEqual([]);
  await h.service.close();
});
it("rejects YAML tagged non-JSON extensions without bytes or runtime changes", async () => {
  const h = await harness();
  const header = "format: 1\nid: wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C\nname: Board\n";
  for (const value of ["!!set {x: null}", "!!omap [{x: 1}]", "!!binary aGVsbG8="]) {
    const raw = `${header}vendor: ${value}\n`;
    await writeFile(join(h.folder, ".vera/workbench.yaml"), raw);
    await expect(h.service.open(h.folder)).rejects.toMatchObject({ code: "INVALID" });
    expect(await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8")).toBe(raw);
    expect(existsSync(join(h.folder, ".vera/lock"))).toBe(false);
  }
});
it("recognizes built-in and delegated session tools while reporting unavailable names", async () => {
  const h = await harness();
  try {
    await h.service.create(h.folder, "Tools");
    const saved = await h.service.updateConfig({
      tools: { disabled: ["grep", "read", "session_launch", "unavailable_tool"] },
    });
    expect(saved.warnings.filter((warning) => warning.code === "UNKNOWN_NAME")).toEqual([
      { code: "UNKNOWN_NAME", path: "tools.disabled.unavailable_tool" },
    ]);
  } finally {
    await h.service.close();
  }
});

it("updates config preserving unknown nested keys/id and emits confirmed change; pinned full content warns", async () => {
  const h = await harness();
  const original = await h.service.create(h.folder, "Board");
  const path = join(h.folder, ".vera/workbench.yaml");
  await writeFile(path, `${await readFile(path, "utf8")}vendor: {version: 7}\n`);
  const text = await readFile(path, "utf8");
  await writeFile(
    path,
    text.replace("permission_mode: ask", "permission_mode: ask\n  experimental: { enabled: true }"),
  );
  const saved = await h.service.updateConfig({ name: "Renamed", agent: { model: "custom:test/model" } });
  expect(saved.config).toMatchObject({
    id: original.config.id,
    name: "Renamed",
    vendor: { version: 7 },
    agent: { experimental: { enabled: true }, permission_mode: "ask", model: "custom:test/model" },
  });
  expect(parseConfig(await readFile(path, "utf8"))).toEqual(saved.config);
  expect(h.events.at(-1)).toMatchObject({
    id: original.config.id,
    event: { type: "config.changed", config: saved.config },
  });
  const long = "ÃƒÆ’Ã¢â‚¬Å¾Ãƒâ€ Ã¢â‚¬â„¢".repeat(9000);
  expect(await h.service.updatePinned(long)).toEqual({ content: long, oversized: true });
  expect(await h.service.getPinned()).toEqual({ content: long, oversized: true });
  await expect(h.service.updateConfig({ id: "bad" } as never)).rejects.toMatchObject({ code: "INVALID" });
  await h.service.close();
});
// REQ-DATA-446edf2a
it("uses the saved workbench limit for pinned read and save warnings", async () => {
  const h = await harness();
  try {
    await h.service.create(h.folder, "Instructions");
    const content = "ă".repeat(10 * 1024);
    expect(await h.service.updatePinned(content)).toEqual({ content, oversized: true });
    await h.service.updateConfig({ advanced: { pinnedContextKiB: 32 } });
    expect(await h.service.updatePinned(content)).toEqual({ content, oversized: false });
    await h.service.close();
    expect((await h.service.open(h.folder)).config.advanced?.pinnedContextKiB).toBe(32);
    expect(await h.service.getPinned()).toEqual({ content, oversized: false });
    await h.service.updateConfig({ advanced: { pinnedContextKiB: null } });
    expect(await h.service.getPinned()).toEqual({ content, oversized: true });
    expect(await readFile(join(h.folder, ".vera/WORKBENCH.md"), "utf8")).toBe(content);
  } finally {
    await h.service.close();
  }
});

it("read-only and lost-ownership deny writes; failed atomic save preserves disk/config; failed switch retains active", async () => {
  const h = await harness();
  const snapshot = await h.service.create(h.folder, "Board");
  const notes = h.service.memoryNotes();
  const note = notes.create({ title: "CAN", body: "Bus rate", tags: [] }, { kind: "user" });
  const reader = new WorkbenchService(h.host);
  expect((await reader.open(h.folder)).readOnly).toBe(true);
  expect(reader.memoryNotes().get(note.id)).toEqual(note);
  expect(() => reader.memoryNotes().delete(note.id, note.revision)).toThrow(
    expect.objectContaining({ code: "DENIED" }),
  );
  await expect(reader.updatePinned("bad")).rejects.toMatchObject({ code: "DENIED" });
  await expect(reader.updateConfig({ name: "bad" })).rejects.toMatchObject({ code: "DENIED" });
  const raw = await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8");
  h.host.files.writeAtomic = async () => {
    throw new Error("I/O error");
  };
  await expect(h.service.updateConfig({ name: "Failed" })).rejects.toThrow("I/O error");
  expect(await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8")).toBe(raw);
  expect((await h.service.getConfig()).config).toEqual(snapshot.config);
  await expect(h.service.open(join(h.root, "missing"))).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect((await h.service.getConfig()).config).toEqual(snapshot.config);
  await writeFile(
    join(h.folder, ".vera/lock"),
    JSON.stringify({ pid: process.pid, app: "0.0.0", since: "2026-10-11", token: "changed" }),
  );
  await expect(h.service.updatePinned("bad")).rejects.toMatchObject({ code: "DENIED" });
  expect(() => notes.delete(note.id, note.revision)).toThrow(expect.objectContaining({ code: "DENIED" }));
  await h.service.close();
  await reader.close();
});
it("completion caps50 relative paths, obeys root ignore negations and permanent exclusions, skips escaping links", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  for (const dir of [".git", "node_modules", "docs/nested/.vera"]) {
    await mkdir(join(h.folder, dir), { recursive: true });
    await writeFile(join(h.folder, dir, "hidden.txt"), "hidden");
  }
  await writeFile(join(h.folder, ".vera/.veraignore"), "*.log\n!keep.log\n!.vera/lock\n");
  for (const name of ["ignored.log", "keep.log", "docs/pinout.csv"])
    await writeFile(join(h.folder, name), "data");
  const outside = join(h.root, "outside");
  await mkdir(outside);
  await writeFile(join(outside, "secret.txt"), "secret");
  await symlink(outside, join(h.folder, "outside-link"), process.platform === "win32" ? "junction" : "dir");
  expect(await h.service.files("PINOUT")).toEqual({ paths: ["docs/pinout.csv"], truncated: false });
  expect((await h.service.files("hidden")).paths).toEqual([]);
  expect((await h.service.files("secret")).paths).toEqual([]);
  expect((await h.service.files(".log")).paths).toEqual(["keep.log"]);
  for (let n = 0; n < 65; n++)
    await writeFile(join(h.folder, "docs", `f${String(n).padStart(2, "0")}.txt`), "text");
  const { paths, truncated } = await h.service.files("f");
  expect(paths).toHaveLength(50);
  // A11: 65 files match; the result says the 50 shown are not all of them.
  expect(truncated).toBe(true);
  expect(paths.every((p) => !p.includes("\\") && !p.startsWith("/"))).toBe(true);
  await h.service.close();
});
it("rejects redirected management files before writes and recognizes UNC network paths", async () => {
  const { isNetworkShare } = await import("./service.js");
  expect(isNetworkShare("\\\\server\\share\\bench")).toBe(true);
  expect(isNetworkShare("//server/share/bench")).toBe(true);
  expect(isNetworkShare("\\\\?\\C:\\bench")).toBe(false);
  const h = await harness();
  const outside = join(h.root, "outside");
  await mkdir(outside);
  await rm(join(h.folder, ".vera"), { recursive: true });
  await symlink(outside, join(h.folder, ".vera"), process.platform === "win32" ? "junction" : "dir");
  await expect(h.service.create(h.folder, "Board")).rejects.toMatchObject({ code: "DENIED" });
  expect(existsSync(join(h.folder, ".vera/workbench.yaml"))).toBe(false);
});
it("retains all unique registered workbenches, derives missing folder and removes entry across restarts", async () => {
  const h = await harness();
  for (let n = 0; n < 11; n++) {
    const folder = join(h.root, `bench${n}`);
    await mkdir(folder);
    await h.service.create(folder, `Board${n}`);
  }
  let entries = await h.service.recent();
  expect(entries).toHaveLength(11);
  expect(entries[0]?.name).toBe("Board10");
  expect(entries.some((e) => e.name === "Board0")).toBe(true);
  await h.service.open(join(h.root, "bench5"));
  await h.service.close();
  entries = await h.service.recent();
  // Opening keeps the entry's place (TASK-c99ca08c).
  expect(entries[5]?.name).toBe("Board5");
  expect(entries).toHaveLength(11);
  await rm(join(h.root, "bench5"), { recursive: true });
  const settings = new SettingsService({
    files: h.host.files,
    paths: h.paths,
    uuid: randomUUID,
    changed: () => {},
  });
  await settings.load();
  const service = new WorkbenchService({ ...h.host, settings });
  expect((await service.recent())[5]).toMatchObject({ name: "Board5", missing: true });
  expect(await service.recent(join(h.root, "bench5"))).toHaveLength(10);
  expect(settings.get().settings.recentWorkbenches.every((e) => e.name !== "Board5")).toBe(true);
});
it("failed recent save releases replacement lock and retains previous", async () => {
  const h = await harness();
  const first = await h.service.create(h.folder, "First");
  const second = join(h.root, "second");
  await mkdir(join(second, ".vera"), { recursive: true });
  const copy = await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8");
  await writeFile(join(second, ".vera/workbench.yaml"), copy.replace("name: First", "name: Second"));
  const atomic = h.host.files.writeAtomic;
  h.host.files.writeAtomic = async () => {
    throw new Error("disk failed");
  };
  await expect(h.service.open(second)).rejects.toThrow("disk failed");
  expect(existsSync(join(second, ".vera/lock"))).toBe(false);
  expect((await h.service.getConfig()).config).toEqual(first.config);
  h.host.files.writeAtomic = atomic;
  await h.service.close();
});
it("refuses external format/identity changes during pinned saves and closing redirected runtime", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  const yaml = join(h.folder, ".vera/workbench.yaml");
  const raw = await readFile(yaml, "utf8");
  await writeFile(yaml, raw.replace("format: 1", "format: 2"));
  await expect(h.service.updatePinned("bad")).rejects.toMatchObject({ code: "INVALID" });
  await writeFile(yaml, raw);
  const before = await readFile(join(h.folder, ".vera/WORKBENCH.md"), "utf8");
  const { rename } = await import("node:fs/promises");
  // Release the Windows storage handles so the redirection fixture can be constructed.
  // Keep service state and the owned token live: close must still reject the redirected path.
  (h.service as unknown as { database: { close(): void } }).database.close();
  await rename(join(h.folder, ".vera"), join(h.root, "owned-runtime"));
  const outside = join(h.root, "external");
  await mkdir(outside);
  await symlink(outside, join(h.folder, ".vera"), process.platform === "win32" ? "junction" : "dir");
  await expect(h.service.close()).rejects.toMatchObject({ code: "DENIED" });
  expect(existsSync(join(outside, "lock.guard"))).toBe(false);
  expect(await readFile(join(h.root, "owned-runtime/WORKBENCH.md"), "utf8")).toBe(before);
});
it("rejects non-JSON/circular YAML extensions before runtime or save", async () => {
  const h = await harness();
  await h.service.create(h.folder, "Board");
  await h.service.close();
  const path = join(h.folder, ".vera/workbench.yaml");
  const raw = await readFile(path, "utf8");
  await rm(join(h.folder, ".vera"), { recursive: true });
  await mkdir(join(h.folder, ".vera"));
  for (const extension of ["vendor: .inf\n", "vendor: &loop [*loop]\n"]) {
    const text = raw + extension;
    await writeFile(path, text);
    await expect(h.service.open(h.folder)).rejects.toMatchObject({ code: "INVALID" });
    expect(await readFile(path, "utf8")).toBe(text);
    expect(existsSync(join(h.folder, ".vera/lock"))).toBe(false);
  }
});
// REQ-FUNC-81ce68df
it("inspects a chosen folder without writing: name, existing workbench, instructions and skills", async () => {
  const h = await harness();
  const plain = join(h.root, "esp32-s3-devkit");
  await mkdir(plain);
  await mkdir(join(h.root, "skills/flash-esp32"), { recursive: true });
  await writeFile(
    join(h.root, "skills/flash-esp32/SKILL.md"),
    "---\nname: flash-esp32\ndescription: Flash ESP32 boards\n---\nBody",
  );
  const empty = await h.service.inspect(plain);
  expect(empty).toEqual({
    folder: resolve(plain),
    name: "esp32-s3-devkit",
    existing: false,
    instructions: null,
    agentInstructions: null,
    skills: [
      expect.objectContaining({ name: "create-plugin", source: "official", enabled: true }),
      { name: "flash-esp32", source: "user", description: "Flash ESP32 boards", enabled: true },
    ],
  });
  expect(await readdir(plain)).toEqual([]);
  await mkdir(join(plain, ".vera/skills/probe"), { recursive: true });
  await writeFile(join(plain, ".vera/WORKBENCH.md"), "kept notes");
  await writeFile(join(plain, ".vera/skills/probe/SKILL.md"), "---\nname: probe\ndescription: Probe\n---\n");
  const seeded = await h.service.inspect(plain);
  expect(seeded.instructions).toBe("kept notes");
  expect(seeded.skills.map((s) => [s.name, s.source])).toEqual([
    ["create-plugin", "official"],
    ["flash-esp32", "user"],
    ["probe", "workbench"],
  ]);
  expect((await readdir(join(plain, ".vera"))).sort()).toEqual(["WORKBENCH.md", "skills"]);
  await h.service.create(h.folder, "Board");
  await h.service.close();
  expect((await h.service.inspect(h.folder)).existing).toBe(true);
  await expect(h.service.inspect(join(h.root, "absent"))).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(h.service.inspect("relative")).rejects.toMatchObject({ code: "INVALID" });
});
// REQ-FUNC-edbecac8
it("drafts instructions from the first agent instructions file in the folder root", async () => {
  const h = await harness();
  const folder = join(h.root, "agent-files");
  await mkdir(join(folder, "docs"), { recursive: true });
  const draft = async () => (await h.service.inspect(folder)).agentInstructions;
  expect(await draft()).toBeNull();
  await writeFile(join(folder, "docs/AGENTS.md"), "nested, not used");
  await mkdir(join(folder, ".github"));
  await writeFile(join(folder, ".github/copilot-instructions.md"), "copilot rules");
  expect(await draft()).toEqual({ file: ".github/copilot-instructions.md", text: "copilot rules" });
  await writeFile(join(folder, "GEMINI.md"), "gemini rules");
  expect(await draft()).toEqual({ file: "GEMINI.md", text: "gemini rules" });
  await writeFile(join(folder, "QWEN.md"), "qwen rules");
  await writeFile(join(folder, "CLAUDE.md"), "claude rules");
  expect(await draft()).toEqual({ file: "CLAUDE.md", text: "claude rules" });
  // Letter case does not matter; the file's own spelling is named.
  // An empty or blank file is passed over for the next one.
  await writeFile(join(folder, "agents.md"), " \n\n");
  expect(await draft()).toEqual({ file: "CLAUDE.md", text: "claude rules" });
  await writeFile(join(folder, "agents.md"), "# Agents\nshared rules ă\n");
  expect(await draft()).toEqual({ file: "agents.md", text: "# Agents\nshared rules ă\n" });
  const names = (await readdir(folder)).sort();
  // A kept WORKBENCH.md wins: no agent draft is offered.
  await mkdir(join(folder, ".vera"));
  await writeFile(join(folder, ".vera/WORKBENCH.md"), "kept notes");
  const kept = await h.service.inspect(folder);
  expect(kept.instructions).toBe("kept notes");
  expect(kept.agentInstructions).toBeNull();
  // Inspection wrote nothing.
  expect((await readdir(folder)).filter((name) => name !== ".vera").sort()).toEqual(
    names.filter((name) => name !== ".vera"),
  );
});
// REQ-FUNC-fb33bffd
it("skips a linked, oversized, non-file or non-UTF-8 agent instructions file", async () => {
  const h = await harness();
  const folder = join(h.root, "unusable-agent-files");
  const outside = join(h.root, "outside-rules");
  await mkdir(folder);
  await mkdir(outside);
  await writeFile(join(outside, "copilot-instructions.md"), "outside rules");
  const draft = async () => (await h.service.inspect(folder)).agentInstructions;
  // Only unusable candidates: the inspection still succeeds, with no draft.
  await mkdir(join(folder, "AGENTS.md"));
  await writeFile(join(folder, "CLAUDE.md"), Buffer.alloc(128 * 1024 + 1, 0x61));
  await writeFile(join(folder, "QWEN.md"), Buffer.from([0x23, 0x20, 0xc3, 0x28]));
  await symlink(outside, join(folder, ".github"), process.platform === "win32" ? "junction" : "dir");
  expect(await draft()).toBeNull();
  // A file of exactly 128 KiB is usable.
  await writeFile(join(folder, "GEMINI.md"), Buffer.alloc(128 * 1024, 0x62));
  expect((await draft())?.file).toBe("GEMINI.md");
});
// REQ-FUNC-fb33bffd REQ-FUNC-edbecac8 — file links and two spellings of one name need a POSIX file system.
it.skipIf(process.platform === "win32")(
  "skips a linked agent instructions file and tries every spelling of a name",
  async () => {
    const h = await harness();
    const folder = join(h.root, "linked-agent-files");
    const outside = join(h.root, "outside-file");
    await mkdir(folder);
    await writeFile(outside, "outside rules");
    await writeFile(join(folder, "QWEN.md"), "qwen rules");
    await symlink(outside, join(folder, "CLAUDE.md"));
    const draft = async () => (await h.service.inspect(folder)).agentInstructions;
    expect(await draft()).toEqual({ file: "QWEN.md", text: "qwen rules" });
    // An unusable conventional spelling does not hide a usable other spelling of the same name.
    await mkdir(join(folder, "AGENTS.md"));
    await writeFile(join(folder, "agents.md"), "agents rules");
    expect(await draft()).toEqual({ file: "agents.md", text: "agents rules" });
  },
);
// REQ-FUNC-3815bacc
it("creates with an initial configuration and instructions, keeping an existing WORKBENCH.md", async () => {
  const h = await harness();
  try {
    const created = await h.service.create(h.folder, "Board", {
      config: {
        description: "STM32G4 motor bench",
        docs: { include: ["datasheets/**", "notes/**"], exclude: ["**/old/**"] },
        tools: { disabled: ["web_search"] },
        skills: { disabled: ["flash-esp32"] },
        agent: { permission_mode: "read-only", model: "openai/gpt-5" },
        embeddings: { model: "Xenova/bge-small-en-v1.5", chunkSize: 800, overlap: 100 },
      },
      instructions: "# Board\n\nDevice under test: STM32G474.\n",
    });
    const disk = parseConfig(await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8"));
    expect(disk).toEqual(created.config);
    expect(disk).toMatchObject({
      name: "Board",
      description: "STM32G4 motor bench",
      docs: { include: ["datasheets/**", "notes/**"], exclude: ["**/old/**"] },
      tools: { disabled: ["web_search"] },
      skills: { disabled: ["flash-esp32"] },
      agent: { permission_mode: "read-only", model: "openai/gpt-5" },
      embeddings: { chunkSize: 800, overlap: 100 },
    });
    expect(await readFile(join(h.folder, ".vera/WORKBENCH.md"), "utf8")).toBe(
      "# Board\n\nDevice under test: STM32G474.\n",
    );
  } finally {
    await h.service.close();
  }
  const other = await harness();
  try {
    await writeFile(join(other.folder, ".vera/WORKBENCH.md"), "existing notes");
    await other.service.create(other.folder, "Other", { instructions: "replacement" });
    expect(await readFile(join(other.folder, ".vera/WORKBENCH.md"), "utf8")).toBe("existing notes");
  } finally {
    await other.service.close();
  }
});
// REQ-FUNC-38107da8
it("rejects an invalid initial configuration with INVALID before writing workbench.yaml", async () => {
  const h = await harness();
  await expect(
    h.service.create(h.folder, "Board", {
      config: { embeddings: { model: "Xenova/bge-small-en-v1.5", chunkSize: 400, overlap: 400 } },
    }),
  ).rejects.toMatchObject({ code: "INVALID" });
  expect(existsSync(join(h.folder, ".vera/workbench.yaml"))).toBe(false);
  expect(existsSync(join(h.folder, ".vera/WORKBENCH.md"))).toBe(false);
  for (const config of [{ name: "Other" }, { unknown: true }, { tools: { disabled: [""] } }])
    await expect(
      h.service.create(h.folder, "Board", { config: config as Record<string, unknown> }),
    ).rejects.toMatchObject({ code: "INVALID" });
  expect(await readdir(join(h.folder, ".vera"))).toEqual([]);
});
// REQ-FUNC-81ce68df
it("inspect refuses redirected or non-ordinary management entries without writing", async () => {
  const h = await harness();
  await mkdir(join(h.folder, ".vera/WORKBENCH.md"));
  await expect(h.service.inspect(h.folder)).rejects.toMatchObject({ code: "DENIED" });
  expect((await readdir(join(h.folder, ".vera"))).sort()).toEqual(["WORKBENCH.md"]);
  const other = join(h.root, "plain");
  await mkdir(other);
  await writeFile(join(other, ".vera"), "not a directory");
  await expect(h.service.inspect(other)).rejects.toMatchObject({ code: "DENIED" });
  expect(await readdir(other)).toEqual([".vera"]);
});
// REQ-FUNC-4ee03ca8 REQ-FUNC-ad5868a2 REQ-FUNC-03b73d56
it("documentation scan, preview and relative folders apply the folder's ignore rules and errors", async () => {
  const h = await harness();
  await mkdir(join(h.folder, "datasheets"), { recursive: true });
  await mkdir(join(h.folder, "drafts"), { recursive: true });
  await writeFile(join(h.folder, "datasheets/a.pdf"), "%PDF");
  await writeFile(join(h.folder, "drafts/b.pdf"), "%PDF");
  await writeFile(join(h.folder, ".vera/.veraignore"), "drafts/\n");
  expect((await h.service.scanDocuments(h.folder, true)).folders.map((f) => f.path)).toEqual(["datasheets"]);
  expect(
    (
      await h.service.previewDocuments(h.folder, {
        include: ["datasheets/**", "drafts/**"],
        exclude: [],
        gitignore: true,
        maxFiles: 10000,
      })
    ).files,
  ).toBe(1);
  expect(await h.service.relativeFolder(h.folder, join(h.folder, "datasheets"))).toBe("datasheets");
  await expect(h.service.relativeFolder(h.folder, join(h.folder, "drafts"))).rejects.toMatchObject({
    code: "DENIED",
  });
  await expect(h.service.relativeFolder(h.folder, "datasheets")).rejects.toMatchObject({ code: "INVALID" });
  await expect(h.service.scanDocuments(join(h.root, "absent"), true)).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  await expect(
    h.service.previewDocuments("relative", { include: [], exclude: [], gitignore: true, maxFiles: 10000 }),
  ).rejects.toMatchObject({
    code: "INVALID",
  });
});
// REQ-FUNC-eade110e REQ-UX-adae0c2f
it("writes docs.gitignore on create and save and applies it to the scan and preview", async () => {
  const h = await harness();
  const layout: Record<string, string> = {
    ".gitignore": ".venv/\nhtmlcov/\nbuild/html/\n",
    ".venv/lib/readme.md": "# venv",
    "htmlcov/index.html": "<p>coverage</p>",
    "build/html/index.html": "<p>generated</p>",
    "build/manual.pdf": "%PDF",
    "manuals/a.pdf": "%PDF",
    "manuals/.gitignore": "draft.md\n",
    "manuals/draft.md": "# below manuals",
    "notes/draft.md": "# elsewhere",
  };
  for (const [path, text] of Object.entries(layout)) {
    await mkdir(join(h.folder, path, ".."), { recursive: true });
    await writeFile(join(h.folder, path), text);
  }
  const folders = async (gitignore: boolean) =>
    (await h.service.scanDocuments(h.folder, gitignore)).folders.map((f) => f.path);
  expect(await folders(true)).toEqual(["build", "manuals", "notes"]);
  expect(await folders(false)).toEqual([".venv", "build", "htmlcov", "manuals", "notes"]);
  const files = async (gitignore: boolean) =>
    (await h.service.previewDocuments(h.folder, { include: ["**"], exclude: [], gitignore, maxFiles: 10000 }))
      .files;
  // build/manual.pdf, manuals/a.pdf and notes/draft.md; the nested file drops only manuals/draft.md.
  expect(await files(true)).toBe(3);
  expect(await files(false)).toBe(7);
  try {
    const created = await h.service.create(h.folder, "Board");
    expect(created.config.docs.gitignore).toBe(true);
    expect(await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8")).toContain("gitignore: true");
    await h.service.updateConfig({ docs: { gitignore: false } });
    const saved = parseConfig(await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8"));
    expect(saved.docs).toEqual({ include: ["docs/**"], exclude: [], gitignore: false, maxFiles: 10000 });
    expect(saved.format).toBe(1);
  } finally {
    await h.service.close();
  }
});

// REQ-FUNC-41f5c03b, REQ-FUNC-0c4bc419
it("enables a plugin for one workbench only and warns about plugins that are not installed", async () => {
  const h = await harness();
  const other = join(h.root, "other");
  await mkdir(other);
  await mkdir(join(h.root, "plugins/installed/esp32-esptool"), { recursive: true });
  try {
    const wb = await h.service.create(h.folder, "Bench A");
    expect(wb.config.plugins).toEqual({ enabled: [] });
    await h.service.togglePlugin(wb.config.id, "esp32-esptool", true);
    await h.service.togglePlugin(wb.config.id, "esp32-esptool", true);
    await h.service.togglePlugin(wb.config.id, "ghost", true);
    expect(h.service.enabledPlugins(wb.config.id)).toEqual(["esp32-esptool", "ghost"]);
    expect(parseConfig(await readFile(join(h.folder, ".vera/workbench.yaml"), "utf8")).plugins).toEqual({
      enabled: ["esp32-esptool", "ghost"],
    });
    const warnings = (await h.service.getConfig()).warnings;
    expect(warnings).toContainEqual({ code: "UNKNOWN_NAME", path: "plugins.enabled.ghost" });
    expect(warnings).not.toContainEqual({ code: "UNKNOWN_NAME", path: "plugins.enabled.esp32-esptool" });
    await h.service.togglePlugin(wb.config.id, "ghost", false);
    expect((await h.service.getConfig()).warnings).not.toContainEqual({
      code: "UNKNOWN_NAME",
      path: "plugins.enabled.ghost",
    });
    await expect(h.service.togglePlugin("wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C", "x", true)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await h.service.close();
    const b = await h.service.create(other, "Bench B");
    expect(b.config.plugins).toEqual({ enabled: [] });
    expect(h.service.enabledPlugins(b.config.id)).toEqual([]);
    await h.service.updateConfig({ plugins: { enabled: ["esp32-esptool"] } });
    expect(h.service.enabledPlugins(b.config.id)).toEqual(["esp32-esptool"]);
    await h.service.close();
    expect((await h.service.open(h.folder)).config.plugins).toEqual({ enabled: ["esp32-esptool"] });
  } finally {
    await h.service.close();
  }
});

// REQ-FUNC-6d88d2ec, REQ-FUNC-fa6222a5
it("loads the enabled, installed plugins and lists their skills", async () => {
  const h = await harness();
  const fixture = join(
    dirname(fileURLToPath(import.meta.url)),
    "../../../../../tests/fixtures/plugins/echo-tools",
  );
  await new PluginStore({ root: join(h.root, "plugins") }).install(fixture);
  try {
    const wb = await h.service.create(h.folder, "Bench A");
    expect(await h.service.loadPlugins(wb.config.id)).toEqual([]);
    expect(
      (await h.service.listSkills(wb.config.id)).filter((s) => s.name !== "create-plugin").map((s) => s.name),
    ).toEqual([]);
    await h.service.togglePlugin(wb.config.id, "ghost", true);
    await h.service.togglePlugin(wb.config.id, "echo-tools", true);
    expect((await h.service.loadPlugins(wb.config.id)).map((p) => p.manifest.id)).toEqual(["echo-tools"]);
    expect((await h.service.listSkills(wb.config.id)).filter((s) => s.name !== "create-plugin")).toEqual([
      expect.objectContaining({ name: "echo-guide", source: "plugin", plugin: "echo-tools", enabled: true }),
    ]);
    // A disabled skill of an enabled plugin is a known name; it becomes unknown once the plugin is off.
    await h.service.toggleSkill(wb.config.id, "echo-guide", false);
    const named = (warnings: { code: string; path?: string | undefined }[]) =>
      warnings.filter((warning) => warning.code === "UNKNOWN_NAME").map((warning) => warning.path);
    expect(named((await h.service.getConfig()).warnings)).toEqual(["plugins.enabled.ghost"]);
    await h.service.togglePlugin(wb.config.id, "echo-tools", false);
    expect(named((await h.service.getConfig()).warnings)).toEqual([
      "skills.disabled.echo-guide",
      "plugins.enabled.ghost",
    ]);
  } finally {
    await h.service.close();
  }
});

it("keeps saved capability restrictions and permission mode across plugin selection and reopening", async () => {
  const h = await harness();
  const disabled = [
    "grep",
    "electrical_network",
    "electrical_model_change",
    "apply_candidate",
    "parts_search",
  ];
  try {
    const wb = await h.service.create(h.folder, "Capabilities");
    await h.service.updateConfig({
      agent: { permission_mode: "read-only" },
      tools: { disabled },
      plugins: { enabled: ["electrical-network"] },
    });
    const offered = async () =>
      (await h.service.loadPlugins(wb.config.id)).some(
        (plugin) => plugin.manifest.id === "electrical-network",
      );
    expect(await offered()).toBe(false);
    const store = new PluginStore({ root: join(h.root, "plugins") });
    const draft = join(h.root, "electrical-network");
    await mkdir(draft);
    await writeFile(
      join(draft, "plugin.yaml"),
      [
        "format: 1",
        "id: electrical-network",
        "version: 0.1.0",
        "name: Electrical network",
        "summary: Network analysis",
        "description: Network analysis",
        "ecosystem: electrical",
        "platforms: [windows-x64, linux-x64]",
      ].join("\n"),
    );
    await store.install(draft);
    expect(await offered()).toBe(true);
    await h.service.updateConfig({ plugins: { enabled: [] } });
    expect(await offered()).toBe(false);
    await h.service.updateConfig({ plugins: { enabled: ["electrical-network"] } });
    await h.service.close();
    const reopened = await h.service.open(h.folder);
    expect(reopened.config.format).toBe(1);
    expect(reopened.config.tools.disabled).toEqual(disabled);
    expect(reopened.config.agent.permission_mode).toBe("read-only");
    expect(await offered()).toBe(true);
    const loaded = await store.load("electrical-network");
    await writeFile(join(loaded.folder, "plugin.yaml"), "invalid manifest");
    expect(await offered()).toBe(false);
    expect((await h.service.getConfig()).config.tools.disabled).toEqual(disabled);
  } finally {
    await h.service.close();
  }
});

it("rejects stale selections and a 65th folder with typed errors without changing grants", async () => {
  const h = await harness();
  try {
    const { config } = await h.service.create(h.folder, "Bounded folders");
    await expect(h.service.updateConfig({}, config.id, [], { add: ["0".repeat(64)] })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const grant = await h.service.chooseAdditionalFolder(h.folder, config.id);
    await expect(
      h.service.updateConfig({ additional_folders: [] }, config.id, [], { add: [grant.id] }),
    ).rejects.toMatchObject({ code: "INVALID" });
    await h.service.updateConfig(
      { additional_folders: Array.from({ length: 64 }, (_, i) => join(h.root, `folder${i}`)) },
      config.id,
    );
    await expect(h.service.updateConfig({}, config.id, [], { add: [grant.id] })).rejects.toMatchObject({
      code: "INVALID",
    });
    expect(h.service.getSnapshot().config.additional_folders).toHaveLength(64);
  } finally {
    await h.service.close();
  }
});

// REQ-DATA-96ef3dd6 REQ-DATA-33a90ef2
it("saves workbench Advanced values across reopen, clears them with null and refuses invalid ones", async () => {
  const h = await harness();
  try {
    const { config } = await h.service.create(h.folder, "Advanced");
    await h.service.updateConfig({ advanced: { toolCallsPerTurn: 200 } }, config.id);
    await h.service.close();
    expect((await h.service.open(h.folder)).config.advanced).toEqual({ toolCallsPerTurn: 200 });
    const yaml = join(h.folder, ".vera/workbench.yaml");
    const before = await readFile(yaml, "utf8");
    await expect(
      h.service.updateConfig({ advanced: { toolCallsPerTurn: 9 } }, config.id),
    ).rejects.toMatchObject({ code: "INVALID" });
    expect(await readFile(yaml, "utf8")).toBe(before);
    await h.service.updateConfig({ advanced: { toolCallsPerTurn: null } }, config.id);
    await h.service.close();
    // A hand-edited invalid value still opens the workbench.
    const cleared = (await readFile(yaml, "utf8")).replace(/^advanced:.*\n?/m, "");
    await writeFile(yaml, `${cleared}\nadvanced:\n  tool_calls_per_turn: 0\n`);
    const reopened = (await h.service.open(h.folder)).config;
    expect(reopened.advanced).toEqual({ toolCallsPerTurn: 0 });
  } finally {
    await h.service.close();
  }
});
