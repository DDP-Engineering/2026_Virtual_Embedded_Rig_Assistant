import { advancedKeys, advancedSettings, resolveAdvanced, type WorkbenchConfig } from "@vera/shared";
import type { Dispatch, SetStateAction } from "react";
import { useSettingsSnapshot } from "../hooks/use-preferences.js";
import { AdvancedField, advancedFieldValue } from "./advanced-field.js";
import { DiagnosticCapture } from "./diagnostic-capture.js";

export function WorkbenchAdvanced({
  config,
  setConfig,
  disabled,
  saved,
}: {
  config: WorkbenchConfig;
  setConfig: Dispatch<SetStateAction<WorkbenchConfig>>;
  disabled: boolean;
  saved?: { workbenchId: string; readOnly: boolean } | undefined;
}) {
  const app = useSettingsSnapshot().data?.settings.advanced;
  const keys = advancedKeys.filter((key) =>
    (advancedSettings[key].scopes as readonly string[]).includes("workbench"),
  );
  return (
    <div className="advanced-settings" data-workbench-advanced>
      {saved && <DiagnosticCapture workbenchId={saved.workbenchId} readOnly={saved.readOnly} />}
      {keys.map((key) => {
        const inherited = resolveAdvanced(key, { app });
        return (
          <AdvancedField
            key={key}
            setting={key}
            value={advancedFieldValue(key, config.advanced?.[key])}
            inherited={{ value: inherited.value, source: inherited.source }}
            disabled={disabled}
            onChange={(value) =>
              setConfig((current) => {
                const advanced: Record<string, unknown> = { ...current.advanced };
                if (value === null) delete advanced[key];
                else advanced[key] = value;
                return { ...current, advanced };
              })
            }
          />
        );
      })}
    </div>
  );
}
