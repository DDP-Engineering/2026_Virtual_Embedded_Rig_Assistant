import { advancedSettings } from "@vera/shared";
import { z } from "zod";
import type { GrepMatch } from "../ports.js";
import { type ToolDefinition, toolExcludedRoots, toolLimit, toolPathGuard } from "./context.js";

export const grepParams = z.strictObject({
  pattern: z.string().min(1).describe("JavaScript regular expression, matched per line."),
  path: z.string().min(1).optional().describe("Folder or single file to search; default is the workbench."),
  glob: z
    .string()
    .min(1)
    .optional()
    .describe("File name filter, including when path selects one file. Examples are *.log and src/**/*.c."),
  ignoreCase: z.boolean().optional(),
  context: z.number().int().min(0).max(5).optional().describe("Lines shown before and after each match."),
  output: z
    .enum(["content", "files", "count"])
    .optional()
    .describe(
      "content: matching lines (default); files: matching paths; count: complete matching-line totals per file.",
    ),
  // Up to the setting's largest value; the session's Grep results caps it (REQ-FUNC-0df8e905).
  maxResults: z
    .number()
    .int()
    .min(1)
    .max(advancedSettings.grepResults.max)
    .optional()
    .describe(
      "Maximum matching lines for content, or matching files for files and count. Capped by the Grep results setting (500 by default); a larger value is lowered to it.",
    ),
});
export const grepTool: ToolDefinition = {
  name: "grep",
  class: "read",
  description:
    "Search allowed text files with a JavaScript regex. path is a folder or one file; glob filters names (*.log matches at any depth). skippedFiles counts files not searched because they are too large or binary. truncated means more may exist: reason timeout says the search stopped at the time limit; found and returned say how many matches were found and how many fit the result, and note says how to narrow the search.",
  params: grepParams,
  async execute(ctx, raw, signal) {
    const parsed = grepParams.parse(raw);
    if (!ctx.workers) throw Error("Grep worker host is unavailable.");
    const results = toolLimit(ctx, "grepResults");
    const args = { ...parsed, maxResults: Math.min(parsed.maxResults ?? results, results) };
    const guard = await toolPathGuard(ctx, true, { allowRunLogs: true });
    guard.assertAuthorized();
    const result = await ctx.workers.run(
      {
        kind: "grep",
        root: ctx.root,
        args,
        maxFileBytes: toolLimit(ctx, "grepFileMB") * 1024 * 1024,
        excludedRoots: toolExcludedRoots(ctx),
        additionalRoots: guard.additionalRoots,
        ...(guard.scope === "filesystem" ? { scope: "filesystem" as const } : {}),
      },
      signal,
    );
    guard.assertAuthorized();
    if (result.error) throw Error(result.error);
    if (result.reason === "aborted") throw Error("Grep aborted.");
    const metadata = {
      truncated: result.truncated,
      ...(result.reason ? { reason: result.reason } : {}),
      ...(result.skipped ? { skippedFiles: result.skipped } : {}),
      // A retry stops at the same place: only a narrower search reaches the files after it.
      ...(result.reason === "timeout"
        ? {
            note: `Stopped at the time limit${result.searchedThrough ? ` after searching up to ${result.searchedThrough}` : ""}; files are searched in path order. Narrow path or glob to search the rest.`,
          }
        : {}),
    };
    if (parsed.output === "files")
      return { paths: (result.files ?? []).map((file) => file.path), ...metadata };
    if (parsed.output === "count") return { counts: result.files ?? [], ...metadata };
    return fitMatches(result.matches ?? [], metadata, args.maxResults, toolLimit(ctx, "toolResultChars"));
  },
};

/**
 * Keeps the leading matches that fit the tool result size, and says how many were found and how many
 * are returned, so the model narrows the search instead of reading a silently shortened list (H4).
 * The first match is always kept; the result bound shortens its text if it alone is too long.
 */
function fitMatches(
  matches: readonly GrepMatch[],
  metadata: { truncated: boolean | undefined } & Record<string, unknown>,
  maxResults: number,
  limit: number,
) {
  const found = matches.length;
  const limited = found >= maxResults;
  const note = (returned: number) =>
    limited
      ? `Returned ${returned} of the first ${found} matches; the search stopped at ${maxResults} matches, so more may exist. Narrow pattern, path or glob, or use output "count" for totals per file.`
      : `Returned ${returned} of ${found} matches; the rest did not fit the tool result size. Narrow pattern, path or glob, or use output "count" for totals per file.`;
  // A search stopped at the time limit keeps saying so beside the count.
  const notes = (returned: number) =>
    typeof metadata.note === "string" ? `${note(returned)} ${metadata.note}` : note(returned);
  if (!limited && JSON.stringify({ matches, ...metadata }).length <= limit) return { matches, ...metadata };
  // Measured with the largest counts, so the final note and numbers are never longer than reserved.
  let remaining =
    limit - JSON.stringify({ matches: [], ...metadata, found, returned: found, note: notes(found) }).length;
  let returned = 0;
  for (const match of matches) {
    remaining -= JSON.stringify(match).length + (returned ? 1 : 0);
    if (returned && remaining < 0) break;
    returned++;
  }
  return {
    matches: matches.slice(0, returned),
    ...metadata,
    truncated: metadata.truncated || limited || returned < found,
    found,
    returned,
    note: notes(returned),
  };
}
