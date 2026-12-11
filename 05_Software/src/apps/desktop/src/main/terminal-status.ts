import type { SettingsService } from "@vera/core";
import {
  boundLayouts,
  type SessionState,
  type TerminalCall,
  type TerminalPreferences,
  type TerminalStatus,
  veraError,
} from "@vera/shared";

/** Project only usage and labels. Keep prompts, message bodies and other sessions in the host. */
export function sessionStatus(
  state: SessionState,
  labels: Pick<TerminalStatus, "model" | "reasoning" | "workbench" | "title" | "layouts">,
): TerminalStatus {
  const current = state.contextPending ? undefined : state.usage;
  let counts = state.recordedCompactionUsage ? { ...state.recordedCompactionUsage } : undefined;
  for (const { recordedUsage } of state.turns) {
    if (!recordedUsage) continue;
    counts ??= { inputTokens: 0, outputTokens: 0 };
    counts.inputTokens += recordedUsage.inputTokens;
    counts.outputTokens += recordedUsage.outputTokens;
  }
  return {
    ...labels,
    mode: state.mode,
    turns: state.turns.length,
    tools: state.items.filter((it) => it.kind === "tool").length,
    usage: {
      tokens: current?.requestViewTokens ?? current?.contextTokens,
      window: current?.contextWindow,
      budget: current?.inputBudgetTokens,
      estimated: current?.estimated,
      input: counts?.inputTokens,
      output: counts?.outputTokens,
    },
  };
}

/** Compare active layouts and guard the complete map inside the profile write queue. */
export async function saveLayout(
  settings: SettingsService,
  workbench: string,
  session: string,
  call: Extract<TerminalCall, { op: "setLayout" }>,
  signal: AbortSignal,
) {
  const before = settings.get().settings.terminalStatus;
  if (JSON.stringify(call.expected) !== JSON.stringify(boundLayouts(before, workbench, session)))
    throw veraError("CONFLICT");
  const next: TerminalPreferences = structuredClone(before ?? {});
  const { scope, layout } = call;
  if (scope === "profile") {
    if (layout) next.profile = layout;
    else delete next.profile;
  } else {
    const key = scope === "session" ? "sessions" : "workbenches";
    const id = scope === "session" ? session : workbench;
    next[key] ??= {};
    const map = next[key];
    if (layout) map[id] = layout;
    else delete map[id];
    if (Object.keys(map).length === 0) delete next[key];
  }
  await settings.update({ terminalStatus: next }, (current) => {
    signal.throwIfAborted();
    if (JSON.stringify(current.settings.terminalStatus) !== JSON.stringify(before))
      throw veraError("CONFLICT");
    return true;
  });
}
