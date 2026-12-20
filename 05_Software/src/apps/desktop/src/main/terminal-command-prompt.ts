import { randomUUID } from "node:crypto";
import { type CommandBlockShell, veraError } from "@vera/shared";

const notReady = () => ({ ...veraError("CONFLICT"), messageKey: "chatActions.promptNotReady" });
const startupReplies: Record<string, string> = {
  "\u001b[6n": "\u001b[1;1R",
  "\u001b[?6n": "\u001b[?1;1R",
  "\u001b[5n": "\u001b[0n",
  "\u001b[c": "\u001b[?1;2c",
  "\u001b[0c": "\u001b[?1;2c",
};

/** Tracks a shell's own prompt separately from terminal output or input waiting to be submitted. */
export class TerminalCommandPrompt {
  private readonly nonce = randomUUID();
  readonly marker = `\u001b]633;VERA;${this.nonce}\u0007`;
  /** The prompt of a PowerShell outside Full Language, such as Constrained Language under a host policy. */
  readonly constrainedMarker = `\u001b]633;VERA;${this.nonce};constrained\u0007`;
  private state: "starting" | "timed-out" | "ready" | "editing" | "running" | "unverified" = "starting";
  private reportedConstrained = false;
  /** Input arrived before the shell's first prompt, which the shell prints before reading that input. */
  private typedBeforePrompt = false;
  private carry = "";
  private listeners = new Set<() => void>();

  /** Allow selection while starting and whenever the shell returns to an empty prompt. */
  get dispatchEligible(): boolean {
    return this.state === "starting" || this.state === "ready";
  }

  /** The proven prompt came from a PowerShell outside Full Language, which refuses .NET method calls. */
  get constrained(): boolean {
    return this.reportedConstrained;
  }

  startup(
    shell: CommandBlockShell,
    env: Record<string, string>,
    clean: boolean,
  ): { args: string[]; env: Record<string, string> } {
    if (shell === "powershell") {
      // The prompt function builds its marker from character codes: a command that prints the function
      // (`$function:prompt`) must not print the marker and prove a prompt while it runs (S15).
      const [esc, bel] = ["$([char]27)", "$([char]7)"];
      const hook = `$global:VeraOriginalPrompt = $function:prompt; function global:prompt { $veraPrompt = & $global:VeraOriginalPrompt; if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') { Write-Host -NoNewline "${esc}]633;VERA;${this.nonce}${bel}" } else { Write-Host -NoNewline "${esc}]633;VERA;${this.nonce};constrained${bel}" }; $veraPrompt }`;
      // The initial read bypasses ConsoleHost/PSReadLine editing and its post-prompt cursor queries.
      const full = `[Console]::Write("PS $($executionContext.SessionState.Path.CurrentLocation)> ${this.marker}"); $veraInitialCommand = [Console]::ReadLine(); if ($null -ne $veraInitialCommand) { . ([scriptblock]::Create($veraInitialCommand)) }; Remove-Variable veraInitialCommand -ErrorAction SilentlyContinue`;
      // Constrained Language refuses those .NET calls; these cmdlets are allowed and also read one line.
      const constrained = `Write-Host -NoNewline "PS $($executionContext.SessionState.Path.CurrentLocation)> ${this.constrainedMarker}"; $veraInitialCommand = Read-Host; if ($null -ne $veraInitialCommand) { Invoke-Expression $veraInitialCommand }; Remove-Variable veraInitialCommand -ErrorAction SilentlyContinue`;
      const initial = `if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') { ${full} } else { ${constrained} }`;
      return {
        args: [
          "-NoLogo",
          ...(clean ? ["-NoProfile"] : []),
          "-NoExit",
          "-EncodedCommand",
          Buffer.from(clean ? `${hook}; ${initial}` : hook, "utf16le").toString("base64"),
        ],
        env,
      };
    }
    const marker = `export -n PROMPT_COMMAND; printf '\\033]633;VERA;${this.nonce}\\007'`;
    const previous = clean ? undefined : env.PROMPT_COMMAND;
    return {
      args: clean ? ["--noprofile", "--norc", "-i"] : ["-il"],
      env: { ...env, PROMPT_COMMAND: previous ? `${previous}\n${marker}` : marker },
    };
  }

  /** Closing or ambiguous typeahead invalidates prompt tracking for this terminal. */
  invalidate(): void {
    this.state = "unverified";
    for (const listener of this.listeners) listener();
  }

  /** Reject incomplete edits and input queued while a command can still be reading from the PTY. */
  input(data: string): void {
    // xterm sends focus reports and display replies through the same stream as keystrokes.
    if (data.startsWith("\x1b[") && /^(?:[IO]|\??\d+(?:;\d+)*[Rcn])$/.test(data.slice(2))) return;
    // Ctrl+C alone queues no input: a running command stops and the shell's next prompt proves readiness.
    if (data === "\u0003" && this.state === "running") return;
    if (this.state === "running" || this.state === "unverified") {
      // Input that ends a line (an answer to a prompt, a REPL line, a paste) leaves nothing queued for the
      // shell's line editor, so the shell's next prompt marker proves readiness again. Anything else may
      // still sit in the line editor and keeps the terminal unverified.
      if (/[\r\n]$/.test(data)) this.state = "running";
      else this.invalidate();
      return;
    }
    if (this.state !== "ready" && this.state !== "editing") {
      if (this.state === "starting" || this.state === "timed-out") this.typedBeforePrompt = true;
      this.invalidate();
      return;
    }
    const lineBreak = data.search(/[\r\n]/);
    if (data === "\u0003") this.state = "running";
    else if (lineBreak === -1) this.state = "editing";
    else if (["\r", "\n", "\r\n"].includes(data.slice(lineBreak))) this.state = "running";
    else this.invalidate();
  }

  /** Services startup VT queries before a surface exists and removes split private prompt markers. */
  output(data: string, reply: (data: string) => void): string {
    let text = this.carry + data;
    let visible = "";
    this.carry = "";
    const controls = [this.marker, this.constrainedMarker, ...Object.keys(startupReplies)];
    while (text) {
      const found = controls
        .map((control) => ({ control, offset: text.indexOf(control) }))
        .filter(({ offset }) => offset >= 0)
        .sort((a, b) => a.offset - b.offset)[0];
      if (!found) break;
      visible += text.slice(0, found.offset);
      text = text.slice(found.offset + found.control.length);
      if (found.control === this.marker || found.control === this.constrainedMarker) {
        // The first prompt after typeahead came before the shell read that input, so it proves nothing
        // about the typed command; the prompt after it does.
        if (this.typedBeforePrompt) this.typedBeforePrompt = false;
        else if (this.state === "starting" || this.state === "timed-out" || this.state === "running") {
          this.state = "ready";
          this.reportedConstrained = found.control === this.constrainedMarker;
        }
        for (const listener of this.listeners) listener();
      } else if (this.state === "starting" || this.state === "timed-out") {
        // These terminal replies contain no command input and can unblock startup before the panel opens.
        reply(startupReplies[found.control] as string);
      } else visible += found.control;
    }
    for (let size = Math.min(text.length, this.constrainedMarker.length - 1); size > 0; size--) {
      if (!controls.some((control) => text.endsWith(control.slice(0, size)) && size < control.length))
        continue;
      this.carry = text.slice(-size);
      return visible + text.slice(0, -size);
    }
    return visible + text;
  }

  async wait(): Promise<void> {
    if (this.state === "starting") {
      await new Promise<void>((resolve, reject) => {
        const changed = () => {
          clearTimeout(timer);
          this.listeners.delete(changed);
          resolve();
        };
        const timer = setTimeout(() => {
          this.listeners.delete(changed);
          this.state = "timed-out";
          for (const listener of this.listeners) listener();
          reject(notReady());
        }, 5000);
        this.listeners.add(changed);
      });
    }
    if (this.state !== "ready") throw notReady();
  }

  /** Must run synchronously with the PTY write, after rechecking workbench ownership. */
  consume(): void {
    if (this.state !== "ready") throw notReady();
    this.state = "running";
  }
}
