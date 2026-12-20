import { matchesKey } from "@earendil-works/pi-tui";
import {
  providerTestResultSchema,
  type TerminalProviderRequest,
  terminalConnectionsSchema,
  terminalLoginSchema,
  terminalModelIdsSchema,
  terminalProvidersCall,
  veraError,
} from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";
import { type ControlCall, editLine, nextRow, rows } from "./terminal-navigation.js";
import { editProvider, type Option, type ProviderEditor } from "./terminal-provider-editor.js";
import type { TerminalPanel } from "./terminal-settings.js";

type Action = () => void | Promise<void>;
type Page =
  | { kind: "options"; items: Option[] }
  | { kind: "field"; submit: (s: string) => void | Promise<void>; secret: boolean }
  | { kind: "confirm"; submit: Action }
  | { kind: "models"; ids: string[]; selected: Set<string>; id: string }
  | { kind: "result" };

/** Keyboard-only profile management. Input is consumed locally, including redirects and API keys. */
export async function openProviders(
  call: ControlCall,
  copy: ControlCopy,
  argument?: string,
  redraw?: () => void,
): Promise<TerminalPanel | string> {
  const n = copy.navigation,
    s = copy.settings,
    setup = copy.setup;
  const request = (request: TerminalProviderRequest) => {
    const input = terminalProvidersCall.safeParse({ op: "providers", request });
    if (!input.success) throw veraError("INVALID");
    return call(input.data);
  };
  const list = terminalConnectionsSchema.parse(await request({ action: "list" }));
  let page: Page = { kind: "result" },
    title = "",
    value = "",
    index = 0,
    error = "",
    result = "";
  let busy = false,
    closed = false,
    signing = false;
  function reset(label: string, next: Page) {
    title = label;
    page = next;
    index = 0;
    value = "";
    error = "";
  }
  const ui: ProviderEditor = {
    copy,
    request,
    options(label, items, selected = 0) {
      reset(label, { kind: "options", items });
      index = selected;
    },
    field(label, submit, initial = "", secret = false) {
      reset(label, { kind: "field", submit, secret });
      value = initial;
    },
    confirm(label, submit) {
      reset(label, { kind: "confirm", submit });
    },
    saved() {
      closed = true;
      value = "";
      result = s.saved;
    },
  };
  const edit = (kind: string, id?: string) =>
    editProvider(
      ui,
      kind,
      list.custom.find((c) => c.id === id),
      kind === "openai" ? list.openai : undefined,
    );
  async function login() {
    signing = true;
    try {
      const state = terminalLoginSchema.parse(await request({ action: "login" }));
      if (closed) return;
      if (state.prompt) {
        const prompt = state.prompt;
        ui.field(
          n.code,
          async (input) => {
            if (!input) return;
            reset(n.waiting, { kind: "result" });
            await request({ action: "redirect", prompt, value: input });
          },
          "",
          true,
        );
        redraw?.();
        await request({ action: "wait" });
      }
      if (!closed) ui.saved();
    } finally {
      signing = false;
      if (!closed) signIn();
    }
  }
  function signIn() {
    ui.confirm(n.login, () => login());
  }
  async function models(id: string, enabled?: string[]) {
    const ids = terminalModelIdsSchema.parse(await request({ action: "models", id }));
    if (!ids.length) return reset(copy.empty, { kind: "result" });
    reset(n.models + "  ·  " + id, { kind: "models", id, ids, selected: new Set(enabled ?? ids) });
  }
  async function test(id: string) {
    const report = providerTestResultSchema.parse(await request({ action: "test", id }));
    reset(
      [
        n.test + "  ·  " + id,
        ...report.steps.map(
          (step) => n[step.step] + "  ·  " + n[step.status] + (step.error ? "  " + step.error.code : ""),
        ),
      ].join("\n"),
      { kind: "result" },
    );
  }
  const entries = [
    { ...list.chatgpt, configured: list.connected, name: "ChatGPT" },
    { ...list.openai, name: "OpenAI" },
    ...list.custom,
  ];
  function actions(entry: (typeof entries)[number]) {
    const { id, configured } = entry;
    const items: { key: string; label: string; run: Action }[] = [];
    if (id === "chatgpt") {
      if (!configured) items.push({ key: "login", label: n.login, run: signIn });
    } else {
      const custom = list.custom.find((c) => c.id === id);
      const kind = id === "openai" ? "openai" : custom?.preset ? "preset" : (custom?.protocol ?? "custom");
      items.push({ key: "edit", label: configured ? s.edit : n.add, run: () => edit(kind, id) });
    }
    if (configured)
      items.push(
        { key: "test", label: n.test, run: () => test(id) },
        { key: "models", label: n.models, run: () => models(id, entry.enabledModels) },
        {
          key: "disconnect",
          label: n.remove,
          run: () =>
            ui.confirm(n.remove + "  ·  " + id + "?", async () => {
              await request({ action: "remove", id });
              ui.saved();
            }),
        },
      );
    return items;
  }
  const add = [
    ["lmstudio", "LM Studio"],
    ["custom", n.custom],
    ["preset", n.preset],
  ] as const;
  if (!argument || argument === "list") {
    ui.options(n.providers, [
      ...entries.map((entry) => ({
        label: [entry.name, entry.id, entry.configured ? n.connected : ""].filter(Boolean).join("  ·  "),
        run: () => ui.options(entry.name, actions(entry)),
      })),
      ...add.map(([kind, label]) => ({ label: "+ " + label, run: () => edit(kind) })),
    ]);
  } else {
    const [action, id, extra] = argument.split(/\s+/);
    if (!id || extra) return copy.invalid;
    const entry = entries.find((x) => x.id === id);
    if (action === "add" && add.some(([kind]) => kind === id)) edit(id);
    else {
      const choice = entry && actions(entry).find((x) => x.key === (action === "add" ? "edit" : action));
      if (!choice) return copy.invalid;
      await choice.run();
    }
  }
  function render() {
    const hidden = page.kind === "field" && page.secret;
    const lines = [n.providers + "  ·  " + n.all, title];
    if (page.kind === "field")
      lines.push(
        (hidden ? setup.hidden + "  ·  " + (list.secureStorage ? setup.secure : setup.unprotected) : "") +
          "  › " +
          (hidden ? "•".repeat(Math.min(value.length, 24)) : value) +
          "▏",
      );
    if (page.kind === "options")
      lines.push(
        rows(
          page.items.map((row) => row.label),
          index,
        ),
      );
    if (page.kind === "models") {
      const { ids, selected } = page;
      lines.push(
        rows(
          ids.map((id) => (selected.has(id) ? "[×] " : "[ ] ") + id),
          index,
        ),
      );
    }
    if (busy || signing) lines.push(signing ? n.waiting : "…");
    else if (error) lines.push(error);
    const keys = [
      page.kind === "models" ? "↑/↓  ·  " + copy.status.toggle : page.kind === "options" ? "↑/↓" : "",
      page.kind === "result" ? "" : "Enter " + (page.kind === "models" ? s.save : s.confirm),
      "Esc " + s.cancel,
    ];
    lines.push(keys.filter(Boolean).join("  ·  "));
    return lines.join("\n");
  }
  async function run(action: Action) {
    busy = true;
    error = "";
    try {
      await action();
    } catch {
      value = "";
      error = copy.failed;
    } finally {
      busy = false;
    }
  }
  function input(data: string): ReturnType<TerminalPanel["input"]> {
    if (matchesKey(data, "escape") && signing) {
      closed = true;
      value = "";
      signing = false;
      return request({ action: "cancel" }).then(() => {});
    }
    if (closed || (signing ? page.kind !== "field" : busy)) return;
    if (matchesKey(data, "escape")) return "close";
    const current = page;
    const enter = matchesKey(data, "enter");
    if (current.kind === "result") return enter ? "close" : undefined;
    if (current.kind === "field") {
      if (enter) {
        const input = value;
        value = "";
        return run(() => current.submit(input));
      }
      value = editLine(data, value, current.secret ? 16400 : 2048);
    } else if (current.kind === "options") {
      index = nextRow(data, index, current.items.length);
      const item = current.items[index];
      if (item && enter) return run(item.run);
    } else if (current.kind === "confirm") {
      if (enter) return run(current.submit);
    } else {
      const { ids, id, selected } = current;
      index = nextRow(data, index, ids.length);
      const model = ids[index];
      if (matchesKey(data, "space") && model) {
        if (!selected.delete(model)) selected.add(model);
      }
      if (enter)
        return run(async () => {
          await request({ action: "enable", id, models: ids.filter((x) => selected.has(x)) });
          ui.saved();
        });
    }
  }
  return {
    render,
    input,
    get closed() {
      return closed;
    },
    get result() {
      return result;
    },
  };
}
