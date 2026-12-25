const TITLE_CHARS = 60;

export function sessionTitle(text: string, limit = TITLE_CHARS): string {
  if (text.length <= limit) return text;
  const room = text.slice(0, limit - 1);
  const space = room.lastIndexOf(" ");
  const kept = space >= (limit * 2) / 3 ? room.slice(0, space) : room;
  return `${kept.replace(/[\uD800-\uDBFF]$/, "").trimEnd()}…`;
}

/** The title with the lowest free number from 2. It replaces the number when `numbered` says that VERA gave one. */
export function branchTitle(title: string, numbered: boolean, taken: ReadonlySet<string>): string {
  if (!title) return "";
  const base = numbered ? title.replace(/ \(\d+\)$/, "") : title;
  for (let number = 2; ; number++) {
    const suffix = ` (${number})`;
    const candidate = `${sessionTitle(base, TITLE_CHARS - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}
