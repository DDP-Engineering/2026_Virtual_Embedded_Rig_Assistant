import { useTranslation } from "react-i18next";
import { modelOptionLabel, useModelCatalog } from "./model-catalog.js";

export function ModelSelect({
  id,
  value,
  change,
  disabled,
  defaultLabel,
}: {
  id: string;
  value: string | null;
  change: (model: string | null) => void;
  disabled?: boolean | undefined;
  /** What no choice stands for; without it, the default model of the application. */
  defaultLabel?: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const { models, connections } = useModelCatalog();
  return (
    <select
      id={id}
      data-project-model
      value={value ?? ""}
      disabled={disabled}
      onChange={(event) => change(event.target.value || null)}
    >
      <option value="">{defaultLabel ?? t("overview.appDefault")}</option>
      {value && !models.some((model) => model.reference === value) && (
        <option value={value}>{t("projects.modelUnavailable", { model: value })}</option>
      )}
      {models.map((model) => (
        <option key={model.reference} value={model.reference}>
          {modelOptionLabel(model, connections, t, i18n.language)}
        </option>
      ))}
    </select>
  );
}
