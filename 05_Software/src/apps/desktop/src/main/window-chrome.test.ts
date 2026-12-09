import type { BrowserWindow } from "electron";
import { expect, it, vi } from "vitest";

const { popup, build } = vi.hoisted(() => {
  const popup = vi.fn();
  return { popup, build: vi.fn(() => ({ items: [{ submenu: { popup } }] })) };
});
vi.mock("electron", () => ({ Menu: { buildFromTemplate: build } }));

import { popupWindowMenu, restoreWindowBounds, titleBarOverlay, windowBackground } from "./window-chrome.js";

it("restores outer geometry without accumulating native DPI frame insets", () => {
  let actual = { x: 20, y: 20, width: 1206, height: 804 };
  const window = {
    setBounds: (bounds: typeof actual) => {
      actual = { ...bounds, width: bounds.width + 2, height: bounds.height + 1 };
    },
    getNormalBounds: () => actual,
  } as unknown as BrowserWindow;
  const saved = { x: 20, y: 20, width: 1082, height: 681 };
  restoreWindowBounds(window, saved);
  expect(actual).toEqual(saved);
  restoreWindowBounds(window, saved);
  expect(actual).toEqual(saved);
});

it("anchors only native role menus inside the live window and rejects absent windows", () => {
  const window = {
    isDestroyed: () => false,
    getContentBounds: () => ({ width: 1024, height: 640 }),
  } as unknown as BrowserWindow;
  expect(popupWindowMenu(window, { menu: "edit", x: 9000, y: 9000 }, false)).toEqual({});
  expect(build).toHaveBeenLastCalledWith([{ role: "editMenu" }]);
  expect(popup).toHaveBeenLastCalledWith({ window, x: 1023, y: 639 });
  popupWindowMenu(window, { menu: "help", x: 10, y: 40 }, false);
  expect(build).toHaveBeenLastCalledWith([{ role: "help", submenu: [{ role: "about" }] }]);
  expect(() => popupWindowMenu(undefined, { menu: "file", x: 1, y: 40 }, false)).toThrow();
  expect(titleBarOverlay(false)).toEqual({ height: 40, color: "#ffffff", symbolColor: "#242829" });
  expect(titleBarOverlay(true)).toEqual({ height: 40, color: "#181d20", symbolColor: "#e5e9e8" });
});

it("builds the full View role menu in development and a zoom and full-screen menu when packaged", () => {
  const window = {
    isDestroyed: () => false,
    getContentBounds: () => ({ width: 1024, height: 640 }),
  } as unknown as BrowserWindow;
  popupWindowMenu(window, { menu: "view", x: 10, y: 40 }, false);
  expect(build).toHaveBeenLastCalledWith([{ role: "viewMenu" }]);
  popupWindowMenu(window, { menu: "view", x: 10, y: 40 }, true);
  expect(build).toHaveBeenLastCalledWith([
    {
      role: "viewMenu",
      submenu: [
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
  ]);
});

it("paints the window background with the app background token of the theme", () => {
  expect(windowBackground(true)).toBe("#101316");
  expect(windowBackground(false)).toBe("#f5f5f3");
});

it("matches native chrome to the saved Soft CRT palette even in native dark mode", () => {
  expect(windowBackground(true, "soft-crt")).toBe("#0d1712");
  expect(titleBarOverlay(true, "soft-crt")).toEqual({ height: 40, color: "#14221a", symbolColor: "#c6e8cd" });
});

it.each([
  ["ivory-terminal", "#f8f3e7", "#eee5d3", "#23392b"],
  ["sage-terminal", "#f0f5ee", "#e2ebe0", "#203c2e"],
  ["dos-classic", "#121b93", "#0c1265", "#ffef91"],
  ["cobalt-89", "#152a72", "#101a46", "#f4f0df"],
  ["program-desk-92", "#f7f7f3", "#000080", "#ffffff"],
  ["field-console", "#101b12", "#3a4231", "#e2e8d1"],
  ["silverline-light", "#efefef", "#dcdcdc", "#171717"],
  ["silverline-dark", "#171717", "#292929", "#f1f1f1"],
  ["glacier", "#ffffff", "#edf5f5", "#142a33"],
  ["night-orbit", "#121725", "#191f30", "#eef0fb"],
] as const)("matches native chrome to the saved %s palette", (theme, background, color, symbolColor) => {
  expect(windowBackground(false, theme)).toBe(background);
  expect(titleBarOverlay(false, theme)).toEqual({ height: 40, color, symbolColor });
});
