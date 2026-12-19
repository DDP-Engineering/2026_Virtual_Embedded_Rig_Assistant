// REQ-UX-032aab57
import { defaultMemoryEnabled, type Settings, type SettingsPatch } from "@vera/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDelegatedAccessDraft } from "./delegated-access-setting.js";
import { NotificationControls } from "./notification-controls.js";
import { appMaskingValues, PrivacyControls } from "./privacy-controls.js";
import { SettingsPageHeader, useSettingsDraft } from "./settings-page-header.js";

export function PrivacySettings({
  privacy,
  notifications,
  appPreferences,
  traySupported = false,
  notificationsUnavailable = false,
  saving: savingPreferences,
  update,
  dirtyChanged,
}: {
  privacy: Settings["privacy"];
  notifications: Settings["notifications"];
  appPreferences: Pick<Settings, "keepComputerAwake" | "minimizeToTrayOnClose" | "memoryEnabled">;
  traySupported?: boolean;
  /** Desktop notifications and their sounds do nothing in the Windows portable build. */
  notificationsUnavailable?: boolean;
  saving: boolean;
  update: (patch: SettingsPatch) => Promise<boolean>;
  dirtyChanged?: ((dirty: boolean) => void) | undefined;
}) {
  const { t } = useTranslation();
  const masking = useSettingsDraft(appMaskingValues(privacy));
  const alerts = useSettingsDraft(notifications);
  const preferences = useSettingsDraft({
    keepComputerAwake: appPreferences.keepComputerAwake ?? false,
    minimizeToTrayOnClose: appPreferences.minimizeToTrayOnClose ?? false,
    memoryEnabled: appPreferences.memoryEnabled ?? defaultMemoryEnabled,
  });
  const delegated = useDelegatedAccessDraft();
  const [savingPolicy, setSavingPolicy] = useState(false);
  const saving = savingPreferences || savingPolicy;
  const dirty = masking.dirty || alerts.dirty || preferences.dirty || delegated.dirty;
  useEffect(() => dirtyChanged?.(dirty), [dirty, dirtyChanged]);
  useEffect(() => () => dirtyChanged?.(false), [dirtyChanged]);
  async function save() {
    if (saving || !dirty || !(await delegated.confirm())) return;
    setSavingPolicy(delegated.dirty);
    try {
      if (masking.dirty || alerts.dirty || preferences.dirty) {
        const saved = await update({
          ...(masking.dirty ? { privacy: { mask: masking.edits } } : {}),
          ...(alerts.dirty ? { notifications: alerts.edits } : {}),
          ...preferences.edits,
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
          preferences.reset();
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
      <section className="data-settings-group" aria-labelledby="settings-memory-heading">
        <h3 id="settings-memory-heading">{t("memory.title")}</h3>
        <label>
          {t("memory.appDefault")}
          <input
            type="checkbox"
            role="switch"
            checked={preferences.draft.memoryEnabled}
            aria-checked={preferences.draft.memoryEnabled}
            disabled={saving}
            onChange={(event) => preferences.set({ memoryEnabled: event.currentTarget.checked })}
          />
        </label>
      </section>
      <NotificationControls
        preferences={alerts.draft}
        disabled={saving}
        nativeUnavailable={notificationsUnavailable}
        change={alerts.set}
      />
      <section className="data-settings-group" aria-labelledby="settings-background-heading">
        <h3 id="settings-background-heading">{t("privacy.backgroundGroup")}</h3>
        <div className="background-controls">
          <label>
            {t("privacy.keepComputerAwake")}
            <input
              id="keep-computer-awake"
              type="checkbox"
              role="switch"
              checked={preferences.draft.keepComputerAwake}
              aria-checked={preferences.draft.keepComputerAwake}
              disabled={saving}
              onChange={(event) => preferences.set({ keepComputerAwake: event.currentTarget.checked })}
            />
          </label>
          {traySupported && (
            <label>
              {t("privacy.minimizeToTrayOnClose")}
              <input
                id="minimize-to-tray-on-close"
                type="checkbox"
                role="switch"
                checked={preferences.draft.minimizeToTrayOnClose}
                aria-checked={preferences.draft.minimizeToTrayOnClose}
                disabled={saving}
                onChange={(event) => preferences.set({ minimizeToTrayOnClose: event.currentTarget.checked })}
              />
            </label>
          )}
        </div>
      </section>
    </section>
  );
}
