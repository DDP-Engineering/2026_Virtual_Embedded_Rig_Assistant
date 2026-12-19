import { isAbsolute } from "node:path";
import { parentPort } from "node:worker_threads";
import { decodeRegisterArgsSchema, formatLineRef, parseLineRef } from "@vera/shared";
import type { GrepFileResult, GrepMatch, WorkerTask } from "../ports.js";
import { PathGuard } from "../workbench/path-guard.js";
import { decodeCp1252, isBinary, utf16Bom, validUtf8 } from "./binary.js";
import { discoverFilePaths, inspectDiscoveredFile, resolveDiscoveryPath } from "./discovery.js";
import { readFilePrefix, readGuardedFile, textLines } from "./files.js";
import { grepParams } from "./grep.js";
import { LogFailure } from "./log-failure.js";

/** The sample `isBinary` classifies; files up to this size are simply read. */
const SNIFF_BYTES = 8192;
/** Candidates inspected at once; the same batch size as file discovery. */
const CLASSIFY_BATCH = 16;
/** Characters returned of a matching line, and of each context line. */
const MATCH_CHARS = 16_000;
const CONTEXT_CHARS = 2_000;
/** Characters kept before the match when a long matching line is cut. */
const BEFORE_MATCH = 1_000;

/**
 * The returned part of a matching line. A longer line (minified JSON, a hex record, a one-line log) is
 * cut around the match, which can lie past the first characters; `column` and `lineChars` say it is a
 * part. The text itself stays as in the file, so it can be copied into edit.
 */
function lineWindow(line: string, regex: RegExp): { text: string; column?: number; lineChars?: number } {
  if (line.length <= MATCH_CHARS) return { text: line };
  const at = regex.exec(line)?.index ?? 0;
  const start = Math.max(0, Math.min(at - BEFORE_MATCH, line.length - MATCH_CHARS));
  return { text: line.slice(start, start + MATCH_CHARS), column: start + 1, lineChars: line.length };
}

/** Dedicated task entry, bundled independently by each host; never called by main-thread tools. */
async function execute(task: WorkerTask) {
  const port = parentPort;
  if (!port) throw Error("Grep requires a dedicated worker.");
  try {
    if (task.kind === "parse_log") {
      const { scanLog } = await import("./parse-log-worker.js");
      const value = await scanLog(
        task.root,
        task.args,
        (value) => port.postMessage({ type: "checkpoint", value }),
        task.excludedRoots,
        task.scope,
      );
      port.postMessage({ type: "done", value });
      return;
    }
    if (task.kind === "decode_register") {
      const { DecodeFailure, loadDefinition } = await import("./decode-register/definition.js");
      try {
        const { decodeRegister } = await import("./decode-register/decode.js");
        const args = decodeRegisterArgsSchema.parse(task.args);
        const { definition, source } = await loadDefinition(
          task.root,
          args.definitionPath,
          args.expectedSha256,
          task.excludedRoots,
          task.scope,
        );
        port.postMessage({ type: "done", value: decodeRegister(definition, args, source) });
      } catch (error) {
        if (!(error instanceof DecodeFailure)) throw error;
        port.postMessage({
          type: "error",
          failure: { code: error.code, reason: error.reason, message: error.message },
        });
      }
      return;
    }
    const args = grepParams.parse(task.args);
    let regex: RegExp;
    try {
      regex = new RegExp(args.pattern, args.ignoreCase ? "i" : "");
    } catch {
      throw Error("Invalid JavaScript regular expression. Correct the regex pattern.");
    }
    const guard = await PathGuard.create(
      task.root,
      task.root,
      task.scope === "filesystem" ? "filesystem" : "workbench",
      undefined,
      task.excludedRoots,
      task.additionalRoots,
      { allowRunLogs: true },
    );
    const signal = new AbortController().signal;
    const paths = await discoverFilePaths(guard, args.path ?? ".", args.glob ?? "**/*", signal);
    paths.sort((a, b) => a.localeCompare(b));
    const maxResults = args.maxResults ?? 500;
    let returned = 0;
    let truncated = false;
    // Files left unsearched are reported, so "no matches" is never mistaken for "searched and clean".
    let skipped = 0;
    const content = !args.output || args.output === "content";
    const reportedFiles = content ? undefined : new Set<string>();
    const maxFileBytes = task.maxFileBytes ?? 5 * 1024 * 1024;
    // A search of one named file that cannot be searched is an answer the model must not read as "no
    // matches": it says why, and what to use instead. In a folder search such files are only counted.
    const namedFile =
      args.path !== undefined &&
      paths.length === 1 &&
      (await resolveDiscoveryPath(guard, args.path, signal)).info.isFile();
    const megabytes = (bytes: number) => `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
    const unsearchable = (reason: "large" | "binary", size: number) =>
      Error(
        reason === "large"
          ? `This file is ${megabytes(size)}, above the ${megabytes(maxFileBytes)} grep limit. Read it in pages with read (offset and limit), or use parse_log for a log.`
          : "This file is binary; grep searches text files.",
      );
    // Whether a candidate is searched, counted as unsearched (`skip` names why) or dropped. A larger file
    // is classified from its first bytes, so object files, images and archives are never read whole.
    const classify = async (candidate: string) => {
      const file = await inspectDiscoveredFile(guard, candidate, signal);
      if (!file) return undefined;
      if (file.size > maxFileBytes) return { file, skip: "large" as const };
      if (file.size > SNIFF_BYTES)
        try {
          const prefix = await readFilePrefix(file.absolute, SNIFF_BYTES, signal);
          if (!utf16Bom(prefix) && isBinary(prefix)) return { file, skip: "binary" as const };
        } catch {
          return { file, skip: "unreadable" as const };
        }
      return { file, skip: undefined };
    };
    // A searchable file is read in the same batch: one read at a time, 20,001 small files needed 22 s
    // against the 10 s task deadline, and every retry stopped at the same path.
    const load = async (candidate: string) => {
      const item = await classify(candidate);
      if (!item || item.skip) return item;
      try {
        return {
          ...item,
          read: await readGuardedFile(guard, item.file.path, maxFileBytes, signal, { allowGrowth: true }),
        };
      } catch {
        return { ...item, read: undefined };
      }
    };
    // The last file searched, sent after each batch: a search stopped at the deadline says how far it got.
    let searched: string | undefined;
    // Classification and reads run a batch at a time, as file discovery does: a build folder is mostly
    // files to skip, and one at a time their checks alone approached the task deadline. Matching keeps
    // path order.
    search: for (let start = 0; start < paths.length; start += CLASSIFY_BATCH) {
      const batch = await Promise.all(paths.slice(start, start + CLASSIFY_BATCH).map(load));
      if (searched) port.postMessage({ type: "progress", path: searched });
      for (const [offset, item] of batch.entries()) {
        const index = start + offset;
        if (!item || reportedFiles?.has(item.file.path)) continue;
        if (item.skip) {
          if (namedFile && item.skip !== "unreadable") throw unsearchable(item.skip, item.file.size);
          skipped++;
          continue;
        }
        const file = item.file;
        if (!("read" in item) || !item.read) {
          skipped++;
          continue;
        }
        const bytes = item.read.bytes;
        const path = item.read.target.relative;
        searched = path;
        if (reportedFiles?.has(path)) continue;
        const bom = utf16Bom(bytes);
        if (!bom && isBinary(bytes)) {
          if (namedFile) throw unsearchable("binary", file.size);
          skipped++;
          continue;
        }
        let decoded: string;
        try {
          decoded = bom
            ? new TextDecoder(bom, { fatal: true }).decode(bytes)
            : validUtf8(bytes)
              ? bytes.toString("utf8")
              : // As read and edit decode it: Latin-1 turned € and curly quotes into C1 controls, so a
                // search for them failed and a copied line was "not found" by edit.
                decodeCp1252(bytes);
        } catch {
          skipped++;
          continue;
        }
        const lines = textLines(decoded);
        let fileMatches = 0;
        for (let i = 0; i < lines.length; i++) {
          const text = lines[i] ?? "";
          if (!regex.test(text)) continue;
          if (!content) {
            fileMatches++;
            if (args.output === "files") break;
            continue;
          }
          const match: GrepMatch = {
            path,
            line: i + 1,
            ...lineWindow(text, regex),
            ...(!isAbsolute(path) || parseLineRef(`${path}#L${i + 1}-L${i + 1}`)
              ? { ref: formatLineRef({ path, start: i + 1, end: i + 1 }) }
              : {}),
          };
          if (match.lineChars !== undefined) truncated = true;
          const context = args.context;
          if (context)
            match.context = lines.slice(Math.max(0, i - context), i + context + 1).flatMap((line, n) => {
              const number = Math.max(0, i - context) + n + 1;
              if (number === i + 1) return [];
              if (line.length <= CONTEXT_CHARS) return [{ line: number, text: line }];
              truncated = true;
              return [{ line: number, text: line.slice(0, CONTEXT_CHARS), lineChars: line.length }];
            });
          port.postMessage({ type: "partial", match });
          if (++returned >= maxResults) break;
        }
        if (reportedFiles && fileMatches) {
          reportedFiles.add(path);
          const file: GrepFileResult = { path, count: fileMatches };
          port.postMessage({ type: "file", file });
          returned++;
        }
        if (returned >= maxResults) {
          truncated ||= content || index + 1 < paths.length;
          break search;
        }
      }
    }
    port.postMessage({ type: "done", truncated, skipped });
  } catch (error) {
    port.postMessage({
      type: "error",
      error: error instanceof Error ? error.message : "Worker task failed.",
      ...(error instanceof LogFailure
        ? { failure: { code: error.code, reason: error.reason, message: error.message } }
        : {}),
    });
  }
}
if (parentPort)
  parentPort.once("message", (task: WorkerTask) => {
    void execute(task);
  });
