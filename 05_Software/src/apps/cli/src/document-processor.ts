import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createModelDocumentServices, type DocumentLimits, embeddingModelManifestPath } from "@vera/core";
import { packagedResources } from "./resources.js";

/** Locate the local models in the source workspace or beside the installed CLI. */
export function cliResources(): string {
  if (packagedResources) return join(packagedResources, "models");
  let path = dirname(fileURLToPath(import.meta.url));
  while (dirname(path) !== path) {
    const sourceModels = join(path, "src/models");
    if (existsSync(embeddingModelManifestPath(sourceModels))) return sourceModels;
    const installedModels = join(path, "resources/models");
    if (existsSync(embeddingModelManifestPath(installedModels))) return installedModels;
    path = dirname(path);
  }
  throw Error("Local model resources unavailable.");
}
export function createDocumentServices(limits?: () => DocumentLimits, models = cliResources()) {
  return createModelDocumentServices(
    models,
    new URL("./embedding-worker.js", import.meta.url),
    new URL("./pdf-worker.js", import.meta.url),
    limits,
  );
}
