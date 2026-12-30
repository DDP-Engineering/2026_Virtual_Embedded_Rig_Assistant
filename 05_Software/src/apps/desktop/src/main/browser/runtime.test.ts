import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, expect, it, vi } from "vitest";
import { BrowserRuntime } from "./runtime.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return { ...fs, rm: vi.fn(fs.rm) };
});

const files = { "chrome/browser": strToU8("executable"), "chrome/resources.pak": strToU8("resources") };
const archive = zipSync(files);
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const spec = {
  version: "1.2.3.4",
  url: "https://storage.googleapis.com/chrome-for-testing-public/fixture.zip",
  executable: "chrome/browser",
  archiveBytes: archive.length,
  archiveSha256: sha256(archive),
  treeSha256: sha256(
    strToU8(
      Object.entries(files)
        .map(([name, bytes]) => `${name}\0${bytes.length}\0${sha256(bytes)}\n`)
        .join(""),
    ),
  ),
  executables: [],
};
const scratch: string[] = [];
afterEach(async () => {
  await Promise.all(scratch.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function setup(transfer = vi.fn<typeof fetch>(async () => new Response(archive.slice()))) {
  const root = await mkdtemp(join(tmpdir(), "vera-browser-runtime-test-"));
  scratch.push(root);
  return { root, transfer, runtime: new BrowserRuntime(root, { release: spec, transfer }) };
}

it("provisions only on demand and reuses a freshly verified tree", async () => {
  const { runtime, root, transfer } = await setup();
  expect(await runtime.inspect()).toEqual({ phase: "missing" });
  expect(transfer).not.toHaveBeenCalled();
  await expect(runtime.provision()).resolves.toEqual({ phase: "ready", version: spec.version });
  const path = await runtime.executable();
  expect(await readFile(path, "utf8")).toBe("executable");
  expect(await readdir(root)).toEqual([spec.version]);
  await runtime.provision();
  expect(transfer).toHaveBeenCalledExactlyOnceWith(spec.url, expect.objectContaining({ redirect: "error" }));
});

it("rejects corrupt downloads and modifications to the installed files", async () => {
  const { runtime, root, transfer } = await setup();
  transfer.mockResolvedValueOnce(new Response(new Uint8Array(archive.length)));
  await expect(runtime.provision()).resolves.toMatchObject({
    phase: "failed",
    failure: { code: "integrity" },
  });
  expect(await readdir(root)).toEqual([]);
  await runtime.provision();
  const path = await runtime.executable();
  await writeFile(path, "modified");
  await expect(runtime.executable()).rejects.toMatchObject({ code: "integrity" });
  expect(runtime.view()).toEqual({ phase: "failed", failure: "integrity" });
  await expect(runtime.provision()).resolves.toMatchObject({ phase: "ready" });
  expect(await readFile(path, "utf8")).toBe("executable");
});

it("reports download progress and drains a shared cancelled transfer before retry", async () => {
  const transfer = vi.fn<typeof fetch>((_url, options) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(archive.slice(0, 2));
        options?.signal?.addEventListener("abort", () => controller.error(options.signal?.reason), {
          once: true,
        });
      },
    });
    return Promise.resolve(new Response(body));
  });
  const { runtime, root } = await setup(transfer);
  const installation = runtime.provision();
  expect(runtime.provision()).toBe(installation);
  await vi.waitFor(() =>
    expect(runtime.status()).toEqual({ phase: "downloading", received: 2, total: archive.length }),
  );
  await runtime.cancel();
  await expect(installation).resolves.toEqual({ phase: "cancelled" });
  expect(await readdir(root)).toEqual([]);
  transfer.mockResolvedValueOnce(new Response(archive.slice()));
  await expect(runtime.provision()).resolves.toMatchObject({ phase: "ready" });
});

const part = `resume-${spec.archiveSha256}.part`;
/** Answers with the first two bytes of the archive and then loses the connection. */
const broken = () => {
  let sent = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent) return controller.error(new TypeError("terminated"));
      sent = true;
      controller.enqueue(archive.slice(0, 2));
    },
  });
  return new Response(body, { headers: { "content-length": String(archive.length) } });
};
const rest = () =>
  new Response(archive.slice(2), {
    status: 206,
    headers: {
      "content-range": `bytes 2-${archive.length - 1}/${archive.length}`,
      "content-length": String(archive.length - 2),
    },
  });

it("continues an interrupted download with the missing bytes only", async () => {
  const { runtime, root, transfer } = await setup();
  transfer.mockImplementationOnce(async () => broken());
  await expect(runtime.provision()).resolves.toMatchObject({ failure: { code: "download" } });
  expect(await readdir(root)).toEqual([part]);

  const seen: unknown[] = [];
  transfer.mockImplementationOnce(async () => {
    seen.push(runtime.status());
    return rest();
  });
  await expect(runtime.provision()).resolves.toEqual({ phase: "ready", version: spec.version });
  expect(transfer.mock.lastCall?.[1]).toMatchObject({ headers: { range: "bytes=2-" }, redirect: "error" });
  expect(seen).toEqual([{ phase: "downloading", received: 2, total: archive.length }]);
  expect(await readFile(await runtime.executable(), "utf8")).toBe("executable");
  expect(await readdir(root)).toEqual([spec.version]);
});

it("discards the part when the user cancels and keeps it when VERA closes", async () => {
  for (const stop of ["cancel", "shutdown"] as const) {
    const { runtime, root, transfer } = await setup();
    transfer.mockImplementationOnce(async (_url, options) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(archive.slice(0, 2));
          options?.signal?.addEventListener("abort", () => controller.error(options.signal?.reason));
        },
      });
      return new Response(body, { headers: { "content-length": String(archive.length) } });
    });
    const installation = runtime.provision();
    await vi.waitFor(() => expect(runtime.status()).toMatchObject({ phase: "downloading", received: 2 }));
    await runtime[stop]();
    await expect(installation).resolves.toEqual({ phase: "cancelled" });
    expect(await readdir(root)).toEqual(stop === "cancel" ? [] : [part]);
  }
});

it("downloads everything when the server ignores the range, and keeps no part of a wrong archive", async () => {
  const { runtime, root, transfer } = await setup();
  await writeFile(join(root, part), archive.slice(0, 2));
  await expect(runtime.provision()).resolves.toMatchObject({ phase: "ready" });
  await runtime.remove(async () => {});

  await writeFile(join(root, part), "xx");
  transfer.mockImplementation(async (_url, options) =>
    new Headers(options?.headers).has("range") ? rest() : new Response(new Uint8Array(archive.length)),
  );
  await expect(runtime.provision()).resolves.toMatchObject({ failure: { code: "integrity" } });
  expect(await readdir(root)).toEqual([]);
});

it("deletes the part of an unfinished download on removal and after a week", async () => {
  const { runtime, root } = await setup();
  await writeFile(join(root, part), archive.slice(0, 2));
  await runtime.inspect();
  expect(await readdir(root)).toEqual([part]);
  const old = new Date(Date.now() - 8 * 24 * 60 * 60_000);
  await utimes(join(root, part), old, old);
  await runtime.inspect();
  expect(await readdir(root)).toEqual([]);

  const file = `${root}-chrome.zip`;
  scratch.push(file);
  await writeFile(file, archive);
  await writeFile(join(root, part), archive.slice(0, 2));
  await runtime.provision({ file });
  expect(await readdir(root)).toEqual([spec.version]);
  await writeFile(join(root, part), archive.slice(0, 2));
  await runtime.remove(async () => {});
  expect(await readdir(root)).toEqual([]);
});

it("drains browser resources before removal and blocks overlapping installation", async () => {
  const { runtime, root, transfer } = await setup();
  await runtime.provision();
  let finishDrain = () => {};
  const drain = new Promise<void>((resolve) => {
    finishDrain = resolve;
  });
  const removal = runtime.remove(() => drain);
  expect(runtime.remove(async () => {})).toBe(removal);
  expect(runtime.view()).toEqual({ phase: "removing" });
  await expect(runtime.provision()).resolves.toEqual({ phase: "removing" });
  await expect(runtime.executable()).rejects.toMatchObject({ code: "cancelled" });
  expect(await readdir(root)).toEqual([spec.version]);
  finishDrain();
  await expect(removal).resolves.toEqual({ phase: "missing" });
  expect(await readdir(root)).toEqual([]);
  expect(transfer).toHaveBeenCalledTimes(1);
});

async function addOlderVersion(root: string) {
  await mkdir(join(root, "1.2.3.3", "chrome"), { recursive: true });
  await writeFile(join(root, "1.2.3.3", "chrome", "browser"), "older");
  await writeFile(join(root, "notes.txt"), "not a version");
}

it("deletes older versions once the pinned one is installed, and only version folders", async () => {
  const { runtime, root, transfer } = await setup();
  await addOlderVersion(root);
  transfer.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(runtime.provision()).resolves.toMatchObject({ phase: "failed" });
  expect((await readdir(root)).sort()).toEqual(["1.2.3.3", "notes.txt"]);
  await expect(runtime.provision()).resolves.toMatchObject({ phase: "ready" });
  expect((await readdir(root)).sort()).toEqual([spec.version, "notes.txt"]);
});

it("stays ready when an older version cannot be deleted, and tries again at the next installation", async () => {
  const { runtime, root } = await setup();
  await addOlderVersion(root);
  const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  vi.mocked(rm).mockImplementation(async (path, options) => {
    if (String(path).endsWith("1.2.3.3")) throw new Error("in use");
    return actual.rm(path, options);
  });
  try {
    await expect(runtime.provision()).resolves.toMatchObject({ phase: "ready" });
    expect(await readdir(root)).toContain("1.2.3.3");
  } finally {
    vi.mocked(rm).mockImplementation(actual.rm);
  }
  await expect(runtime.provision()).resolves.toMatchObject({ phase: "ready" });
  expect(await readdir(root)).not.toContain("1.2.3.3");
});

it("removes older versions together with the installed one", async () => {
  const { runtime, root } = await setup();
  await runtime.provision();
  await addOlderVersion(root);
  await expect(runtime.remove(async () => {})).resolves.toEqual({ phase: "missing" });
  expect(await readdir(root)).toEqual(["notes.txt"]);
});

it("keeps the runtime when owned browser cleanup fails and allows removal to be retried", async () => {
  const { runtime, root } = await setup();
  await runtime.provision();
  await runtime.remove(async () => {
    throw new Error("Owned browser cleanup failed");
  });
  expect(runtime.view()).toEqual({ phase: "failed", failure: "cleanup" });
  expect(await readdir(root)).toEqual([spec.version]);
  await expect(runtime.remove(async () => {})).resolves.toEqual({ phase: "missing" });
});

it("reports an interrupted transfer with recovery instructions and no published files", async () => {
  const { runtime, root } = await setup(
    vi.fn<typeof fetch>().mockRejectedValue(new TypeError("transfer interrupted")),
  );
  await expect(runtime.provision()).resolves.toMatchObject({
    phase: "failed",
    failure: { code: "download", recovery: expect.any(String) },
  });
  expect(await readdir(root)).toEqual([]);
});

it("surfaces failed staging cleanup during shutdown even if download was cancelled", async () => {
  const transfer = vi.fn<typeof fetch>((_url, options) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(archive.slice(0, 2));
        options?.signal?.addEventListener("abort", () => controller.error(options.signal?.reason), {
          once: true,
        });
      },
    });
    return Promise.resolve(new Response(body));
  });
  const { runtime } = await setup(transfer);
  const installation = runtime.provision();
  await vi.waitFor(() => expect(runtime.status()).toMatchObject({ phase: "downloading", received: 2 }));
  vi.mocked(rm).mockRejectedValueOnce(Object.assign(new Error("Access refused"), { code: "EPERM" }));
  await expect(runtime.cancel()).rejects.toMatchObject({ code: "cleanup" });
  const failed = await installation;
  expect(failed).toMatchObject({ phase: "failed", failure: { code: "cleanup" } });
  await expect(runtime.inspect()).resolves.toEqual(failed);
  vi.mocked(rm).mockRejectedValueOnce(Object.assign(new Error("Access refused"), { code: "EPERM" }));
  await expect(runtime.shutdown()).rejects.toMatchObject({ code: "cleanup" });
});

it("installs from a picked archive without any network request and keeps a verified runtime", async () => {
  const transfer = vi.fn<typeof fetch>(async () => {
    throw new Error("network used");
  });
  const { runtime, root } = await setup(transfer);
  const file = `${root}-chrome.zip`;
  scratch.push(file);
  await writeFile(file, archive);
  const phases: string[] = [];
  const installation = runtime.provision({ file });
  phases.push(runtime.status().phase);
  await expect(installation).resolves.toEqual({ phase: "ready", version: spec.version });
  expect(phases).toEqual(["verifying"]);
  expect(await readFile(await runtime.executable(), "utf8")).toBe("executable");
  expect(await readdir(root)).toEqual([spec.version]);
  await rm(file);
  await expect(runtime.provision({ file })).resolves.toEqual({ phase: "ready", version: spec.version });
  expect(transfer).not.toHaveBeenCalled();
});

it("refuses a picked archive that differs from the pin and reports an unreadable one", async () => {
  const transfer = vi.fn<typeof fetch>(async () => {
    throw new Error("network used");
  });
  const { runtime, root } = await setup(transfer);
  const file = `${root}-chrome.zip`;
  scratch.push(file);
  const changed = archive.slice();
  changed[changed.length - 1] = (changed.at(-1) ?? 0) ^ 1;
  await writeFile(file, changed);
  await expect(runtime.provision({ file })).resolves.toMatchObject({
    phase: "failed",
    failure: { code: "integrity" },
  });
  await writeFile(file, archive.slice(0, archive.length - 1));
  await expect(runtime.provision({ file })).resolves.toMatchObject({ failure: { code: "integrity" } });
  await writeFile(file, new Uint8Array([...archive, 0]));
  await expect(runtime.provision({ file })).resolves.toMatchObject({ failure: { code: "integrity" } });
  await rm(file);
  await expect(runtime.provision({ file })).resolves.toMatchObject({ failure: { code: "storage" } });
  expect(await readdir(root)).toEqual([]);
  await expect(runtime.executable()).rejects.toMatchObject({ code: "runtime-missing" });
  expect(transfer).not.toHaveBeenCalled();
});
