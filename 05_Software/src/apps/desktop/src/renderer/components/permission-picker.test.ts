// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { defaultSettings, type PermissionMode } from "@vera/shared";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { PermissionPicker } from "./permission-picker.js";

vi.mock("../api/index.js", () => ({
  api: { getSettings: vi.fn(), updateSettings: vi.fn(), invoke: vi.fn() },
}));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};
let root: Root;
let container: HTMLDivElement;
let client: QueryClient;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  client?.clear();
  vi.clearAllMocks();
});
function Harness() {
  const [mode, change] = useState<PermissionMode>("ask");
  return createElement(PermissionPicker, { mode, disabled: false, change });
}
async function mount() {
  await i18n.changeLanguage("en");
  const snapshot = { settings: defaultSettings("1b9dc50c-d87d-484b-88e6-04cb5f7c5a19") };
  vi.mocked(api.getSettings).mockResolvedValue(snapshot);
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(Harness))));
  const picker = container.querySelector("select") as HTMLSelectElement;
  const user = userEvent.setup();
  await act(async () => {
    await user.selectOptions(picker, "bypass");
  });
  expect(document.querySelector(".bypass-warning")).toBeTruthy();
  return { picker, user, snapshot };
}
it.each(["en", "ro", "de", "fr"])(
  "confirms each Bypass change and cancels without changing mode in %s",
  async (language) => {
    const { picker, user } = await mount();
    await act(async () => {
      await i18n.changeLanguage(language);
    });
    expect(picker.value).toBe("ask");
    expect(document.querySelectorAll(".bypass-warning")).toHaveLength(1);
    expect(document.querySelector(".bypass-warning")?.textContent).toContain(i18n.t("bypass.warning"));
    await act(async () => {
      await user.click(document.querySelector('[data-action="cancel-bypass"]') as HTMLElement);
    });
    expect(picker.value).toBe("ask");
    expect(document.activeElement).toBe(picker);
    await act(async () => {
      await user.selectOptions(picker, "auto-edit");
    });
    await act(async () => {
      await user.selectOptions(picker, "bypass");
    });
    expect(picker.value).toBe("auto-edit");
    await act(async () => {
      document
        .querySelector("dialog")
        ?.dispatchEvent(new Event("cancel", { cancelable: true, bubbles: true }));
    });
    expect(picker.value).toBe("auto-edit");
    await act(async () => {
      await user.selectOptions(picker, "bypass");
    });
    await act(async () => {
      await user.click(document.querySelector('[data-action="confirm-bypass"]') as HTMLElement);
    });
    expect(picker.value).toBe("bypass");
    expect(picker.className).toContain("bypass-selected");
    expect(document.querySelector(".bypass-warning")).toBeNull();
    await act(async () => {
      await user.selectOptions(picker, "ask");
    });
    await act(async () => {
      await user.selectOptions(picker, "bypass");
    });
    expect(document.querySelectorAll(".bypass-warning")).toHaveLength(1);
    expect(picker.value).toBe("ask");
  },
);

it("keeps a failed mode save visible for retry and prevents duplicate confirmation", async () => {
  await mount();
  await act(async () => root.unmount());
  root = createRoot(container);
  let resolve!: () => void;
  const change = vi
    .fn()
    .mockRejectedValueOnce({ code: "DENIED", messageKey: "errors.DENIED" })
    .mockImplementationOnce(
      () =>
        new Promise<void>((done) => {
          resolve = done;
        }),
    );
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(PermissionPicker, { mode: "ask", disabled: false, change }),
      ),
    ),
  );
  const user = userEvent.setup();
  await act(async () => {
    await user.selectOptions(container.querySelector("select") as HTMLSelectElement, "bypass");
  });
  await act(async () => {
    await user.click(document.querySelector('[data-action="confirm-bypass"]') as HTMLElement);
  });
  expect(document.querySelector(".bypass-warning [role=alert]")).toBeTruthy();
  await act(async () => {
    await user.click(document.querySelector('[data-action="confirm-bypass"]') as HTMLElement);
  });
  expect((document.querySelector('[data-action="confirm-bypass"]') as HTMLButtonElement).disabled).toBe(true);
  expect(change).toHaveBeenCalledTimes(2);
  await act(async () => resolve());
  expect(document.querySelector(".bypass-warning")).toBeNull();
});

it("says that the irreversible rules could not be read instead of showing none", async () => {
  await i18n.changeLanguage("en");
  vi.mocked(api.invoke).mockRejectedValueOnce(new Error("plugins unavailable")).mockResolvedValue([]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const bench = createElement(PermissionPicker, {
    mode: "ask",
    disabled: false,
    change: vi.fn(),
    workbenchId: "wb_1",
  });
  await act(async () => root.render(createElement(QueryClientProvider, { client }, bench)));
  const user = userEvent.setup();
  const choose = () =>
    act(async () => {
      await user.selectOptions(container.querySelector("select") as HTMLSelectElement, "bypass");
    });
  await choose();
  expect(document.querySelector("[data-bypass-unknown]")?.textContent).toBe(
    i18n.t("bypass.irreversibleUnknown"),
  );
  expect(document.querySelector("[data-bypass-irreversible]")).toBeNull();
  await act(async () => {
    await user.click(document.querySelector('[data-action="cancel-bypass"]') as HTMLElement);
  });
  // Read, and there are none: nothing to say.
  await choose();
  expect(document.querySelector(".bypass-warning")).toBeTruthy();
  expect(document.querySelector("[data-bypass-unknown]")).toBeNull();
});

it("lists eligible irreversible rules in the same confirmation before changing mode", async () => {
  await i18n.changeLanguage("en");
  const settings = {
    ...defaultSettings("1b9dc50c-d87d-484b-88e6-04cb5f7c5a19"),
  };
  vi.mocked(api.getSettings).mockResolvedValue({ settings });
  const summary = { issues: [], enabled: true, tier: "local" as const };
  vi.mocked(api.invoke).mockResolvedValue([
    {
      ...summary,
      id: "esp32-efuse",
      name: "ESP32 eFuse",
      irreversible: [{ match: "espefuse * burn-key *", note: "Permanent." }],
    },
    { ...summary, id: "off", enabled: false, irreversible: [{ match: "off *" }] },
    { ...summary, id: "draft", tier: "trial", irreversible: [{ match: "draft *" }] },
    { ...summary, id: "broken", issues: [{ code: "changed" }], irreversible: [{ match: "broken *" }] },
  ]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  function Bench() {
    const [mode, change] = useState<PermissionMode>("ask");
    return createElement(PermissionPicker, { mode, disabled: false, change, workbenchId: "wb_1" });
  }
  await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(Bench))));
  const user = userEvent.setup();
  await act(async () => {
    await user.selectOptions(container.querySelector("select") as HTMLSelectElement, "bypass");
  });
  const warning = document.querySelector(".bypass-warning");
  expect(api.invoke).toHaveBeenCalledWith("plugins.list", { workbenchId: "wb_1" });
  expect(warning?.querySelectorAll("[data-bypass-irreversible] li")).toHaveLength(1);
  expect(warning?.textContent).toContain("ESP32 eFuse");
  expect(warning?.textContent).toContain("espefuse * burn-key *");
  expect(warning?.textContent).toContain("Permanent.");
  vi.mocked(api.invoke).mockResolvedValue([]);
  await act(async () => {
    await user.click(document.querySelector('[data-action="confirm-bypass"]') as HTMLElement);
  });
  await act(async () => {
    await user.selectOptions(container.querySelector("select") as HTMLSelectElement, "ask");
  });
  await act(async () => {
    await user.selectOptions(container.querySelector("select") as HTMLSelectElement, "bypass");
  });
  expect(document.querySelector(".bypass-warning")).toBeTruthy();
});
