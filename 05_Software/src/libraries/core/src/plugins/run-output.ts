import { isUtf8 } from "node:buffer";
import { lineTail } from "@vera/shared";
import type { ProcessHost } from "../ports.js";

const COMPLETE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escapes are control characters.
  /\x1b\[[0-?]*[ -/]*[@-~]|\u009b[0-?]*[ -/]*[@-~]|\x1b[\]PX^_][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[ -/]*[0-~]/g;
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escapes are control characters.
const PARTIAL = /(?:\x1b(?:\[[0-?]*[ -/]*|[\]PX^_][^\x07\x1b]*\x1b?|[ -/]*)|\u009b[0-?]*[ -/]*)$/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escapes are control characters.
const STRAY = /[\x1b\u009b]/g;
const HOLD_LIMIT = 4096;

/** Length of the UTF-8 character at `at`: 0 when it is not UTF-8, -1 when the bytes end inside it. */
function utf8Length(bytes: Uint8Array, at: number): number {
  const lead = bytes[at] ?? 0;
  if (lead < 0x80) return 1;
  const length = lead < 0xc2 || lead > 0xf4 ? 0 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4;
  for (let index = 1; index < length; index++) {
    const byte = bytes[at + index];
    if (byte === undefined) return -1;
    // The byte after E0, ED, F0 and F4 has a narrower range (no overlong form, surrogate or value past U+10FFFF).
    const low = index > 1 ? 0x80 : lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : 0x80;
    const high = index > 1 ? 0xbf : lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : 0xbf;
    if (byte < low || byte > high) return 0;
  }
  return length;
}

/** Turns program output into text: UTF-8, and on Windows the ANSI code page for bytes that are not UTF-8. */
export class OutputDecoder {
  private readonly decoder = new TextDecoder("utf-8", { fatal: false });
  private held: Uint8Array = new Uint8Array();
  private pending = "";

  constructor(private readonly encoding: () => string | undefined = () => undefined) {}

  write(chunk: Uint8Array): string {
    return this.writeText(this.decoder.decode(this.repair(chunk, false), { stream: true }));
  }

  private repair(chunk: Uint8Array, final: boolean): Uint8Array {
    if (!this.held.length && isUtf8(chunk)) return chunk;
    const bytes = Buffer.concat([this.held, chunk]);
    this.held = new Uint8Array();
    const parts: Uint8Array[] = [];
    let start = 0;
    for (let at = 0; at < bytes.length; ) {
      const length = utf8Length(bytes, at);
      if (length > 0) {
        at += length;
        continue;
      }
      parts.push(bytes.subarray(start, at));
      start = at;
      if (length < 0 && !final) {
        this.held = bytes.subarray(at);
        return Buffer.concat(parts);
      }
      const encoding = this.encoding();
      if (encoding) {
        parts.push(Buffer.from(new TextDecoder(encoding).decode(bytes.subarray(at, at + 1))));
        start = at + 1;
      }
      at += 1;
    }
    parts.push(bytes.subarray(start));
    return Buffer.concat(parts);
  }

  writeText(text: string): string {
    return this.strip(this.pending + text, false);
  }

  previewText(text: string): string {
    const pending = this.pending;
    const visible = this.writeText(text);
    this.pending = pending;
    return visible;
  }

  end(): string {
    const rest = this.decoder.decode(this.repair(new Uint8Array(), true), { stream: true });
    return this.strip(this.pending + rest + this.decoder.decode(), true);
  }

  private strip(text: string, final: boolean): string {
    const partial = final ? null : PARTIAL.exec(text);
    const held = partial && text.length - partial.index <= HOLD_LIMIT ? partial.index : text.length;
    this.pending = text.slice(held);
    return text.slice(0, held).replace(COMPLETE, "").replace(STRAY, "");
  }
}

export function outputDecoders(host: Pick<ProcessHost, "ansiEncoding">) {
  const encoding = () => host.ansiEncoding?.();
  return { stdout: new OutputDecoder(encoding), stderr: new OutputDecoder(encoding) };
}

export class TailBuffer {
  private buffer = "";
  private head = "";
  private count = 0;
  private readThrough = 0;
  private readonly headLimit: number;
  constructor(readonly limit: number) {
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

  text(logKept = true): string {
    if (this.count <= this.limit || !this.headLimit) return this.suffix(this.limit);
    const line = this.head.lastIndexOf("\n");
    let start = line > 0 ? this.head.slice(0, line + 1) : this.head;
    const last = start.charCodeAt(start.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) start = start.slice(0, -1);
    const where = logKept ? "the log has all of them" : "the log of this successful run was not kept";
    const note = (omitted: number) => `[${omitted} characters omitted here; ${where}]\n`;
    const separator = start.endsWith("\n") ? "" : "\n";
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

  private lineSuffix(length: number): string {
    return lineTail(this.buffer, length, this.count > this.buffer.length);
  }

  private suffix(length: number): string {
    const tail = this.buffer.slice(Math.max(0, this.buffer.length - length));
    const first = tail.charCodeAt(0);
    return first >= 0xdc00 && first <= 0xdfff ? tail.slice(1) : tail;
  }
}

const WRAPPER_POSITION =
  /At line:\d+ char:\d+\r?\n\+ [^\n]*(?:\$veraCommand\b|\$veraScript\b|\$global:veraOk = \$\?)[^\n]*\n\+ *~+\r?\n/g;
const OPEN_POSITION = /(?:At line:[^\n]*(?:\n[^\n]*){0,2}|\bA(?:t(?: (?:l(?:i(?:ne?)?)?)?)?)?)(?![\s\S])/;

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

export class RedrawCollapser {
  private carry = false;
  private held: string | undefined;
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
