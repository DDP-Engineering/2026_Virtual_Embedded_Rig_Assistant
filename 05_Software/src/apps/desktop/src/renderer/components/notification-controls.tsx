import {
  bundledNotificationSounds,
  type ImportedNotificationSound,
  importedNotificationSoundIdSchema,
  type NotificationPreferences,
  type NotificationSoundImportResult,
} from "@vera/shared";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/index.js";
import { playNotificationSound } from "../lib/notification-sound.js";

export function NotificationControls({
  preferences,
  disabled,
  nativeUnavailable = false,
  change,
}: {
  preferences: NotificationPreferences;
  disabled: boolean;
  /** The Windows portable build presents no desktop alerts, so these settings would have no effect. */
  nativeUnavailable?: boolean;
  change: (patch: Partial<NotificationPreferences>) => void;
}) {
  const { t } = useTranslation();
  const locked = disabled || nativeUnavailable;
  const titleId = useId();
  const [sounds, setSounds] = useState<ImportedNotificationSound[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<NotificationSoundImportResult | null>(null);
  const [libraryError, setLibraryError] = useState(false);
  useEffect(() => {
    let active = true;
    void api.invoke("notificationSounds.list", {}).then(
      (list) => {
        if (active) setSounds(list);
      },
      () => {
        if (active) {
          setSounds([]);
          setLibraryError(true);
        }
      },
    );
    return () => {
      active = false;
    };
  }, []);

  async function importSounds() {
    setImporting(true);
    setImportResult(null);
    setLibraryError(false);
    try {
      const result = await api.invoke("notificationSounds.import", {});
      if (result) {
        setSounds(result.sounds);
        setImportResult(result);
      }
    } catch {
      setLibraryError(true);
    } finally {
      setImporting(false);
    }
  }

  const selectedSound = preferences.sound ?? "off";
  const unavailable =
    importedNotificationSoundIdSchema.safeParse(selectedSound).success &&
    !sounds?.some((sound) => sound.id === selectedSound);
  const rejectionLabels = {
    format: t("settings.notificationSoundImportFormat"),
    duration: t("settings.notificationSoundImportDuration"),
    unreadable: t("settings.notificationSoundImportUnreadable"),
  };
  const rejectedMessages = Array.from(
    new Set(importResult?.rejected.map(({ name, reason }) => `${name} · ${rejectionLabels[reason]}`)),
  );
  const soundLabels: Record<(typeof bundledNotificationSounds)[number], string> = {
    bell: t("settings.notificationSounds.bell"),
    chime: t("settings.notificationSounds.chime"),
    glass: t("settings.notificationSounds.glass"),
    "wind-chime": t("settings.notificationSounds.wind-chime"),
    ping: t("settings.notificationSounds.ping"),
    pulse: t("settings.notificationSounds.pulse"),
    beep: t("settings.notificationSounds.beep"),
    blip: t("settings.notificationSounds.blip"),
    tap: t("settings.notificationSounds.tap"),
    pop: t("settings.notificationSounds.pop"),
    "soft-knock": t("settings.notificationSounds.soft-knock"),
    woodblock: t("settings.notificationSounds.woodblock"),
    marimba: t("settings.notificationSounds.marimba"),
    harp: t("settings.notificationSounds.harp"),
    "two-notes": t("settings.notificationSounds.two-notes"),
    "soft-chord": t("settings.notificationSounds.soft-chord"),
  };
  return (
    <section className="data-settings-group" aria-labelledby={titleId}>
      <h3 id={titleId}>{t("settings.notifications")}</h3>
      {nativeUnavailable && <p data-notifications-unavailable>{t("settings.notificationsPortable")}</p>}
      <div className="settings-columns notification-controls">
        <label htmlFor="notification-turn-completion">
          {t("settings.notificationTurnCompletion")}
          <select
            id="notification-turn-completion"
            value={preferences.turnCompletion}
            disabled={locked}
            onChange={(event) =>
              change({
                turnCompletion: event.currentTarget.value as NotificationPreferences["turnCompletion"],
              })
            }
          >
            <option value="never">{t("settings.notificationNever")}</option>
            <option value="background">{t("settings.notificationBackground")}</option>
            <option value="always">{t("settings.notificationAlways")}</option>
          </select>
        </label>
        <label>
          {t("settings.notificationApprovalRequests")}
          <input
            id="notification-approval-requests"
            type="checkbox"
            role="switch"
            checked={preferences.approvalRequests}
            aria-checked={preferences.approvalRequests}
            disabled={locked}
            onChange={(event) => change({ approvalRequests: event.currentTarget.checked })}
          />
        </label>
        <label>
          {t("settings.notificationQuestionRequests")}
          <input
            id="notification-question-requests"
            type="checkbox"
            role="switch"
            checked={preferences.questionRequests}
            aria-checked={preferences.questionRequests}
            disabled={locked}
            onChange={(event) => change({ questionRequests: event.currentTarget.checked })}
          />
        </label>
      </div>
      <div className="notification-controls notification-sound-controls">
        <label htmlFor="notification-sound">
          {t("settings.notificationSound")}
          <select
            id="notification-sound"
            value={selectedSound}
            disabled={locked}
            onChange={(event) =>
              change({ sound: event.currentTarget.value as NotificationPreferences["sound"] })
            }
          >
            <option value="off">{t("settings.notificationSounds.off")}</option>
            {unavailable && (
              <option value={selectedSound}>{t("settings.notificationSoundUnavailable")}</option>
            )}
            <optgroup label={t("settings.notificationSoundGroups.classic")}>
              {bundledNotificationSounds.map((sound) => (
                <option key={sound} value={sound}>
                  {soundLabels[sound]}
                </option>
              ))}
            </optgroup>
            {!!sounds?.length && (
              <optgroup label={t("settings.notificationSoundGroups.cinema")}>
                {sounds.map((sound) => (
                  <option key={sound.id} value={sound.id}>
                    {sound.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        <button
          type="button"
          disabled={locked || unavailable || selectedSound === "off"}
          onClick={() => {
            if (selectedSound !== "off") void playNotificationSound(selectedSound);
          }}
        >
          {t("settings.notificationSoundPreview")}
        </button>
        <button
          type="button"
          disabled={locked || importing || sounds === null}
          onClick={() => void importSounds()}
        >
          {t("settings.notificationSoundImport")}
        </button>
      </div>
      {libraryError && <p role="alert">{t("settings.notificationSoundLibraryError")}</p>}
      {importResult && (
        <div role="status">
          {t("settings.notificationSoundImportSummary", {
            imported: importResult.imported,
            duplicates: importResult.duplicates,
          })}
          {!!rejectedMessages.length && (
            <ul>
              {rejectedMessages.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
