import {
  defaultDictationRecordingMode,
  type Settings,
  settingsPatchSchema,
  type TerminalProfileKey,
  type TerminalRow,
  terminalProfileKeys,
  typographyDefaults,
  veraError,
} from "@vera/shared";

/** Only scalar preferences cross the profile connection. Dedicated managers own sensitive operations. */
export function profileRows(s: Settings): TerminalRow[] {
  const values: Record<TerminalProfileKey, TerminalRow["value"]> = {
    language: s.language,
    providers: "/providers",
    webAccess: s.webAccess.enabled,
    webProvider: s.webAccess.provider,
    logins: "/logins",
    shell: s.shell ?? "",
    theme: s.theme,
    textScale: s.textScale,
    chatFontSize: s.chatFontSize ?? typographyDefaults.chatFontSize,
    codeFontSize: s.codeFontSize ?? typographyDefaults.codeFontSize,
    dictationLanguage: s.dictation?.language ?? "auto",
    dictationRecordingMode: s.dictationRecordingMode ?? defaultDictationRecordingMode,
    shortcuts: "/hotkeys",
    updateMode: s.updates.mode,
    updateChannel: s.updates.channel,
    turnCompletion: s.notifications.turnCompletion,
    approvalRequests: s.notifications.approvalRequests,
    questionRequests: s.notifications.questionRequests,
    about: "/changelog",
  };
  return terminalProfileKeys.map((key) => ({ key, value: values[key], origin: "profile" }));
}

export function profilePatch(key: TerminalProfileKey, value: TerminalRow["value"]) {
  let input: unknown;
  switch (key) {
    case "providers":
    case "shortcuts":
    case "about":
    case "webProvider":
    case "webAccess":
    case "logins":
      throw veraError("INVALID");
    case "updateMode":
    case "updateChannel":
      input = { updates: { [key === "updateMode" ? "mode" : "channel"]: value } };
      break;
    case "approvalRequests":
    case "questionRequests":
    case "turnCompletion":
      input = { notifications: { [key]: value } };
      break;
    case "dictationLanguage":
      input = { dictation: { language: value } };
      break;
    default:
      input = { [key]: value };
  }
  const parsed = settingsPatchSchema.safeParse(input);
  if (!parsed.success) throw veraError("INVALID");
  return parsed.data;
}
