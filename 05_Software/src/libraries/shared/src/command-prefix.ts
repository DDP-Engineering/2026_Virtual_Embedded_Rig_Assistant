import { z } from "zod";

const dispatch =
  /^(?:bash|sh|dash|zsh|fish|ksh|pwsh|powershell|cmd|command|exec|eval|env|sudo|su|doas|xargs|busybox|wsl|ssh|source|start|invoke-expression|iex|time|nohup|nice|timeout|stdbuf|setsid|chroot|runuser)$/i;
const destructive =
  /^(?:rm|rmdir|rd|del|erase|remove-item|ri|clear-content|clear-item|format|diskpart|diskmgmt|diskutil|fsutil|chkdsk|fdisk|sfdisk|cfdisk|parted|partprobe|wipefs|mkfs(?:[.-].*)?|mkswap|dd|shred|truncate|blkdiscard|sgdisk|gdisk|mount|umount|losetup|destroy|[a-z]+-(?:disk|partition|volume))$/i;
const forcing =
  /^(?:git|cp|mv|ln|install|rsync|scp|sftp|docker|podman|kubectl|touch|chmod|chown|gzip|gunzip|bzip2|xz|zip|unzip)$/;
const interpreter =
  /^(?:git|python[\d.]*|py|pypy[\d.]*|node|deno|bun|perl|ruby|php|lua[\d.]*|tclsh|wish|julia|rscript|osascript|awk|gawk|mawk|sed|sqlite3|psql|mysql|gdb|lldb)$/;
const destructiveOptions = ["force", "hard", "delete", "recursive", "mirror", "prune", "discard"];
const programOptions = ["to-command", "use-compress-program", "checkpoint-action", "rsh", "script-shell"];
const gitProgramOptions = ["upload-pack", "receive-pack", "exec-path", "extcmd", "open-files-in-pager"];
const gitRefused = /^(?:clean|restore|bisect|difftool|mergetool|filter-branch|foreach)$/;

function longOption(word: string): string {
  return word.startsWith("--") ? (word.slice(2).split(/[=:]/)[0]?.toLowerCase() ?? "") : "";
}

function gitNeedsApproval(tokens: string[]): boolean {
  const has = (word: string) => tokens.includes(word);
  return (
    tokens.some((word) => {
      const option = longOption(word);
      return (
        gitRefused.test(word) ||
        word.startsWith(":") ||
        word === "-d" ||
        word === "-D" ||
        word.startsWith("-O") ||
        word === "-x" ||
        (!!option && gitProgramOptions.some((name) => name.startsWith(option) || option.startsWith(name)))
      );
    }) ||
    (has("clone") && has("-u")) ||
    ((has("fetch") || has("pull") || has("remote")) && (has("-p") || has("-P"))) ||
    (has("branch") && has("-M")) ||
    (has("checkout") && (has("--") || has("."))) ||
    (has("stash") && (has("drop") || has("clear")))
  );
}

function destructiveOption(word: string): boolean {
  if (!word.startsWith("-")) return false;
  const option = word.replace(/^--?/, "").split(/[=:]/)[0]?.toLowerCase() ?? "";
  if (!option || (option.length === 1 && !word.startsWith("--"))) return false;
  return destructiveOptions.some((name) => name.startsWith(option) || option.startsWith(`${name}-`));
}

function words(command: string): string[] | undefined {
  if (!command || command.length > 4096 || !/^[A-Za-z0-9_./=,:+ -]+$/.test(command)) return;
  if (command !== command.trim() || command.includes("  ")) return;
  const tokens = command.split(" ");
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(tokens[0] ?? "") || /\.(?:exe|com|cmd|bat)?$/i.test(tokens[0] ?? ""))
    return;
  if (
    tokens.some((word) => {
      const literal = word.split("=").at(-1) ?? "";
      const name =
        literal
          .split("/")
          .at(-1)
          ?.replace(/\.+$/, "")
          .replace(/\.(?:exe|com|cmd|bat)$/i, "") ?? "";
      return !word || dispatch.test(name) || destructive.test(name);
    })
  )
    return;
  if (tokens.some(destructiveOption)) return;
  if (tokens[0]?.toLowerCase() === "git" && gitNeedsApproval(tokens)) return;
  if (tokens.some((word) => programOptions.includes(longOption(word)))) return;
  const program = tokens[0]?.toLowerCase().replace(/\.exe$/, "") ?? "";
  if (forcing.test(program) && tokens.some((word) => /^-[A-Za-z]*f[A-Za-z]*$/.test(word))) return;
  if (tokens.some((word) => word.startsWith("+"))) return;
  if (tokens.some((word) => /^(?:--eval|--execute|--exec|--config-env)/i.test(word))) return;
  if (
    interpreter.test(program) &&
    tokens.some((word) => /^-[ce]/i.test(word) && !(word === "-C" && program === "git"))
  )
    return;
  return tokens;
}

export function commandPrefixes(command: string): string[] {
  const tokens = words(command);
  if (!tokens) return [];
  return tokens.map((_word, index) => tokens.slice(0, index + 1).join(" "));
}

export function commandPrefixMatches(command: string, prefix: string): boolean {
  return !!words(command) && !!words(prefix) && (command === prefix || command.startsWith(`${prefix} `));
}

export function programPrefixes(program: string, args: readonly string[]): string[] {
  const tokens = [program];
  for (const arg of args) {
    if (arg.startsWith("-") || tokens.length === 4) break;
    tokens.push(arg);
  }
  return tokens
    .map((_word, index) => tokens.slice(0, index + 1).join(" "))
    .filter((prefix) => !!words(prefix));
}

export function programPrefixMatches(program: string, args: readonly string[], prefix: string): boolean {
  const tokens = words(prefix);
  return !!tokens && tokens.every((word, index) => word === (index === 0 ? program : args[index - 1]));
}

export const commandPrefixSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => !!words(value));
export const commandPrefixListSchema = z
  .array(commandPrefixSchema)
  .max(100)
  .refine((items) => new Set(items).size === items.length);
export const storedCommandPrefixesSchema = z
  .array(z.string())
  .max(100)
  .transform((items) => [...new Set(items)].filter((item) => !!words(item)));
export const commandPrefixIdsSchema = z
  .array(z.string().regex(/^[0-9a-f]{64}$/))
  .max(100)
  .refine((items) => new Set(items).size === items.length);
export const commandPrefixDisplaySchema = z.strictObject({
  id: z.string().regex(/^[0-9a-f]{64}$/),
  label: z.string().min(1).max(40960),
});
export type CommandPrefixDisplay = z.infer<typeof commandPrefixDisplaySchema>;
