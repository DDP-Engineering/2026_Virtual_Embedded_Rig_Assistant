import { isKeyRepeat, matchesKey, truncateToWidth } from "@earendil-works/pi-tui";
import type { ControlCopy } from "./terminal-control-copy.js";
import { editLine } from "./terminal-navigation.js";
import type { TerminalPanel } from "./terminal-settings.js";

type Action = () => void | Promise<void>;
export type MenuRow = { label: string; checked?: boolean; select?: Action };
type Page = {
  title: string;
  index: number;
  rows: () => MenuRow[];
  field?: {
    value: string;
    secret: boolean;
    submit: (value: string) => boolean;
    invalid: string;
    rejected?: boolean;
  };
};
/** A stack of local pages. Input never passes through the chat editor or command history. */
export class NestedMenu implements TerminalPanel {
  private pages: Page[] = [];
  private busy = false;
  private finished = false;
  private pendingCancel: Action | undefined;
  message = "";
  constructor(
    private copy: ControlCopy,
    title: string,
    rows: () => MenuRow[],
    private onClose: Action,
  ) {
    this.push(title, rows);
  }
  push(title: string, rows: () => MenuRow[], index = 0) {
    this.pages.push({ title, rows, index });
  }
  private get current() {
    const page = this.pages.at(-1);
    if (!page) throw Error("Closed menu");
    return page;
  }
  back() {
    if (this.pages.length > 1) this.pages.pop();
  }
  /** True once the menu was closed; a top-level panel then leaves the terminal. */
  get closed() {
    return this.finished;
  }
  close() {
    this.finished = true;
    this.pages.length = 0;
    return this.onClose();
  }
  choice(
    title: string,
    labels: readonly string[],
    index: number,
    choose: (index: number) => void | Promise<void>,
  ) {
    this.push(
      title,
      () =>
        labels.map((label, i) => ({
          label,
          select: () => {
            this.back();
            return choose(i);
          },
        })),
      index,
    );
  }
  confirm(title: string, action: Action) {
    const s = this.copy.settings;
    this.choice(title, [s.cancel, s.confirm], 0, (index) => (index === 1 ? action() : undefined));
  }
  field(
    title: string,
    secret: boolean,
    submit: (value: string) => boolean,
    invalid: string = this.copy.invalid,
    initial = "",
  ) {
    this.push(title, () => []);
    this.current.field = { value: initial, secret, submit, invalid };
  }
  async progress(message: string, work: () => Promise<void>, cancel?: Action) {
    this.message = message;
    this.pendingCancel = cancel;
    try {
      await work();
    } finally {
      this.pendingCancel = undefined;
    }
  }
  render(width = 80, height = 16) {
    if (this.finished) return "";
    const s = this.copy.settings;
    const page = this.current;
    const rows = page.rows();
    const out = [this.pages.map((p) => p.title).join(" › ")];
    if (page.field) {
      const { secret, value } = page.field;
      out.push((secret ? (value ? "••••••" : "") : value) + "▏");
    } else {
      const size = Math.max(1, height - 4);
      const start = Math.min(Math.max(0, rows.length - size), Math.max(0, page.index - Math.floor(size / 2)));
      for (const [i, row] of rows.slice(start, start + size).entries()) {
        const prefix = row.checked === undefined ? "" : row.checked ? "[×] " : "[ ] ";
        out.push(
          truncateToWidth((i + start === page.index ? "› " : "  ") + prefix + row.label, Math.max(1, width)),
        );
      }
    }
    if (this.message) out.push(this.message);
    if (this.busy) out.push(this.pendingCancel ? "Esc " + s.cancel : "…");
    else
      out.push(
        [
          !page.field ? "↑/↓" : "",
          rows[page.index]?.checked !== undefined ? this.copy.status.toggle : "",
          "Enter " + s.confirm,
          "Esc " + (this.pages.length === 1 ? s.cancel : s.back),
        ]
          .filter(Boolean)
          .join("  ·  "),
      );
    return out.join("\n");
  }
  private run(action: Action) {
    this.message = "";
    this.busy = true;
    return (async () => {
      try {
        const task = action();
        if (task) await task;
      } catch (error) {
        this.message =
          error && typeof error === "object" && "code" in error && error.code === "CONFLICT"
            ? this.copy.settings.conflict
            : this.copy.failed;
      } finally {
        this.busy = false;
      }
    })();
  }
  input(data: string) {
    if (this.finished) return;
    const isEscape = matchesKey(data, "escape");
    if (this.busy) {
      if (isEscape && this.pendingCancel) {
        const cancel = this.pendingCancel;
        this.pendingCancel = undefined;
        return Promise.resolve(cancel());
      }
      return;
    }
    if (isEscape) {
      this.message = "";
      if (this.pages.length === 1) return this.run(() => this.close());
      this.back();
      return;
    }
    const page = this.current;
    const enter = matchesKey(data, "enter");
    if ((enter || matchesKey(data, "space")) && isKeyRepeat(data)) return;
    if (page.field) {
      if (enter) {
        if (!page.field.rejected && page.field.submit(page.field.value)) {
          this.message = "";
          this.back();
        } else this.message = page.field.invalid;
      } else {
        if (
          matchesKey(data, "up") ||
          matchesKey(data, "down") ||
          matchesKey(data, "left") ||
          matchesKey(data, "right")
        )
          return;
        const next = editLine(data, page.field.value, 4096);
        const clear = matchesKey(data, "ctrl+u") || matchesKey(data, "backspace");
        if (!clear && (next === page.field.value || page.field.rejected)) {
          page.field.rejected = true;
          page.field.value = "";
          this.message = page.field.invalid;
        } else {
          page.field.rejected = false;
          page.field.value = next;
          this.message = "";
        }
      }
      return;
    }
    const rows = page.rows(),
      row = rows[page.index];
    const dir = matchesKey(data, "down") ? 1 : matchesKey(data, "up") ? -1 : 0;
    if (dir && rows.length) {
      this.message = "";
      page.index = (page.index + dir + rows.length) % rows.length;
    } else if (row?.select && (enter || (row.checked !== undefined && matchesKey(data, "space"))))
      return this.run(row.select);
  }
}
