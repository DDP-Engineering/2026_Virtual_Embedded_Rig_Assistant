import {
  modelReferenceSchema,
  terminalCapabilitiesSchema,
  terminalChoicesSchema,
  terminalReasoningSchema,
} from "@vera/shared";
import type { CliSession } from "./session-host.js";
import type { ControlCopy } from "./terminal-control-copy.js";

export interface TerminalMenu {
  title: string;
  values: string[];
  labels: string[];
  index: number;
  choose(value: string): Promise<string>;
}

const commands = ["/help", "/model", "/reasoning", "/tools", "/plugins", "/skills", "/status", "/exit"];

/** Evaluate a submitted slash command without sending its text to the provider. */
export async function terminalControl(
  input: string,
  session: CliSession,
  model: string,
  copy: ControlCopy,
): Promise<string | TerminalMenu> {
  const match = /^(\/\S+)(?:\s+([^\n]*))?$/.exec(input);
  const command = match?.[1];
  const argument = match?.[2]?.trim();
  if (!command || !commands.includes(command)) return copy.unknown;
  if (command === "/help") return `${commands.join("   ")}\n${copy.help}`;
  if (command === "/status") {
    const current = session.control
      ? terminalReasoningSchema.parse(await session.control({ op: "reasoning" }))
      : undefined;
    return [
      session.workbench,
      session.id,
      current?.modelRef ?? model,
      ...(current?.options.length ? [`${copy.reasoning}  ${current.selected ?? copy.default}`] : []),
    ]
      .filter(Boolean)
      .join("\n");
  }
  if (!session.control) return copy.profileOnly;
  const call = session.control.bind(session);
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
  const values = terminalCapabilitiesSchema.parse(await call({ op: "capabilities" }))[key];
  return `${copy[key]}\n${values.length ? values.join("  ·  ") : copy.empty}`;
}
