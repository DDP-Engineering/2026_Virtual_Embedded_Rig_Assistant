import type { SettingsPatch } from "@vera/shared";
import { useTranslation } from "react-i18next";
import { SettingsPageHeader, useSettingsDraft } from "./settings-page-header.js";

export function MemorySettings({
  enabled,
  saving,
  update,
  dirtyChanged,
}: {
  enabled: boolean;
  saving: boolean;
  update: (patch: SettingsPatch) => Promise<boolean>;
  dirtyChanged?: ((dirty: boolean) => void) | undefined;
}) {
  const { t } = useTranslation();
  const { draft, dirty, reset, set } = useSettingsDraft({ memoryEnabled: enabled }, dirtyChanged);
  return (
    <section className="surface" data-settings-section="memory">
      <SettingsPageHeader
        title={t("memory.title")}
        i18n="memory.title"
        dirty={dirty}
        saving={saving}
        onCancel={reset}
        onSave={() => void update(draft)}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={draft.memoryEnabled}
          disabled={saving}
          onChange={(event) => set({ memoryEnabled: event.currentTarget.checked })}
        />
        {t("memory.appDefault")}
      </label>
    </section>
  );
}
