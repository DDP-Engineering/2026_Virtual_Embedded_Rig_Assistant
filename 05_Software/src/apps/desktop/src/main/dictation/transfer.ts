import { fetchDependencyArchive } from "@vera/core";
import type { DictationDownloadFailure } from "@vera/shared";
import type { DictationModelFile, DictationModelSpec } from "./catalog.js";

export class ModelDownloadError extends Error {
  constructor(readonly failure: DictationDownloadFailure) {
    super(failure);
  }
}

export function hasFileError(error: unknown, ...codes: string[]): boolean {
  return (
    error instanceof Error && "code" in error && typeof error.code === "string" && codes.includes(error.code)
  );
}

const artifactOrigin = "https://huggingface.co";
const downloadOrigins = new Set([
  artifactOrigin,
  "https://us.aws.cdn.hf.co",
  "https://cas-bridge.xethub.hf.co",
]);

async function openArtifact(
  url: URL,
  headers: Record<string, string>,
  signal: AbortSignal,
  transfer: typeof fetch,
): Promise<Response> {
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (!downloadOrigins.has(url.origin) || url.username || url.password) break;
    const response = await transfer(url, { headers, signal, redirect: "manual", credentials: "omit" });
    const location = response.headers.get("location");
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();
    if (!location) break;
    url = new URL(location, url);
  }
  throw new ModelDownloadError("network");
}

/** Downloads one model file into `destination`; `partials` keeps the bytes of an interrupted transfer. */
export async function downloadModelFile(
  spec: DictationModelSpec,
  file: DictationModelFile,
  destination: string,
  partials: string,
  signal: AbortSignal,
  transfer: typeof fetch,
  progress: (received: number) => void,
): Promise<void> {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(30 * 60 * 1000)]);
  const url = new URL(
    `/${spec.repository}/resolve/${spec.revision}/${file.path}?download=true`,
    artifactOrigin,
  );
  let problem: Awaited<ReturnType<typeof fetchDependencyArchive>>;
  try {
    problem = await fetchDependencyArchive(
      { url: url.href, sha256: file.sha256, bytes: file.bytes },
      destination,
      (_url, init) => openArtifact(url, init.headers ?? {}, requestSignal, transfer),
      requestSignal,
      { partials, progress },
    );
  } catch (error) {
    if (requestSignal.aborted && !signal.aborted) throw new ModelDownloadError("network");
    throw error;
  }
  if (problem) throw new ModelDownloadError(problem === "sha256" ? "integrity" : "network");
}
