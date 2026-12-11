import { createHash } from "node:crypto";
import { ToolRegistry, type WorkbenchService } from "@vera/core";
import {
  type CapabilityKind,
  canSelectCapability,
  configurationNeeds,
  type PluginInstalled,
  type PluginParameters,
  type PluginProgramStatus,
  type PluginSettingState,
  requiredPrograms,
  type TerminalCall,
  type TerminalCapability,
  veraError,
  type WorkbenchConfig,
} from "@vera/shared";
import type { SessionsHost } from "./sessions.js";
import type { TerminalSettingsHost } from "./terminal-settings.js";

export interface TerminalCapabilityHost extends TerminalSettingsHost {
  pluginsChanged(id: string): void;
  pluginPrograms(folder: string, id: string): Promise<readonly PluginProgramStatus[]>;
  pluginSettingStates(folder: string, parameters: PluginParameters): Promise<PluginSettingState[]>;
}

function entry(data: Omit<TerminalCapability, "revision">, identity?: string): TerminalCapability {
  const revision = createHash("sha256")
    .update(JSON.stringify([data, identity]))
    .digest("hex");
  return { ...data, revision };
}
function pluginEntry(p: PluginInstalled, selected: string[]) {
  const reason = p.issues.some((i) => i.code === "untrusted" || i.code === "changed")
    ? "untrusted"
    : p.issues.length
      ? "invalid"
      : undefined;
  return entry(
    {
      name: p.id,
      source: p.source ?? "unknown",
      enabled: selected.includes(p.id),
      reason,
      description: [p.name, p.version, p.description].filter(Boolean).join(" · "),
      tools: p.manifest?.tools?.names,
      programs: Object.keys(p.manifest?.programs ?? {}),
      skills: p.composition?.skills.map((s) => s.name),
    },
    p.sha256,
  );
}

/** Resolve program and parameter state only when the operator inspects this package. */
async function setup(
  host: TerminalCapabilityHost,
  folder: string,
  p: PluginInstalled,
  item: TerminalCapability,
) {
  const manifest = p.manifest;
  if (!manifest || item.reason) return;
  if (Object.keys(manifest.programs).length) {
    const programs = await host.pluginPrograms(folder, p.id);
    item.missing = requiredPrograms([...programs])
      .filter((v) => v.state !== "ready")
      .map((v) => v.name);
  }
  if (manifest.settings)
    item.needs = configurationNeeds(
      manifest.settings,
      await host.pluginSettingStates(folder, manifest.settings),
    );
}

const reservedTools = new Set(new ToolRegistry().available().map((tool) => tool.name));
function toolEntries(
  plugins: PluginInstalled[],
  definitions: ReturnType<SessionsHost["capabilities"]>,
  config: WorkbenchConfig,
) {
  const tools = new Map(definitions.map((t) => [t.name, t]));
  const enabled = (name: string) => !config.tools.disabled.includes(name);
  const rows = definitions
    .filter((tool) => reservedTools.has(tool.name))
    .map((tool) => entry({ ...tool, enabled: enabled(tool.name), source: "core" }));
  // Several official plugins may contribute a single merged write tool.
  const providers = new Map<string, PluginInstalled[]>();
  for (const plugin of plugins) {
    for (const name of plugin.manifest?.tools?.names ?? []) {
      if (reservedTools.has(name)) continue;
      const group = providers.get(name) ?? [];
      group.push(plugin);
      providers.set(name, group);
    }
  }
  for (const [name, group] of providers) {
    const healthy = group.filter((p) => !p.issues.length);
    const official = healthy.filter((p) => p.tier === "official");
    const active = official.filter((p) => config.plugins.enabled.includes(p.id));
    const owners = [active, official, healthy].find((list) => list.length) ?? group;
    const tool = tools.get(name);
    const reason = !healthy.length
      ? "invalid"
      : !official.length
        ? "officialOnly"
        : !active.length
          ? "pluginOff"
          : !tool
            ? "unavailable"
            : tool.reason;
    rows.push(
      entry(
        {
          name,
          source: "plugin",
          plugin: owners.map((p) => p.id).join(", "),
          enabled: enabled(name),
          description: tool?.description,
          reason,
        },
        JSON.stringify(owners.map((p) => p.sha256)),
      ),
    );
  }
  return rows;
}

type Request = Extract<TerminalCall, { op: "capabilities" | "setCapability" | "showSkill" }>;

/** Always resolve targets against the leased workbench. Never take paths or skill sources from the client. */
export async function terminalCapabilities(
  call: Request,
  host: TerminalCapabilityHost,
  workbench: WorkbenchService,
  tools: () => ReturnType<SessionsHost["capabilities"]>,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const { folder, config } = workbench.getSnapshot();
  const id = config.id;
  const kind: CapabilityKind = call.op === "showSkill" ? "skills" : call.kind;
  const plugins =
    kind === "skills" ? [] : await host.pluginListings.list(folder, call.op === "setCapability");
  let rows: TerminalCapability[];
  if (kind === "skills") {
    const skills = await workbench.listSkills(id);
    rows = skills.map((s) =>
      entry({
        name: s.name,
        source: s.source,
        plugin: s.plugin,
        enabled: s.enabled,
        description: s.description,
        reason: s.error ? "invalid" : undefined,
      }),
    );
  } else if (kind === "tools") rows = toolEntries(plugins, tools(), config);
  else {
    rows = plugins.map((p) => pluginEntry(p, config.plugins.enabled));
    for (const name of config.plugins.enabled)
      if (!plugins.some((p) => p.id === name))
        rows.push(entry({ name, source: "unknown", enabled: true, reason: "unavailable" }));
  }
  signal.throwIfAborted();
  const safe = rows.filter((r) => !host.credentials.containsSecret(r.name));
  const selected = safe.find((r) => r.name === call.name);
  if (call.op === "capabilities") {
    if (call.name && kind === "plugins" && selected) {
      const p = plugins.find((p) => p.id === call.name);
      if (p) {
        // A failed probe must not hide a package or prevent disabling it.
        try {
          await setup(host, folder, p, selected);
        } catch {
          selected.setupUnknown = true;
        }
      }
    }
    return host.credentials.sanitize(call.name ? (selected ? [selected] : []) : safe);
  }
  if (!selected) throw veraError("INVALID");
  if (call.revision !== selected.revision) throw veraError("CONFLICT");
  const { name, source } = selected;
  if (call.op === "showSkill") {
    if (
      selected.reason ||
      !(source === "user" || source === "workbench" || source === "plugin" || source === "official")
    )
      throw veraError("DENIED");
    return host.credentials.scrub((await workbench.openSkill(id, source, name)).content);
  }
  if (call.enabled && !canSelectCapability(kind, { ...selected, enabled: false })) throw veraError("DENIED");
  if (call.enabled === selected.enabled) return;
  const guard = (current: WorkbenchConfig) => {
    signal.throwIfAborted();
    const active =
      kind === "plugins" ? current.plugins.enabled.includes(name) : !current[kind].disabled.includes(name);
    if (active !== selected.enabled) throw veraError("CONFLICT");
    if (kind === "tools" && JSON.stringify(current.tools.disabled) !== JSON.stringify(config.tools.disabled))
      throw veraError("CONFLICT");
  };
  if (kind === "plugins") {
    await workbench.togglePlugin(id, name, call.enabled, guard);
    host.pluginsChanged(name);
  } else if (kind === "skills") await workbench.toggleSkill(id, name, call.enabled, guard);
  else {
    const disabled = config.tools.disabled.filter((n) => n !== name);
    if (!call.enabled) disabled.push(name);
    await workbench.updateConfig({ tools: { disabled } }, id, [], {}, undefined, guard);
  }
}
