// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { defaultSettings } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { Settings } from "./settings.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("./providers.js", () => ({ Providers: () => null }));
vi.mock("./updates.js", () => ({ UpdatesPanel: () => null }));
vi.mock("../api/index.js", async () => {
  const { createMockApi } = await import("../mocks/mockApi.js");
  return { api: createMockApi().api };
});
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

const startControl = "#start-at-sign-in";
const mockInvoke = api.invoke;
/** Opens Data & privacy with `system` as the answer of the start at sign-in, and keeps the saved settings. */
async function openPage(system: {
  available: boolean;
  enabled: boolean;
  refuse?: boolean;
  /** The settings are not stored, after main removed the entry. */
  unsaved?: boolean;
  tray?: boolean;
  client?: QueryClient;
}) {
  await i18n.changeLanguage("en");
  const client = system.client ?? new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const calls: string[] = [];
  const state = () => ({ available: system.available, enabled: system.enabled });
  const spy = vi.spyOn(api, "invoke").mockImplementation((async (channel: string, request: unknown) => {
    if (channel === "app.settings.startAtSignIn.get") return state();
    if (channel !== "app.settings.startAtSignIn.set") return mockInvoke(channel as never, request as never);
    calls.push(`start ${JSON.stringify(request)}`);
    if (system.refuse) throw { code: "DENIED", messageKey: "privacy.startAtSignInFailed" };
    system.enabled = (request as { enabled: boolean }).enabled;
    return state();
  }) as typeof api.invoke);
  const info = await api.getAppInfo();
  let saved = { ...settings, minimizeToTrayOnClose: system.tray ?? false };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const update = async (patch: object) => {
    calls.push(`settings ${JSON.stringify(patch)}`);
    if (system.unsaved) {
      system.enabled = false;
      return false;
    }
    saved = { ...saved, ...patch };
    await render();
    return true;
  };
  const render = () =>
    act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(Settings, {
            section: "data",
            snapshot: { settings: saved },
            info: { ...info, platform: "win32" },
            saving: false,
            error: undefined,
            update,
          }),
        ),
      ),
    );
  await render();
  const user = userEvent.setup();
  const find = (selector: string) => container.querySelector<HTMLInputElement>(selector);
  return {
    calls,
    client,
    find,
    text: () => container.textContent,
    click: (selector: string) => act(async () => user.click(find(selector)!)),
    on: () => [find("#minimize-to-tray-on-close")?.checked, find(startControl)?.checked],
    async close() {
      await act(async () => root.unmount());
      container.remove();
      spy.mockRestore();
    },
  };
}

it("turns the tray option on with the start at sign-in, and the start off with the tray option", async () => {
  const page = await openPage({ available: true, enabled: false });
  try {
    await vi.waitFor(() => expect(page.on()).toEqual([false, false]));
    await page.click(startControl);
    expect(page.on()).toEqual([true, true]);
    await page.click("[data-settings-cancel]");
    expect(page.on()).toEqual([false, false]);
    expect(page.calls).toEqual([]);
    await page.click(startControl);
    await page.click("[data-settings-save]");
    expect(page.calls.splice(0)).toEqual([
      'settings {"minimizeToTrayOnClose":true}',
      'start {"enabled":true}',
    ]);
    expect(page.on()).toEqual([true, true]);
    expect(page.find("[data-settings-save]")?.disabled).toBe(true);
    await page.click(startControl);
    expect(page.on()).toEqual([true, false]);
    await page.click("[data-settings-cancel]");
    await page.click("#minimize-to-tray-on-close");
    expect(page.on()).toEqual([false, false]);
    await page.click("[data-settings-save]");
    expect(page.calls).toEqual(['settings {"minimizeToTrayOnClose":false}', 'start {"enabled":false}']);
    expect(page.on()).toEqual([false, false]);
  } finally {
    await page.close();
  }
});

it("reads the start at sign-in again when the settings were not stored", async () => {
  const page = await openPage({ available: true, enabled: true, tray: true, unsaved: true });
  try {
    await vi.waitFor(() => expect(page.on()).toEqual([true, true]));
    await page.click("#minimize-to-tray-on-close");
    await page.click("[data-settings-save]");
    await page.click("[data-settings-cancel]");
    await vi.waitFor(() => expect(page.on()).toEqual([true, false]));
  } finally {
    await page.close();
  }
});

it("reads the start at sign-in again each time the page opens", async () => {
  const first = await openPage({ available: true, enabled: true, tray: true });
  await vi.waitFor(() => expect(first.on()).toEqual([true, true]));
  await first.close();
  const second = await openPage({ available: true, enabled: false, tray: true, client: first.client });
  try {
    await vi.waitFor(() => expect(second.on()).toEqual([true, false]));
    expect(second.find("[data-settings-save]")?.disabled).toBe(true);
  } finally {
    await second.close();
  }
});

it("does not show the start at sign-in in a build that cannot offer it", async () => {
  const page = await openPage({ available: false, enabled: false });
  try {
    await vi.waitFor(() =>
      expect(page.client.getQueryData(["app.settings.startAtSignIn"])).toEqual({
        available: false,
        enabled: false,
      }),
    );
    expect(page.find("#minimize-to-tray-on-close")).not.toBeNull();
    expect(page.find(startControl)).toBeNull();
  } finally {
    await page.close();
  }
});

it("shows that the system refused the change and keeps it unsaved", async () => {
  const page = await openPage({ available: true, enabled: false, refuse: true, tray: true });
  try {
    await vi.waitFor(() => expect(page.on()).toEqual([true, false]));
    await page.click(startControl);
    await page.click("[data-settings-save]");
    expect(page.find('[role="alert"]')?.textContent).toBe(i18n.t("privacy.startAtSignInFailed"));
    expect(page.on()).toEqual([true, true]);
    expect(page.find("[data-settings-save]")?.disabled).toBe(false);
    await page.click("[data-settings-cancel]");
    expect(page.find('[role="alert"]')).toBeNull();
  } finally {
    await page.close();
  }
});
