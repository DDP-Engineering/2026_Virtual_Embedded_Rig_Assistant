import type { AppInfo, SettingsPatch, SettingsSnapshot, VeraBridge } from "@vera/shared";

export interface VeraApi extends VeraBridge {
  getAppInfo(): Promise<AppInfo>;
  getSettings(): Promise<SettingsSnapshot>;
  updateSettings(patch: SettingsPatch): Promise<SettingsSnapshot>;
}
