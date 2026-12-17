import { useQuery } from "@tanstack/react-query";
import {
  curatedProviderPresets,
  type ProviderCatalog,
  type ProviderList,
  type ProviderSave,
  providerTokenDefaults,
  tokenBudgetFits,
} from "@vera/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { ErrorMessage } from "./error-message.js";

type Custom = ProviderList["custom"][number];
type Save = (request: ProviderSave, done: () => void) => Promise<void>;

/**
 * Edits the context window and maximum output of one model of a curated connection. The main model's
 * limits are the connection's own; any other model's are saved in `modelLimits`. A limit the catalog
 * knows is shown and kept; the model's own output maximum still caps a larger saved value.
 */
export function PresetModelEditor(props: {
  provider: Custom;
  modelId: string;
  disabled: boolean;
  save: Save;
  close: () => void;
}) {
  const { t } = useTranslation();
  // The same query as the model list, so it is usually already loaded.
  const catalog = useQuery({
    queryKey: ["providers.catalog", props.provider.id],
    queryFn: () => api.invoke("providers.models", { id: props.provider.id as `custom:${string}` }),
    staleTime: 60_000,
    retry: false,
  });
  if (catalog.isError) return <ErrorMessage error={catalog.error} />;
  if (!catalog.data) return <p role="status">{t("home.loading")}</p>;
  return <PresetModelForm {...props} listed={catalog.data.models.find(({ id }) => id === props.modelId)} />;
}

/** The form starts from the catalog's limits, so it opens only once the catalog is loaded. */
function PresetModelForm({
  provider,
  modelId,
  disabled,
  save,
  close,
  listed,
}: {
  provider: Custom;
  modelId: string;
  disabled: boolean;
  save: Save;
  close: () => void;
  listed: ProviderCatalog["models"][number] | undefined;
}) {
  const { t } = useTranslation();
  const documented = curatedProviderPresets
    .find(({ id }) => id === provider.preset?.id)
    ?.bindings.find(({ id }) => id === provider.preset?.binding)
    ?.models?.find(({ id }) => id === modelId);
  const main = provider.model === modelId;
  const saved = provider.modelLimits?.find(({ id }) => id === modelId);
  const knownContext = listed?.contextVerified ? listed.contextWindow : documented?.contextWindow;
  const knownOutput =
    documented?.outputBudget ?? documented?.maxOutputTokens ?? listed?.providerMaxOutputTokens;
  // The main model's documented output replaces the connection's value, so it is shown, not edited.
  const outputFixed = main && (documented?.outputBudget ?? documented?.maxOutputTokens) !== undefined;
  const initial = main
    ? { contextWindow: provider.contextWindow, maxOutputTokens: provider.maxOutputTokens }
    : (saved ?? {
        contextWindow: listed?.contextWindow ?? providerTokenDefaults.contextWindow,
        maxOutputTokens: listed?.maxOutputTokens ?? providerTokenDefaults.maxOutputTokens,
      });
  const [context, setContext] = useState(String(initial.contextWindow));
  const [output, setOutput] = useState(String(initial.maxOutputTokens));
  const limits = {
    contextWindow: knownContext ?? Number(context),
    maxOutputTokens: outputFixed && knownOutput !== undefined ? knownOutput : Number(output),
  };
  const valid =
    Number.isSafeInteger(limits.contextWindow) &&
    Number.isSafeInteger(limits.maxOutputTokens) &&
    limits.maxOutputTokens > 0 &&
    tokenBudgetFits(limits);
  const changed =
    limits.contextWindow !== initial.contextWindow || limits.maxOutputTokens !== initial.maxOutputTokens;
  return (
    <form
      className="workbench-form provider-editor"
      data-provider-editor="preset-model"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid || !changed) return;
        const {
          id,
          slug: _slug,
          configured: _configured,
          storage: _storage,
          hint: _hint,
          ...config
        } = provider;
        const others = (config.modelLimits ?? []).filter((limit) => limit.id !== modelId);
        void save(
          {
            provider: "custom",
            id: id as `custom:${string}`,
            config: main
              ? { ...config, ...limits }
              : { ...config, modelLimits: [...others, { id: modelId, ...limits }] },
          },
          close,
        );
      }}
    >
      <fieldset className="provider-fields" disabled={disabled}>
        <div className="workbench-actions settings-form-actions">
          <button type="button" onClick={close}>
            {t("providers.cancel")}
          </button>
          <button type="submit" className="primary" disabled={!valid || !changed}>
            {t("providers.save")}
          </button>
        </div>
        <div className="provider-parameter-grid">
          <label>
            <span>{t("providers.contextWindow")}</span>
            <input
              data-preset-model-context
              type="number"
              required
              min={1}
              step={1}
              value={knownContext ?? context}
              readOnly={knownContext !== undefined}
              onChange={(event) => setContext(event.target.value)}
            />
          </label>
          <label>
            <span>{t("providers.maxOutput")}</span>
            <input
              data-preset-model-output
              type="number"
              required
              min={1}
              step={1}
              value={outputFixed ? knownOutput : output}
              readOnly={outputFixed}
              onChange={(event) => setOutput(event.target.value)}
            />
          </label>
        </div>
        {knownOutput !== undefined && !outputFixed && (
          <p className="muted" data-preset-model-maximum>
            {t("providers.modelOutputMaximum", { count: knownOutput })}
          </p>
        )}
        {!valid && <p role="alert">{t("discovery.invalidLimits")}</p>}
      </fieldset>
    </form>
  );
}
