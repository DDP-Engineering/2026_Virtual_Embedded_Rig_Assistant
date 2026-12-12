import {
  defaultDictationRecordingMode,
  maskingDefaults,
  type Settings,
  settingsPatchSchema,
  type TerminalProfileKey,
  type TerminalRow,
  terminalProfileKeys,
  typographyDefaults,
  veraError,
} from "@vera/shared";
import type { CredentialFile } from "./credentials.js";

/** Only scalar preferences cross the profile connection. Dedicated managers own sensitive operations. */
export function profileRows(s: Settings, credentials: CredentialFile): TerminalRow[] {
  const mask = s.privacy?.mask;
  const values: Record<TerminalProfileKey, TerminalRow["value"]> = {
    language: s.language,
    providers: "/providers",
    webAccess: s.webAccess.enabled,
    webProvider: s.webAccess.provider,
    shell: credentials.scrub(s.shell ?? ""),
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
    maskDisplay: mask?.display ?? maskingDefaults.display,
    maskRuns: mask?.runs ?? maskingDefaults.runs,
    maskAgent: mask?.agent ?? maskingDefaults.agent,
    maskExports: mask?.exports ?? maskingDefaults.exports,
    about: "/changelog",
  };
  return terminalProfileKeys.map((key) => ({ key, value: values[key], origin: "profile" }));
}

export function profilePatch(key: TerminalProfileKey, value: TerminalRow["value"], confirmMaskOff?: boolean) {
  let input: unknown;
  switch (key) {
    case "providers":
    case "shortcuts":
    case "about":
    case "webProvider":
    case "webAccess":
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
    case "maskDisplay":
    case "maskRuns":
    case "maskAgent":
    case "maskExports":
      if (key === "maskAgent" && value === false && !confirmMaskOff) throw veraError("DENIED");
      input = { privacy: { mask: { [key.slice(4).toLowerCase()]: value } } };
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
