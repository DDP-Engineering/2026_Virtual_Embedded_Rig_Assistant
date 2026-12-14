import { readFileSync } from "node:fs";
import type { HelpLanguage } from "@vera/shared";
import { Menu, nativeImage, Tray } from "electron";
import iconPath from "./assets/vera-tray.png?asset";

const labels = {
  en: { open: "Open VERA", quit: "Quit VERA" },
  ro: { open: "Deschide VERA", quit: "Închide VERA" },
  de: { open: "VERA öffnen", quit: "VERA beenden" },
  fr: { open: "Ouvrir VERA", quit: "Quitter VERA" },
} satisfies Record<HelpLanguage, { open: string; quit: string }>;

/** Keeps the native tray icon available while the main window runs in the background. */
export class DesktopTray {
  private icon: Tray | undefined;

  constructor(
    private readonly open: () => void,
    private readonly quit: () => void,
  ) {}

  show(language: HelpLanguage): void {
    if (this.icon) return;
    const image = nativeImage.createFromBuffer(readFileSync(iconPath));
    if (image.isEmpty()) throw new Error("The VERA tray icon could not be decoded");
    this.icon = new Tray(image);
    try {
      this.icon.setToolTip("VERA");
      this.icon.on("click", this.open);
      this.setLanguage(language);
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  setLanguage(language: HelpLanguage): void {
    if (!this.icon) return;
    const { open, quit } = labels[language];
    this.icon.setContextMenu(
      Menu.buildFromTemplate([
        { label: open, click: this.open },
        { label: quit, click: this.quit },
      ]),
    );
  }

  destroy(): boolean {
    if (!this.icon) return false;
    this.icon.destroy();
    this.icon = undefined;
    return true;
  }
}
