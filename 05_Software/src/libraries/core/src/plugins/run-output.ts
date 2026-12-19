import { lineTail } from "@vera/shared";

/** Complete ANSI escapes: CSI, C1 CSI, string sequences (OSC, DCS, SOS, PM, APC) and other ESC forms. */
const COMPLETE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escapes are control characters.
  /\x1b\[[0-?]*[ -/]*[@-~]|\u009b[0-?]*[ -/]*[@-~]|\x1b[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[ -/]*[0-~]/g;
/** An escape that may still be completed by the next chunk, anchored at the end of the text. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escapes are control characters.
const PARTIAL = /(?:\x1b(?:\[[0-?]*[ -/]*|[\]PX^_][^\x07\x1b]*\x1b?|[ -/]*)|\u009b[0-?]*[ -/]*)$/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escapes are control characters.
const STRAY = /[\x1b\u009b]/g;
/** An unterminated sequence longer than this is output, not an escape still arriving. */
const HOLD_LIMIT = 4096;

/**
 * Decodes one output stream as UTF-8 (invalid bytes become U+FFFD) and removes ANSI escapes. Characters
 * and escapes split across chunks are held back until the next chunk completes them.
 */
export class OutputDecoder {
  private readonly decoder = new TextDecoder("utf-8", { fatal: false });
  private pending = "";

  write(chunk: Uint8Array): string {
    return this.writeText(this.decoder.decode(chunk, { stream: true }));
  }

  /** Accepts text from a host that already decoded the stream, such as a PTY. */
  writeText(text: string): string {
    return this.strip(this.pending + text, false);
  }

  /** Projects a text window without advancing the escape state at its boundary. */
  previewText(text: string): string {
    const pending = this.pending;
    const visible = this.writeText(text);
    this.pending = pending;
    return visible;
  }

  end(): string {
    return this.strip(this.pending + this.decoder.decode(), true);
  }

  private strip(text: string, final: boolean): string {
    const partial = final ? null : PARTIAL.exec(text);
    const held = partial && text.length - partial.index <= HOLD_LIMIT ? partial.index : text.length;
    this.pending = text.slice(held);
    return text.slice(0, held).replace(COMPLETE, "").replace(STRAY, "");
  }
}

/**
 * At most `limit` characters of the output, and the total. A longer output keeps its beginning too: the
 * header of a history or a diff says what the rest is, as the end of a build says why it failed.
 */
export class TailBuffer {
  private buffer = "";
  private head = "";
  private count = 0;
  private readThrough = 0;
  private readonly headLimit: number;
  constructor(readonly limit: number) {
    // A small buffer (a test, a status line) has no room for two ends and the line between them.
    this.headLimit = limit >= 2000 ? Math.floor(limit / 4) : 0;
  }

  get total(): number {
    return this.count;
  }

  push(text: string): void {
    if (this.head.length < this.headLimit) this.head += text.slice(0, this.headLimit - this.head.length);
    this.count += text.length;
    this.buffer += text;
    if (this.buffer.length > this.limit * 2) this.buffer = this.buffer.slice(-this.limit);
  }

  /**
   * The whole output when it fits, else whole first lines, a line counting what is left out, and the end.
   * That line points to the log only when `logKept`: a log reduced to one line has none of them.
   */
  text(logKept = true): string {
    if (this.count <= this.limit || !this.headLimit) return this.suffix(this.limit);
    const line = this.head.lastIndexOf("\n");
    let start = line > 0 ? this.head.slice(0, line + 1) : this.head;
    const last = start.charCodeAt(start.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) start = start.slice(0, -1);
    const where = logKept ? "the log has all of them" : "the log of this successful run was not kept";
    const note = (omitted: number) => `[${omitted} characters omitted here; ${where}]\n`;
    const separator = start.endsWith("\n") ? "" : "\n";
    // The note counts what is left out, so a shorter count leaves room for more of the end.
    let size = this.limit - start.length - separator.length - note(this.count).length;
    for (;;) {
      const room =
        this.limit - start.length - separator.length - size - note(this.count - start.length - size).length;
      if (room <= 0) break;
      size += room;
    }
    const end = this.lineSuffix(size);
    const omitted = this.count - start.length - end.length;
    return `${start}${separator}${note(omitted)}${end}`;
  }

  /**
   * The unread output; a window that leaves some of it out starts at a whole line. A deferred read
   * acknowledges only the output present in this snapshot.
   */
  read(consume: boolean, maxChars = this.limit) {
    const through = this.count;
    const unread = through - this.readThrough;
    const size = Math.min(this.limit, maxChars, unread);
    const output = unread > size ? this.lineSuffix(size) : this.suffix(size);
    const truncated = unread > output.length;
    if (consume) {
      this.readThrough = through;
      return { output, truncated };
    }
    return {
      output,
      truncated,
      acknowledge: () => {
        this.readThrough = Math.max(this.readThrough, through);
      },
    };
  }

  /** The end, starting at a whole line (see `lineTail`). */
  private lineSuffix(length: number): string {
    return lineTail(this.buffer, length, this.count > this.buffer.length);
  }

  private suffix(length: number): string {
    const tail = this.buffer.slice(Math.max(0, this.buffer.length - length));
    const first = tail.charCodeAt(0);
    return first >= 0xdc00 && first <= 0xdfff ? tail.slice(1) : tail;
  }
}

/**
 * The position lines of an error record that quote the command wrapper (shell.ts) instead of the
 * command: Invoke-Expression reports a command that does not parse at its own place in the wrapper, and
 * an unclosed bracket at the status line the wrapper appends to the command.
 */
const WRAPPER_POSITION =
  /At line:\d+ char:\d+\r?\n\+ [^\n]*(?:\$veraCommand\b|\$veraScript\b|\$global:veraOk = \$\?)[^\n]*\n\+ *~+\r?\n/g;
/** Position lines still arriving at the end of the text, or the start of their first line. */
const OPEN_POSITION = /(?:At line:[^\n]*(?:\n[^\n]*){0,2}|\bA(?:t(?: (?:l(?:i(?:ne?)?)?)?)?)?)(?![\s\S])/;

/**
 * Cleans one decoded stream of the Windows PowerShell wrapper of the built-in command tool. Removes the
 * spaces and tabs at the end of each line: Windows PowerShell pads its formatted lines to the console
 * width, 4,096 columns. Spaces that end a chunk are held until the next one shows whether the line goes
 * on; those that end the stream are kept, as after a prompt the program printed without a newline.
 * Removes the position lines that quote the wrapper's own source (S10); lines that may start them are
 * held until they are complete.
 */
export class LineEndTrimmer {
  private held = "";
  private position = "";

  push(chunk: string): string {
    const text = (this.held + chunk).replace(/[ \t]+(?=\r?\n)/g, "");
    const end = /[ \t]+$/.exec(text);
    this.held = end ? end[0] : "";
    return this.withoutWrapper(end ? text.slice(0, end.index) : text, false);
  }

  end(): string {
    const out = this.withoutWrapper("", true) + this.held;
    this.held = "";
    return out;
  }

  private withoutWrapper(text: string, final: boolean): string {
    const out = (this.position + text).replace(WRAPPER_POSITION, "");
    const open = final ? null : OPEN_POSITION.exec(out);
    const held = open && out.length - open.index <= HOLD_LIMIT ? open.index : out.length;
    this.position = out.slice(held);
    return out.slice(0, held);
  }
}

/**
 * Drops terminal redraws from one decoded stream for the model's copy of the output: CRLF becomes LF,
 * and a line a bare CR returns over keeps only its last state, held until the line ends. A progress bar
 * redrawn 400 times then costs one line (two when its start was passed on before the first CR).
 */
export class RedrawCollapser {
  /** A CR that ended the last chunk; it may be the start of a CRLF. */
  private carry = false;
  /** The current line's latest state while it is being redrawn. */
  private held: string | undefined;
  /** Characters of the current line were already passed on. */
  private open = false;

  push(chunk: string): string {
    let text = this.carry ? `\r${chunk}` : chunk;
    this.carry = text.endsWith("\r");
    if (this.carry) text = text.slice(0, -1);
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    let out = "";
    lines.forEach((segment, index) => {
      const cr = segment.lastIndexOf("\r");
      if (cr >= 0) {
        // A redraw with nothing after its CR leaves the line as it was drawn last.
        const states = segment.split("\r").filter((state) => state.length > 0);
        this.held = segment.slice(cr + 1) || states.at(-1) || this.held || "";
      } else if (this.held !== undefined) this.held += segment;
      else {
        out += segment;
        if (segment) this.open = true;
      }
      if (this.held !== undefined && this.held.length > HOLD_LIMIT) out += this.release();
      if (index < lines.length - 1) {
        out += `${this.release()}\n`;
        this.open = false;
      }
    });
    return out;
  }

  /** The latest state of the line being redrawn, not yet passed on; empty when there is none (S8). */
  get pending(): string {
    return this.held ?? "";
  }

  end(): string {
    const out = this.release();
    this.carry = false;
    this.open = false;
    return out;
  }

  private release(): string {
    const held = this.held;
    this.held = undefined;
    if (!held) return "";
    const text = `${this.open ? "\n" : ""}${held}`;
    this.open = true;
    return text;
  }
}
