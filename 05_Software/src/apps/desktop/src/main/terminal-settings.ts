import { createHash } from "node:crypto";
import type { SessionService, SettingsService, WorkbenchService } from "@vera/core";
import {
  advancedPatchSchema,
  advancedScope,
  boundLayouts,
  isTerminalProfileKey,
  modelReferenceSchema,
  permissionModeSchema,
  type Settings,
  statusLayout,
  type TerminalCall,
  terminalChoicesSchema,
  terminalSettingRows,
  veraError,
  type WorkbenchConfig,
  type WorkbenchPatch,
} from "@vera/shared";
import type { CredentialFile } from "./credentials.js";
import type { PluginListingHost } from "./plugin-list-host.js";
import { profilePatch, profileRows } from "./terminal-preferences.js";

export interface TerminalSettingsHost {
  applyTheme(theme: Settings["theme"]): void;
  settings: SettingsService;
  pluginListings: PluginListingHost;
  credentials: CredentialFile;
}

/** Mirror the Desktop Bypass review for the leased workbench, never the focused window. */
async function bypassRules(
  host: TerminalSettingsHost,
  workbench: WorkbenchService,
  current?: WorkbenchConfig,
) {
  const { folder, config } = workbench.getSnapshot();
  const installed = await host.pluginListings.list(folder, true);
  const enabled = current?.plugins.enabled ?? workbench.enabledPlugins(config.id);
  const rules = installed
    .filter((p) => enabled.includes(p.id) && !p.issues.length && p.tier !== "trial")
    .flatMap((p) =>
      (p.irreversible ?? []).map((r) =>
        host.credentials.scrub(`${p.name ?? p.id}: ${r.match}${r.note ? ` — ${r.note}` : ""}`),
      ),
    );
  return { rules, token: createHash("sha256").update(JSON.stringify(rules)).digest("hex") };
}

export async function terminalSettings(
  call: Extract<TerminalCall, { op: "settings" | "setSetting" | "bypassRules" }>,
  host: TerminalSettingsHost,
  workbench: WorkbenchService,
  service: SessionService,
  id: string,
  signal: AbortSignal,
  models: () => Promise<unknown>,
) {
  signal.throwIfAborted();
  if (call.op === "bypassRules") return bypassRules(host, workbench);
  const { scope } = call;
  const { config } = workbench.getSnapshot();
  function rows(current = config) {
    const session = service.get(id).snapshot;
    const profile = host.settings.get().settings;
    const clean = (model: string | null) => (model === null ? null : host.credentials.scrub(model));
    const result = terminalSettingRows(
      scope,
      { app: profile.advanced, workbench: current.advanced, session: session.advanced },
      {
        profile: clean(profile.defaultModel),
        workbench: clean(current.agent.model),
        mode: scope === "session" ? session.mode : current.agent.permission_mode,
      },
    );
    const { layout, origin } = statusLayout(boundLayouts(profile.terminalStatus, current.id, id), scope);
    result.push({ key: "statusline", value: layout.preset, origin });
    if (scope === "profile") result.unshift(...profileRows(profile, host.credentials));
    return result;
  }
  if (call.op === "settings") return rows();
  const { expected, value, confirmation } = call;
  const { key } = expected;
  if (key === "statusline") throw veraError("INVALID");
  function validate(current: WorkbenchConfig = workbench.getSnapshot().config) {
    signal.throwIfAborted();
    const row = rows(current).find((r) => r.key === key);
    if (!row) throw veraError("INVALID");
    if (row.origin !== expected.origin || row.value !== expected.value) throw veraError("CONFLICT");
    return true;
  }
  validate();
  async function checkRules(current?: WorkbenchConfig) {
    if (confirmation !== (await bypassRules(host, workbench, current)).token) throw veraError("CONFLICT");
  }
  const save = (patch: WorkbenchPatch) =>
    workbench.updateConfig(patch, config.id, [], {}, undefined, async (current) => {
      if (patch.agent?.permission_mode === "bypass") await checkRules(current);
      validate(current);
    });
  if (isTerminalProfileKey(key)) {
    if (scope !== "profile") throw veraError("INVALID");
    const patch = profilePatch(key, value, call.confirmMaskOff);
    if (host.credentials.containsSecret(patch)) throw veraError("INVALID");
    const saved = await host.settings.update(patch, () => validate());
    if (key === "theme") host.applyTheme(saved.settings.theme);
  } else if (key === "permissions") {
    const parsed = permissionModeSchema.safeParse(value);
    if (!parsed.success) throw veraError("INVALID");
    const mode = parsed.data;
    if (mode === "bypass" && !call.confirmation) throw veraError("DENIED");
    if (scope === "session") {
      if (mode === "bypass") {
        await checkRules();
        validate();
      }
      service.setMode(id, mode, mode === "bypass");
    } else await save({ agent: { permission_mode: mode } });
  } else if (key === "defaultModel") {
    const parsed = modelReferenceSchema.nullable().safeParse(value);
    if (!parsed.success || (parsed.data !== null && host.credentials.containsSecret(parsed.data)))
      throw veraError("INVALID");
    const model = parsed.data;
    if (model !== null && !terminalChoicesSchema.parse(await models()).includes(model))
      throw veraError("INVALID");
    if (scope === "profile") await host.settings.update({ defaultModel: model }, () => validate());
    else await save({ agent: { model } });
  } else {
    if (typeof value === "string") throw veraError("INVALID");
    const patch = advancedPatchSchema(advancedScope(scope)).safeParse({ [key]: value });
    if (!patch.success) throw veraError("INVALID");
    if (scope === "session") service.setAdvanced(id, key, value);
    else if (scope === "profile") await host.settings.update({ advanced: patch.data }, () => validate());
    else await save({ advanced: patch.data });
  }
}
