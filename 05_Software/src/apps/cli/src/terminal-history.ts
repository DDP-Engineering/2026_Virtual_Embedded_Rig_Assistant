import { stripVTControlCharacters } from "node:util";
import { Container, matchesKey, truncateToWidth } from "@earendil-works/pi-tui";

type Position = { item: number; line: number };
type Anchor = Position & { width: number; content: readonly string[]; offset?: number };

// Pi pads each wrapped row to the terminal width and can drop a space at a word break.
// Count text independently of padding, wrapping and styling only when the width changes.
function reflow(anchor: Anchor, content: readonly string[]) {
  const length = (line: string) => Math.max(1, stripVTControlCharacters(line).replace(/\s/g, "").length);
  if (anchor.offset === undefined) {
    anchor.offset = 0;
    for (let i = 0; i < anchor.line; i++) anchor.offset += length(anchor.content[i] ?? "");
  }
  let offset = anchor.offset;
  let line = 0;
  for (const row of content) {
    offset -= length(row);
    if (offset < 0) break;
    line++;
  }
  return Math.min(line, Math.max(0, content.length - 1));
}

/** Anchor manual reading to a message, so more output never pulls the reader down. */
export class TerminalHistory extends Container {
  private anchor: Anchor | undefined;
  private first: Position | undefined;
  private step = 0;
  private page = 1;

  override clear() {
    super.clear();
    this.follow();
    this.first = undefined;
  }
  follow() {
    this.anchor = undefined;
    this.step = 0;
  }
  navigate(data: string) {
    if (matchesKey(data, "ctrl+end")) this.follow();
    else if (matchesKey(data, "pageUp")) this.step -= this.page;
    else if (matchesKey(data, "pageDown")) this.step += this.page;
    else return false;
    return true;
  }

  /** Render only messages intersecting this screen, even for long restored conversations. */
  viewport(width: number, height: number, cue: string): string[] {
    if (height <= 0) return [];
    const rows = (i: number) => this.children[i]?.render(width) ?? [];
    this.page = Math.max(1, height - 2);
    const count = this.children.length;
    if (this.anchor && this.anchor.width !== width) {
      const content = rows(this.anchor.item);
      this.anchor.line = reflow(this.anchor, content);
      this.anchor.width = width;
      this.anchor.content = content;
    }
    const start = this.anchor ?? this.first;
    if (this.step && start && (this.anchor || this.step < 0)) {
      let { item, line } = start;
      line += this.step;
      while (line < 0 && item > 0) line += rows(--item).length;
      while (item < count && line >= rows(item).length) line -= rows(item++).length;
      this.anchor = { item, line: Math.max(0, line), width, content: rows(item) };
    }
    this.step = 0;
    if (this.anchor) {
      const reading: string[] = [];
      const { item, line } = this.anchor;
      for (let i = item; i < count && reading.length <= height; i++) {
        const lines = rows(i);
        const from = i === item ? Math.min(line, Math.max(0, lines.length - 1)) : 0;
        reading.push(...lines.slice(from, from + height + 1 - reading.length));
      }
      if (reading.length > height) return [...reading.slice(0, height - 1), truncateToWidth(cue, width)];
      this.follow();
    }
    const latest: string[] = [];
    for (let i = count - 1; i >= 0 && latest.length < height; i--) {
      const lines = rows(i);
      const from = Math.max(0, lines.length - (height - latest.length));
      this.first = { item: i, line: from };
      latest.unshift(...lines.slice(from));
    }
    return latest;
  }
}
