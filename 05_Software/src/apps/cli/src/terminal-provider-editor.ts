import {
  bindProviderWorkspace,
  curatedDiscoverySchema,
  curatedProviderPresets,
  type DiscoveredModel,
  type ModelProfile,
  newConnectionOutputTokens,
  type PresetBinding,
  type ProviderList,
  proposedContextWindow,
  proposedImageModels,
  providerDiscoverySchema,
  providerSaveSchema,
  providerTokenDefaults,
  type TerminalProviderRequest,
  veraError,
} from "@vera/shared";
import type { ControlCopy } from "./terminal-control-copy.js";

type Next = void | Promise<void>;
export type Option = { label: string; run: () => Next };
export interface ProviderEditor {
  copy: ControlCopy;
  request: (r: TerminalProviderRequest) => Promise<unknown>;
  options: (title: string, items: Option[], selected?: number) => void;
  field: (title: string, submit: (v: string) => Next, initial?: string, secret?: boolean) => void;
  confirm: (title: string, submit: () => Next) => void;
  saved: () => void;
}
type Custom = ProviderList["custom"][number];
function limits(model: DiscoveredModel, previous?: Custom): ModelProfile {
  const limit = model.loadedContextWindow ?? model.maxContextWindow ?? providerTokenDefaults.contextWindow;
  const prior = previous?.models?.find((m) => m.id === model.id);
  const contextWindow = Math.min(limit, prior?.contextWindow ?? proposedContextWindow(model));
  return {
    ...model,
    contextWindow,
    maxOutputTokens: Math.min(
      prior?.maxOutputTokens ?? newConnectionOutputTokens(contextWindow),
      Math.floor(contextWindow / 4),
    ),
    ...(prior?.reasoning && model.reasoningOptions.includes(prior.reasoning)
      ? { reasoning: prior.reasoning }
      : {}),
    ...(prior?.temperature !== undefined ? { temperature: prior.temperature } : {}),
  };
}

export function editProvider(
  ui: ProviderEditor,
  kind: string,
  previous?: Custom,
  openai?: ProviderList["openai"],
) {
  const { navigation: n, settings: s, setup } = ui.copy;
  const invalid = () => {
    throw veraError("INVALID");
  };
  const required = (v: string) => v.trim() || invalid();
  let name = "",
    baseUrl = "",
    model = "",
    key: string | undefined,
    preset: PresetBinding | undefined;
  let models: ModelProfile[] | undefined;
  let imageModels: string[] = [];
  let contextWindow: number = previous?.contextWindow ?? providerTokenDefaults.contextWindow;
  let maxOutputTokens: number = previous?.maxOutputTokens ?? newConnectionOutputTokens(contextWindow);
  function review() {
    const config = {
      name,
      baseUrl,
      model,
      contextWindow,
      maxOutputTokens,
      ...(preset ? { preset } : {}),
      ...(models
        ? {
            models,
            imageModels,
            protocol: "lmstudio",
            supportsTools: models.find((m) => m.id === model)?.supportsTools,
          }
        : {}),
    };
    const value = providerSaveSchema.parse(
      kind === "openai"
        ? { provider: "openai", apiKey: key, model }
        : { provider: "custom", id: previous?.id, config, apiKey: key },
    );
    ui.confirm(
      [
        s.save + "  ·  " + (name || "OpenAI"),
        baseUrl,
        model,
        preset || kind === "openai"
          ? ""
          : n.context + " " + contextWindow + "  ·  " + n.output + " " + maxOutputTokens,
      ]
        .filter(Boolean)
        .join("\n"),
      async () => {
        await ui.request({ action: "save", value });
        ui.saved();
      },
    );
  }
  function choose(id: string) {
    model = required(id);
    if (preset || kind === "openai") return review();
    const target = models?.find((m) => m.id === model);
    if (target) {
      contextWindow = target.contextWindow;
      maxOutputTokens = target.maxOutputTokens;
    }
    ui.field(
      n.context,
      (v) => {
        contextWindow = Number(v);
        ui.field(
          n.output,
          (v) => {
            maxOutputTokens = Number(v);
            if (target) {
              target.contextWindow = contextWindow;
              target.maxOutputTokens = maxOutputTokens;
            }
            review();
          },
          String(maxOutputTokens),
        );
      },
      String(contextWindow),
    );
  }
  function manual() {
    ui.field(n.id, choose, previous?.model ?? openai?.model ?? "");
  }
  function select(ids: string[], custom: boolean) {
    const items = ids.map((id) => ({ label: id, run: () => choose(id) }));
    if (custom) items.push({ label: n.manual, run: manual });
    if (!items.length) throw veraError("NOT_FOUND");
    ui.options(
      n.id,
      items,
      Math.max(
        0,
        ids.findIndex((m) => m === previous?.model),
      ),
    );
  }
  function credential() {
    const changed = previous && baseUrl !== previous.baseUrl;
    const hint = changed
      ? n.clear
      : previous || openai?.configured
        ? n.keep
        : kind === "custom" || kind === "lmstudio"
          ? setup.optional
          : "";
    ui.field(
      [n.key, hint].filter(Boolean).join("  ·  "),
      async (value) => {
        key = value || (changed ? "" : undefined);
        if (!key && ((kind === "openai" && !openai?.configured) || (preset && !previous))) return invalid();
        if (kind === "lmstudio") {
          const result = providerDiscoverySchema.parse(
            await ui.request({
              action: "discover",
              value: {
                endpoint: baseUrl,
                ...(previous && !changed ? { savedId: previous.id } : {}),
                apiKey: key,
              },
            }),
          );
          baseUrl = result.baseUrl;
          models = result.models.map((m) => limits(m, previous));
          imageModels = proposedImageModels(
            models,
            previous?.baseUrl === result.baseUrl ? previous.models : undefined,
            previous?.imageModels ?? [],
          );
          select(
            models.map((m) => m.id),
            false,
          );
        } else if (preset) {
          const result = curatedDiscoverySchema.parse(
            await ui.request({ action: "preset", value: { preset, savedId: previous?.id, apiKey: key } }),
          );
          if (result.status === "failed") throw result.error;
          if (result.status === "discovered") select(result.models, true);
          else {
            const p = preset;
            const models = curatedProviderPresets
              .find((x) => x.id === p.id)
              ?.bindings.find((b) => b.id === p.binding)?.models;
            if (models?.length)
              select(
                models.map((m) => m.id),
                true,
              );
            else manual();
          }
        } else manual();
      },
      "",
      true,
    );
  }
  function connection() {
    ui.field(
      n.name,
      (v) => {
        name = required(v);
        if (preset) return credential();
        ui.field(
          n.url,
          (v) => {
            baseUrl = required(v);
            credential();
          },
          previous?.baseUrl ?? "",
        );
      },
      previous?.name ?? "",
    );
  }
  if (kind === "openai") return credential();
  if (kind === "preset") {
    if (previous) {
      preset = previous.preset;
      baseUrl = previous.baseUrl;
      return connection();
    }
    return ui.options(
      n.preset,
      curatedProviderPresets.flatMap((p) =>
        p.bindings.map((b) => ({
          label: p.label + "  ·  " + (b.label ?? b.id),
          run: () => {
            const bind = (workspaceId?: string) => {
              const result = bindProviderWorkspace(b, workspaceId);
              if (!result) return invalid();
              baseUrl = result.inference;
              preset = { id: p.id, binding: b.id, ...(workspaceId ? { workspaceId } : {}) };
              connection();
            };
            if (b.workspace) ui.field(n.workspace, (v) => bind(required(v)));
            else bind();
          },
        })),
      ),
    );
  }
  connection();
}
