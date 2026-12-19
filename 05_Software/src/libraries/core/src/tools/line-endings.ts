/**
 * The non-overlapping matches of `search` in `text` with CRLF and LF taken as the same line break, as
 * ranges of `text`. edit uses it when neither the exact text nor its CRLF form matches: a passage of a
 * file with mixed line endings that crosses from CRLF lines into LF lines.
 */
export function lineEndingMatches(text: string, search: string): { start: number; end: number }[] {
  const flat = text.replace(/\r\n/g, "\n");
  const needle = search.replace(/\r\n/g, "\n");
  if (!needle) return [];
  // Where each character of the flat text starts in the original text.
  const at = new Int32Array(flat.length + 1);
  let source = 0;
  for (let index = 0; index < flat.length; index++) {
    at[index] = source;
    source += flat.charCodeAt(index) === 10 && text.charCodeAt(source) === 13 ? 2 : 1;
  }
  at[flat.length] = source;
  const matches: { start: number; end: number }[] = [];
  for (let found = flat.indexOf(needle); found >= 0; found = flat.indexOf(needle, found + needle.length))
    matches.push({ start: at[found] ?? 0, end: at[found + needle.length] ?? text.length });
  return matches;
}

/**
 * Replaces the given ranges. The n-th line break of the replacement takes the ending of the n-th line it
 * replaces; one beyond those takes the last ending of the replaced text. Text outside the ranges is kept
 * as it is.
 */
export function replaceKeepingLineEndings(
  text: string,
  matches: readonly { start: number; end: number }[],
  replacement: string,
): string {
  const lines = replacement.replace(/\r\n/g, "\n").split("\n");
  const crlf = text.match(/\r\n/g)?.length ?? 0;
  const dominant = crlf > (text.match(/\n/g)?.length ?? 0) - crlf ? "\r\n" : "\n";
  let output = "";
  let previous = 0;
  for (const { start, end } of matches) {
    const endings = text.slice(start, end).match(/\r?\n/g) ?? [];
    output += text.slice(previous, start);
    output += lines
      .map((line, index) =>
        index === lines.length - 1 ? line : line + (endings[index] ?? endings.at(-1) ?? dominant),
      )
      .join("");
    previous = end;
  }
  return output + text.slice(previous);
}
