/** Normalize ordinary local paths without interpreting them as URLs or resolving dot segments. */
export function normalizeChatFilePath(input: string): string | undefined {
  if (!input || input.length > 1024 || [...input].some((char) => char.charCodeAt(0) < 32)) return undefined;
  const path = input.replaceAll("\\", "/").replace(/^(\.\/)+/, "");
  const drive = /^[A-Za-z]:\//.test(path);
  if (
    path.startsWith("//") ||
    (!drive && /^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) ||
    (drive && path.slice(2).includes(":"))
  )
    return undefined;
  const tail = drive ? path.slice(3) : path.startsWith("/") ? path.slice(1) : path;
  if (tail.split("/").some((part) => !part || part === "." || part === "..")) return undefined;
  return path;
}

export function absoluteChatFilePath(path: string): boolean {
  return /^(?:[A-Za-z]:)?\//.test(path);
}

export function chatHtmlReport(path: string): boolean {
  return /\.html?$/i.test(path);
}
