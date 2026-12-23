import { defaultMemoryEnabled, type Settings, type SettingsPatch } from "@vera/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDelegatedAccessDraft } from "./delegated-access-setting.js";
import { NotificationControls } from "./notification-controls.js";
import { SettingsPageHeader, useSettingsDraft } from "./settings-page-header.js";
import { useStartAtSignInDraft } from "./start-at-sign-in-setting.js";

export function PrivacySettings({
  notifications,
  appPreferences,
  traySupported = false,
  notificationsUnavailable = false,
  saving: savingPreferences,
  update,
  dirtyChanged,
}: {
  notifications: Settings["notifications"];
  appPreferences: Pick<Settings, "keepComputerAwake" | "minimizeToTrayOnClose" | "memoryEnabled">;
  traySupported?: boolean;
  notificationsUnavailable?: boolean;
  saving: boolean;
  update: (patch: SettingsPatch) => Promise<boolean>;
  dirtyChanged?: ((dirty: boolean) => void) | undefined;
}) {
  const { t } = useTranslation();
  const alerts = useSettingsDraft(notifications);
  const preferences = useSettingsDraft({
    keepComputerAwake: appPreferences.keepComputerAwake ?? false,
    minimizeToTrayOnClose: appPreferences.minimizeToTrayOnClose ?? false,
    memoryEnabled: appPreferences.memoryEnabled ?? defaultMemoryEnabled,
  });
  const delegated = useDelegatedAccessDraft();
  const start = useStartAtSignInDraft();
  const [savingChannels, setSavingChannels] = useState(false);
  const saving = savingPreferences || savingChannels;
  const dirty = alerts.dirty || preferences.dirty || delegated.dirty || start.dirty;
  useEffect(() => dirtyChanged?.(dirty), [dirty, dirtyChanged]);
  useEffect(() => () => dirtyChanged?.(false), [dirtyChanged]);
  async function save() {
    if (saving || !dirty || !(await delegated.confirm())) return;
    setSavingChannels(delegated.dirty || start.dirty);
    try {
      if (alerts.dirty || preferences.dirty) {
        const saved = await update({
          ...(alerts.dirty ? { notifications: alerts.edits } : {}),
          ...preferences.edits,
        });
        if (saved === false) {
          // Turning the tray option off removes the entry before the settings are stored.
          start.read();
          return;
        }
      }
      await start.save();
      await delegated.save();
    } finally {
      setSavingChannels(false);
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
          alerts.reset();
          preferences.reset();
          delegated.reset();
          start.reset();
        }}
        onSave={() => void save()}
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
            <>
              <label>
                {t("privacy.minimizeToTrayOnClose")}
                <input
                  id="minimize-to-tray-on-close"
                  type="checkbox"
                  role="switch"
                  checked={preferences.draft.minimizeToTrayOnClose}
                  aria-checked={preferences.draft.minimizeToTrayOnClose}
                  disabled={saving}
                  onChange={(event) => {
                    const { checked } = event.currentTarget;
                    preferences.set({ minimizeToTrayOnClose: checked });
                    if (!checked) start.set(false);
                  }}
                />
              </label>
              {start.field(saving, (enabled) => {
                start.set(enabled);
                if (enabled) preferences.set({ minimizeToTrayOnClose: true });
              })}
            </>
          )}
        </div>
      </section>
    </section>
  );
}
