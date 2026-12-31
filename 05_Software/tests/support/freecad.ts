/** Runs the FreeCAD plugin's program and builds models for its test files. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const plugins = new URL("../../plugins/", import.meta.url);
export const source = fileURLToPath(new URL("freecad/", plugins));
export const script = join(source, "scripts", "freecad_tool.py");
export const fixtures = fileURLToPath(new URL("../fixtures/freecad/", import.meta.url));
export const windows = process.platform === "win32";
export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
export const python = (() => {
  const name = process.env.VERA_TEST_PYTHON ?? (windows ? "python" : "python3");
  const found = spawnSync(name, ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" });
  if (found.status !== 0) throw new Error(`These tests need Python 3.11 or newer as ${name}.`);
  return found.stdout.trim();
})();
export const freecad = (() => {
  if (process.env.VERA_TEST_FREECAD) return process.env.VERA_TEST_FREECAD;
  const found = spawnSync(python, ["-I", script, "--version"], { encoding: "utf8" });
  const located = spawnSync(
    python,
    [
      "-I",
      "-c",
      "import sys; sys.path.insert(0, sys.argv[1]); from freecad_support import engine; print(engine.locate().executable)",
      join(source, "scripts"),
    ],
    { encoding: "utf8" },
  );
  return found.status === 0 && located.status === 0 ? located.stdout.trim() : undefined;
})();
const env = (extra: Record<string, string> = {}) => ({
  ...process.env,
  PYTHONDONTWRITEBYTECODE: "1",
  PYTHONIOENCODING: "utf-8",
  ...(freecad ? { VERA_PROGRAM_FREECADCMD: freecad } : {}),
  ...extra,
});
export interface Check {
  id: string;
  status: string;
  detail?: string;
  expected?: unknown;
  measured?: unknown;
}
export interface Diagnostic {
  code: string;
  severity: string;
  object?: string;
  message: string;
}
export interface Result {
  kind: string;
  format: number;
  status: string;
  verdict: string;
  runId: string;
  folder: string;
  errors?: { code: string; path: string; message: string }[];
  checks?: Check[];
  diagnostics?: Diagnostic[];
  [key: string]: unknown;
}
export function run(cwd: string, args: string[], extra: Record<string, string> = {}) {
  const result = spawnSync(python, ["-I", script, ...args], {
    cwd,
    encoding: "utf8",
    env: env(extra),
    timeout: 600_000,
  });
  const doc = result.stdout.trim() ? (JSON.parse(result.stdout) as Result) : undefined;
  return { code: result.status, stderr: result.stderr, stdout: result.stdout, doc: doc as Result };
}
export async function bench() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "vera-freecad-")));
  await cp(fixtures, dir, { recursive: true });
  return dir;
}
export async function folder(dir: string, doc: Result): Promise<Result> {
  return JSON.parse(await readFile(join(dir, doc.folder, "result.json"), "utf8")) as Result;
}
/** Reads a picture the plugin wrote (8-bit RGB, no row filter); places are shares of the width and height. */
export async function picture(path: string) {
  const data = await readFile(path);
  const [width, height] = [data.readUInt32BE(16), data.readUInt32BE(20)];
  const idat = data.indexOf("IDAT");
  const raw = inflateSync(data.subarray(idat + 4, idat + 4 + data.readUInt32BE(idat - 4)));
  const where = (test: (red: number, green: number, blue: number) => boolean, inner = 0) => {
    const found = { count: 0, x: 0, y: 0, left: width, right: 0, top: height, bottom: 0 };
    for (let y = Math.ceil(height * inner); y < height * (1 - inner); y++)
      for (let x = Math.ceil(width * inner); x < width * (1 - inner); x++) {
        const at = y * (width * 3 + 1) + 1 + x * 3;
        if (!test(raw[at] as number, raw[at + 1] as number, raw[at + 2] as number)) continue;
        found.count++;
        found.x += x / width;
        found.y += y / height;
        found.left = Math.min(found.left, x);
        found.right = Math.max(found.right, x);
        found.top = Math.min(found.top, y);
        found.bottom = Math.max(found.bottom, y);
      }
    return { ...found, x: found.x / found.count, y: found.y / found.count };
  };
  const drawn = where((red, green, blue) => red + green + blue < 3 * 255);
  return {
    size: [width, height],
    where,
    filled: drawn.count / (width * height),
    width: drawn.right - drawn.left,
    height: drawn.bottom - drawn.top,
  };
}
export const dark = (red: number, green: number, blue: number) => Math.max(red, green, blue) < 60;
/** The second object's colour. */
export const orange = (red: number, _green: number, blue: number) => red > blue + 30;
export const check = (result: Result, id: string) => (result.checks ?? []).find((c) => c.id === id) as Check;
/** The two parts of `two-parts.py` with the values of `two-parts.json`. */
export const holder = 60 * 40 * 5 + Math.PI * 36 * 15 - Math.PI * 9 * 20;
export const cap = 60 * 40 * 3 - Math.PI * 9 * 3;
export function twoParts(dir: string, runId: string, extra: Record<string, string> = {}) {
  const args = ["script", "--script", "two-parts.py", "--new", "two-parts", "--input", "two-parts.json"];
  return run(dir, [...args, "--run-id", runId], extra);
}
export async function variant(dir: string, from: string, to: string, edit: (xml: string) => string) {
  const entries = unzipSync(new Uint8Array(await readFile(join(dir, from))));
  entries["Document.xml"] = strToU8(edit(strFromU8(entries["Document.xml"] as Uint8Array)));
  await writeFile(join(dir, to), zipSync(entries));
}

/** Runs a Python script in FreeCAD that ends by saving a document. */
export async function build(dir: string, name: string, code: string) {
  const end = `
doc.recompute()
doc.saveAs(os.path.abspath("${name}.FCStd"))
sys.stdout.flush()
os._exit(0)
`;
  const start =
    'import os, sys\nimport FreeCAD\nfrom FreeCAD import Placement, Rotation, Vector as V\ndoc = FreeCAD.newDocument("Built")\n';
  await writeFile(join(dir, `${name}.py`), start + code + end);
  const args = ["--safe-mode", `${name}.py`];
  spawnSync(freecad as string, args, { cwd: dir, stdio: "ignore", timeout: 60_000 });
}
