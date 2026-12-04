import { z } from "zod";

// Only literal words shared by the supported shells qualify for automatic approval.
// Shell/interpreter dispatch and destructive tools always need an exact user decision.
const dispatch =
  /^(?:bash|sh|dash|zsh|fish|ksh|pwsh|powershell|cmd|command|exec|eval|env|sudo|su|doas|xargs|busybox|wsl|ssh|source|start|invoke-expression|iex|time|nohup|nice|timeout|stdbuf|setsid|chroot|runuser)$/i;
const destructive =
  /^(?:rm|rmdir|rd|del|erase|remove-item|ri|clear-content|clear-item|format|diskpart|diskmgmt|diskutil|fsutil|chkdsk|fdisk|sfdisk|cfdisk|parted|partprobe|wipefs|mkfs(?:[.-].*)?|mkswap|dd|shred|truncate|blkdiscard|sgdisk|gdisk|mount|umount|losetup|destroy|[a-z]+-(?:disk|partition|volume))$/i;
// Tools whose short -f means "force": it overwrites, replaces or pushes over what is there.
const forcing =
  /^(?:git|cp|mv|ln|install|rsync|scp|sftp|docker|podman|kubectl|touch|chmod|chown|gzip|gunzip|bzip2|xz|zip|unzip)$/;
// Tools that run the text after -c or -e as code, and Git, where -c sets configuration.
const interpreter =
  /^(?:git|python[\d.]*|py|pypy[\d.]*|node|deno|bun|perl|ruby|php|lua[\d.]*|tclsh|wish|julia|rscript|osascript|awk|gawk|mawk|sed|sqlite3|psql|mysql|gdb|lldb)$/;
const destructiveOptions = ["force", "hard", "delete", "recursive", "mirror", "prune", "discard"];
// Long options whose value is a program the tool then runs.
const programOptions = ["to-command", "use-compress-program", "checkpoint-action", "rsh", "script-shell"];
const gitProgramOptions = ["upload-pack", "receive-pack", "exec-path", "extcmd", "open-files-in-pager"];
// Git subcommands that run a named program or always discard work.
const gitRefused = /^(?:clean|restore|bisect|difftool|mergetool|filter-branch|foreach)$/;

function longOption(word: string): string {
  return word.startsWith("--") ? (word.slice(2).split(/[=:]/)[0]?.toLowerCase() ?? "") : "";
}

/** Git forms that run a program the command line names, discard work or delete refs. */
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
        // -O names a pager program; -x runs a command after each step.
        word.startsWith("-O") ||
        word === "-x" ||
        // Git accepts every unambiguous abbreviation of a long option.
        (!!option && gitProgramOptions.some((name) => name.startsWith(option) || option.startsWith(name)))
      );
    }) ||
    (has("clone") && has("-u")) ||
    // -p and -P prune remote-tracking refs and tags; branch -M overwrites the target branch.
    ((has("fetch") || has("pull") || has("remote")) && (has("-p") || has("-P"))) ||
    (has("branch") && has("-M")) ||
    (has("checkout") && (has("--") || has("."))) ||
    (has("stash") && (has("drop") || has("clear")))
  );
}

function destructiveOption(word: string): boolean {
  if (!word.startsWith("-")) return false;
  const option = word.replace(/^--?/, "").split(/[=:]/)[0]?.toLowerCase() ?? "";
  // One letter after a single dash is an ordinary short option (-h, -p, -r, -m, -d), not an abbreviation.
  if (!option || (option.length === 1 && !word.startsWith("--"))) return false;
  return destructiveOptions.some((name) => name.startsWith(option) || option.startsWith(`${name}-`));
}

function words(command: string): string[] | undefined {
  if (!command || command.length > 4096 || !/^[A-Za-z0-9_./=,:+ -]+$/.test(command)) return;
  if (command !== command.trim() || command.includes("  ")) return;
  const tokens = command.split(" ");
  // A dot covers script-named tools such as idf.py and esptool.py.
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
  // Force options (including abbreviated PowerShell forms), git hard reset and force refspecs.
  if (tokens.some(destructiveOption)) return;
  if (tokens[0]?.toLowerCase() === "git" && gitNeedsApproval(tokens)) return;
  if (tokens.some((word) => programOptions.includes(longOption(word)))) return;
  const program = tokens[0]?.toLowerCase().replace(/\.exe$/, "") ?? "";
  // A short -f forces only in the tools that overwrite or push; elsewhere it names a file
  // (`openocd -f interface/stlink.cfg`, `tar -xf`, `make -f`), which bench commands use all the time.
  if (forcing.test(program) && tokens.some((word) => /^-[A-Za-z]*f[A-Za-z]*$/.test(word))) return;
  if (tokens.some((word) => word.startsWith("+"))) return;
  // Code/config dispatch can reinterpret otherwise literal suffixes as shell code.
  if (tokens.some((word) => /^(?:--eval|--execute|--exec|--config-env)/i.test(word))) return;
  // -c and -e carry code or configuration only for interpreters and Git; for other tools they are
  // ordinary options (`avrdude -c usbasp`, `gcc -c`, `pio run -e`).
  if (
    interpreter.test(program) &&
    tokens.some((word) => /^-[ce]/i.test(word) && !(word === "-C" && program === "git"))
  )
    return;
  return tokens;
}

/** Eligible plain command prefixes; unsupported shell syntax needs an exact user approval. */
export function commandPrefixes(command: string): string[] {
  const tokens = words(command);
  if (!tokens) return [];
  return tokens.map((_word, index) => tokens.slice(0, index + 1).join(" "));
}

/** Literal token-boundary matching, after both command and prefix pass conservative eligibility. */
export function commandPrefixMatches(command: string, prefix: string): boolean {
  return !!words(command) && !!words(prefix) && (command === prefix || command.startsWith(`${prefix} `));
}

/**
 * The prefixes a declared program's command offers: the program and its leading plain words, as in
 * `git commit` for `git commit -m "..."`. An option ends them, so no value or message becomes a grant.
 */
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

/** Whether a stored prefix names this program and its leading arguments, word for word. */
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
/** Stored grants: an entry the current policy no longer accepts is dropped, so the workbench still opens. */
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
