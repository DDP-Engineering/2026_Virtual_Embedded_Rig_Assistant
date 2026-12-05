import type { PluginSummary } from "@vera/shared";
import { useTranslation } from "react-i18next";
import { WorkbenchTools } from "./workbench-tools.js";

export interface CapabilityControls {
  disabledTools: readonly string[];
  toggleTool: (name: string, allowed: boolean) => void;
  locked: boolean;
}

/** Tool allowances are independent of plugin selection, including while a dependency is unavailable. */
export function WorkbenchPluginCapabilities({
  plugin,
  selected,
  ...controls
}: CapabilityControls & { plugin: PluginSummary; selected: boolean }) {
  const { t } = useTranslation();
  const names = plugin.manifest?.tools?.names ?? [];
  const official = names.length > 0;
  const state = plugin.issues.length
    ? t("pluginCapabilities.unloadable")
    : official && plugin.tier !== "official"
      ? t("pluginCapabilities.officialOnly")
      : !selected
        ? t("pluginCapabilities.disabled")
        : undefined;
  if (names.length === 0) return null;
  return (
    <fieldset className="workbench-capabilities" title={t("pluginCapabilities.allowanceHelp")}>
      <legend>{t("pluginCapabilities.allowedTools")}</legend>
      {state && (
        <p className="muted" data-capability-dependency={plugin.id}>
          {state}
        </p>
      )}
      {names.includes("parts_search") && <p className="muted">{t("pluginCapabilities.partsRequirements")}</p>}
      <WorkbenchTools
        names={names}
        disabled={controls.disabledTools}
        toggle={controls.toggleTool}
        locked={controls.locked}
      />
    </fieldset>
  );
}
