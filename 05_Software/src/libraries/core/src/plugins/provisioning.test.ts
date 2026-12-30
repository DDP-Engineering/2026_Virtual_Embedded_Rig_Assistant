import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import {
  appendFile,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { PluginSettings } from "@vera/shared";
import { strToU8, zipSync } from "fflate";
import { afterEach, expect, it, vi } from "vitest";
import { parse, stringify } from "yaml";
import { FakeHost, type FakeProcess } from "./fake-process-host.test-support.js";
import { Provisioner, pluginPlatform } from "./provisioning.js";
import { collectPluginRuntime, queuePluginRuntimeCleanup, registerPluginRuntime } from "./runtime-cleanup.js";
import { PluginStore } from "./store.js";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
const ok = { code: 0, signal: null };
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

it("supersedes checked authority on a fresh check and same-hash installation identity", async () => {
  const s = await setup({ programs: { esptool: pip("esptool>=5,<6", { range: ">=5,<6" }) } });
  uvActs(s.host, s.uv, "esptool");
  await s.provisioner.install("tools");
  s.host.handle = (p) => {
    p.print("v99.0.0");
    p.finish(ok);
  };
  await s.provisioner.check("tools");
  s.provisioner.invalidate();
  expect(await s.provisioner.resolve(await s.store.load("tools"), "esptool")).toBeUndefined();
  s.host.handle = (p) => {
    p.print("v5.6.0");
    p.finish(ok);
  };
  expect((await s.provisioner.check("tools"))[0]?.state).toBe("ready");
  s.provisioner.invalidate();
  expect((await s.provisioner.resolve(await s.store.load("tools"), "esptool"))?.version).toBe("5.6.0");
  s.host.handle = (p) => {
    p.print("v99.0.0");
    p.finish(ok);
  };
  await s.provisioner.check("tools");
  const original = await s.store.load("tools");
  const reinstalled = new PluginStore({
    root: join(s.root, "plugins"),
    now: () => new Date("2027-01-01T00:00:00Z"),
  });
  await reinstalled.install(s.source);
  expect((await reinstalled.load("tools")).record.sha256).toBe(original.record.sha256);
  expect((await reinstalled.load("tools")).record.installedAt).not.toBe(original.record.installedAt);
  expect((await s.provisioner.statuses("tools"))[0]?.state).toBe("missing");
  await reinstalled.recordPrograms("tools", original.record.sha256, { esptool: "5.6.0" });
  expect((await s.provisioner.resolve(await reinstalled.load("tools"), "esptool"))?.version).toBe("5.6.0");
  const passive = s.create(reinstalled);
  expect((await passive.statuses("tools", undefined, s.provisioner))[0]?.state).toBe("ready");
  await passive.drain();
});

it("allows bounded SDK activation past30s and still times out at120s", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-launcher-timeout-"));
  roots.push(root);
  const eim = join(root, "eim.exe");
  await executable(eim);
  const s = await setup({
    hostPlatform: "win32",
    probeMs: null,
    programs: {
      "idf.py": {
        launcher: ["eim", "run"],
        launcherMode: "string",
        install: { find: { windows: [eim] } },
        version: { args: ["--version"], match: "ESP-IDF v(\\d+\\.\\d+\\.\\d+)" },
      },
    },
  });
  let pending: FakeProcess | undefined;
  s.host.handle = (p) => {
    pending = p;
  };
  vi.useFakeTimers();
  try {
    let finished = false;
    const first = s.provisioner.check("tools").then((result) => {
      finished = true;
      return result;
    });
    await vi.waitFor(() => expect(pending).toBeDefined());
    await vi.advanceTimersByTimeAsync(30_001);
    expect(finished).toBe(false);
    pending?.print("ESP-IDF v5.5.2");
    pending?.finish(ok);
    expect((await first)[0]?.state).toBe("ready");
    pending = undefined;
    const second = s.provisioner.check("tools");
    await vi.waitFor(() => expect(pending).toBeDefined());
    await vi.advanceTimersByTimeAsync(123_000);
    expect((await second)[0]).toMatchObject({ state: "unavailable", problem: "version" });
  } finally {
    vi.useRealTimers();
    await s.provisioner.drain();
  }
});

it.each(["missing", "linked", "oversize", "unsafe"] as const)(
  "refuses a %s local archive without publication, network or probe",
  async (kind) => {
    const bytes = zipSync(
      kind === "unsafe"
        ? { "../escape": strToU8("bad"), "bin/tool": strToU8("tool") }
        : { "bin/tool": strToU8("tool") },
    );
    const s = await setup({
      programs: {
        tool: {
          install: {
            download: {
              "linux-x64": { url: "https://h.test/tool.zip", sha256: sha(bytes), path: "bin/tool" },
            },
          },
          version: { args: ["--version"], match: "(\\d+\\.\\d+)" },
        },
      },
    });
    const identity = (await s.store.load("tools")).record.sha256;
    const archive = join(s.root, "selected.zip");
    if (kind === "linked") {
      const directory = join(s.root, "target");
      await mkdir(directory);
      await symlink(directory, archive, "junction");
    } else if (kind === "oversize") {
      const handle = await open(archive, "w");
      try {
        await handle.truncate(2 * 1024 * 1024 * 1024 + 1);
      } finally {
        await handle.close();
      }
    } else if (kind !== "missing") await writeFile(archive, bytes);
    const result = await s.provisioner.installArchive("tools", "tool", archive, identity);
    expect(result[0]).toMatchObject({ state: "missing", problem: "archive" });
    expect(s.host.programs).toHaveLength(0);
    expect(s.fetches).toEqual([]);
    expect(existsSync(join(s.root, "plugins/runtime/downloads", sha(bytes)))).toBe(false);
    expect(await readdir(join(s.root, "plugins/runtime/downloads/.staging"))).toEqual([]);
    expect((await s.record()).programs).toEqual({});
    expect(existsSync(join(s.root, "plugins/runtime/downloads/escape"))).toBe(false);
  },
);

it("propagates a scoped negative fresh check to the singleton runtime resolver and repairs a managed tool", async () => {
  const s = await setup({ programs: { esptool: pip("esptool>=5,<6", { range: ">=5,<6" }) } });
  uvActs(s.host, s.uv, "esptool");
  await s.provisioner.install("tools");
  const loaded = await s.store.load("tools");
  expect((await s.provisioner.resolve(loaded, "esptool"))?.version).toBe("5.6.0");
  await mkdir(join(s.root, "workbench"));
  const scoped = s.create(s.store.forWorkbench(join(s.root, "workbench")));
  s.host.handle = (p) => {
    p.print("v99.0.0");
    p.finish(ok);
  };
  expect((await scoped.check("tools", undefined, s.provisioner))[0]).toMatchObject({
    state: "unavailable",
    problem: "range",
  });
  await scoped.drain();
  expect(await s.provisioner.resolve(await s.store.load("tools"), "esptool")).toBeUndefined();
  s.provisioner.invalidate();
  expect(await s.provisioner.resolve(await s.store.load("tools"), "esptool")).toBeUndefined();
  const passive = s.create(s.store.forWorkbench(join(s.root, "workbench")));
  const processes = s.host.programs.length;
  expect((await passive.statuses("tools", undefined, s.provisioner))[0]).toMatchObject({
    state: "unavailable",
    problem: "range",
  });
  expect(s.host.programs).toHaveLength(processes);
  await passive.drain();
  let repaired = false;
  s.host.handle = (p) => {
    if (p.executable === s.uv && p.args[0] === "tool") repaired = true;
    else p.print(repaired ? "v5.6.0" : "v99.0.0");
    p.finish(ok);
  };
  const repair = s.create(s.store.forWorkbench(join(s.root, "workbench")));
  expect((await repair.install("tools", undefined, s.provisioner))[0]).toMatchObject({
    state: "ready",
    version: "5.6.0",
  });
  await repair.drain();
  s.provisioner.invalidate();
  expect((await s.provisioner.resolve(await s.store.load("tools"), "esptool"))?.version).toBe("5.6.0");
  expect(repaired).toBe(true);
  const afterRepair = s.create(s.store.forWorkbench(join(s.root, "workbench")));
  expect((await afterRepair.statuses("tools", undefined, s.provisioner))[0]?.state).toBe("ready");
  await afterRepair.drain();
  const oldCheck = s.create(s.store.forWorkbench(join(s.root, "workbench")));
  let held: FakeProcess | undefined;
  let holdNext = true,
    secondRepair = false;
  s.host.handle = (p) => {
    if (holdNext) {
      holdNext = false;
      held = p;
      return;
    }
    if (p.executable === s.uv && p.args[0] === "tool") secondRepair = true;
    else p.print(secondRepair ? "v5.6.0" : "v99.0.0");
    p.finish(ok);
  };
  const pending = oldCheck.check("tools", undefined, s.provisioner);
  await vi.waitFor(() => expect(held).toBeDefined());
  expect((await s.provisioner.install("tools"))[0]?.state).toBe("ready");
  expect(secondRepair).toBe(true);
  expect((await s.provisioner.resolve(await s.store.load("tools"), "esptool"))?.version).toBe("5.6.0");
  held?.print("v99.0.0");
  held?.finish(ok);
  await expect(pending).rejects.toMatchObject({ code: "CONFLICT" });
  expect((await s.provisioner.resolve(await s.store.load("tools"), "esptool"))?.version).toBe("5.6.0");
  await oldCheck.drain();
});

it("does not repair an alias reached through a redirected nested Python directory", async () => {
  const s = await setup({ hostPlatform: "win32", programs: { esptool: pip("esptool") } });
  const outside = join(s.root, "outside"),
    target = join(outside, "cpython-3.13.16-windows-x86_64-none");
  await mkdir(target, { recursive: true });
  await writeFile(join(target, "python.exe"), "outside");
  const alias = join(outside, "cpython-3.13-windows-x86_64-none");
  await symlink(target, alias, "junction");
  await mkdir(join(s.root, "plugins/runtime"), { recursive: true });
  await symlink(outside, join(s.root, "plugins/runtime/python"), "junction");
  let attempts = 0;
  s.host.handle = (p) => {
    attempts++;
    p.print("Missing expected target directory for Python minor version link");
    p.finish({ code: 1, signal: null });
  };
  expect((await s.provisioner.install("tools"))[0]?.state).toBe("missing");
  expect(attempts).toBe(1);
  expect((await lstat(alias)).isSymbolicLink()).toBe(true);
  expect(await readFile(join(target, "python.exe"), "utf8")).toBe("outside");
});

it("freshly probes every recorded program even when passive reads interleave", async () => {
  const s = await setup({ programs: { a: pip("a-tool"), b: pip("b-tool") } });
  s.host.handle = (p) => {
    if (p.args[0] === "tool") {
      const bin = p.options.env.UV_TOOL_BIN_DIR as string;
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, p.args[2] === "a-tool" ? "a" : "b"), "");
    } else p.print("v1.0.0");
    p.finish(ok);
  };
  await s.provisioner.install("tools");
  let release = () => {},
    entered = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  s.host.handle = (p) => {
    if (p.executable.endsWith("a")) {
      entered();
      void held.then(() => {
        p.print("v2.0.0");
        p.finish(ok);
      });
    } else {
      p.print("v2.0.0");
      p.finish(ok);
    }
  };
  const checking = s.provisioner.check("tools");
  await started;
  const passive = s.provisioner.statuses("tools");
  release();
  expect((await checking).map((status) => status.version)).toEqual(["2.0.0", "2.0.0"]);
  expect((await passive).map((status) => status.version)).toEqual(["2.0.0", "2.0.0"]);
});

it("retries a failed managed Python install after unlinking only its validated minor alias", async () => {
  const s = await setup({ hostPlatform: "win32", programs: { esptool: pip("esptool") } });
  const python = join(s.root, "plugins/runtime/python");
  const target = join(python, "cpython-3.13.16-windows-x86_64-none");
  const alias = join(python, "cpython-3.13-windows-x86_64-none");
  await mkdir(target, { recursive: true });
  await writeFile(join(target, "python.exe"), "python");
  await symlink(target, alias, "junction");
  let attempts = 0;
  s.host.handle = (p) => {
    if (p.executable === s.uv && p.args[0] === "tool" && ++attempts === 1) {
      p.print(
        "error: Missing expected target directory for Python minor version link at python/cpython-3.13.16-windows-x86_64-none",
      );
      p.finish({ code: 1, signal: null });
      return;
    }
    if (p.args[0] === "tool") {
      mkdirSync(join(s.root, "plugins/runtime/tools/tools/bin"), { recursive: true });
      writeFileSync(join(s.root, "plugins/runtime/tools/tools/bin/esptool.exe"), "");
    } else p.print("esptool v5.6.0");
    p.finish(ok);
  };
  expect((await s.provisioner.install("tools"))[0]?.state).toBe("ready");
  expect(attempts).toBe(2);
  await expect(lstat(alias)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(join(target, "python.exe"), "utf8")).toBe("python");
});

it("explicitly rechecks cached external programs without installing and shares concurrent checks", async () => {
  const base = await mkdtemp(join(tmpdir(), "vera-recheck-"));
  roots.push(base);
  const tool = join(base, "tool");
  await executable(tool);
  const s = await setup({
    programs: {
      tool: {
        install: { find: { linux: [tool] } },
        version: { args: ["--version"], match: "(\\d+\\.\\d+)" },
      },
    },
  });
  let version = "1.0";
  s.host.handle = (p) => {
    p.print(version);
    p.finish(ok);
  };
  expect((await s.provisioner.statuses("tools"))[0]?.version).toBe("1.0");
  version = "2.0";
  const checked = await Promise.all([s.provisioner.check("tools"), s.provisioner.check("tools")]);
  expect(checked.map((statuses) => statuses[0]?.version)).toEqual(["2.0", "2.0"]);
  expect(s.host.programs).toHaveLength(2);
  expect(s.fetches).toEqual([]);
});

it("installs exact local dependency bytes without network and rejects wrong selected bytes before cache reuse", async () => {
  const bytes = zipSync({ "bin/tool": strToU8("tool") });
  const s = await setup({
    programs: {
      tool: {
        install: {
          download: { "linux-x64": { url: "https://h.test/tool.zip", sha256: sha(bytes), path: "bin/tool" } },
        },
        version: { args: ["--version"], match: "(\\d+\\.\\d+)" },
      },
    },
  });
  s.host.handle = (p) => {
    p.print("1.2");
    p.finish(ok);
  };
  const archive = join(s.root, "selected.zip");
  await writeFile(archive, bytes);
  const identity = (await s.store.load("tools")).record.sha256;
  const scoped = s.create(s.store);
  expect(
    (await scoped.installArchive("tools", "tool", archive, identity, undefined, s.provisioner))[0],
  ).toMatchObject({
    state: "ready",
    version: "1.2",
  });
  await scoped.drain();
  expect(s.fetches).toEqual([]);
  expect((await s.record()).programs).toEqual({ tool: "1.2" });
  await writeFile(archive, "wrong");
  expect((await s.provisioner.installArchive("tools", "tool", archive, identity))[0]).toMatchObject({
    problem: "sha256",
  });
  expect(await readdir(join(s.root, "plugins/runtime/downloads/.staging"))).toEqual([]);
  expect((await s.record()).programs).toEqual({ tool: "1.2" });
  s.provisioner.invalidate();
  expect((await s.provisioner.resolve(await s.store.load("tools"), "tool"))?.version).toBe("1.2");
  await expect(s.provisioner.installArchive("tools", "tool", archive, "f".repeat(64))).rejects.toMatchObject({
    code: "CONFLICT",
  });
});

it("refuses package changes after local bytes are staged and before any tree publication or probe", async () => {
  const bytes = zipSync({ "bin/tool": strToU8("tool") });
  const s = await setup({
    programs: {
      tool: {
        install: {
          download: { "linux-x64": { url: "https://h.test/tool.zip", sha256: sha(bytes), path: "bin/tool" } },
        },
        version: { args: ["--version"], match: "(\\d+\\.\\d+)" },
      },
    },
  });
  const identity = (await s.store.load("tools")).record.sha256;
  const archive = join(s.root, "selected.zip");
  await writeFile(archive, bytes);
  const original = s.store.load.bind(s.store);
  let loads = 0;
  const replaced = vi.spyOn(s.store, "load").mockImplementation(async (id) => {
    if (++loads === 2)
      await appendFile(join(s.installed, "scripts/serial.py"), "# changed while selected bytes copied\n");
    return original(id);
  });
  try {
    await expect(s.provisioner.installArchive("tools", "tool", archive, identity)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(s.host.programs).toHaveLength(0);
    expect(existsSync(join(s.root, "plugins/runtime/downloads", sha(bytes)))).toBe(false);
    expect(await readdir(join(s.root, "plugins/runtime/downloads/.staging"))).toEqual([]);
    expect((await s.record()).programs).toEqual({});
  } finally {
    replaced.mockRestore();
  }
});

it("prefers a found tool and installs one shared fallback archive only after find misses", async () => {
  const base = await mkdtemp(join(tmpdir(), "vera-find-fallback-"));
  roots.push(base);
  const windows = process.platform === "win32";
  const name = (n: string) => (windows ? `${n}.exe` : n);
  await executable(join(base, "bin", name("size")));
  const bytes = zipSync({
    [`tools/bin/${name("size")}`]: strToU8("size"),
    [`tools/bin/${name("nm")}`]: strToU8("nm"),
  });
  const entry = (tool: string) => ({
    install: {
      find: { windows: ["%PATH%"], linux: ["$PATH"] },
      download: {
        [windows ? "windows-x64" : "linux-x64"]: {
          url: "https://h.test/tools.zip",
          sha256: sha(bytes),
          path: `tools/bin/${name(tool)}`,
        },
      },
    },
    version: { args: ["--version"], match: "GNU binutils (\\d+\\.\\d+)", range: ">=2.40" },
  });
  const s = await setup({
    programs: { size: entry("size"), nm: entry("nm") },
    hostPlatform: windows ? "win32" : "linux",
    env: { PATH: join(base, "bin") },
  });
  s.host.handle = (p) => {
    p.print("GNU binutils 2.46\n");
    p.finish(ok);
  };
  s.served.set("https://h.test/tools.zip", () => new Response(bytes));
  expect(await s.provisioner.statuses("tools")).toEqual([
    { name: "nm", kind: "download", state: "missing" },
    {
      name: "size",
      kind: "download",
      state: "ready",
      version: "2.46",
      range: ">=2.40",
      external: true,
      path: join(base, "bin", name("size")),
    },
  ]);
  expect(s.fetches).toEqual([]);
  const plugin = await s.store.load("tools");
  expect((await s.provisioner.resolve(plugin, "size"))?.executable).toBe(join(base, "bin", name("size")));
  expect((await s.provisioner.install("tools")).every((p) => p.state === "ready")).toBe(true);
  expect(s.fetches).toEqual(["https://h.test/tools.zip"]);
  expect(s.host.programs.every((p) => p.args.join(" ") === "--version")).toBe(true);
  await rm(join(base, "bin"), { recursive: true });
  s.provisioner.invalidate();
  expect((await s.provisioner.statuses("tools"))[1]?.state).toBe("missing");
  await s.provisioner.install("tools");
  expect(s.fetches).toHaveLength(1);
  expect((await s.record()).programs).toEqual({ nm: "2.46", size: "2.46" });
  expect((await s.provisioner.resolve(await s.store.load("tools"), "size"))?.executable).toContain(
    sha(bytes),
  );
});

it("offers the pinned download beside a found tool out of range and uses it once the user installs it (REQ-FUNC-20b10001)", async () => {
  const base = await mkdtemp(join(tmpdir(), "vera-find-range-"));
  roots.push(base);
  await executable(join(base, "tool"));
  const bytes = strToU8("tool");
  const s = await setup({
    programs: {
      tool: {
        install: {
          find: { linux: [join(base, "tool")] },
          download: { "linux-x64": { url: "https://h.test/tool", sha256: sha(bytes) } },
        },
        version: { args: ["--version"], match: "(\\d+\\.\\d+)", range: ">=2.40" },
      },
    },
  });
  s.served.set("https://h.test/tool", () => new Response(bytes));
  s.host.handle = (p) => {
    p.print(p.executable === join(base, "tool") ? "2.39\n" : "2.46\n");
    p.finish(ok);
  };
  expect((await s.provisioner.statuses("tools"))[0]).toMatchObject({
    state: "unavailable",
    problem: "range",
    version: "2.39",
    downloadAvailable: true,
  });
  expect(s.fetches).toEqual([]);
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "ready", version: "2.46" });
  s.provisioner.invalidate();
  expect((await s.provisioner.resolve(await s.store.load("tools"), "tool"))?.executable).toContain(
    sha(bytes),
  );
  expect(s.fetches).toHaveLength(1);
});

it("does not replace a discovered tool whose probe is unreadable", async () => {
  const base = await mkdtemp(join(tmpdir(), "vera-find-bad-"));
  roots.push(base);
  await executable(join(base, "tool"));
  const bytes = strToU8("tool");
  const s = await setup({
    programs: {
      tool: {
        install: {
          find: { linux: [join(base, "tool")] },
          download: { "linux-x64": { url: "https://h.test/tool", sha256: sha(bytes) } },
        },
        version: { args: ["--version"], match: "(\\d+\\.\\d+)", range: ">=2.40" },
      },
    },
  });
  s.host.handle = (p) => p.finish(ok);
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({
    state: "unavailable",
    problem: "version",
  });
  expect(s.fetches).toEqual([]);
});

it("verifies the fallback hash and permits a fallback without a find list for this host", async () => {
  const bytes = strToU8("tool");
  const s = await setup({
    programs: {
      tool: {
        install: {
          find: { windows: ["%PATH%"] },
          download: { "linux-x64": { url: "https://h.test/tool", sha256: sha(bytes) } },
        },
        version: { args: ["--version"], match: "(\\d+\\.\\d+)" },
      },
    },
  });
  s.served.set("https://h.test/tool", () => new Response("corrupt"));
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "missing", problem: "sha256" });
  expect((await s.record()).programs).toEqual({});
  expect(await readdir(join(s.root, "plugins/runtime/downloads/.staging"))).toEqual([]);
  s.served.set("https://h.test/tool", () => new Response(bytes));
  s.host.handle = (p) => {
    p.print("2.46\n");
    p.finish(ok);
  };
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "ready", version: "2.46" });
  expect(s.fetches).toHaveLength(2);
});

class ScriptedHost extends FakeHost {
  running = 0;
  maxRunning = 0;
  handle: (process: FakeProcess) => void = (process) => process.finish(ok);
  override spawn(...args: Parameters<FakeHost["spawn"]>) {
    const process = super.spawn(...args);
    if (!process.exited) {
      this.running++;
      this.maxRunning = Math.max(this.maxRunning, this.running);
      void process.exit.then(() => this.running--);
      setTimeout(() => this.handle(process), 2);
    }
    return process;
  }
}

interface Setup {
  programs: Record<string, unknown>;
  platforms?: string[];
  hostPlatform?: "linux" | "win32";
  platform?: "linux-x64" | "windows-x64";
  env?: Record<string, string>;
  settings?: PluginSettings;
  uv?: boolean;
  probeMs?: number | null;
  installMs?: number;
}
async function setup(options: Setup) {
  const root = await mkdtemp(join(tmpdir(), "vera-provision-"));
  roots.push(root);
  const source = join(root, "src", "tools");
  await mkdir(join(source, "scripts"), { recursive: true });
  await writeFile(
    join(source, "plugin.yaml"),
    stringify({
      format: 1,
      id: "tools",
      version: "1.0.0",
      name: "Tools",
      summary: "Fixture summary.",
      description: "Test tools.",
      ecosystem: "general",
      platforms: options.platforms ?? ["windows-x64", "linux-x64"],
      programs: options.programs,
    }),
  );
  await writeFile(join(source, "scripts", "serial.py"), "# /// script\n# dependencies = []\n# ///\n");
  const store = new PluginStore({ root: join(root, "plugins") });
  await store.install(source);
  const windows = options.hostPlatform === "win32";
  const host = new ScriptedHost(
    windows ? "win32" : "linux",
    options.env ??
      (windows
        ? { Path: "C:\\Windows", USERPROFILE: "C:\\Users\\u" }
        : { PATH: "/usr/bin", HOME: "/home/u" }),
  );
  const served = new Map<string, (headers: Headers) => Response | Promise<Response>>();
  const fetches: string[] = [];
  const uv = join(root, "bundled", windows ? "uv.exe" : "uv");
  const provisionerOptions: ConstructorParameters<typeof Provisioner>[0] = {
    store,
    root: join(root, "plugins", "runtime"),
    ...(options.uv === false ? {} : { uv: { executable: uv } }),
    host,
    clock: { sleep: async () => {} },
    platform: options.platform ?? (windows ? "windows-x64" : "linux-x64"),
    fetch: async (url, init) => {
      fetches.push(url);
      const respond = served.get(url);
      return respond ? respond(new Headers(init.headers)) : new Response("missing", { status: 404 });
    },
    settings: () => options.settings,
    timeouts: {
      ...(options.probeMs === null ? {} : { probeMs: options.probeMs ?? 5000 }),
      installMs: options.installMs ?? 60_000,
    },
  };
  const provisioner = new Provisioner(provisionerOptions);
  const create = (view: PluginStore) => new Provisioner({ ...provisionerOptions, store: view });
  const installed = join(root, "plugins", "installed", "tools");
  const record = async () => JSON.parse(await readFile(join(installed, "install.json"), "utf8"));
  return { root, store, host, provisioner, create, served, fetches, uv, installed, record, source };
}
const pip = (requirement: string, version: Record<string, unknown> = {}) => ({
  install: { pip: requirement },
  version: { args: ["version"], match: "v(\\d+\\.\\d+\\.\\d+)", ...version },
});
function uvActs(host: ScriptedHost, uv: string, entry: string, text = "esptool v5.6.0\n5.6.0\n") {
  host.handle = (process) => {
    if (process.executable === uv && process.args[0] === "tool") {
      const bin = process.options.env.UV_TOOL_BIN_DIR as string;
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, entry), "");
      process.print("Installed 4 executables\n");
    } else if (process.executable !== uv || process.args[0] === "run") process.print(text);
    process.finish(ok);
  };
}

it("installs a pip program with uv inside the runtime and records its version", async () => {
  const env = {
    PATH: "/usr/bin",
    HOME: "/home/u",
    UV_TOOL_DIR: "/home/u/.local/share/uv/tools",
    UV_INDEX_URL: "https://elsewhere.example/simple",
    UV_TLS_CA_STORE: "bundled",
    SSL_CERT_FILE: "/etc/company.pem",
  };
  const s = await setup({ programs: { esptool: pip("esptool>=5,<6") }, env });
  uvActs(s.host, s.uv, "esptool");
  const statuses = await s.provisioner.install("tools");
  expect(statuses).toEqual([{ name: "esptool", kind: "pip", state: "ready", version: "5.6.0" }]);
  const [install, probe] = s.host.programs;
  expect(install?.executable).toBe(s.uv);
  expect(install?.args).toEqual(["tool", "install", "esptool>=5,<6"]);
  const runtime = join(s.root, "plugins", "runtime");
  expect(install?.options.cwd).toBe(runtime);
  expect(install?.options.env).toMatchObject({
    UV_CACHE_DIR: join(runtime, "cache"),
    UV_PYTHON_INSTALL_DIR: join(runtime, "python"),
    UV_PYTHON_BIN_DIR: join(runtime, "python", "bin"),
    UV_TOOL_DIR: join(runtime, "tools", "tools"),
    UV_TOOL_BIN_DIR: join(runtime, "tools", "tools", "bin"),
    UV_MANAGED_PYTHON: "1",
    UV_PYTHON: "3.13",
    UV_PYTHON_INSTALL_BIN: "0",
    UV_PYTHON_INSTALL_REGISTRY: "0",
    UV_NO_CONFIG: "1",
    UV_NO_PROGRESS: "1",
    UV_TLS_CA_STORE: "system,bundled",
    HOME: "/home/u",
    PATH: "/usr/bin",
    SSL_CERT_FILE: "/etc/company.pem",
  });
  expect(install?.options.env).not.toHaveProperty("UV_INDEX_URL");
  expect(install?.options.env).not.toHaveProperty("UV_DEFAULT_INDEX");
  expect(install?.options.env).not.toHaveProperty("HTTPS_PROXY");
  const entry = join(runtime, "tools", "tools", "bin", "esptool");
  expect(probe?.executable).toBe(entry);
  expect(probe?.args).toEqual(["version"]);
  expect((await s.record()).programs).toEqual({ esptool: "5.6.0" });
  const plugin = await s.store.load("tools");
  expect(await s.provisioner.resolve(plugin, "esptool")).toEqual({ executable: entry, version: "5.6.0" });
  expect(await s.provisioner.statuses("tools")).toEqual(statuses);
});

it("takes the .exe entry point of a pip program on Windows", async () => {
  const s = await setup({ programs: { esptool: pip("esptool>=5,<6") }, hostPlatform: "win32" });
  uvActs(s.host, s.uv, "esptool.exe");
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "ready", version: "5.6.0" });
  expect(s.host.programs[1]?.executable).toBe(
    join(s.root, "plugins", "runtime", "tools", "tools", "bin", "esptool.exe"),
  );
});

it("passes the package index and proxy settings to uv", async () => {
  const s = await setup({
    programs: { esptool: pip("esptool") },
    settings: { index: "https://mirror.example/simple", proxy: "http://proxy.example:3128" },
  });
  uvActs(s.host, s.uv, "esptool");
  await s.provisioner.install("tools");
  expect(s.host.programs[0]?.options.env).toMatchObject({
    UV_DEFAULT_INDEX: "https://mirror.example/simple",
    HTTPS_PROXY: "http://proxy.example:3128",
    HTTP_PROXY: "http://proxy.example:3128",
  });
});

it("reports a failed uv install with its output and records nothing", async () => {
  const s = await setup({ programs: { esptool: pip("esptool") } });
  s.host.handle = (process) => {
    process.print(
      "Resolved 7 packages\nerror: Failed to fetch: https://pypi.org/simple/esptool/\n",
      "stderr",
    );
    process.finish({ code: 2, signal: null });
  };
  const [failed] = await s.provisioner.install("tools");
  expect(failed).toMatchObject({ name: "esptool", kind: "pip", state: "missing", problem: "install" });
  expect(failed?.detail).toContain("error: Failed to fetch");
  expect((await s.record()).programs).toEqual({});
  s.host.handle = (process) => process.finish(ok);
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ problem: "install" });
  s.host.failNext = "ENOENT";
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ problem: "install", detail: "ENOENT" });
  expect((await s.record()).programs).toEqual({});
});

it("installs a PEP 723 script with uv sync and runs it offline through uv", async () => {
  const s = await setup({
    programs: {
      serial: {
        install: { script: "scripts/serial.py" },
        version: { args: ["version"], match: "serial (\\S+)" },
      },
    },
    env: {
      PATH: "/usr/bin",
      HOME: "/home/u",
      UV_TOOL_DIR: "/home/u/.local/share/uv/tools",
      UV_INDEX_URL: "x",
    },
  });
  uvActs(s.host, s.uv, "unused", "serial 1.4\n");
  expect(await s.provisioner.install("tools")).toEqual([
    { name: "serial", kind: "script", state: "ready", version: "1.4" },
  ]);
  const script = join(s.installed, "scripts", "serial.py");
  const [sync, probe] = s.host.programs;
  expect(sync?.args).toEqual(["sync", "--script", script]);
  expect(probe?.args).toEqual(["run", "--quiet", "--offline", "--script", script, "version"]);
  const runtime = join(s.root, "plugins", "runtime");
  const uvVariables = {
    UV_CACHE_DIR: join(runtime, "cache"),
    UV_PYTHON_INSTALL_DIR: join(runtime, "python"),
    UV_PYTHON_BIN_DIR: join(runtime, "python", "bin"),
    UV_TOOL_DIR: join(runtime, "tools", "tools"),
    UV_TOOL_BIN_DIR: join(runtime, "tools", "tools", "bin"),
    UV_MANAGED_PYTHON: "1",
    UV_PYTHON: "3.13",
    UV_PYTHON_INSTALL_BIN: "0",
    UV_PYTHON_INSTALL_REGISTRY: "0",
    UV_NO_CONFIG: "1",
    UV_NO_PROGRESS: "1",
    UV_TLS_CA_STORE: "system,bundled",
  };
  const uvOnly = (env: Record<string, string> | undefined) =>
    Object.fromEntries(Object.entries(env ?? {}).filter(([name]) => name.startsWith("UV_")));
  expect(uvOnly(sync?.options.env)).toEqual(uvVariables);
  expect(uvOnly(probe?.options.env)).toEqual(uvVariables);
  expect((await s.record()).programs).toEqual({ serial: "1.4" });
  const resolved = await s.provisioner.resolve(await s.store.load("tools"), "serial");
  expect(resolved).toMatchObject({
    executable: s.uv,
    prefix: ["run", "--quiet", "--offline", "--script", script],
    version: "1.4",
  });
  expect(resolved?.env).toEqual(uvVariables);
});

function download(url: string, bytes: Uint8Array, extra: Record<string, unknown> = {}) {
  return {
    install: { download: { "linux-x64": { url, sha256: sha(bytes), ...extra } } },
    version: { args: ["--version"], match: "tool (\\S+)" },
  };
}

it("collects an uninstalled plugin's environment after CLI use and keeps archives claimed by scoped packages", async () => {
  const shared = zipSync({ "bin/tool": strToU8("shared") });
  const unused = zipSync({ "bin/unused": strToU8("unused") });
  const programs = {
    tool: download("https://h.test/tool.zip", shared, { path: "bin/tool" }),
    unused: download("https://h.test/unused.zip", unused, { path: "bin/unused" }),
  };
  const s = await setup({ programs });
  const runtime = join(s.store.root, "runtime");
  const environment = join(runtime, "tools", "tools");
  const cached = (archive: Uint8Array) => join(runtime, "downloads", sha(archive));
  await Promise.all(
    [environment, cached(shared), cached(unused)].map((path) => mkdir(path, { recursive: true })),
  );
  const snapshot = new PluginStore({
    root: join(s.store.root, "workbenches", "a".repeat(64), "snapshots", "b".repeat(64)),
  });
  const manifestPath = join(s.source, "plugin.yaml");
  const manifest = (await s.store.load("tools")).manifest;
  await writeFile(manifestPath, stringify({ ...manifest, programs: { tool: programs.tool } }));
  await snapshot.install(s.source);
  await queuePluginRuntimeCleanup(s.store, "tools");
  await s.store.uninstall("tools");
  const release = await registerPluginRuntime(s.root);
  try {
    await collectPluginRuntime(s.store);
    expect(existsSync(environment)).toBe(true);
    expect(existsSync(cached(unused))).toBe(true);
  } finally {
    await release();
  }
  await collectPluginRuntime(s.store);
  expect(existsSync(environment)).toBe(false);
  expect(existsSync(cached(unused))).toBe(false);
  expect(existsSync(cached(shared))).toBe(true);
});

it("removes the archive of the previous version after an update, and keeps the ones still declared", async () => {
  const [kept, before, after] = ["kept", "before", "after"].map((name) =>
    zipSync({ [`bin/${name}`]: strToU8(name) }),
  ) as [Uint8Array, Uint8Array, Uint8Array];
  const kit = download("https://h.test/kit.zip", kept, { path: "bin/kept" });
  const tool = (archive: Uint8Array, name: string) =>
    download(`https://h.test/${name}.zip`, archive, { path: `bin/${name}` });
  const s = await setup({ programs: { kit, tool: tool(before, "before") } });
  const cached = (archive: Uint8Array) => join(s.store.root, "runtime", "downloads", sha(archive));
  const environment = join(s.store.root, "runtime", "tools", "tools");
  await Promise.all(
    [cached(kept), cached(before), cached(after), environment].map((path) =>
      mkdir(path, { recursive: true }),
    ),
  );
  const manifest = (await s.store.load("tools")).manifest;
  await s.store.install(s.source);
  await collectPluginRuntime(s.store);
  expect(existsSync(cached(before))).toBe(true);
  await writeFile(
    join(s.source, "plugin.yaml"),
    stringify({ ...manifest, version: "1.1.0", programs: { kit, tool: tool(after, "after") } }),
  );
  await s.store.install(s.source);
  expect(existsSync(cached(before))).toBe(true);
  await collectPluginRuntime(s.store);
  expect(existsSync(cached(before))).toBe(false);
  for (const path of [cached(kept), cached(after), environment]) expect(existsSync(path)).toBe(true);
});

it("installs a zip download into downloads/<sha256> and reuses it", async () => {
  const zip = zipSync({ "tool-1.0/bin/tool": strToU8("#!/bin/sh\n"), "tool-1.0/README": strToU8("r") });
  const url = "https://h.test/tool-1.0.zip";
  const s = await setup({ programs: { tool: download(url, zip, { path: "tool-1.0/bin/tool" }) } });
  s.served.set(url, () => new Response(zip));
  s.host.handle = (process) => {
    process.print("tool 1.0\n");
    process.finish(ok);
  };
  expect(await s.provisioner.install("tools")).toEqual([
    { name: "tool", kind: "download", state: "ready", version: "1.0" },
  ]);
  const folder = join(s.root, "plugins", "runtime", "downloads", sha(zip));
  expect(await readFile(join(folder, "tool-1.0", "bin", "tool"), "utf8")).toBe("#!/bin/sh\n");
  expect(s.host.programs[0]?.executable).toBe(join(folder, "tool-1.0", "bin", "tool"));
  expect(await readdir(join(s.root, "plugins", "runtime", "downloads", ".staging"))).toEqual([]);
  await s.store.install(s.source);
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "ready" });
  expect(s.fetches).toEqual([url]);
});

it("stores a single-file download as is, executable, with its prefix", async () => {
  const image = strToU8("\x7fELF appimage");
  const url = "https://h.test/r/PulseView-x86_64.AppImage";
  const s = await setup({ programs: { "sigrok-cli": download(url, image, { prefix: ["--cli"] }) } });
  s.served.set(url, () => new Response(image));
  s.host.handle = (process) => {
    process.print("tool 0.6.0\n");
    process.finish(ok);
  };
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "ready", version: "0.6.0" });
  const file = join(s.root, "plugins", "runtime", "downloads", sha(image), "PulseView-x86_64.AppImage");
  expect(s.host.programs[0]?.args).toEqual(["--cli", "--version"]);
  expect(await s.provisioner.resolve(await s.store.load("tools"), "sigrok-cli")).toEqual({
    executable: file,
    prefix: ["--cli"],
    version: "0.6.0",
  });
  if (process.platform !== "win32") expect((await stat(file)).mode & 0o777).toBe(0o755);
});

it("stores a file program without running it and reads its version from the file name", async () => {
  const jar = strToU8("PK jar");
  const url = "https://h.test/r/router-2.5.0.jar";
  const s = await setup({
    programs: {
      router: {
        install: { download: { "linux-x64": { url, sha256: sha(jar) } } },
        version: { args: [], match: "^router-(\\d+\\.\\d+\\.\\d+)\\.jar$" },
        file: true,
      },
    },
  });
  s.served.set(url, () => new Response(jar));
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "ready", version: "2.5.0" });
  expect(s.host.programs).toEqual([]);
  expect((await s.provisioner.resolve(await s.store.load("tools"), "router"))?.executable).toBe(
    join(s.root, "plugins", "runtime", "downloads", sha(jar), "router-2.5.0.jar"),
  );
});

it("refuses a download with another hash and keeps nothing", async () => {
  const url = "https://h.test/tool.AppImage";
  const s = await setup({ programs: { tool: download(url, strToU8("expected")) } });
  s.served.set(url, () => new Response(strToU8("tampered")));
  expect(await s.provisioner.install("tools")).toEqual([
    { name: "tool", kind: "download", state: "missing", problem: "sha256" },
  ]);
  const downloads = join(s.root, "plugins", "runtime", "downloads");
  expect(await readdir(downloads)).toEqual([".staging"]);
  expect(await readdir(join(downloads, ".staging"))).toEqual([]);
  expect((await s.record()).programs).toEqual({});
  expect(s.host.programs).toEqual([]);
});

it("treats a transfer longer than the declared size as a hash mismatch and keeps nothing", async () => {
  const url = "https://h.test/tool.AppImage";
  const bytes = strToU8("expected");
  const s = await setup({ programs: { tool: download(url, bytes, { bytes: 3 }) } });
  s.served.set(url, () => new Response(bytes));
  expect(await s.provisioner.install("tools")).toEqual([
    { name: "tool", kind: "download", state: "missing", problem: "sha256" },
  ]);
  const downloads = join(s.root, "plugins", "runtime", "downloads");
  expect(await readdir(downloads)).toEqual([".staging"]);
  expect(await readdir(join(downloads, ".staging"))).toEqual([]);
});

async function indexed(kit: string) {
  await mkdir(kit, { recursive: true });
  await writeFile(join(kit, "kit.json"), JSON.stringify({ format: 1, wheels: [] }));
  return kit;
}
async function kitWith(root: string, url: string, bytes: Uint8Array, pinned = bytes) {
  const kit = join(root, "kit");
  await indexed(kit);
  const file = join(kit, "files", sha(pinned), url.split("/").at(-1) as string);
  await mkdir(join(file, ".."), { recursive: true });
  await writeFile(file, bytes);
  return { kit, file };
}

it("installs and re-installs a download program from the dependency kit without the network", async () => {
  const image = strToU8("\x7fELF kit");
  const url = "https://h.test/r/tool.AppImage";
  const root = await mkdtemp(join(tmpdir(), "vera-kit-"));
  roots.push(root);
  const { kit } = await kitWith(root, url, image);
  const s = await setup({ programs: { tool: download(url, image) }, settings: { kit } });
  s.host.handle = (process) => {
    process.print("tool 1.0\n");
    process.finish(ok);
  };
  expect(await s.provisioner.install("tools")).toEqual([
    { name: "tool", kind: "download", state: "ready", version: "1.0" },
  ]);
  const stored = join(s.root, "plugins", "runtime", "downloads", sha(image), "tool.AppImage");
  await writeFile(stored, "damaged");
  expect((await s.provisioner.reinstall("tools"))[0]).toMatchObject({ state: "ready" });
  expect(await readFile(stored)).toEqual(Buffer.from(image));
  expect(s.fetches).toEqual([]);
});

it("fetches the pinned URL when the dependency kit has no file for the entry", async () => {
  const image = strToU8("\x7fELF url");
  const url = "https://h.test/r/tool.AppImage";
  const root = await mkdtemp(join(tmpdir(), "vera-kit-"));
  roots.push(root);
  const s = await setup({ programs: { tool: download(url, image) }, settings: { kit: join(root, "kit") } });
  s.served.set(url, () => new Response(image));
  s.host.handle = (process) => {
    process.print("tool 1.0\n");
    process.finish(ok);
  };
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "ready" });
  expect(s.fetches).toEqual([url]);
});

it("refuses a changed dependency kit file, names it and falls back to nothing", async () => {
  const image = strToU8("\x7fELF good");
  const url = "https://h.test/r/tool.AppImage";
  const root = await mkdtemp(join(tmpdir(), "vera-kit-"));
  roots.push(root);
  const { kit, file } = await kitWith(root, url, strToU8("\x7fELF evil"), image);
  const s = await setup({ programs: { tool: download(url, image) }, settings: { kit } });
  s.served.set(url, () => new Response(image));
  const [status] = await s.provisioner.install("tools");
  expect(status).toMatchObject({ name: "tool", kind: "download", state: "missing", problem: "sha256" });
  expect(status?.detail).toContain(file);
  expect(s.fetches).toEqual([]);
  expect(existsSync(join(s.root, "plugins", "runtime", "downloads", sha(image)))).toBe(false);
  expect((await s.record()).programs).toEqual({});
});

it("points uv at the dependency kit's wheels and Python only", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-kit-"));
  roots.push(root);
  const kit = await indexed(join(root, "kit"));
  const s = await setup({
    programs: { esptool: pip("esptool") },
    settings: { kit, index: "https://mirror.example/simple" },
  });
  uvActs(s.host, s.uv, "esptool");
  await s.provisioner.install("tools");
  const env = s.host.programs[0]?.options.env;
  expect(env).toMatchObject({
    UV_OFFLINE: "1",
    UV_FIND_LINKS: join(kit, "wheels"),
    UV_PYTHON_INSTALL_MIRROR: pathToFileURL(join(kit, "python")).href,
  });
  expect(env).not.toHaveProperty("UV_DEFAULT_INDEX");
  expect(s.host.programs.map((p) => p.args.slice(0, 2))).toEqual([
    ["python", "install"],
    ["tool", "install"],
    ["version"],
  ]);
  const plain = await setup({ programs: { esptool: pip("esptool") } });
  uvActs(plain.host, plain.uv, "esptool");
  await plain.provisioner.install("tools");
  expect(plain.host.programs[0]?.args.slice(0, 2)).toEqual(["tool", "install"]);
  for (const name of ["UV_OFFLINE", "UV_FIND_LINKS", "UV_PYTHON_INSTALL_MIRROR"])
    expect(plain.host.programs[0]?.options.env).not.toHaveProperty(name);
});

it("refuses a kit wheel that differs from its kit.json hash, names it and runs no uv", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-kit-"));
  roots.push(root);
  const kit = join(root, "kit");
  const wheel = join(kit, "wheels", "esptool-5.6.0-py3-none-any.whl");
  await mkdir(join(kit, "wheels"), { recursive: true });
  await writeFile(wheel, "wheel");
  const index = (bytes: string) =>
    JSON.stringify({
      format: 1,
      wheels: [
        { file: "wheels/esptool-5.6.0-py3-none-any.whl", sha256: sha(strToU8(bytes)), bytes: 5 },
        { file: "wheels/not-copied-1.0-py3-none-any.whl", sha256: sha(strToU8("absent")), bytes: 6 },
      ],
    });
  await writeFile(join(kit, "kit.json"), index("built"));
  const s = await setup({ programs: { esptool: pip("esptool") }, settings: { kit } });
  uvActs(s.host, s.uv, "esptool");
  const [status] = await s.provisioner.install("tools");
  expect(status).toMatchObject({ name: "esptool", state: "missing", problem: "install" });
  expect(status?.detail).toContain(wheel);
  expect(s.host.programs).toEqual([]);
  await writeFile(join(kit, "kit.json"), index("wheel"));
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "ready" });
});

it("refuses a kit without a readable kit.json, names the index and runs no uv", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-kit-"));
  roots.push(root);
  const kit = join(root, "kit");
  await mkdir(join(kit, "wheels"), { recursive: true });
  const s = await setup({ programs: { esptool: pip("esptool") }, settings: { kit } });
  uvActs(s.host, s.uv, "esptool");
  const [status] = await s.provisioner.install("tools");
  expect(status).toMatchObject({ name: "esptool", state: "missing", problem: "install" });
  expect(status?.detail).toContain(join(kit, "kit.json"));
  expect(status?.detail).toContain("is missing or is not a kit index");
  expect(s.host.programs).toEqual([]);
});

it("uses several dependency kits: a download from the kit that holds it, every kit's wheels, Python from the kit that has it", async () => {
  const image = strToU8("\x7fELF second kit");
  const url = "https://h.test/r/tool.AppImage";
  const root = await mkdtemp(join(tmpdir(), "vera-kits-"));
  roots.push(root);
  const first = await indexed(join(root, "kit-one"));
  await mkdir(join(first, "wheels"), { recursive: true });
  const { kit: second } = await kitWith(join(root, "two"), url, image);
  await mkdir(join(second, "python"), { recursive: true });
  const s = await setup({
    programs: { tool: download(url, image), esptool: pip("esptool") },
    settings: { kit: [first, second] },
  });
  s.host.handle = (process) => {
    if (process.args[0] === "python" || process.args[0] === "tool") return process.finish(ok);
    process.print(process.args[0] === "version" ? "esptool v5.6.0\n" : "tool 1.0\n");
    process.finish(ok);
  };
  const statuses = await s.provisioner.install("tools");
  expect(statuses.find((status) => status.name === "tool")).toMatchObject({ state: "ready" });
  expect(s.fetches).toEqual([]);
  const env = s.host.programs.find((p) => p.args[0] === "python")?.options.env;
  expect(env).toMatchObject({
    UV_OFFLINE: "1",
    UV_FIND_LINKS: `${join(first, "wheels")},${join(second, "wheels")}`,
    UV_PYTHON_INSTALL_MIRROR: pathToFileURL(join(second, "python")).href,
  });
});

it("takes a download and Python from the first listed kit that holds them", async () => {
  const image = strToU8("\x7fELF both kits");
  const url = "https://h.test/r/tool.AppImage";
  const root = await mkdtemp(join(tmpdir(), "vera-kits-"));
  roots.push(root);
  const { kit: first, file } = await kitWith(join(root, "one"), url, strToU8("\x7fELF changed"), image);
  const { kit: second } = await kitWith(join(root, "two"), url, image);
  for (const kit of [first, second]) await mkdir(join(kit, "python"), { recursive: true });
  const s = await setup({
    programs: { tool: download(url, image), esptool: pip("esptool") },
    settings: { kit: [first, second] },
  });
  uvActs(s.host, s.uv, "esptool");
  const statuses = await s.provisioner.install("tools");
  const tool = statuses.find((status) => status.name === "tool");
  expect(tool).toMatchObject({ state: "missing", problem: "sha256" });
  expect(tool?.detail).toContain(file);
  expect(s.fetches).toEqual([]);
  expect(s.host.programs.find((p) => p.args[0] === "python")?.options.env).toMatchObject({
    UV_PYTHON_INSTALL_MIRROR: pathToFileURL(join(first, "python")).href,
  });
});

it("checks the wheels of every dependency kit before a pip install", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-kits-"));
  roots.push(root);
  const first = await indexed(join(root, "kit-one"));
  const second = join(root, "kit-two");
  const wheel = join(second, "wheels", "esptool-5.6.0-py3-none-any.whl");
  await mkdir(join(first, "wheels"), { recursive: true });
  await mkdir(join(second, "wheels"), { recursive: true });
  await writeFile(wheel, "changed");
  await writeFile(
    join(second, "kit.json"),
    JSON.stringify({
      format: 1,
      wheels: [{ file: "wheels/esptool-5.6.0-py3-none-any.whl", sha256: sha(strToU8("built")), bytes: 5 }],
    }),
  );
  const s = await setup({ programs: { esptool: pip("esptool") }, settings: { kit: [first, second] } });
  uvActs(s.host, s.uv, "esptool");
  const [status] = await s.provisioner.install("tools");
  expect(status).toMatchObject({ name: "esptool", state: "missing", problem: "install" });
  expect(status?.detail).toContain(wheel);
  expect(s.host.programs).toEqual([]);
});

it("reports a failed CPython install from the dependency kit and runs no uv install", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-kit-"));
  roots.push(root);
  const kit = await indexed(join(root, "kit"));
  const s = await setup({ programs: { esptool: pip("esptool") }, settings: { kit } });
  s.host.handle = (process) => {
    process.print("error: Failed to install cpython-3.13.18 (hash mismatch)\n");
    process.finish({ code: 2, signal: null });
  };
  const [status] = await s.provisioner.install("tools");
  expect(status).toMatchObject({ name: "esptool", state: "missing", problem: "install" });
  expect(status?.detail).toContain("hash mismatch");
  expect(s.host.programs.map((p) => p.args.slice(0, 2))).toEqual([["python", "install"]]);
});

it("reports a damaged single-file download on check and re-install replaces only VERA's copy", async () => {
  const image = strToU8("\x7fELF good");
  const url = "https://h.test/r/tool.AppImage";
  const s = await setup({ programs: { tool: download(url, image) } });
  s.served.set(url, () => new Response(image));
  s.host.handle = (process) => {
    process.print("tool 1.0\n");
    process.finish(ok);
  };
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "ready", version: "1.0" });
  const downloads = join(s.root, "plugins", "runtime", "downloads");
  const file = join(downloads, sha(image), "tool.AppImage");
  await writeFile(file, "damaged");
  expect((await s.provisioner.statuses("tools"))[0]).toMatchObject({ state: "ready" });
  expect(await s.provisioner.check("tools")).toEqual([
    { name: "tool", kind: "download", state: "unavailable", problem: "sha256" },
  ]);
  const before = await s.record();
  expect(await s.provisioner.reinstall("tools")).toEqual([
    { name: "tool", kind: "download", state: "ready", version: "1.0" },
  ]);
  expect(await readFile(file)).toEqual(Buffer.from(image));
  expect(s.fetches).toEqual([url, url]);
  expect(await s.record()).toEqual(before);
  expect(await readdir(downloads)).toEqual([".staging", sha(image)]);
  expect(await readdir(join(downloads, ".staging"))).toEqual([]);
  s.served.set(url, () => Promise.reject(new TypeError("fetch failed")));
  expect(await s.provisioner.reinstall("tools")).toEqual([
    { name: "tool", kind: "download", state: "missing", problem: "download" },
  ]);
  expect(await readFile(file)).toEqual(Buffer.from(image));
  expect((await s.provisioner.resolve(await s.store.load("tools"), "tool"))?.executable).toBe(file);
});

it("repairs on Install a kept download folder whose program was deleted", async () => {
  const zip = zipSync({ "bin/tool": strToU8("x"), "share/readme": strToU8("r") });
  const url = "https://h.test/tool.zip";
  const s = await setup({ programs: { tool: download(url, zip, { path: "bin/tool" }) } });
  s.served.set(url, () => new Response(zip));
  s.host.handle = (process) => {
    process.print("tool 1.0\n");
    process.finish(ok);
  };
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "ready" });
  const downloads = join(s.root, "plugins", "runtime", "downloads");
  await rm(join(downloads, sha(zip), "bin", "tool"));
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "ready", version: "1.0" });
  expect(await readFile(join(downloads, sha(zip), "bin", "tool"), "utf8")).toBe("x");
  expect(s.fetches).toEqual([url, url]);
  expect(await readdir(join(downloads, ".staging"))).toEqual([]);
});

it("re-installs programs that share one pinned archive with a single download", async () => {
  const zip = zipSync({ "bin/a": strToU8("a"), "bin/b": strToU8("b") });
  const url = "https://h.test/tools.zip";
  const s = await setup({
    programs: { a: download(url, zip, { path: "bin/a" }), b: download(url, zip, { path: "bin/b" }) },
  });
  s.served.set(url, () => new Response(zip));
  s.host.handle = (process) => {
    process.print("tool 2.0\n");
    process.finish(ok);
  };
  expect((await s.provisioner.install("tools")).map((status) => status.state)).toEqual(["ready", "ready"]);
  expect(s.fetches).toEqual([url]);
  expect((await s.provisioner.reinstall("tools")).map((status) => status.state)).toEqual(["ready", "ready"]);
  expect(s.fetches).toEqual([url, url]);
});

it("re-installs pip programs with uv --reinstall and never installs a find program", async () => {
  const hint = "Install Wireshark from https://www.wireshark.org/download.html.";
  const s = await setup({
    programs: {
      esptool: pip("esptool>=5,<6"),
      tshark: find({ linux: ["/nonexistent/wireshark/tshark"] }, { hint }),
    },
  });
  uvActs(s.host, s.uv, "esptool");
  await s.provisioner.install("tools");
  const before = s.host.programs.length;
  expect(await s.provisioner.reinstall("tools")).toEqual([
    { name: "esptool", kind: "pip", state: "ready", version: "5.6.0" },
    {
      name: "tshark",
      kind: "find",
      state: "missing",
      problem: "notFound",
      hint,
      link: "https://www.wireshark.org/download.html",
    },
  ]);
  expect(
    s.host.programs
      .slice(before)
      .filter((process) => process.executable === s.uv)
      .map((process) => process.args),
  ).toEqual([["tool", "install", "--reinstall", "esptool>=5,<6"]]);
});

it("refuses a zip that writes outside its folder and keeps nothing", async () => {
  const zip = zipSync({ "bin/tool": strToU8("x"), "../escape": strToU8("evil") });
  const url = "https://h.test/tool.zip";
  const s = await setup({ programs: { tool: download(url, zip, { path: "bin/tool" }) } });
  s.served.set(url, () => new Response(zip));
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({ state: "missing", problem: "archive" });
  const downloads = join(s.root, "plugins", "runtime", "downloads");
  expect(await readdir(downloads)).toEqual([".staging"]);
  expect(await readdir(join(downloads, ".staging"))).toEqual([]);
  expect(existsSync(join(downloads, ".staging", "escape"))).toBe(false);
});

it("reports failed transfers and archives without the declared path", async () => {
  const zip = zipSync({ "bin/other": strToU8("x") });
  const s = await setup({
    programs: {
      a: download("https://h.test/a.bin", strToU8("a")),
      b: download("https://h.test/b.bin", strToU8("b")),
      c: download("https://h.test/c.bin", strToU8("c")),
      d: download("https://h.test/d.zip", zip, { path: "bin/tool" }),
    },
  });
  s.served.set("https://h.test/a.bin", () => Promise.reject(new TypeError("fetch failed")));
  s.served.set(
    "https://h.test/c.bin",
    () => new Response(strToU8("c"), { headers: { "content-length": String(3 * 1024 ** 3) } }),
  );
  s.served.set("https://h.test/d.zip", () => new Response(zip));
  const statuses = await s.provisioner.install("tools");
  expect(statuses.map((status) => [status.name, status.state, status.problem])).toEqual([
    ["a", "missing", "download"],
    ["b", "missing", "server"],
    ["c", "missing", "download"],
    ["d", "missing", "archive"],
  ]);
  const downloads = join(s.root, "plugins", "runtime", "downloads");
  expect(await readdir(downloads)).toEqual([".staging"]);
  expect(await readdir(join(downloads, ".staging"))).toEqual([]);
});

async function touch(path: string) {
  const later = new Date(Date.now() + 60_000);
  await utimes(path, later, later);
}
async function executable(path: string) {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, "", { mode: 0o755 });
}
const find = (lists: Record<string, string[]>, extra: Record<string, unknown> = {}) => ({
  install: { find: lists, ...extra },
  version: { args: ["--version"], match: "git version (\\d+\\.\\d+\\.\\d+)" },
});

it("finds programs on PATH and through globs, highest name first", async () => {
  const windows = process.platform === "win32";
  const exe = (name: string) => (windows ? `${name}.exe` : name);
  const base = await mkdtemp(join(tmpdir(), "vera-find-"));
  roots.push(base);
  await mkdir(join(base, "empty"));
  await executable(join(base, "second", exe("git")));
  await executable(join(base, "home", "tools", "tool-1.2", "bin", exe("tool")));
  await executable(join(base, "home", "tools", "tool-1.10", "bin", exe("tool")));
  await executable(join(base, "opt", exe("exact")));
  const list = (entries: string[]) => (windows ? { windows: entries } : { linux: entries });
  const s = await setup({
    programs: {
      git: find(list([windows ? "%PATH%" : "$PATH"])),
      tool: find(list([windows ? "%UNSET_VARIABLE%/bin" : "$UNSET_VARIABLE/bin", "~/tools/tool-*/bin"])),
      exact: find(list([`${base}/opt/${exe("exact")}`])),
    },
    hostPlatform: windows ? "win32" : "linux",
    env: {
      PATH: [join(base, "empty"), join(base, "second")].join(windows ? ";" : ":"),
      [windows ? "USERPROFILE" : "HOME"]: join(base, "home"),
    },
  });
  s.host.handle = (process) => {
    process.print("git version 2.44.0\n");
    process.finish(ok);
  };
  const plugin = await s.store.load("tools");
  expect((await s.provisioner.resolve(plugin, "git"))?.executable).toBe(join(base, "second", exe("git")));
  expect((await s.provisioner.resolve(plugin, "tool"))?.executable).toBe(
    join(base, "home", "tools", "tool-1.10", "bin", exe("tool")),
  );
  expect((await s.provisioner.resolve(plugin, "exact"))?.executable).toBe(join(base, "opt", exe("exact")));
  const spawned = s.host.programs.length;
  await s.provisioner.resolve(plugin, "git");
  expect(s.host.programs.length).toBe(spawned);
  s.provisioner.invalidate();
  await s.provisioner.resolve(plugin, "git");
  expect(s.host.programs.length).toBe(spawned);
  await touch(join(base, "second", exe("git")));
  s.provisioner.invalidate();
  await s.provisioner.resolve(plugin, "git");
  expect(s.host.programs.length).toBe(spawned + 1);
});

it("passes over a found version outside the range while a later one is inside it (REQ-FUNC-c9dde429)", async () => {
  const windows = process.platform === "win32";
  const base = await mkdtemp(join(tmpdir(), "vera-find-"));
  roots.push(base);
  const file = (folder: string) => join(base, folder, windows ? "tool.exe" : "tool");
  for (const folder of ["tool-3.0", "tool-2.1", "tool-2.0"]) await executable(file(folder));
  const tool = find({ [windows ? "windows" : "linux"]: [`${base.replaceAll("\\", "/")}/tool-*`] });
  const s = await setup({
    programs: { tool: { ...tool, version: { ...tool.version, range: ">=2,<3" } } },
    hostPlatform: windows ? "win32" : "linux",
  });
  s.host.handle = (process) => {
    process.print(`git version ${/tool-(\d\.\d)/.exec(process.executable)?.[1]}.0\n`);
    process.finish(ok);
  };
  expect(await s.provisioner.statuses("tools")).toMatchObject([
    { state: "ready", version: "2.1.0", path: file("tool-2.1") },
  ]);
  for (const folder of ["tool-2.1", "tool-2.0"]) await rm(file(folder));
  s.provisioner.invalidate();
  expect(await s.provisioner.statuses("tools")).toMatchObject([
    { state: "unavailable", problem: "range", version: "3.0.0" },
  ]);
});

it("expands %NAME% and accepts only .exe files on Windows", async () => {
  const base = await mkdtemp(join(tmpdir(), "vera-find-"));
  roots.push(base);
  await executable(join(base, "local", "Programs", "Git", "cmd", "git"));
  await executable(join(base, "local", "Programs", "Git2", "cmd", "git.exe"));
  const s = await setup({
    programs: {
      git: find({ windows: ["%LOCALAPPDATA%/Programs/Git/cmd", "%LOCALAPPDATA%/Programs/Git*/cmd"] }),
    },
    hostPlatform: "win32",
    env: { Path: "C:\\Windows", LocalAppData: join(base, "local") },
  });
  s.host.handle = (process) => {
    process.print("git version 2.47.1.windows.1\n");
    process.finish(ok);
  };
  expect(await s.provisioner.statuses("tools")).toEqual([
    {
      name: "git",
      kind: "find",
      state: "ready",
      version: "2.47.1",
      path: join(base, "local", "Programs", "Git2", "cmd", "git.exe"),
    },
  ]);
  expect(s.host.programs[0]?.executable).toBe(join(base, "local", "Programs", "Git2", "cmd", "git.exe"));
});

it("reports a missing find program with its hint and link", async () => {
  const s = await setup({
    programs: {
      tshark: find(
        { linux: ["$PATH", "/nonexistent/wireshark/tshark"] },
        { hint: "Install Wireshark from https://www.wireshark.org/download.html." },
      ),
    },
  });
  expect(await s.provisioner.install("tools")).toEqual([
    {
      name: "tshark",
      kind: "find",
      state: "missing",
      problem: "notFound",
      hint: "Install Wireshark from https://www.wireshark.org/download.html.",
      link: "https://www.wireshark.org/download.html",
    },
  ]);
  expect(s.host.programs).toEqual([]);
});

it("checks the probed version against the supported range", async () => {
  const base = await mkdtemp(join(tmpdir(), "vera-find-"));
  roots.push(base);
  await executable(join(base, "git"));
  const programs = {
    ranged: find({ linux: [`${base}/git`] }, {}),
    plain: find({ linux: [`${base}/git`] }),
  };
  (programs.ranged.version as Record<string, unknown>).range = ">=2.40";
  const s = await setup({ programs });
  let text = "git version 2.44.0\n";
  let code = 0;
  s.host.handle = (process) => {
    process.print(text);
    process.finish({ code, signal: null });
  };
  expect(await s.provisioner.statuses("tools")).toEqual([
    { name: "plain", kind: "find", state: "ready", version: "2.44.0", path: join(base, "git") },
    {
      name: "ranged",
      kind: "find",
      state: "ready",
      version: "2.44.0",
      range: ">=2.40",
      path: join(base, "git"),
    },
  ]);
  await touch(join(base, "git"));
  s.provisioner.invalidate();
  text = "git version 2.39.1\n";
  code = 1;
  const plugin = await s.store.load("tools");
  expect((await s.provisioner.statuses("tools"))[1]).toEqual({
    name: "ranged",
    kind: "find",
    state: "unavailable",
    problem: "range",
    version: "2.39.1",
    range: ">=2.40",
  });
  expect(await s.provisioner.resolve(plugin, "ranged")).toBeUndefined();
  expect(await s.provisioner.resolve(plugin, "plain")).toMatchObject({ version: "2.39.1" });
});

it("makes programs with unreadable versions unavailable", async () => {
  const base = await mkdtemp(join(tmpdir(), "vera-find-"));
  roots.push(base);
  await executable(join(base, "git"));
  const s = await setup({ programs: { git: find({ linux: [`${base}/git`] }) }, probeMs: 30 });
  const plugin = await s.store.load("tools");
  const unavailable = { name: "git", kind: "find", state: "unavailable", problem: "version" };
  s.host.handle = (process) => {
    process.print("usage: git [--version]\n");
    process.finish(ok);
  };
  expect(await s.provisioner.statuses("tools")).toMatchObject([unavailable]);
  expect(await s.provisioner.resolve(plugin, "git")).toBeUndefined();
  s.provisioner.invalidate();
  s.host.handle = () => {};
  expect(await s.provisioner.statuses("tools")).toMatchObject([unavailable]);
  expect(s.host.signals.some(([pid, signal]) => pid < 0 && signal === "SIGTERM")).toBe(true);
  s.provisioner.invalidate();
  s.host.failNext = "EACCES";
  expect(await s.provisioner.statuses("tools")).toMatchObject([unavailable]);
});

it("resolves and lists programs without installing anything", async () => {
  const s = await setup({
    programs: {
      esptool: pip("esptool"),
      serial: { install: { script: "scripts/serial.py" }, version: { args: ["v"], match: "(\\S+)" } },
      tool: download("https://h.test/t.AppImage", strToU8("t")),
    },
  });
  const plugin = await s.store.load("tools");
  for (const name of ["esptool", "serial", "tool"])
    expect(await s.provisioner.resolve(plugin, name)).toBeUndefined();
  expect(await s.provisioner.statuses("tools")).toEqual([
    { name: "esptool", kind: "pip", state: "missing" },
    { name: "serial", kind: "script", state: "missing" },
    { name: "tool", kind: "download", state: "missing" },
  ]);
  expect(s.host.processes).toEqual([]);
  expect(s.fetches).toEqual([]);
});

it("reports programs this platform cannot run and missing launchers", async () => {
  const s = await setup({
    programs: {
      a: {
        ...download("https://h.test/a.AppImage", strToU8("a")),
        install: { download: { "windows-x64": { url: "https://h.test/a.exe", sha256: "a".repeat(64) } } },
      },
      b: find({ windows: ["%PATH%"] }),
      c: { ...find({ linux: ["$PATH"] }), launcher: ["eim", "run"], launcherMode: "string" },
    },
  });
  expect(await s.provisioner.install("tools")).toEqual([
    { name: "a", kind: "download", state: "unavailable", problem: "platform" },
    { name: "b", kind: "find", state: "unavailable", problem: "platform" },
    { name: "c", kind: "find", state: "missing", problem: "notFound" },
  ]);
  const other = await setup({ programs: { esptool: pip("esptool") }, platforms: ["windows-x64"] });
  expect(await other.provisioner.install("tools")).toEqual([
    { name: "esptool", kind: "pip", state: "unavailable", problem: "platform" },
  ]);
  const noUv = await setup({ programs: { esptool: pip("esptool") }, uv: false });
  expect(await noUv.provisioner.install("tools")).toEqual([
    { name: "esptool", kind: "pip", state: "unavailable", problem: "uv" },
  ]);
  for (const each of [s, other, noUv]) {
    expect(each.host.processes).toEqual([]);
    expect(each.fetches).toEqual([]);
  }
});

it.each(["linux", "win32"] as const)(
  "finds EIM and probes idf.py through its %s string launcher",
  async (platform) => {
    const base = await mkdtemp(join(tmpdir(), "vera-eim-"));
    roots.push(base);
    const eim = join(base, platform === "win32" ? "eim.exe" : "eim");
    await executable(eim);
    const s = await setup({
      hostPlatform: platform,
      env: { PATH: base },
      programs: {
        "idf.py": {
          install: { find: { windows: [eim], linux: [eim] } },
          launcher: ["eim", "run"],
          launcherMode: "string",
          version: { args: ["--version"], match: "v(\\d+\\.\\d+\\.\\d+)", range: ">=5.4" },
        },
      },
    });
    s.host.handle = (p) => {
      p.print("ESP-IDF v5.4.2\n");
      p.finish(ok);
    };
    expect(await s.provisioner.statuses("tools")).toEqual([
      { name: "idf.py", kind: "find", state: "ready", version: "5.4.2", range: ">=5.4", path: eim },
    ]);
    expect(s.host.programs[0]?.executable).toBe(eim);
    expect(s.host.programs[0]?.args).toEqual([
      "run",
      platform === "win32" ? '& "idf.py" "--version"; exit $LASTEXITCODE' : '"idf.py" "--version"',
    ]);
    expect(await s.provisioner.resolve(await s.store.load("tools"), "idf.py")).toMatchObject({
      executable: eim,
      prefix: ["run"],
      launcher: { command: "idf.py", mode: "string", platform },
      version: "5.4.2",
    });
    expect(s.fetches).toEqual([]);
  },
);

it("installs one program at a time and refuses unknown or changed plugins", async () => {
  const s = await setup({ programs: { b: pip("b-tool"), a: pip("a-tool") } });
  s.host.handle = (process) => {
    if (process.args[0] === "tool") {
      const bin = process.options.env.UV_TOOL_BIN_DIR as string;
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, process.args[2] === "a-tool" ? "a" : "b"), "");
    } else process.print("v1.0.0\n");
    process.finish(ok);
  };
  const [first, second] = await Promise.all([s.provisioner.install("tools"), s.provisioner.install("tools")]);
  expect(first?.map((status) => [status.name, status.state])).toEqual([
    ["a", "ready"],
    ["b", "ready"],
  ]);
  expect(second).toEqual(first);
  expect(s.host.maxRunning).toBe(1);
  expect(s.host.programs.filter((process) => process.args[0] === "tool")).toHaveLength(2);
  expect((await s.record()).programs).toEqual({ a: "1.0.0", b: "1.0.0" });
  await expect(s.provisioner.install("other")).rejects.toMatchObject({ code: "NOT_FOUND" });
  await appendFile(join(s.installed, "scripts", "serial.py"), "# edited\n");
  await expect(s.provisioner.install("tools")).rejects.toMatchObject({ code: "INVALID" });
  await expect(s.provisioner.statuses("tools")).rejects.toMatchObject({ code: "INVALID" });
});

it("names the platform of a host", () => {
  expect(pluginPlatform("win32", "x64")).toBe("windows-x64");
  expect(pluginPlatform("linux", "x64")).toBe("linux-x64");
  expect(pluginPlatform("linux", "arm64")).toBe("linux-arm64");
  expect(pluginPlatform("darwin", "arm64")).toBeUndefined();
  expect(pluginPlatform("win32", "arm64")).toBeUndefined();
});

const stalled = () =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1]));
      },
    }),
  );

it("checks an independent plugin while a dependency download is stalled", async () => {
  const url = "https://h.test/slow.AppImage";
  const s = await setup({ programs: { tool: download(url, strToU8("image")) } });
  const other = join(s.root, "src", "other-tools");
  const manifest = parse(await readFile(join(s.source, "plugin.yaml"), "utf8"));
  await mkdir(other);
  const bin = join(s.root, "other-bin");
  await mkdir(bin);
  await writeFile(join(bin, "probe"), "fixture", { mode: 0o755 });
  const probe = {
    install: { find: { linux: [bin] } },
    version: { args: ["--version"], match: "tool (\\S+)" },
  };
  await writeFile(
    join(other, "plugin.yaml"),
    stringify({ ...manifest, id: "other-tools", programs: { probe } }),
  );
  await s.store.install(other);
  s.host.handle = (process) => {
    process.print("tool 1.0\n");
    process.finish(ok);
  };

  let started!: () => void;
  const requested = new Promise<void>((resolve) => {
    started = resolve;
  });
  s.served.set(url, () => {
    started();
    return stalled();
  });
  const cancel = new AbortController();
  const installing = s.provisioner.install("tools", cancel.signal).catch((error: unknown) => error);
  let sameFinished = false;
  let same: Promise<unknown> | undefined;
  try {
    await requested;
    same = s.provisioner.check("tools").then(() => {
      sameFinished = true;
    });
    await expect(s.provisioner.check("other-tools", AbortSignal.timeout(2000))).resolves.toMatchObject([
      { name: "probe", state: "ready", version: "1.0" },
    ]);
    expect(sameFinished).toBe(false);
  } finally {
    cancel.abort();
    await expect(installing).resolves.toMatchObject({ name: "AbortError" });
    await same;
    await s.provisioner.drain();
  }
});

it.each(["resumed", "full response", "bad range", "stale prefix", "cancelled"] as const)(
  "retries an interrupted archive download at the written byte offset (%s)",
  async (mode) => {
    const url = "https://h.test/resumable.AppImage";
    const bytes = strToU8("verified executable bytes");
    const offset = 8;
    const s = await setup({ programs: { tool: download(url, bytes, { bytes: bytes.length }) } });
    const ranges: (string | null)[] = [];
    const cancel = new AbortController();
    const cancelRetry = new AbortController();
    s.host.handle = (process) => {
      process.print("tool 1.0\n");
      process.finish(ok);
    };
    s.served.set(url, (headers) => {
      const range = headers.get("range");
      ranges.push(range);
      if (ranges.length > 1) {
        if (mode === "cancelled" && ranges.length === 2) cancelRetry.abort();
        return range && mode !== "full response"
          ? new Response(bytes.slice(offset), {
              status: 206,
              headers: {
                "content-range": `bytes ${mode === "bad range" ? offset + 1 : offset}-${bytes.length - 1}/${bytes.length}`,
              },
            })
          : new Response(bytes);
      }
      let first = true;
      return new Response(
        new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              if (first)
                controller.enqueue(mode === "stale prefix" ? new Uint8Array(offset) : bytes.slice(0, offset));
              else if (mode === "cancelled") cancel.abort();
              else controller.error(Error("Transfer interrupted"));
              first = false;
            },
          },
          { highWaterMark: 0 },
        ),
        { headers: { "accept-ranges": "bytes", "content-length": String(bytes.length) } },
      );
    });
    const install = s.provisioner.install("tools", cancel.signal);
    if (mode === "cancelled") await expect(install).rejects.toMatchObject({ name: "AbortError" });
    else expect((await install)[0]).toMatchObject({ state: "missing", problem: "download" });
    const downloads = join(s.root, "plugins", "runtime", "downloads");
    expect(await readdir(downloads)).toEqual([".staging"]);
    expect(await readdir(join(downloads, ".staging"))).toHaveLength(1);
    expect(s.host.programs).toEqual([]);
    await s.provisioner.drain();
    const retry = s.create(s.store);
    if (mode === "cancelled") {
      await expect(retry.install("tools", cancelRetry.signal)).rejects.toMatchObject({ name: "AbortError" });
      expect(await readdir(join(downloads, ".staging"))).toHaveLength(1);
    }
    expect((await retry.install("tools"))[0]).toMatchObject({ state: "ready" });
    expect(ranges).toEqual([
      null,
      `bytes=${offset}-`,
      ...(mode === "cancelled" ? [`bytes=${offset}-`] : []),
      ...(mode === "bad range" || mode === "stale prefix" ? [null] : []),
    ]);
    expect(await readdir(join(downloads, ".staging"))).toEqual([]);
    await retry.drain();
  },
);

it("installs the other programs when the disk is full for one download", async () => {
  const [full, small] = ["https://h.test/full.AppImage", "https://h.test/small.AppImage"];
  const bytes = strToU8("small");
  const s = await setup({ programs: { big: download(full, strToU8("big")), tool: download(small, bytes) } });
  s.host.handle = (process) => {
    process.print("tool 1.0\n");
    process.finish(ok);
  };
  s.served.set(full, () => {
    const error = Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
    return new Response(new ReadableStream({ pull: (controller) => controller.error(error) }));
  });
  s.served.set(small, () => new Response(bytes));
  expect(await s.provisioner.install("tools")).toMatchObject([
    { name: "big", state: "missing", problem: "download" },
    { name: "tool", state: "ready" },
  ]);
});

it("ends a stalled download at the install deadline and keeps nothing", async () => {
  const url = "https://h.test/slow.AppImage";
  const s = await setup({ programs: { tool: download(url, strToU8("x")) }, installMs: 50 });
  s.served.set(url, stalled);
  const staging = join(s.root, "plugins", "runtime", "downloads", ".staging");
  await mkdir(join(staging, "crashed-before"), { recursive: true });
  const hourAgo = new Date(Date.now() - 3_600_000);
  await utimes(join(staging, "crashed-before"), hourAgo, hourAgo);
  const freshPartial = `resume-${"c".repeat(64)}.part`;
  const expiredPartial = join(staging, `resume-${"d".repeat(64)}.part`);
  await writeFile(join(staging, freshPartial), "unfinished");
  await utimes(join(staging, freshPartial), hourAgo, hourAgo);
  await writeFile(expiredPartial, "unfinished");
  const eightDaysAgo = new Date(Date.now() - 8 * 24 * 3_600_000);
  await utimes(expiredPartial, eightDaysAgo, eightDaysAgo);
  await mkdir(join(staging, "other-process"));
  const inAnHour = new Date(Date.now() + 3_600_000);
  await utimes(join(staging, "other-process"), inAnHour, inAnHour);
  expect((await s.provisioner.install("tools"))[0]).toMatchObject({
    state: "missing",
    problem: "download",
    detail: "The installation did not finish within 1 second.",
  });
  expect((await readdir(staging)).sort()).toEqual(["other-process", freshPartial]);
});

it("stops running installs when it closes and records versions installed before a failure", async () => {
  const s = await setup({ programs: { a: pip("a-tool"), b: pip("b-tool") } });
  s.host.handle = (process) => {
    if (process.args[2] === "b-tool") return;
    if (process.args[0] === "tool") {
      const bin = process.options.env.UV_TOOL_BIN_DIR as string;
      mkdirSync(bin, { recursive: true });
      writeFileSync(join(bin, "a"), "");
    } else process.print("v1.0.0\n");
    process.finish(ok);
  };
  const installing = s.provisioner.install("tools");
  for (let i = 0; i < 200 && !s.host.programs.some((p) => p.args[2] === "b-tool"); i++)
    await new Promise((done) => setTimeout(done, 5));
  await s.provisioner.drain();
  await expect(installing).rejects.toMatchObject({ name: "AbortError" });
  expect(s.host.signals.some(([pid, signal]) => pid < 0 && signal === "SIGTERM")).toBe(true);
  expect((await s.record()).programs).toEqual({ a: "1.0.0" });
  await expect(s.provisioner.install("tools")).rejects.toMatchObject({ name: "AbortError" });
});

it("keeps a shared resolution for other callers when one caller aborts", async () => {
  const base = await mkdtemp(join(tmpdir(), "vera-find-"));
  roots.push(base);
  await executable(join(base, "git"));
  const s = await setup({ programs: { git: find({ linux: [`${base}/git`] }) } });
  let release: (() => void) | undefined;
  s.host.handle = (process) => {
    release = () => {
      process.print("git version 2.44.0\n");
      process.finish(ok);
    };
  };
  const plugin = await s.store.load("tools");
  const controller = new AbortController();
  const first = s.provisioner.resolve(plugin, "git", controller.signal);
  const second = s.provisioner.statuses("tools");
  for (let i = 0; i < 400 && !release; i++) await new Promise((done) => setTimeout(done, 5));
  controller.abort();
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  release?.();
  expect(await second).toEqual([
    { name: "git", kind: "find", state: "ready", version: "2.44.0", path: join(base, "git") },
  ]);
});

it.skipIf(process.platform === "win32")("skips found files that are not executable on Linux", async () => {
  const base = await mkdtemp(join(tmpdir(), "vera-find-"));
  roots.push(base);
  await writeFile(join(base, "a-git"), "", { mode: 0o644 });
  await writeFile(join(base, "b-git"), "", { mode: 0o755 });
  const s = await setup({ programs: { git: find({ linux: [`${base}/a-git`, `${base}/b-git`] }) } });
  s.host.handle = (process) => {
    process.print("git version 2.44.0\n");
    process.finish(ok);
  };
  expect((await s.provisioner.resolve(await s.store.load("tools"), "git"))?.executable).toBe(
    join(base, "b-git"),
  );
});

it("starts probes and uv in their own process group only off Windows, like program runs", async () => {
  for (const hostPlatform of ["win32", "linux"] as const) {
    const s = await setup({ programs: { esptool: pip("esptool>=5,<6") }, hostPlatform });
    uvActs(s.host, s.uv, hostPlatform === "win32" ? "esptool.exe" : "esptool");
    expect((await s.provisioner.install("tools"))[0], hostPlatform).toMatchObject({ state: "ready" });
    expect(s.host.programs.length).toBeGreaterThan(1);
    for (const program of s.host.programs)
      expect(program.options.group, hostPlatform).toBe(hostPlatform !== "win32");
  }
});

it("extracts a Windows .7z with bsdtar and accepts exit 1 only for skipped unreadable names", async () => {
  const bytes = strToU8("7z archive bytes");
  const skip = "tar.exe: Archive entry has empty or unreadable filename ... skipping\n";
  const delayed = "tar.exe: Error exit delayed from previous errors\n";
  const outcomes: [string, number, boolean, string, string | undefined][] = [
    ["clean", 0, true, "", undefined],
    ["skips", 1, true, skip + skip + delayed, undefined],
    ["other", 1, true, `${skip}tar.exe: Damaged 7-Zip archive\n${delayed}`, "archive"],
    ["code2", 2, true, skip + delayed, "archive"],
    ["nofile", 1, false, skip + delayed, "archive"],
    ["delayed", 1, true, delayed, "archive"],
  ];
  for (const [name, code, writes, output, problem] of outcomes) {
    const s = await setup({
      programs: {
        engine: {
          install: {
            download: {
              "windows-x64": {
                url: `https://h.test/${name}.7z`,
                sha256: sha(bytes),
                path: "Spice64/bin/engine.exe",
              },
            },
          },
          version: { args: ["-v"], match: "ngspice-(\\d+)" },
        },
      },
      hostPlatform: "win32",
      platforms: ["windows-x64"],
      env: { Path: "C:\\Windows", SystemRoot: "C:\\Windows", USERPROFILE: "C:\\Users\\u" },
    });
    s.served.set(`https://h.test/${name}.7z`, () => new Response(bytes));
    s.host.handle = (p) => {
      if (p.executable.toLowerCase().endsWith("tar.exe")) {
        expect(p.executable).toBe("C:\\Windows\\System32\\tar.exe");
        const target = p.args[p.args.indexOf("-C") + 1] as string;
        if (writes) {
          mkdirSync(join(target, "Spice64", "bin"), { recursive: true });
          writeFileSync(join(target, "Spice64", "bin", "engine.exe"), "exe");
        }
        p.print(output);
        p.finish({ code, signal: null });
        return;
      }
      p.print("** ngspice-47 : Circuit level simulation program\n");
      p.finish(ok);
    };
    const [status] = await s.provisioner.install("tools");
    expect([name, status?.state, status?.problem], name).toEqual([
      name,
      problem ? "missing" : "ready",
      problem,
    ]);
  }
});

it("gives a script program the resolved path of the programs it uses, and resolves nothing without them", async () => {
  const windows = process.platform === "win32";
  const base = await mkdtemp(join(tmpdir(), "vera-uses-"));
  roots.push(base);
  const engine = join(base, "bin", windows ? "ngspice.exe" : "ngspice");
  await executable(engine);
  const s = await setup({
    programs: {
      ngspice: {
        install: { find: { windows: ["%PATH%"], linux: ["$PATH"] } },
        version: { args: ["-v"], match: "ngspice-(\\d+)" },
      },
      "ngspice-tool": {
        install: { script: "scripts/serial.py" },
        version: { args: ["--version"], match: "tool (\\S+)" },
        uses: ["ngspice"],
      },
    },
    hostPlatform: windows ? "win32" : "linux",
    env: windows
      ? { Path: join(base, "bin"), USERPROFILE: "C:\\Users\\u" }
      : { PATH: join(base, "bin"), HOME: "/home/u" },
  });
  uvActs(s.host, s.uv, "unused", "** ngspice-47\ntool 1.0.0\n");
  await s.provisioner.install("tools");
  const resolved = await s.provisioner.resolve(await s.store.load("tools"), "ngspice-tool");
  expect(resolved?.env?.VERA_PROGRAM_NGSPICE).toBe(engine);
  expect(resolved?.env?.UV_NO_CONFIG).toBe("1");
  await rm(join(base, "bin"), { recursive: true });
  await s.provisioner.check("tools");
  expect(await s.provisioner.resolve(await s.store.load("tools"), "ngspice-tool")).toBeUndefined();
});

it("marks a missing optional program and resolves a program that uses it without its path", async () => {
  const windows = process.platform === "win32";
  const base = await mkdtemp(join(tmpdir(), "vera-optional-"));
  roots.push(base);
  const engine = join(base, "bin", windows ? "ngspice.exe" : "ngspice");
  await executable(engine);
  const s = await setup({
    programs: {
      ngspice: {
        install: { find: { windows: ["%PATH%"], linux: ["$PATH"] } },
        version: { args: ["-v"], match: "ngspice-(\\d+)" },
      },
      "riscv-tool": {
        install: { find: { windows: ["%PATH%"], linux: ["$PATH"] } },
        version: { args: ["-v"], match: "riscv-(\\d+)" },
        optional: true,
      },
      "ngspice-tool": {
        install: { script: "scripts/serial.py" },
        version: { args: ["--version"], match: "tool (\\S+)" },
        uses: ["ngspice", "riscv-tool"],
      },
    },
    hostPlatform: windows ? "win32" : "linux",
    env: windows
      ? { Path: join(base, "bin"), USERPROFILE: "C:\\Users\\u" }
      : { PATH: join(base, "bin"), HOME: "/home/u" },
  });
  uvActs(s.host, s.uv, "unused", "** ngspice-47\ntool 1.0.0\n");
  await s.provisioner.install("tools");
  const statuses = await s.provisioner.statuses("tools");
  expect(statuses.find((status) => status.name === "riscv-tool")).toMatchObject({
    state: "missing",
    optional: true,
  });
  expect(statuses.find((status) => status.name === "ngspice")?.optional).toBeUndefined();
  const resolved = await s.provisioner.resolve(await s.store.load("tools"), "ngspice-tool");
  expect(resolved?.env?.VERA_PROGRAM_NGSPICE).toBe(engine);
  expect(resolved?.env?.VERA_PROGRAM_RISCV_TOOL).toBeUndefined();
});

it("refuses a .tar.gz whose bsdtar exits 1 even with only skip notices", async () => {
  const bytes = strToU8("tar bytes");
  const s = await setup({
    programs: {
      engine: {
        install: {
          download: {
            "windows-x64": { url: "https://h.test/e.tar.gz", sha256: sha(bytes), path: "bin/engine.exe" },
          },
        },
        version: { args: ["-v"], match: "ngspice-(\\d+)" },
      },
    },
    hostPlatform: "win32",
    platforms: ["windows-x64"],
    env: { Path: "C:\\Windows", SystemRoot: "C:\\Windows", USERPROFILE: "C:\\Users\\u" },
  });
  s.served.set("https://h.test/e.tar.gz", () => new Response(bytes));
  s.host.handle = (p) => {
    const target = p.args[p.args.indexOf("-C") + 1] as string;
    mkdirSync(join(target, "bin"), { recursive: true });
    writeFileSync(join(target, "bin", "engine.exe"), "exe");
    p.print("tar.exe: Archive entry has empty or unreadable filename ... skipping\n");
    p.finish({ code: 1, signal: null });
  };
  const [status] = await s.provisioner.install("tools");
  expect([status?.state, status?.problem]).toEqual(["missing", "archive"]);
});

async function foundPrograms(root: string, names: string[]) {
  const programs: Record<string, unknown> = {};
  for (const name of names) {
    const path = join(root, "found", name);
    await executable(path);
    programs[name] = find({ linux: [path] });
  }
  return programs;
}
const answerAfter = (ms: number) => (p: FakeProcess) =>
  setTimeout(() => {
    p.print(`git version 2.${p.executable.length}.0\n`);
    p.finish(ok);
  }, ms);

it("probes a plugin's programs concurrently, at most four at a time, sorted by name", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-concurrent-"));
  roots.push(root);
  const s = await setup({ programs: await foundPrograms(root, ["b", "a"]) });
  s.host.handle = answerAfter(200);
  const started = performance.now();
  const statuses = await s.provisioner.statuses("tools");
  expect(performance.now() - started).toBeLessThan(380);
  expect(statuses.map((status) => [status.name, status.state])).toEqual([
    ["a", "ready"],
    ["b", "ready"],
  ]);
  const wide = await setup({ programs: await foundPrograms(root, ["c1", "c2", "c3", "c4", "c5", "c6"]) });
  wide.host.handle = answerAfter(50);
  expect((await wide.provisioner.statuses("tools")).every((status) => status.state === "ready")).toBe(true);
  expect(wide.host.maxRunning).toBe(4);
});

it("reuses a found program's version across provisioners until its file changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-probe-cache-"));
  roots.push(root);
  const s = await setup({ programs: await foundPrograms(root, ["git"]) });
  s.host.handle = (p) => {
    p.print("git version 2.44.0\n");
    p.finish(ok);
  };
  expect((await s.provisioner.statuses("tools"))[0]).toMatchObject({ state: "ready", version: "2.44.0" });
  expect(s.host.programs).toHaveLength(1);
  const stored = JSON.parse(await readFile(join(s.root, "plugins", "runtime", "probes.json"), "utf8"));
  expect(stored.format).toBe(1);
  expect(Object.values(stored.probes)).toMatchObject([{ version: "2.44.0" }]);
  const restarted = s.create(s.store);
  expect((await restarted.statuses("tools"))[0]).toMatchObject({ state: "ready", version: "2.44.0" });
  expect(s.host.programs).toHaveLength(1);
  await restarted.check("tools");
  expect(s.host.programs).toHaveLength(2);
  await touch(join(root, "found", "git"));
  s.host.handle = (p) => {
    p.print("git version 2.45.0\n");
    p.finish(ok);
  };
  expect((await s.create(s.store).statuses("tools"))[0]).toMatchObject({ version: "2.45.0" });
  expect(s.host.programs).toHaveLength(3);
  await restarted.drain();
});

it("invalidates only the named plugin's resolutions", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-invalidate-"));
  roots.push(root);
  const s = await setup({ programs: await foundPrograms(root, ["git"]) });
  const other = join(root, "src", "other");
  await mkdir(other, { recursive: true });
  await writeFile(
    join(other, "plugin.yaml"),
    stringify({
      format: 1,
      id: "other",
      version: "1.0.0",
      name: "Other",
      summary: "Other tools.",
      description: "Other tools.",
      ecosystem: "general",
      platforms: ["windows-x64", "linux-x64"],
      programs: await foundPrograms(root, ["make"]),
    }),
  );
  await s.store.install(other);
  s.host.handle = answerAfter(1);
  await s.provisioner.statuses("tools");
  await s.provisioner.statuses("other");
  expect(s.host.programs).toHaveLength(2);
  for (const name of ["git", "make"]) await touch(join(root, "found", name));
  s.provisioner.invalidate("tools");
  await s.provisioner.statuses("tools");
  await s.provisioner.statuses("other");
  expect(s.host.programs.map((p) => p.executable.endsWith("git"))).toEqual([true, false, true]);
});

it("times out a hanging found probe after 8 s while the other programs complete", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-probe-timeout-"));
  roots.push(root);
  const s = await setup({ probeMs: null, programs: await foundPrograms(root, ["hang", "quick"]) });
  s.host.handle = (p) => {
    if (p.executable.endsWith("quick")) {
      p.print("git version 2.44.0\n");
      p.finish(ok);
    }
  };
  vi.useFakeTimers();
  try {
    const listed = s.provisioner.statuses("tools");
    await vi.waitFor(() => expect(s.host.programs).toHaveLength(2));
    await vi.advanceTimersByTimeAsync(7_000);
    expect(s.host.signals).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_500);
    const [hang, quick] = await listed;
    expect(hang).toMatchObject({ state: "unavailable", problem: "version" });
    expect(hang?.detail).toContain("timed out after 8 s");
    expect(quick).toMatchObject({ state: "ready", version: "2.44.0" });
    expect(s.host.signals.some(([pid, signal]) => pid < 0 && signal === "SIGTERM")).toBe(true);
  } finally {
    vi.useRealTimers();
    await s.provisioner.drain();
  }
});

it("keeps a scoped check's stored version when another provisioner writes later", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-probe-shared-"));
  roots.push(root);
  const s = await setup({ programs: await foundPrograms(root, ["git", "make"]) });
  let version = "2.44.0";
  s.host.handle = (p) => {
    p.print(`git version ${version}\n`);
    p.finish(ok);
  };
  await s.provisioner.statuses("tools");
  version = "2.45.0";
  const scoped = s.create(s.store);
  await scoped.check("tools", undefined, s.provisioner);
  await scoped.drain();
  await touch(join(root, "found", "make"));
  s.provisioner.invalidate("tools");
  const statuses = await s.provisioner.statuses("tools");
  expect(statuses.map((status) => status.version)).toEqual(["2.45.0", "2.45.0"]);
  const file = JSON.parse(await readFile(join(s.root, "plugins", "runtime", "probes.json"), "utf8"));
  expect(Object.values(file.probes).map((entry) => (entry as { version: string }).version)).toEqual([
    "2.45.0",
    "2.45.0",
  ]);
});
