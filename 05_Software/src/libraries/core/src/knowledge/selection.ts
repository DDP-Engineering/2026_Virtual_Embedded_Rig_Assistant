import { type Dirent, lstatSync, readdir, readFileSync } from "node:fs";
import { readdir as listFolder, lstat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { veraError, type WorkbenchConfig } from "@vera/shared";
import picomatch from "picomatch";
import { glob } from "tinyglobby";
import { createGitignoreRules, createIgnoreRules } from "../workbench/ignore.js";
import { PathGuard, validateRelativePath } from "../workbench/path-guard.js";
import { documentKind, documentPatternOptions, documentSelection, missing, sizeLimit } from "./kinds.js";

export function readGitignores(root: string): (path: string) => boolean {
  return createGitignoreRules((folder) => {
    try {
      const path = join(root, folder, ".gitignore");
      const info = lstatSync(path);
      return info.isFile() && !info.isSymbolicLink() ? readFileSync(path, "utf8") : undefined;
    } catch {
      return undefined;
    }
  });
}

export function readIgnorePolicy(
  root: string,
  gitignore: boolean,
): { text: string; ignored: (path: string) => boolean } {
  const git = gitignore ? readGitignores(root) : undefined;
  try {
    const metadata = lstatSync(join(root, ".vera"));
    if (!metadata.isDirectory() || metadata.isSymbolicLink()) throw veraError("DENIED");
    const path = join(root, ".vera/.veraignore");
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink()) throw veraError("DENIED");
    const text = readFileSync(path, "utf8");
    return { text, ignored: createIgnoreRules(text, git) };
  } catch (error) {
    if (missing(error)) return { text: "", ignored: createIgnoreRules("", git) };
    return { text: "denied", ignored: () => true };
  }
}

export function skipEntry(
  rel: string,
  directory: boolean,
  ignored: (path: string) => boolean,
  excluded: (path: string) => boolean,
): boolean {
  if (directory) return ignored(`${rel}/`) || excluded(rel);
  return documentKind(rel) === "other" || ignored(rel);
}

export function prunedListing(root: string, skip: (rel: string, directory: boolean) => boolean) {
  return {
    readdir: ((
      path: string,
      options: { withFileTypes: true },
      callback: (error: NodeJS.ErrnoException | null, entries: Dirent[]) => void,
    ) => {
      readdir(path, options, (error, entries) => {
        if (error) return callback(error, []);
        const base = relative(root, path).split(sep).join("/");
        callback(
          null,
          entries.filter((entry) => !skip(base ? `${base}/${entry.name}` : entry.name, entry.isDirectory())),
        );
      });
    }) as unknown as typeof readdir,
  };
}

export async function ordinaryFile(root: string, guard: PathGuard, path: string) {
  const target = await guard.resolve(path);
  const parts = path.split("/");
  let size = 0;
  for (let n = 1; n <= parts.length; n++) {
    const info = await lstat(join(root, ...parts.slice(0, n)));
    if (info.isSymbolicLink() || (n < parts.length ? !info.isDirectory() : !info.isFile()))
      throw veraError("DENIED");
    size = info.size;
  }
  return { target, size };
}

export interface SelectInput {
  root: string;
  docs: Pick<WorkbenchConfig["docs"], "include" | "exclude" | "gitignore" | "maxFileMB" | "maxFiles"> & {
    maxTextMB?: number;
  };
  signal: AbortSignal;
  unindexed?: (path: string) => void;
}
export function portablePath(path: string): boolean {
  try {
    validateRelativePath(path);
    return true;
  } catch {
    return false;
  }
}
export type SkipReason = "too-large" | "unsupported-name";
export interface Selection {
  paths: { path: string; size: number }[];
  skipped: { path: string; size: number; reason: SkipReason }[];
  retry: boolean;
}
/**
 * Spells the fixed leading folders of a pattern as the disk does. Without letter case tinyglobby
 * finds them however the pattern writes them, but reports them in the pattern's spelling.
 */
async function diskSpelling(root: string, pattern: string): Promise<string> {
  const parts = pattern.split("/");
  let folder = root;
  for (let n = 0; n < parts.length - 1 && !picomatch.scan(parts[n] as string).isGlob; n++) {
    const part = parts[n] as string;
    const names = await listFolder(folder).catch((): string[] => []);
    // A folder with case-sensitive names can hold both spellings: the pattern's own one wins.
    const name = names.includes(part)
      ? part
      : names.find((entry) => entry.toLowerCase() === part.toLowerCase());
    if (!name) break;
    parts[n] = name;
    folder = join(folder, name);
  }
  return parts.join("/");
}
export async function selectDocuments({ root, docs, signal, unindexed }: SelectInput): Promise<Selection> {
  const guard = await PathGuard.create(root);
  const { include, exclude } = documentSelection(docs);
  const { ignored } = readIgnorePolicy(root, docs.gitignore);
  const excluded = picomatch(exclude, documentPatternOptions);
  const patterns = documentPatternOptions.nocase
    ? await Promise.all(include.map((pattern) => diskSpelling(root, pattern)))
    : include;
  const listed = patterns.length
    ? await glob(patterns, {
        cwd: root,
        ignore: exclude,
        dot: true,
        caseSensitiveMatch: !documentPatternOptions.nocase,
        onlyFiles: true,
        followSymbolicLinks: false,
        expandDirectories: false,
        signal,
        fs: prunedListing(root, (rel, directory) => {
          const skip = skipEntry(rel, directory, ignored, excluded);
          if (skip && unindexed && !directory && documentKind(rel) === "other" && !ignored(rel))
            unindexed(rel);
          return skip;
        }),
      })
    : [];
  const paths: Selection["paths"] = [];
  const skipped: Selection["skipped"] = [];
  let retry = false;
  for (const path of listed.sort()) {
    if (signal.aborted) break;
    if (documentKind(path) === "other") continue;
    try {
      const { size } = await ordinaryFile(root, guard, path);
      if (size > sizeLimit(documentKind(path), docs)) skipped.push({ path, size, reason: "too-large" });
      else paths.push({ path, size });
    } catch (error) {
      if (missing(error)) retry = true;
      else if (!portablePath(path)) skipped.push({ path, size: 0, reason: "unsupported-name" });
    }
  }
  return { paths, skipped, retry };
}
