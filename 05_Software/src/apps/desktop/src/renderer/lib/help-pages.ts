export interface HelpScreen {
  help: boolean;
  settings: boolean;
  section: string;
  plugins: boolean;
  schedule: boolean;
  workbench: boolean;
  chat: boolean;
}

export function screenHelpPage(screen: HelpScreen): string {
  if (screen.help) return "index";
  if (screen.settings)
    return screen.section === "providers"
      ? "providers"
      : screen.section === "shortcuts"
        ? "shortcuts"
        : "settings";
  if (screen.plugins) return "plugins";
  if (screen.schedule) return "scheduled-tasks";
  if (screen.chat) return "chat-and-sessions";
  return screen.workbench ? "workbenches" : "getting-started";
}
