import { type Request, type Settings, veraError } from "@vera/shared";
import { type BrowserWindow, Menu, type MenuItemConstructorOptions } from "electron";
import type { WindowState } from "./window-state.js";

/** Hidden native frames can add DPI-dependent insets to requested outer bounds. */
export function restoreWindowBounds(window: BrowserWindow, bounds: WindowState["bounds"]) {
  window.setBounds(bounds);
  const actual = window.getNormalBounds();
  if (actual.width !== bounds.width || actual.height !== bounds.height) {
    window.setBounds({
      ...bounds,
      width: bounds.width - (actual.width - bounds.width),
      height: bounds.height - (actual.height - bounds.height),
    });
  }
}

const retroChrome = {
  "soft-crt": { background: "#0d1712", color: "#14221a", symbolColor: "#c6e8cd" },
  "ivory-terminal": { background: "#f8f3e7", color: "#eee5d3", symbolColor: "#23392b" },
  "sage-terminal": { background: "#f0f5ee", color: "#e2ebe0", symbolColor: "#203c2e" },
  "dos-classic": { background: "#121b93", color: "#0c1265", symbolColor: "#ffef91" },
  "cobalt-89": { background: "#152a72", color: "#101a46", symbolColor: "#f4f0df" },
  "program-desk-92": { background: "#f7f7f3", color: "#000080", symbolColor: "#ffffff" },
  "field-console": { background: "#101b12", color: "#3a4231", symbolColor: "#e2e8d1" },
  "silverline-light": { background: "#efefef", color: "#dcdcdc", symbolColor: "#171717" },
  "silverline-dark": { background: "#171717", color: "#292929", symbolColor: "#f1f1f1" },
  glacier: { background: "#ffffff", color: "#edf5f5", symbolColor: "#142a33" },
  "night-orbit": { background: "#121725", color: "#191f30", symbolColor: "#eef0fb" },
};

function customChrome(theme: Settings["theme"] | undefined) {
  if (!theme || theme === "light" || theme === "dark" || theme === "system") return undefined;
  return retroChrome[theme];
}

export function titleBarOverlay(dark: boolean, theme?: Settings["theme"]) {
  const custom = customChrome(theme);
  return {
    height: 40,
    color: custom?.color ?? (dark ? "#181d20" : "#ffffff"),
    symbolColor: custom?.symbolColor ?? (dark ? "#e5e9e8" : "#242829"),
  };
}

/** The renderer's `--background` token (styles/themes.css), painted before the first frame. */
export function windowBackground(dark: boolean, theme?: Settings["theme"]): string {
  return customChrome(theme)?.background ?? (dark ? "#101316" : "#f5f5f3");
}

/** Native role menus expose fixed host commands, never renderer-supplied templates. */
export function popupWindowMenu(
  window: BrowserWindow | undefined,
  request: Request<"window.menu">,
  packaged: boolean,
) {
  if (!window || window.isDestroyed()) throw veraError("NOT_FOUND");
  const templates: Record<Request<"window.menu">["menu"], MenuItemConstructorOptions> = {
    file: { role: "fileMenu" },
    edit: { role: "editMenu" },
    // The role's own submenu adds Reload and Developer Tools, which a release must not offer.
    view: packaged
      ? {
          role: "viewMenu",
          submenu: [
            { role: "resetZoom" },
            { role: "zoomIn" },
            { role: "zoomOut" },
            { type: "separator" },
            { role: "togglefullscreen" },
          ],
        }
      : { role: "viewMenu" },
    help: { role: "help", submenu: [{ role: "about" }] },
  };
  const menu = Menu.buildFromTemplate([templates[request.menu]]).items[0]?.submenu;
  if (!menu) throw veraError("NOT_FOUND");
  const { width, height } = window.getContentBounds();
  menu.popup({
    window,
    x: Math.min(request.x, Math.max(0, width - 1)),
    y: Math.min(request.y, Math.max(0, height - 1)),
  });
  return {};
}
