// REQ-UX-032aab57
import type { Settings, SettingsPatch } from "@vera/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDelegatedAccessDraft } from "./delegated-access-setting.js";
import { NotificationControls } from "./notification-controls.js";
import { appMaskingValues, PrivacyControls } from "./privacy-controls.js";
import { SettingsPageHeader, useSettingsDraft } from "./settings-page-header.js";

export function PrivacySettings({
  privacy,
  notifications,
  saving: savingPreferences,
  update,
  dirtyChanged,
}: {
  privacy: Settings["privacy"];
  notifications: Settings["notifications"];
  saving: boolean;
  update: (patch: SettingsPatch) => Promise<boolean>;
  dirtyChanged?: ((dirty: boolean) => void) | undefined;
}) {
  const { t } = useTranslation();
  const masking = useSettingsDraft(appMaskingValues(privacy));
  const alerts = useSettingsDraft(notifications);
  const delegated = useDelegatedAccessDraft();
  const [savingPolicy, setSavingPolicy] = useState(false);
  const saving = savingPreferences || savingPolicy;
  const dirty = masking.dirty || alerts.dirty || delegated.dirty;
  useEffect(() => dirtyChanged?.(dirty), [dirty, dirtyChanged]);
  useEffect(() => () => dirtyChanged?.(false), [dirtyChanged]);
  async function save() {
    if (saving || !dirty || !(await delegated.confirm())) return;
    setSavingPolicy(delegated.dirty);
    try {
      if (masking.dirty || alerts.dirty) {
        const saved = await update({
          ...(masking.dirty ? { privacy: { mask: masking.edits } } : {}),
          ...(alerts.dirty ? { notifications: alerts.edits } : {}),
        });
        if (saved === false) return;
      }
      await delegated.save();
    } finally {
      setSavingPolicy(false);
    }
  }
  return (
    <section className="surface" data-settings-section="data">
      <SettingsPageHeader
        title={t("settings.data")}
        i18n="settings.data"
        dirty={dirty}
        saving={saving}
        onCancel={() => {
          masking.reset();
          alerts.reset();
          delegated.reset();
        }}
        onSave={() => void save()}
      />
      <PrivacyControls
        values={masking.draft}
        disabled={saving}
        change={(area, value) => {
          if (typeof value === "boolean") masking.set({ [area]: value });
        }}
      />
      {delegated.field(saving)}
      <NotificationControls preferences={alerts.draft} disabled={saving} change={alerts.set} />
    </section>
  );
}
