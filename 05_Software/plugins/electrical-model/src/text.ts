// The one text normaliser of the electrical engines (catalog, protection, motor drives, power quality): catalog and
// request texts are compared by their key, so case, spacing, dash variants and separators never decide
// ("AC-3" = "AC3" = "ac 3", "3P" = "3 P", "1 NO + 1 NC" = "1NO+1NC").

/** Lower case, Unicode-compatible, dashes unified and spacing collapsed: the text as shown back. */
export function foldText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‐-―−]/g, "-")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** The comparison key: foldText without spaces, dashes, underscores and dots. */
export function textKey(text: string): string {
  return foldText(text).replace(/[\s\-_.]+/g, "");
}

/** Whether two texts are the same after normalisation. */
export function sameText(a: string, b: string): boolean {
  return textKey(a) === textKey(b);
}

/** A name in camelCase: `rated_current`, `Rated current` and `rated-current` give `ratedCurrent`. */
export function camelName(text: string): string {
  const words = text
    .normalize("NFKC")
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  return words
    .map((word, index) =>
      index === 0 ? word.toLowerCase() : `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`,
    )
    .join("");
}
