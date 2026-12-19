// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { defaultSettings } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { PrivacySettings } from "./privacy-settings.js";
import { Settings } from "./settings.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("./providers.js", () => ({ Providers: () => null }));
vi.mock("./updates.js", () => ({ UpdatesPanel: () => null }));
vi.mock("../api/index.js", async () => {
  const { createMockApi } = await import("../mocks/mockApi.js");
  return { api: createMockApi().api };
});
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};
const settings = defaultSettings("1b9dc50c-d87d-484b-88e6-04cb5f7c5a19");
it("keeps memory and background options in the Data & privacy draft until Save", async () => {
  await i18n.changeLanguage("en");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const client = new QueryClient();
  const info = await api.getAppInfo();
  const update = vi.fn().mockResolvedValue(true);
  const user = userEvent.setup();
  try {
    await act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(Settings, {
            section: "data",
            snapshot: { settings },
            info: { ...info, platform: "win32" },
            saving: false,
            error: undefined,
            update,
          }),
        ),
      ),
    );
    expect(container.querySelectorAll('[data-mask-area] input[role="switch"]')).toHaveLength(4);
    expect(container.querySelector<HTMLButtonElement>("[data-settings-save]")?.disabled).toBe(true);
    expect(container.querySelector("[data-settings-save]")?.classList.contains("primary")).toBe(true);
    const power = container.querySelector<HTMLInputElement>("#keep-computer-awake")!;
    const tray = container.querySelector<HTMLInputElement>("#minimize-to-tray-on-close")!;
    const memory = container.querySelector<HTMLInputElement>(
      'section[aria-labelledby="settings-memory-heading"] input[role="switch"]',
    )!;
    const click = async (control: Element) => act(async () => user.click(control));
    expect(power.checked).toBe(false);
    expect(tray.checked).toBe(false);
    expect(memory.checked).toBe(false);
    await click(power);
    await click(tray);
    await click(memory);
    expect(update).not.toHaveBeenCalled();
    await click(container.querySelector("[data-settings-cancel]")!);
    expect(power.checked).toBe(false);
    expect(tray.checked).toBe(false);
    expect(memory.checked).toBe(false);
    await click(power);
    await click(tray);
    await click(memory);
    await click(container.querySelector("[data-settings-save]")!);
    expect(update).toHaveBeenCalledExactlyOnceWith({
      keepComputerAwake: true,
      minimizeToTrayOnClose: true,
      memoryEnabled: true,
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    client.clear();
  }
});

it.each(["en", "ro", "de", "fr"])(
  "confirms only agent disabling and saves partial app drafts in %s",
  async (language) => {
    await i18n.changeLanguage(language);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container),
      update = vi.fn();
    const client = new QueryClient();
    const user = userEvent.setup();
    const render = (privacy: Parameters<typeof PrivacySettings>[0]["privacy"] = undefined, saving = false) =>
      act(async () =>
        root.render(
          createElement(
            QueryClientProvider,
            { client },
            createElement(PrivacySettings, {
              privacy,
              notifications: settings.notifications,
              appPreferences: settings,
              saving,
              update,
            }),
          ),
        ),
      );
    const input = (area: string) =>
      container.querySelector<HTMLInputElement>(`[data-mask-area="${area}"] input`) as HTMLInputElement;
    const click = async (selector: string) =>
      act(async () => user.click(document.querySelector(selector) as HTMLElement));
    try {
      await render();
      expect(["display", "runs", "agent", "exports"].map((area) => input(area).checked)).toEqual([
        false,
        false,
        true,
        true,
      ]);
      for (const area of ["display", "runs", "exports"]) {
        await act(async () => user.click(input(area)));
        expect(document.querySelector("dialog")).toBeNull();
      }
      await click("[data-settings-cancel]");
      await act(async () => user.click(input("agent")));
      expect(input("agent").checked).toBe(true);
      expect(document.querySelector("dialog")?.textContent).toContain(i18n.t("privacy.warning"));
      await click('[data-action="cancel-mask-off"]');
      expect(input("agent").checked).toBe(true);
      expect(document.activeElement).toBe(input("agent"));
      await act(async () => user.click(input("agent")));
      await act(async () => {
        document.querySelector("dialog")?.dispatchEvent(new Event("cancel", { cancelable: true }));
      });
      expect(input("agent").checked).toBe(true);
      expect(document.activeElement).toBe(input("agent"));
      await act(async () => user.click(input("agent")));
      await click('[data-action="confirm-mask-off"]');
      expect(input("agent").checked).toBe(false);
      expect(update).not.toHaveBeenCalled();
      await render({ mask: { display: true, runs: true } });
      expect(input("display").checked).toBe(true);
      expect(input("agent").checked).toBe(false);
      await click("[data-settings-save]");
      expect(update).toHaveBeenLastCalledWith({ privacy: { mask: { agent: false } } });
      await render({ mask: { display: true, runs: true } }, true);
      expect(input("display").disabled).toBe(true);
      // A rejected update leaves the confirmed snapshot intact; the draft can be retried.
      await render({ mask: { display: true, runs: true } });
      expect(input("agent").checked).toBe(false);
      await click("[data-settings-save]");
      expect(update).toHaveBeenCalledTimes(2);
      await render({ mask: { display: true, runs: true, agent: false } });
      expect(container.querySelector<HTMLButtonElement>("[data-settings-save]")?.disabled).toBe(true);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      client.clear();
    }
  },
);

// F9: on the Windows portable build these settings did nothing and said nothing.
it.each([
  [true, true],
  [false, false],
])(
  "explains and disables notification settings in the Windows portable build (%s)",
  async (portable, locked) => {
    await i18n.changeLanguage("en");
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const client = new QueryClient();
    const info = await api.getAppInfo();
    try {
      await act(async () =>
        root.render(
          createElement(
            QueryClientProvider,
            { client },
            createElement(Settings, {
              section: "data",
              snapshot: {
                settings: { ...settings, notifications: { ...settings.notifications, sound: "bell" } },
              },
              info: { ...info, platform: "win32", portable },
              saving: false,
              error: undefined,
              update: vi.fn(),
            }),
          ),
        ),
      );
      const group = container.querySelector(".notification-controls")!.closest("section")!;
      const note = group.querySelector("[data-notifications-unavailable]");
      expect(note?.textContent ?? null).toBe(locked ? i18n.t("settings.notificationsPortable") : null);
      const controls = [...group.querySelectorAll<HTMLInputElement | HTMLSelectElement>("select, input")];
      expect(controls).toHaveLength(4);
      expect(controls.map((control) => control.disabled)).toEqual(controls.map(() => locked));
      const preview = [...group.querySelectorAll("button")].find(
        (button) => button.textContent === i18n.t("settings.notificationSoundPreview"),
      )!;
      expect(preview.disabled).toBe(locked);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      client.clear();
    }
  },
);
