// @vitest-environment jsdom
import userEvent from "@testing-library/user-event";
import { defaultSettings, type Settings } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppearancePreview } from "../hooks/appearance-preview.js";
import i18n from "../i18n.js";
import { AdvancedSettingsPanel } from "./advanced-settings-panel.js";
import { AppearanceSettings } from "./appearance-settings.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root;
let container: HTMLDivElement;
let previews: unknown[] = [];
function Probe() {
  previews.push(useAppearancePreview());
  return null;
}
beforeEach(async () => {
  await i18n.changeLanguage("en");
  previews = [];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const base = (): Settings => defaultSettings("00000000-0000-4000-8000-000000000000");
const save = () => container.querySelector<HTMLButtonElement>("[data-settings-save]") as HTMLButtonElement;
const cancel = () =>
  container.querySelector<HTMLButtonElement>("[data-settings-cancel]") as HTMLButtonElement;
const click = async (selector: string) =>
  act(async () => userEvent.setup().click(container.querySelector(selector) as HTMLElement));

it("keeps Appearance changes in a draft with a live preview until Save, and Cancel restores", async () => {
  const update = vi.fn();
  const dirty = vi.fn();
  const render = (settings: Settings) =>
    act(async () =>
      root.render(
        createElement(
          "div",
          null,
          createElement(AppearanceSettings, { settings, disabled: false, update, dirtyChanged: dirty }),
          createElement(Probe),
        ),
      ),
    );
  await render(base());
  expect(save().disabled).toBe(true);
  expect(cancel().disabled).toBe(true);
  await act(async () =>
    userEvent.setup().selectOptions(container.querySelector<HTMLSelectElement>("#appearance-theme")!, "dark"),
  );
  await act(async () =>
    userEvent.setup().selectOptions(container.querySelector("#interface-font-size") as HTMLElement, "1.25"),
  );
  expect(previews.at(-1)).toEqual({ theme: "dark", textScale: 1.25 });
  expect(update).not.toHaveBeenCalled();
  expect(dirty).toHaveBeenLastCalledWith(true);
  await click("[data-settings-cancel]");
  expect(previews.at(-1)).toBeUndefined();
  expect(container.querySelector<HTMLSelectElement>("#appearance-theme")?.value).toBe("system");
  expect(dirty).toHaveBeenLastCalledWith(false);
  await act(async () =>
    userEvent.setup().selectOptions(container.querySelector<HTMLSelectElement>("#appearance-theme")!, "dark"),
  );
  await click("[data-settings-save]");
  expect(update).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenLastCalledWith({ theme: "dark" });
  await render({ ...base(), theme: "dark" });
  expect(save().disabled).toBe(true);
  expect(previews.at(-1)).toBeUndefined();
});

it("keeps the draft when a save fails and clears the preview when the page closes", async () => {
  const update = vi.fn();
  await act(async () =>
    root.render(
      createElement(
        "div",
        null,
        createElement(AppearanceSettings, {
          settings: base(),
          disabled: false,
          update,
          dirtyChanged: vi.fn(),
        }),
        createElement(Probe),
      ),
    ),
  );
  await act(async () =>
    userEvent
      .setup()
      .selectOptions(container.querySelector<HTMLSelectElement>("#appearance-theme")!, "light"),
  );
  await click("[data-settings-save]");
  expect(container.querySelector<HTMLSelectElement>("#appearance-theme")?.value).toBe("light");
  expect(save().disabled).toBe(false);
  await act(async () => root.render(createElement(Probe)));
  expect(previews.at(-1)).toBeUndefined();
});

it("saves Advanced values only with Save and the switch at once", async () => {
  const update = vi.fn();
  await act(async () =>
    root.render(
      createElement(AdvancedSettingsPanel, {
        settings: { ...base(), showAdvanced: true },
        disabled: false,
        update,
        dirtyChanged: vi.fn(),
      }),
    ),
  );
  const input = container.querySelector<HTMLInputElement>("[data-advanced-field] input") as HTMLInputElement;
  await act(async () => userEvent.setup().type(input, "120"));
  await act(async () => input.blur());
  expect(update).not.toHaveBeenCalled();
  await click("[data-settings-save]");
  expect(update).toHaveBeenLastCalledWith({ advanced: { toolCallsPerTurn: 120 } });
  await click("[data-show-advanced]");
  expect(update).toHaveBeenCalledTimes(2);
  expect(update).toHaveBeenLastCalledWith({ showAdvanced: false });
});
