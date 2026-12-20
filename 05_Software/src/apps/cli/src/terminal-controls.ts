import type { AutocompleteProvider } from "@earendil-works/pi-tui";
import {
  modelReferenceSchema,
  terminalChoicesSchema,
  terminalReasoningSchema,
  terminalReloadSchema,
  terminalStatusSchema,
} from "@vera/shared";
import type { CliSession } from "./session-host.js";
import { openCapabilities } from "./terminal-capabilities.js";
import { openContext } from "./terminal-context.js";
import type { ControlCopy } from "./terminal-control-copy.js";
import { changelog, openImport, releases, shortcuts } from "./terminal-experience.js";
import { loginCopy } from "./terminal-login-copy.js";
import { openLogins } from "./terminal-logins.js";
import { openNavigation } from "./terminal-navigation.js";
import { openProviders } from "./terminal-providers.js";
import { openSettings, type TerminalPanel } from "./terminal-settings.js";
import { openStatusEditor, statusDetails } from "./terminal-status.js";

export interface TerminalMenu {
  title: string;
  values: string[];
  labels: string[];
  index: number;
  choose(value: string): Promise<string>;
}

const commands = [
  "/help",
  "/model",
  "/reasoning",
  "/tools",
  "/plugins",
  "/skills",
  "/status",
  "/statusline",
  "/settings",
  "/advanced",
  "/permissions",
  "/providers",
  "/logins",
  "/workbench",
  "/new",
  "/resume",
  "/rename",
  "/archive",
  "/context",
  "/compact",
  "/export",
  "/import",
  "/hotkeys",
  "/changelog",
  "/reload",
  "/login",
  "/logout",
  "/exit",
];

function sessionCommands(session: CliSession) {
  return session.control ? commands : commands.filter((name) => ["/help", "/status", "/exit"].includes(name));
}

/** Never echo arguments or arbitrary command names into transcript headings. */
export function commandLabel(input: string) {
  return commands.find((name) => input === name || input.startsWith(name + " ")) ?? "/";
}

/** Complete only a command name in the active conversation editor. */
export function commandCompletion(session: CliSession, active: () => boolean): AutocompleteProvider {
  const names = sessionCommands(session);
  return {
    async getSuggestions(lines, row, column) {
      const prefix = lines[0];
      if (
        !active() ||
        lines.length !== 1 ||
        row !== 0 ||
        !prefix?.startsWith("/") ||
        column !== prefix.length
      )
        return null;
      const items = names.filter((name) => name.startsWith(prefix)).map((value) => ({ value, label: value }));
      return items.length ? { prefix, items } : null;
    },
    applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
      if (
        !active() ||
        lines.length !== 1 ||
        lines[0] !== prefix ||
        cursorLine !== 0 ||
        cursorCol !== prefix.length
      )
        return { lines, cursorLine, cursorCol };
      const completed = `${item.value} `;
      return { lines: [completed], cursorLine: 0, cursorCol: completed.length };
    },
  };
}

/** Evaluate a submitted slash command without sending its text to the provider. */
export async function terminalControl(
  input: string,
  session: CliSession,
  model: string,
  copy: ControlCopy,
  redraw?: () => void,
): Promise<string | TerminalMenu | TerminalPanel> {
  const match = /^(\/\S+)(?:\s+([^\n]*))?$/.exec(input);
  const command = match?.[1];
  const argument = match?.[2]?.trim();
  if (!command || !commands.includes(command)) return copy.unknown;
  if (command === "/help") return `${sessionCommands(session).join("   ")}\n${copy.help}`;
  if (command === "/status") {
    const details = session.control
      ? statusDetails(terminalStatusSchema.parse(await session.control({ op: "status" })), copy.status)
      : model;
    return [session.workbench, session.id, details].filter(Boolean).join("\n");
  }
  if (!session.control) return copy.profileOnly;
  const call = session.control.bind(session);
  if (command === "/import") return openImport(call, copy, argument);
  if (["/hotkeys", "/changelog", "/reload", "/login", "/logout", "/logins"].includes(command) && argument)
    return copy.invalid;
  if (command === "/hotkeys") return shortcuts(copy);
  if (command === "/changelog") return changelog(await releases(call, copy), copy);
  if (command === "/login" || command === "/logout")
    return openProviders(call, copy, command === "/login" ? "login chatgpt" : "disconnect chatgpt", redraw);
  if (command === "/reload") {
    const counts = terminalReloadSchema.parse(await call({ op: "reload" }));
    return [
      copy.experience.reloaded,
      counts.skills + " " + copy.skills,
      counts.plugins + " " + copy.plugins,
    ].join("  ·  ");
  }
  if (["/context", "/compact", "/export"].includes(command))
    return openContext(call, copy, command, argument);
  if (command === "/providers") return openProviders(call, copy, argument, redraw);
  if (command === "/logins")
    return openLogins(call, copy, loginCopy[copy.experience.language].title, async () => {});
  if (["/workbench", "/new", "/resume", "/rename", "/archive"].includes(command))
    return openNavigation(call, copy, command, argument, session.id);
  if (command === "/statusline") return openStatusEditor(call, copy, argument);
  if (command === "/settings" || command === "/permissions" || command === "/advanced")
    return openSettings(call, copy, argument, command, redraw);
  if (command === "/model" || command === "/reasoning") {
    let menu: TerminalMenu;
    if (command === "/model") {
      const values = terminalChoicesSchema.parse(await call({ op: "models" }));
      menu = {
        title: copy.model,
        values,
        labels: values,
        index: Math.max(0, values.indexOf(model)),
        choose: async (value) => modelReferenceSchema.parse(await call({ op: "model", model: value })),
      };
    } else {
      const reasoning = terminalReasoningSchema.parse(await call({ op: "reasoning" }));
      if (!reasoning.options.length) return copy.noReasoning;
      const values = ["-", ...reasoning.options];
      menu = {
        title: copy.reasoning,
        values,
        labels: [copy.default, ...values.slice(1)],
        index: Math.max(0, values.indexOf(reasoning.selected ?? "-")),
        choose: async (value) => {
          const updated = terminalReasoningSchema.parse(
            await call({
              op: "setReasoning",
              model: reasoning.modelRef,
              value: value === "-" ? null : value,
            }),
          );
          return `${updated.modelRef}  ${updated.selected ?? copy.default}`;
        },
      };
    }
    if (!menu.values.length) return copy.empty;
    if (argument) return menu.values.includes(argument) ? menu.choose(argument) : copy.invalid;
    return menu;
  }
  const key = command.slice(1);
  if (key !== "skills" && key !== "tools" && key !== "plugins") return copy.unknown;
  return openCapabilities(call, copy, key, argument);
}
