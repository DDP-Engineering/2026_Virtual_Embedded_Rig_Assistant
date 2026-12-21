import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const software = fileURLToPath(new URL("../../05_Software/", import.meta.url));

export const softwareRequire = createRequire(join(software, "package.json"));

export function importSoftware(specifier) {
  return import(pathToFileURL(softwareRequire.resolve(specifier)).href);
}
