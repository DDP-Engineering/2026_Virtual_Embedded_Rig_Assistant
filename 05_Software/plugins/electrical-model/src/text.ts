export function foldText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‐-―−]/g, "-")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function textKey(text: string): string {
  return foldText(text).replace(/[\s\-_.]+/g, "");
}

export function sameText(a: string, b: string): boolean {
  return textKey(a) === textKey(b);
}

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
