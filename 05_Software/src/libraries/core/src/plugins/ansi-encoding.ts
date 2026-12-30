import { win32 } from "node:path";

const systemKey = "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage";

/** Command whose answer names the ANSI code page: gcc and other programs without UTF-8 support write in it. */
export const ansiCodePageQuery = (systemRoot = "C:\\Windows") => ({
  executable: win32.join(systemRoot, "System32", "reg.exe"),
  args: ["query", systemKey, "/v", "ACP"],
});

/** The `TextDecoder` name of the single-byte code page in the answer of `ansiCodePageQuery`. */
export function ansiEncodingName(answer: string): string | undefined {
  const page = /\bREG_SZ\s+(\d+)/.exec(answer)?.[1];
  return page && /^(?:874|125[0-8])$/.test(page) ? `windows-${page}` : undefined;
}
