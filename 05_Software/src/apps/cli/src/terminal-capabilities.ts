import { stripVTControlCharacters } from "node:util";
import { isKeyRepeat, matchesKey, truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import {
  type CapabilityKind,
  canSelectCapability,
  skillBodySchema,
  type TerminalCall,
  type TerminalCapability,
  terminalCapabilitiesSchema,
} from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";
import { openPluginSetup } from "./terminal-plugin-setup.js";
import type { TerminalPanel } from "./terminal-settings.js";

type Call = (request: TerminalCall) => Promise<unknown>;

const oneLine = (text: string) => stripVTControlCharacters(text).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");

/** Inline requests and the picker use the same validated records, including the observed revision. */
export async function openCapabilities(
  call: Call,
  copy: ControlCopy,
  kind: CapabilityKind,
  argument?: string,
): Promise<TerminalPanel | string> {
  const c = copy.capability;
  const setup = copy.setup;
  const plugins = kind === "plugins";
  const tools = kind === "tools";
  if (plugins && argument && /^(install|review|configure|provision|trust)(?:\s|$)/.test(argument))
    return openPluginSetup(call, copy, argument);
  const labels = copy.settings;
  const title = copy[kind] + "  ·  " + labels.workbench;
  const allowed = kind === "skills" ? ["enable", "disable", "show", "info"] : ["enable", "disable", "info"];
  const [action, name, extra] = (argument ?? "").split(/\s+/);
  if (
    (action && action !== "list" && !allowed.includes(action)) ||
    extra ||
    (action === "list" && name) ||
    (action && action !== "list" && !name)
  )
    return copy.invalid;
  const load = async (name?: string) =>
    terminalCapabilitiesSchema.parse(await call({ op: "capabilities", kind, ...(name ? { name } : {}) }));
  const toggle = (item: TerminalCapability, enabled: boolean) =>
    call({ op: "setCapability", kind, name: item.name, revision: item.revision, enabled });
  const read = async (item: TerminalCapability) =>
    skillBodySchema.parse(await call({ op: "showSkill", name: item.name, revision: item.revision }));
  const origin = (item: TerminalCapability) =>
    c[item.source] + (item.plugin ? " · " + oneLine(item.plugin) : "");
  function line(item: TerminalCapability) {
    return [
      oneLine(item.name),
      item.enabled ? c.enabled : c.disabled,
      origin(item),
      item.reason && c[item.reason],
    ]
      .filter(Boolean)
      .join("  ·  ");
  }
  function details(item: TerminalCapability) {
    const text = [line(item)];
    if (item.description) text.push(oneLine(item.description));
    for (const key of ["programs", "tools", "skills", "missing", "needs"] as const) {
      const names = item[key];
      if (names?.length)
        text.push(
          (key === "tools" || key === "skills" ? copy[key] : c[key]) + "  " + names.map(oneLine).join(", "),
        );
    }
    if (item.setupUnknown) text.push(c.unavailableSetup);
    if (plugins && item.missing?.length) text.push("/plugins provision " + item.name);
    if (plugins && item.needs?.length) text.push("/plugins configure " + item.name);
    return text.join("\n");
  }
  let rows = await load(name);
  if (name) {
    const item = rows.find((r) => r.name === name);
    if (!item) return copy.invalid;
    if (action === "info") return details(item);
    if (action === "show") return item.reason ? c[item.reason] : read(item);
    const enabled = action === "enable";
    if (enabled && !canSelectCapability(kind, item)) return item.reason ? c[item.reason] : copy.invalid;
    if (item.enabled !== enabled) await toggle(item, enabled);
    return [title, details({ ...item, enabled })].join("\n");
  }
  if (action === "list") return [title, rows.length ? rows.map(line).join("\n") : copy.empty].join("\n");
  let index = 0,
    filter = "",
    selected: TerminalCapability | undefined,
    choice = 0,
    working = false,
    message = "";
  let child: TerminalPanel | undefined;
  const startSetup = (command: string) =>
    task(async () => {
      child = await openPluginSetup(call, copy, command);
    });
  let body: string | undefined,
    offset = 0,
    last = 0;
  const visible = () =>
    rows.filter((r) =>
      [r.name, r.plugin, r.description].join(" ").toLowerCase().includes(filter.toLowerCase()),
    );
  function options(item: TerminalCapability) {
    const actions = [];
    if (kind === "skills" && !item.reason) actions.push(c.show);
    if (canSelectCapability(kind, item)) actions.push(item.enabled ? c.disable : c.enable);
    if (plugins) {
      if (item.source === "workbench") actions.push(setup.trust);
      if (!item.reason) {
        actions.push(setup.configure);
        if (item.programs?.length) actions.push(setup.provision);
      }
    }
    return actions;
  }
  function render(width = 80) {
    if (child) return child.render(width);
    const out = [title];
    if (body !== undefined) {
      const lines = wrapTextWithAnsi(body, Math.max(1, width));
      last = Math.max(0, lines.length - 10);
      offset = Math.min(last, offset);
      return [
        ...out,
        ...lines.slice(offset, offset + 10),
        String(offset + 1) + "/" + lines.length + "  ·  ↑/↓  ·  Esc " + labels.back,
      ].join("\n");
    }
    if (selected) {
      out.push(details(selected), ...options(selected).map((text, i) => (choice === i ? "› " : "  ") + text));
    } else {
      const items = visible(),
        start = Math.max(0, index - 3);
      out.push(labels.filter + "  " + filter + "▏");
      if (plugins) out.push("F3 " + c.catalog + "  ·  F4 " + setup.local);
      if (!items.length) out.push(labels.noResults);
      for (const [i, item] of items.slice(start, start + 7).entries()) {
        const label = tools
          ? [
              (item.enabled ? "[×] " : "[ ] ") + oneLine(item.name),
              item.reason && c[item.reason],
              origin(item),
            ]
              .filter(Boolean)
              .join("  ·  ")
          : line(item);
        out.push(truncateToWidth((start + i === index ? "› " : "  ") + label, width));
      }
    }
    if (working) out.push("…");
    else if (message) out.push(message);
    out.push(
      [
        "↑/↓",
        tools && !selected ? copy.status.toggle : "",
        !selected ? "Enter " + c.details : options(selected).length ? "Enter " + labels.confirm : "",
        !selected ? "F5 " + labels.refresh : "",
        "Esc " + labels.back,
      ]
        .filter(Boolean)
        .join("  ·  "),
    );
    return out.join("\n");
  }
  async function refresh() {
    rows = await load();
    selected = undefined;
    index = Math.min(index, Math.max(0, visible().length - 1));
  }
  async function change(item: TerminalCapability) {
    await toggle(item, !item.enabled);
    await refresh();
    message = labels.saved;
  }
  async function task(action: () => Promise<void>) {
    working = true;
    try {
      await action();
    } catch (error) {
      message =
        error && typeof error === "object" && "code" in error && error.code === "CONFLICT"
          ? labels.conflict
          : copy.failed;
      await refresh();
    } finally {
      working = false;
    }
  }
  function input(data: string): ReturnType<TerminalPanel["input"]> {
    if (working) return;
    if (child) {
      const step = child.input(data);
      if (step === "close") child = undefined;
      else return step;
      return;
    }
    message = "";
    if (plugins && !selected) {
      if (matchesKey(data, "f3")) return startSetup("install catalog");
      if (matchesKey(data, "f4")) return startSetup("install");
    }
    if (matchesKey(data, "escape")) {
      if (body !== undefined) body = undefined;
      else if (selected) selected = undefined;
      else return "close";
      return;
    }
    const dir = matchesKey(data, "down") ? 1 : matchesKey(data, "up") ? -1 : 0;
    const enter = matchesKey(data, "enter");
    if (body !== undefined) {
      offset = Math.max(0, Math.min(last, offset + dir));
      return;
    }
    if (selected) {
      const target = selected;
      const actions = options(target);
      if (!actions.length) return;
      if (dir) choice = (choice + dir + actions.length) % actions.length;
      if (enter && plugins) {
        if (actions[choice] === setup.trust) return startSetup("trust " + target.name);
        if (actions[choice] === setup.configure) return startSetup("configure " + target.name);
        if (actions[choice] === setup.provision) return startSetup("provision " + target.name);
      }
      if (enter)
        return task(async () => {
          if (actions[choice] === c.show) {
            body = stripVTControlCharacters(await read(target));
            offset = 0;
          } else await change(target);
        });
      return;
    }
    const items = visible();
    const row = items[index];
    if (tools && matchesKey(data, "space")) {
      if (row && !isKeyRepeat(data) && canSelectCapability(kind, row)) return task(() => change(row));
      return;
    }
    if (dir && items.length) index = (index + dir + items.length) % items.length;
    else if (matchesKey(data, "f5")) return task(refresh);
    else if (enter && row)
      return task(async () => {
        selected = (await load(row.name)).find((r) => r.name === row.name);
        if (!selected) {
          message = labels.conflict;
          await refresh();
        }
        choice = 0;
      });
    else if (matchesKey(data, "backspace")) {
      filter = filter.slice(0, -1);
      index = 0;
    } else {
      const text = data.startsWith("\x1b[200~") && data.endsWith("\x1b[201~") ? data.slice(6, -6) : data;
      if (/^[\p{L}\d._ -]+$/u.test(text)) {
        filter = (filter + text).slice(0, 255);
        index = 0;
      }
    }
  }
  return {
    input,
    render,
    get closed() {
      return !!child?.closed;
    },
    get result() {
      return child?.result;
    },
  };
}
