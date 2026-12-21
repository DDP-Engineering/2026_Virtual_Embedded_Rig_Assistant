export function lineEndingMatches(text: string, search: string): { start: number; end: number }[] {
  const flat = text.replace(/\r\n/g, "\n");
  const needle = search.replace(/\r\n/g, "\n");
  if (!needle) return [];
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

export function exactMatches(text: string, search: string): { start: number; end: number }[] {
  const matches: { start: number; end: number }[] = [];
  if (!search) return matches;
  for (let found = text.indexOf(search); found >= 0; found = text.indexOf(search, found + search.length))
    matches.push({ start: found, end: found + search.length });
  return matches;
}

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
    const own = /\r?\n/.exec(text.slice(end))?.[0];
    output += text.slice(previous, start);
    output += lines
      .map((line, index) =>
        index === lines.length - 1 ? line : line + (endings[index] ?? endings.at(-1) ?? own ?? dominant),
      )
      .join("");
    previous = end;
  }
  return output + text.slice(previous);
}
