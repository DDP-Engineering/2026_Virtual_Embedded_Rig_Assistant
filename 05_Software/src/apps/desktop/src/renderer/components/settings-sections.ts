import {
  Globe,
  Import,
  Info,
  Keyboard,
  Mic,
  Palette,
  RefreshCw,
  Server,
  Shield,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { useTranslation } from "react-i18next";

export function useSettingsSections() {
  const { t } = useTranslation();
  return [
    { id: "providers", icon: Server, label: t("settings.providers") },
    { id: "web", icon: Globe, label: t("settings.webAccess") },
    { id: "appearance", icon: Palette, label: t("settings.appearance") },
    { id: "commands", icon: Server, label: t("settings.commands") },
    { id: "roles", icon: UserRound, label: t("settings.roles") },
    { id: "dictation", icon: Mic, label: t("settings.dictation") },
    { id: "shortcuts", icon: Keyboard, label: t("settings.shortcuts") },
    { id: "updates", icon: RefreshCw, label: t("settings.updates") },
    { id: "data", icon: Shield, label: t("settings.data") },
    { id: "import-chats", icon: Import, label: t("importChats.title") },
    { id: "advanced", icon: SlidersHorizontal, label: t("settings.advanced") },
    { id: "about", icon: Info, label: t("settings.about") },
  ];
}
