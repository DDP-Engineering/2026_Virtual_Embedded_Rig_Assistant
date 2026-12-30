import { isKeyRepeat, matchesKey, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { type Release, releasesSchema, terminalImportReviewSchema } from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";
import { previewCopy } from "./terminal-copy.js";
import { type ControlCall, editLine } from "./terminal-navigation.js";
import type { TerminalPanel } from "./terminal-settings.js";
import { cliVersion } from "./version.js";

export async function releases(call: ControlCall, copy: ControlCopy) {
  return releasesSchema.parse(await call({ op: "releases", language: copy.experience.language }));
}

export function highlights(changes: Release[]) {
  const installed = changes.find((r) => r.version === cliVersion);
  return (
    installed?.groups
      .flatMap((group) => group.items)
      .slice(0, 2)
      .map((item) => "  • " + item.text) ?? []
  );
}

function pages(title: string, lines: string[]): TerminalPanel {
  let top = 0;
  let last = 0;
  let size = 8;
  let wrapped: string[] = [];
  let wrappedWidth = -1;
  return {
    render(width = 80, height = 10) {
      if (width !== wrappedWidth) {
        wrapped = lines.flatMap((line) => wrapTextWithAnsi(line, Math.max(1, width)));
        wrappedWidth = width;
      }
      size = Math.max(1, Math.min(12, height - 2));
      last = Math.max(0, wrapped.length - size);
      top = Math.min(top, last);
      const slice = wrapped.slice(top, top + size);
      return [
        title,
        ...slice,
        (last
          ? top + 1 + "–" + (top + slice.length) + "/" + wrapped.length + "  ·  ↑↓  PgUp/PgDn  ·  "
          : "") + "Esc",
      ].join("\n");
    },
    input(data) {
      if (matchesKey(data, "escape")) return "close";
      const move = matchesKey(data, "pageUp")
        ? -size
        : matchesKey(data, "pageDown")
          ? size
          : matchesKey(data, "up")
            ? -1
            : matchesKey(data, "down")
              ? 1
              : 0;
      top = Math.max(0, Math.min(last, top + move));
    },
  };
}

export function changelog(changes: Release[], copy: ControlCopy) {
  const c = copy.experience;
  const lines = changes.flatMap((release) => [
    "VERA " +
      (release.version === "Unreleased" ? c.unreleased : release.version) +
      (release.date ? "  ·  " + release.date : ""),
    ...release.groups.flatMap((group) => [
      "  " + c[group.category],
      ...group.items.map((item) => "  • " + item.topic + " — " + item.text),
    ]),
    "",
  ]);
  return pages(c.changes, lines.length ? lines : [copy.empty]);
}

export function shortcuts(copy: ControlCopy) {
  const c = copy.experience;
  return pages(c.keys, [
    "PgUp / PgDn   " + c.page,
    "Ctrl+End      " + c.jump,
    "F2            " + c.decision,
    "/             " + c.commands,
    "Tab           " + c.complete,
    ...previewCopy[c.language].liveKeys.split(/\s*·\s*/),
    "Ctrl+C        " + c.interrupt,
  ]);
}

export async function openImport(
  call: ControlCall,
  copy: ControlCopy,
  argument = "",
): Promise<TerminalPanel> {
  const c = copy.experience;
  let path = argument;
  let busy = false;
  let result: string | undefined;
  let error = "";
  let review: ReturnType<typeof terminalImportReviewSchema.parse> | undefined;
  async function submit() {
    busy = true;
    try {
      if (review) {
        await call({ op: "import", token: review.token });
        result = c.loaded;
      } else {
        review = terminalImportReviewSchema.parse(await call({ op: "reviewImport", path }));
      }
      error = "";
    } catch (e) {
      review = undefined;
      const code = e && typeof e === "object" && "code" in e ? e.code : undefined;
      error =
        code === "BUSY"
          ? copy.context.busy
          : code === "CONFLICT"
            ? c.changed
            : code === "DENIED"
              ? c.denied
              : code === "INVALID"
                ? c.invalid
                : copy.failed;
    } finally {
      busy = false;
    }
  }
  if (path) await submit();
  return {
    get closed() {
      return !!result;
    },
    get result() {
      return result;
    },
    render() {
      if (busy) return "…";
      const lines = review
        ? [
            copy.setup.review + "  ·  " + c.review,
            path,
            (review.title ? review.title.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ") + "  ·  " : "") +
              review.count +
              " " +
              c.messages,
            c.destination + "  ·  " + review.workbench,
            "SHA-256  " + review.digest,
            c.textOnly,
          ]
        : [c.path, path + "▏"];
      if (error) lines.push(error);
      lines.push("Enter " + copy.settings.confirm + "  ·  Esc " + copy.settings.cancel);
      return lines.join("\n");
    },
    input(data) {
      if (busy) return;
      if (matchesKey(data, "escape")) return "close";
      if (matchesKey(data, "enter")) {
        if (!isKeyRepeat(data) && path.trim()) return submit();
      } else if (!review) {
        path = editLine(data, path, 32768);
        error = "";
      }
    },
  };
}
