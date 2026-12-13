import { mkdir, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { sha256, software } from "../identity.mjs";
import { extract, families, snapshot } from "./extract.mjs";

const versionSchema = z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
export const keyOf = (row) => [row.family, row.platform, row.subject].join(" · ");
const byKey = (a, b) => keyOf(a).localeCompare(keyOf(b), "en");
const byVersion = (a, b) => a.localeCompare(b, "en", { numeric: true });
const load = async (file) => JSON.parse(await readFile(file, "utf8"));
function unique(rows) {
  if (new Set(rows.map(keyOf)).size !== rows.length) throw Error("Duplicate series in selection");
  return rows.sort(byKey);
}

export async function selection(file, version, root = software) {
  const inputs = z
    .array(z.string().regex(/^[a-z-]+\/\d{4}-\d\d-\d\d_\d{6}_[a-z0-9._-]+$/))
    .nonempty()
    .parse(await load(file));
  const rows = [];
  for (const input of inputs) {
    const [family, id] = input.split("/");
    if (!families.includes(family)) throw Error("Unknown family");
    const path = resolve(root, "evaluation-outputs", input, "run.json");
    if ((await realpath(path)) !== path) throw Error("Use a local run file");
    try {
      rows.push(extract(family, id, await readFile(path), version));
    } catch (error) {
      throw Error(`${input}: ${error.message}`);
    }
  }
  return unique(rows);
}

const folder = (root, family) => join(root, "evaluators", family, "baselines");
function filename(row) {
  const slug = row.subject
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .slice(0, 60);
  return `${row.platform}-${slug}-${sha256(keyOf(row)).slice(0, 10)}.json`;
}
export async function catalog(root = software) {
  const releases = new Map();
  for (const family of families) {
    const dir = folder(root, family);
    const entries = await readdir(dir, { withFileTypes: true }).catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    for (const entry of entries) {
      if (!entry.isDirectory() || !versionSchema.safeParse(entry.name).success) continue;
      const location = join(dir, entry.name);
      for (const file of await readdir(location, { withFileTypes: true })) {
        if (!file.name.endsWith(".json")) continue;
        if (!file.isFile()) throw Error("Expected a regular reference file");
        const row = snapshot.parse(await load(join(location, file.name)));
        if (row.family !== family || filename(row) !== file.name) throw Error("Wrong baseline identity");
        if (!releases.has(entry.name)) releases.set(entry.name, []);
        releases.get(entry.name).push(row);
      }
    }
  }
  return [...releases]
    .sort(([a], [b]) => byVersion(a, b))
    .map(([version, rows]) => ({ version, rows: unique(rows) }));
}

export async function promote({ version, rows, accept }, root = software) {
  versionSchema.parse(version);
  if (version !== (await load(join(root, "src/apps/desktop/package.json"))).version)
    throw Error("Expected current VERA version");
  const previous = await catalog(root);
  if (previous.length && byVersion(previous.at(-1).version, version) > 0)
    throw Error("Version older than the latest snapshot");
  const batch = unique(z.array(snapshot).nonempty().parse(rows));
  const existing = previous.find((r) => r.version === version);
  if (existing) unique([...existing.rows, ...batch]);
  const used = new Set(previous.flatMap((r) => r.rows.map((row) => row.sourceHash)));
  for (const row of batch) {
    if (used.has(row.sourceHash)) throw Error("Already promoted source");
    used.add(row.sourceHash);
  }
  const token = sha256(JSON.stringify({ version, rows: batch }));
  if (accept === undefined) return token;
  if (token !== accept) throw Error("Selection changed or invalid approval digest");
  for (const family of new Set(batch.map((row) => row.family))) {
    const dir = folder(root, family);
    await mkdir(dir, { recursive: true });
    if ((await realpath(dir)) !== resolve(dir)) throw Error("Unexpected baseline directory");
    const target = join(dir, version);
    await mkdir(target, { recursive: true });
    if ((await realpath(target)) !== resolve(target)) throw Error("Unexpected version directory");
  }
  for (const row of batch) {
    const output = join(folder(root, row.family), version, filename(row));
    await writeFile(output, `${JSON.stringify(row, null, 2)}\n`, { flag: "wx" });
  }
  return token;
}
