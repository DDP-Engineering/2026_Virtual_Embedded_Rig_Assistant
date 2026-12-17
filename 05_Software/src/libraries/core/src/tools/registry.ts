import type { ImageContent } from "@earendil-works/pi-ai";
import { type BuiltinToolName, builtinToolNames, delegatedSessionToolNames } from "@vera/shared";
import { toolSpecs } from "../agent/tool.js";
import type { ToolDef } from "../agent/types.js";
import { pluginInstallTool, pluginValidateTool } from "../plugins/authoring.js";
import { runCommandTool } from "../plugins/command-tools.js";
import { programOutputTool, programStopTool, runProgramTool } from "../plugins/program-tools.js";
import { artifactListTool } from "./artifact-list.js";
import { artifactSaveTool } from "./artifact-save.js";
import { askUserTool } from "./ask-user.js";
import { browserTools } from "./browser.js";
import type { ToolContext, ToolDefinition } from "./context.js";
import { toolLimit, toolSignal } from "./context.js";
import { decodeRegisterTool } from "./decode-register.js";
import { delegatedSessionTools } from "./delegated-sessions.js";
import { readDocTool, searchDocsTool } from "./documents.js";
import { editTool } from "./edit.js";
import { globTool } from "./glob.js";
import { grepTool } from "./grep.js";
import { helpTool } from "./help.js";
import { listTool } from "./list.js";
import { loadSkillTool } from "./load-skill.js";
import { memorySaveTool } from "./memory.js";
import { parseLogTool } from "./parse-log.js";
import { readTool } from "./read.js";
import { capToolResult } from "./result-bounds.js";

export { capToolResult, programToolNames, TOOL_RESULT_CAP } from "./result-bounds.js";

import { terminalReadTool } from "./terminal-read.js";
import { todoTool } from "./todo.js";
import { viewImageTool } from "./view-image.js";
import { webReadTool, webSearchTool } from "./web.js";
import { webDownloadTool } from "./web-download.js";
import { writeTool } from "./write.js";

const builtinDefinitions: Record<BuiltinToolName, ToolDefinition> = {
  terminal_read: terminalReadTool,
  ask_user: askUserTool,
  read: readTool,
  view_image: viewImageTool,
  list: listTool,
  glob: globTool,
  grep: grepTool,
  parse_log: parseLogTool,
  decode_register: decodeRegisterTool,
  write: writeTool,
  edit: editTool,
  artifact_save: artifactSaveTool,
  artifact_list: artifactListTool,
  todo: todoTool,
  search_docs: searchDocsTool,
  read_doc: readDocTool,
  load_skill: loadSkillTool,
  web_search: webSearchTool,
  web_read: webReadTool,
  web_download: webDownloadTool,
  run_program: runProgramTool,
  run_command: runCommandTool,
  program_output: programOutputTool,
  program_stop: programStopTool,
  plugin_validate: pluginValidateTool,
  plugin_install: pluginInstallTool,
  help: helpTool,
};
// Identity also excludes host-provided definitions reusing a built-in name.
const delegatedTools: ReadonlySet<ToolDefinition> = new Set([
  readTool,
  listTool,
  globTool,
  grepTool,
  parseLogTool,
  decodeRegisterTool,
  searchDocsTool,
  readDocTool,
  writeTool,
  editTool,
  runCommandTool,
  runProgramTool,
  programOutputTool,
  programStopTool,
]);

const delegationNames = new Set<string>(delegatedSessionToolNames);

type ArgumentIssues = readonly { path: readonly PropertyKey[]; message: string }[];

/**
 * Why a tool call's arguments were rejected, naming each field. The runtime used zod's raw JSON dump
 * for every tool but parse_log and decode_register (E6); a model repairs a call faster from this.
 */
function invalidArgumentsText(name: string, issues: ArgumentIssues): string {
  return `Invalid arguments for ${name}: ${issues.map((issue) => `${issue.path.map(String).join(".") || "arguments"}: ${issue.message}`).join("; ")}`;
}

function analysisArgumentError(
  name: string,
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
) {
  const rule =
    name === "parse_log"
      ? "Use a path allowed by the current mode and exactly one profile or pattern."
      : name === "decode_register"
        ? "Supply definitionPath, register and an unsigned decimal/hex string."
        : undefined;
  if (!rule) return undefined;
  const problems = issues
    .slice(0, 4)
    .map(
      (issue) => `${issue.path.map(String).join(".") || "arguments"}: ${issue.message.replace(/\.$/, "")}`,
    );
  return JSON.stringify({
    isError: true,
    code: "INVALID",
    reason: "invalid_arguments",
    error: `${rule} Problem: ${problems.join("; ")}.`,
  });
}

export interface ToolOutcome {
  text: string;
  image?: ImageContent;
  onPublish?: () => void;
  committed?: true;
  truncated: boolean;
  isError: boolean;
}
export class ToolRegistry {
  private readonly definitions: readonly ToolDefinition[];
  constructor(
    definitions: readonly ToolDefinition[] = [
      ...builtinToolNames.map((name) => builtinDefinitions[name]),
      ...delegatedSessionTools,
      ...browserTools,
    ],
  ) {
    const names = definitions.map((tool) => tool.name);
    if (new Set(names).size !== names.length) throw Error("Duplicate tool name.");
    this.definitions = [...definitions];
  }
  available(disabled: readonly string[] = []): ToolDefinition[] {
    return this.definitions.filter((tool) => !disabled.includes(tool.name));
  }
  private availableFor(ctx: ToolContext, disabled: readonly string[]): ToolDefinition[] {
    return this.available(disabled).filter((tool) => {
      if (ctx.delegated) {
        if (!delegatedTools.has(tool)) return false;
        if (
          (ctx.permissionMode?.() ?? "read-only") === "read-only" &&
          (tool.class === "write" || tool === runCommandTool)
        )
          return false;
      }
      if (delegationNames.has(tool.name)) return !!ctx.delegation && delegatedSessionTools.includes(tool);
      return tool.available?.(ctx) ?? true;
    });
  }
  private capResult(ctx: ToolContext, name: string, value: Record<string, unknown>) {
    return capToolResult(
      value,
      delegationNames.has(name) ? ctx.delegation?.resultSecrets() : undefined,
      toolLimit(ctx, "toolResultChars"),
      name,
    );
  }
  specs(disabled: readonly string[] = []) {
    return toolSpecs(
      this.available(disabled).map(({ name, description, params, class: toolClass }) => ({
        name,
        description,
        params,
        class: toolClass,
        execute: async () => "",
      })),
    );
  }
  async prepare(
    ctx: ToolContext,
    name: string,
    raw: unknown,
    signal: AbortSignal,
    disabled: readonly string[] = [],
  ) {
    signal.throwIfAborted();
    const tool = this.availableFor(ctx, disabled).find((definition) => definition.name === name);
    if (!tool?.prepare) throw Error("Prepared tool is unavailable.");
    return tool.prepare(
      ctx,
      tool.params.parse(tool.repair ? tool.repair(raw) : raw),
      toolSignal(ctx, signal),
    );
  }
  async execute(
    ctx: ToolContext,
    name: string,
    raw: unknown,
    signal: AbortSignal,
    disabled: readonly string[] = [],
    callId?: string,
    deferPublish = false,
  ): Promise<ToolOutcome> {
    let result: Awaited<ReturnType<ToolDefinition["execute"]>>;
    let isError = false;
    let memorySave = false;
    let committed: true | undefined;
    let effectiveSignal = signal;
    try {
      signal.throwIfAborted();
      const tool = this.availableFor(ctx, disabled).find((definition) => definition.name === name);
      if (!tool) {
        if (name === "parse_log" || name === "decode_register")
          return {
            text: JSON.stringify({
              isError: true,
              code: "DENIED",
              reason: "tool_disabled",
              error: `Enable ${name} in the workbench tools.`,
            }),
            isError: true,
            truncated: false,
          };
        throw Error(`Tool ${name} is unavailable. Choose an enabled tool.`);
      }
      const parsed = tool.params.safeParse(tool.repair ? tool.repair(raw) : raw);
      if (!parsed.success) {
        const text = analysisArgumentError(name, parsed.error.issues);
        if (text) return { text, isError: true, truncated: false };
        throw Error(invalidArgumentsText(name, parsed.error.issues));
      }
      // The clarification wait belongs to the turn even if its filesystem permissions change.
      effectiveSignal = tool === askUserTool ? signal : toolSignal(ctx, signal);
      memorySave = tool === memorySaveTool;
      result = await tool.execute(ctx, parsed.data, effectiveSignal, callId, true);
      if (memorySave && result.committed === true) committed = true;
      if (!committed) effectiveSignal.throwIfAborted();
    } catch (error) {
      isError = true;
      result = {
        isError: true,
        error: effectiveSignal.aborted
          ? "Tool aborted."
          : error instanceof Error
            ? error.message
            : "Tool failed. Retry or narrow the request.",
      };
    }
    try {
      const { image, onPublish, ...data } = result;
      if (memorySave) delete data.committed;
      const capped = this.capResult(ctx, name, data);
      const failed = isError || data.isError === true || JSON.parse(capped.text).isError === true;
      const outcome = {
        ...capped,
        isError: failed,
        ...(!failed && image && { image }),
        ...(!failed && committed && { committed }),
      };
      if (!failed && onPublish) {
        const publish = () => {
          effectiveSignal.throwIfAborted();
          onPublish();
        };
        if (deferPublish) return { ...outcome, onPublish: publish };
        publish();
      }
      return outcome;
    } catch {
      return {
        text: '{"isError":true,"error":"Tool result is not valid JSON. Retry or narrow the request."}',
        isError: true,
        truncated: false,
      };
    }
  }
  /** Existing WP10 runtime owns the error-result flag; its catch consumes this bounded JSON. */
  bind(ctx: ToolContext, disabled: readonly string[] = []): ToolDef[] {
    const blocked = [...disabled, ...(ctx.permissionMode?.() === "read-only" ? ["run_command"] : [])];
    return this.availableFor(ctx, blocked).map((tool) => ({
      name: tool.name,
      class: tool.class,
      description: tool.description,
      params: tool.params,
      ...(tool.repair ? { repair: tool.repair } : {}),
      invalidArguments: (issues) =>
        analysisArgumentError(tool.name, issues) ?? invalidArgumentsText(tool.name, issues),
      ...(tool.available ? { available: () => tool.available?.(ctx) === true } : {}),
      ...(tool.requiresImages && { requiresImages: true as const }),
      ...(tool.publish
        ? {
            publish: (args: unknown, output: string) => {
              const refreshed = tool.publish?.(ctx, args, output) ?? output;
              return typeof refreshed === "string"
                ? refreshed
                : this.capResult(ctx, tool.name, refreshed).text;
            },
          }
        : {}),
      execute: async (args, signal, callId) => {
        const outcome = await this.execute(ctx, tool.name, args, signal, blocked, callId, true);
        if (outcome.isError) throw Error(outcome.text);
        const { text, image, onPublish, committed } = outcome;
        return image || onPublish || committed
          ? {
              text,
              ...(image && { image }),
              ...(onPublish && { onPublish }),
              ...(committed && { committed }),
            }
          : text;
      },
    }));
  }
}
