import { useTranslation } from "react-i18next";
import { modelOptionLabel, useModelCatalog } from "./model-catalog.js";

/**
 * A conversation model for a workbench: empty means the application default.
 */
export function ModelSelect({
  id,
  value,
  change,
  disabled,
}: {
  id: string;
  value: string | null;
  change: (model: string | null) => void;
  disabled?: boolean | undefined;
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
      <option value="">{t("overview.appDefault")}</option>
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
