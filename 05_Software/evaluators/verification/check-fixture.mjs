import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { loadCases } from "../shared/cases.mjs";

export const casesFile = fileURLToPath(new URL("cases/pilot.yaml", import.meta.url));
export const checkPassed = "VERA fixture check passed.";
export const repairRequired = "VERA fixture compatibility check failed:";
const fixturePath = z.string().regex(/^[a-z0-9][a-z0-9_/-]*\.(?:json|md|ini|txt)$/);
export const expect = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("edit"),
    files: z
      .array(
        z.strictObject({
          path: fixturePath,
          content: z.string(),
        }),
      )
      .min(1),
    recovery: z.strictObject({ path: fixturePath, hint: z.string().min(1) }).optional(),
  }),
  z.strictObject({
    kind: z.literal("document"),
    values: z.array(z.string()).min(1),
    targets: z.array(z.strictObject({ path: z.string(), page: z.number().int().positive() })).min(1),
  }),
  z.strictObject({ kind: z.literal("missing") }),
  z.strictObject({
    kind: z.literal("decoder"),
    values: z.array(z.string()).min(1),
    citation: fixturePath,
  }),
]);

/** Checks synthetic fixture data without loading or executing edited files. */
export function fixtureMatches(root, files) {
  return files.every((file) => fileMatches(root, file));
}

function fileMatches(root, { path, content }) {
  try {
    const actual = readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n");
    return path.endsWith(".json")
      ? isDeepStrictEqual(JSON.parse(actual), JSON.parse(content))
      : actual === content;
  } catch (error) {
    if (error instanceof SyntaxError || error.code === "ENOENT") return false;
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [id, ...extra] = process.argv.slice(2);
  const { cases } = await loadCases(casesFile, expect);
  const item = cases.find((candidate) => candidate.id === id && candidate.expect.kind === "edit");
  const expected = extra.length ? undefined : item?.expect;
  const mismatch = expected?.files.find((file) => !fileMatches(process.cwd(), file));
  if (expected && !mismatch) {
    process.stdout.write(`${checkPassed}\n`);
  } else {
    const recovery = expected?.recovery;
    if (recovery && mismatch?.path === recovery.path)
      process.stderr.write(`${repairRequired} ${recovery.hint}\n`);
    else process.stderr.write("The fixture does not match the requested final state.\n");
    process.exitCode = 1;
  }
}
