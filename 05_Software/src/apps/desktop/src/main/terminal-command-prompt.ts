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

export class TerminalCommandPrompt {
  private readonly nonce = randomUUID();
  readonly marker = `\u001b]633;VERA;${this.nonce}\u0007`;
  readonly constrainedMarker = `\u001b]633;VERA;${this.nonce};constrained\u0007`;
  private state: "starting" | "timed-out" | "ready" | "editing" | "running" | "unverified" = "starting";
  private reportedConstrained = false;
  private typedBeforePrompt = false;
  private carry = "";
  private listeners = new Set<() => void>();

  get dispatchEligible(): boolean {
    return this.state === "starting" || this.state === "ready";
  }

  get constrained(): boolean {
    return this.reportedConstrained;
  }

  startup(
    shell: CommandBlockShell,
    env: Record<string, string>,
    clean: boolean,
  ): { args: string[]; env: Record<string, string> } {
    if (shell === "powershell") {
      const [esc, bel] = ["$([char]27)", "$([char]7)"];
      const hook = `$global:VeraOriginalPrompt = $function:prompt; function global:prompt { $veraPrompt = & $global:VeraOriginalPrompt; if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') { Write-Host -NoNewline "${esc}]633;VERA;${this.nonce}${bel}" } else { Write-Host -NoNewline "${esc}]633;VERA;${this.nonce};constrained${bel}" }; $veraPrompt }`;
      const full = `[Console]::Write("PS $($executionContext.SessionState.Path.CurrentLocation)> ${this.marker}"); $veraInitialCommand = [Console]::ReadLine(); if ($null -ne $veraInitialCommand) { . ([scriptblock]::Create($veraInitialCommand)) }; Remove-Variable veraInitialCommand -ErrorAction SilentlyContinue`;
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

  invalidate(): void {
    this.state = "unverified";
    for (const listener of this.listeners) listener();
  }

  input(data: string): void {
    if (data.startsWith("\x1b[") && /^(?:[IO]|\??\d+(?:;\d+)*[Rcn])$/.test(data.slice(2))) return;
    if (data === "\u0003" && this.state === "running") return;
    if (this.state === "running" || this.state === "unverified") {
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
        if (this.typedBeforePrompt) this.typedBeforePrompt = false;
        else if (this.state === "starting" || this.state === "timed-out" || this.state === "running") {
          this.state = "ready";
          this.reportedConstrained = found.control === this.constrainedMarker;
        }
        for (const listener of this.listeners) listener();
      } else if (this.state === "starting" || this.state === "timed-out") {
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

  consume(): void {
    if (this.state !== "ready") throw notReady();
    this.state = "running";
  }
}
