import { lstat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import {
  advancedSettings,
  formatArtifactRef,
  formatLineRef,
  parseArtifactRef,
  parseLineRef,
  portableArtifactName,
  veraError,
} from "@vera/shared";
import { z } from "zod";
import type { ToolContext, ToolDefinition } from "./context.js";
import { toolLimit, toolPathGuard } from "./context.js";
import { entryDisappeared } from "./discovery.js";
import { readWindow } from "./read-window.js";

type Line = { line: number; text: string };

/**
 * A page whose serialized result exceeds the Tool result size would be cut by the registry, which can not
 * know where a clipped line continues. The page is fitted here instead: trailing lines are dropped, and a
 * single line too long on its own is clipped, with nextOffset naming that line and nextColumn the
 * character (counted from 1 in code points) its rest starts at.
 */
function fitPage<T extends Record<string, unknown>>(
  lines: readonly Line[],
  clipped: boolean,
  offset: number,
  column: number,
  cap: number,
  build: (lines: readonly Line[], next: { offset?: number; column?: number }, cut: boolean) => T,
): T {
  const page = (kept: readonly Line[], lineClipped: boolean, cut: boolean) => {
    const last = kept.at(-1);
    const start = (line: number) => (line === offset ? column : 1);
    return build(
      kept,
      !last
        ? {}
        : lineClipped
          ? { offset: last.line, column: start(last.line) + Array.from(last.text).length }
          : { offset: last.line + 1 },
      cut,
    );
  };
  const fits = (value: object) => JSON.stringify(value).length <= cap;
  const whole = page(lines, clipped, false);
  if (!Number.isFinite(cap) || fits(whole) || !lines.length) return whole;
  let low = 1;
  let high = lines.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(page(lines.slice(0, middle), false, true))) low = middle;
    else high = middle - 1;
  }
  if (high >= 1 && fits(page(lines.slice(0, low), false, true)))
    return page(lines.slice(0, low), false, true);
  const first = lines[0] as Line;
  const characters = Array.from(first.text);
  const clip = (count: number) => [{ line: first.line, text: characters.slice(0, count).join("") }];
  low = 1;
  high = characters.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(page(clip(middle), true, true))) low = middle;
    else high = middle - 1;
  }
  // When not even one character fits, the registry's own bound applies.
  return high >= 1 ? page(clip(low), true, true) : whole;
}

async function readArtifact(
  host: NonNullable<ToolContext["artifacts"]>,
  path: string,
  offset: number,
  column: number,
  limit: number,
  maxChars: number,
  cap: number,
  signal: AbortSignal,
) {
  // The name as it was saved: with the spaces or accents it was asked for, or in another letter case.
  const asked = path.slice("artifact:".length);
  const name = parseArtifactRef(path)?.name ?? portableArtifactName(asked);
  if (!name) throw Error("Use artifact:<name> with a name artifact_list or artifact_save returned.");
  signal.throwIfAborted();
  const artifact = await host.store.openNamed(host.sessionId, name, signal).catch((error: unknown) => {
    if ((error as { code?: unknown } | undefined)?.code !== "NOT_FOUND") throw error;
    throw Error(`There is no artifact ${name} in this session. Call artifact_list to see the saved ones.`);
  });
  const { content, sha256 } = artifact;
  const lines = content.split(/\r\n|[\r\n]/);
  if (lines.at(-1) === "") lines.pop();
  const selected: Line[] = [];
  let index = offset - 1;
  let remaining = maxChars;
  let lineClipped = false;
  for (const whole of lines.slice(index, index + limit)) {
    const line =
      index === offset - 1 && column > 1
        ? Array.from(whole)
            .slice(column - 1)
            .join("")
        : whole;
    const prefix = `${index + 1}: `;
    const available = remaining - (selected.length ? 1 : 0);
    if (prefix.length + line.length > available) {
      if (selected.length === 0) {
        selected.push({
          line: index + 1,
          text: line.slice(0, available - prefix.length).replace(/[\uD800-\uDBFF]$/, ""),
        });
        lineClipped = true;
      }
      break;
    }
    selected.push({ line: index + 1, text: line });
    remaining = available - prefix.length - line.length;
    index++;
  }
  signal.throwIfAborted();
  return fitPage(selected, lineClipped, offset, column, cap, (kept, next, cut) => ({
    text: kept.map(({ line, text }) => `${line}: ${text}`).join("\n"),
    totalLines: lines.length,
    truncated: cut || lineClipped || index < lines.length,
    ...(next.column !== undefined ? { lineClipped: true } : {}),
    ...(next.offset !== undefined && next.offset <= lines.length ? { nextOffset: next.offset } : {}),
    ...(next.column !== undefined ? { nextColumn: next.column } : {}),
    ref: formatArtifactRef(artifact.name),
    sha256,
  }));
}

export const readTool: ToolDefinition = {
  name: "read",
  class: "read",
  description:
    "Read numbered text from a workbench file or exact current-session artifact:<name>. Continue at nextOffset (and column nextColumn) when present; lineClipped means the last line is partial; growing means the file was being appended to, so read again for newer lines. Every read returns the whole file's SHA-256; a binary file (firmware image, flash backup) returns binary, bytes and sha256 instead of text, so use read to hash a file; asText reads a single-byte text reported as binary. Text is detected as UTF-8, UTF-16 with a BOM, or else Windows-1252; encoding in the result names it when it is not UTF-8. For another encoding (a Cyrillic or Greek text) pass encoding, a label such as windows-1251, iso-8859-7 or utf-16le; edit and write then keep it, for UTF-16 and single-byte encodings. Use read_doc for PDFs.",
  params: z.strictObject({
    path: z
      .string()
      .min(1)
      .describe("Workbench-relative file path or exact current-session artifact reference."),
    offset: z.number().int().min(1).optional().describe("First line to read, starting at 1."),
    // Up to the setting's largest value; the session's Read window lines caps it (REQ-FUNC-150dcb0b).
    limit: z
      .number()
      .int()
      .min(1)
      .max(advancedSettings.readLines.max)
      .optional()
      .describe("Number of lines to read."),
    column: z.number().int().min(1).optional().describe("First character of the first line, from 1."),
    asText: z.boolean().optional(),
    encoding: z
      .string()
      .min(1)
      .optional()
      .describe("Decode the text with this encoding label instead of detecting it; implies asText."),
  }),
  async execute(ctx, raw, signal) {
    const args = readTool.params.parse(raw) as {
      path: string;
      offset?: number;
      limit?: number;
      column?: number;
      asText?: boolean;
      encoding?: string;
    };
    // The decoder's own name for the label (cp1251 is windows-1251), or a sentence for an unknown one (M14).
    let chosen: string | undefined;
    if (args.encoding !== undefined)
      try {
        chosen = new TextDecoder(args.encoding).encoding;
      } catch {
        throw Error(
          `Unknown encoding "${args.encoding}". Use a label such as windows-1251, windows-1250, iso-8859-7, shift_jis or utf-16le.`,
        );
      }
    const offset = args.offset ?? 1;
    const column = args.column ?? 1;
    const lines = toolLimit(ctx, "readLines");
    const limit = Math.min(args.limit ?? lines, lines);
    const maxChars = toolLimit(ctx, "readChars");
    if (args.path.startsWith("artifact:")) {
      if (!ctx.artifacts) throw veraError("NOT_FOUND");
      return readArtifact(
        ctx.artifacts,
        args.path,
        offset,
        column,
        limit,
        maxChars,
        toolLimit(ctx, "toolResultChars"),
        signal,
      );
    }
    const guard = await toolPathGuard(ctx, true, { allowRunLogs: true });
    const target = await guard.resolve(args.path);
    if (/\.pdf$/i.test(target.relative))
      throw Error(
        "Use read_doc to read PDF documents. A PDF that read_doc reports as not indexed cannot be read yet: tell the user to add its folder under Edit workbench > Documents, or wait for indexing to finish.",
      );
    // A missing path or a folder gets its own sentence: the system error names neither, and carries the
    // absolute path of the workbench.
    const missing = () => Error(`File not found: ${args.path}. Check the path with list or glob.`);
    const entry = await lstat(target.absolute).catch((error) => {
      if (entryDisappeared(error)) throw missing();
      throw error;
    });
    if (entry.isDirectory()) throw Error(`${args.path} is a folder. Use list to see its entries.`);
    const file = await readWindow(guard, args.path, offset, limit, signal, {
      maxChars,
      allowGrowth: true,
      describeBinary: true,
      column,
      ...(args.asText || chosen ? { asText: true } : {}),
      ...(chosen ? { encoding: chosen } : {}),
    }).catch((error) => {
      // Deleted between the check and the read.
      if (entryDisappeared(error)) throw missing();
      throw error;
    });
    // A firmware image, backup or archive has no lines: its size and hash identify it. No edit fingerprint is kept,
    // since text tools never change a binary file.
    if (file.binary) {
      guard.assertAuthorized();
      return {
        ...(isAbsolute(file.target.relative) ? { path: file.target.relative } : {}),
        binary: true,
        bytes: file.size,
        sha256: file.sha256,
        ...(file.growing ? { growing: true } : {}),
        // Named only in the tool description, the option was not tried for a short cp1252 note.
        ...(file.maybeText
          ? { note: "No NUL bytes: this may be text in a single-byte encoding. Read it with asText: true." }
          : {}),
      };
    }
    // A clipped line after others is left for the next page, where it starts whole.
    const deferClippedLine = file.lineClipped && file.selected.length > 1;
    const selected = deferClippedLine ? file.selected.slice(0, -1) : file.selected;
    // What the text was decoded as; UTF-8 goes unnamed. "latin1" is the Windows-1252 fallback.
    const encoding = chosen ?? (file.encoding === "latin1" ? "windows-1252" : file.encoding);
    guard.assertAuthorized();
    // edit and write keep the encoding the text was read in.
    ctx.lastReads.set(file.target.key, {
      sha256: file.sha256,
      mtimeMs: file.mtimeMs,
      ...(args.asText || chosen ? { asText: true } : {}),
      ...(encoding !== "utf-8" ? { encoding } : {}),
    });
    return fitPage(
      selected,
      file.lineClipped && !deferClippedLine,
      offset,
      column,
      toolLimit(ctx, "toolResultChars"),
      (kept, next, cut) => {
        const end = kept.at(-1)?.line;
        const ref =
          end &&
          (!isAbsolute(file.target.relative) || parseLineRef(`${file.target.relative}#L${offset}-L${end}`))
            ? formatLineRef({ path: file.target.relative, start: offset, end })
            : undefined;
        return {
          text: kept.map((line) => `${line.line}: ${line.text}`).join("\n"),
          ...(isAbsolute(file.target.relative) ? { path: file.target.relative } : {}),
          ...(encoding !== "utf-8" ? { encoding } : {}),
          totalLines: file.totalLines,
          truncated: cut || file.truncated,
          ...(next.column !== undefined ? { lineClipped: true } : {}),
          ...(file.growing ? { growing: true } : {}),
          ...(next.offset !== undefined && next.offset <= file.totalLines ? { nextOffset: next.offset } : {}),
          ...(next.column !== undefined ? { nextColumn: next.column } : {}),
          ...(ref ? { ref } : {}),
          sha256: file.sha256,
        };
      },
    );
  },
};
