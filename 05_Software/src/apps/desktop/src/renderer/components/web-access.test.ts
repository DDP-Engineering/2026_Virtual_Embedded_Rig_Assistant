// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { WebAccessPanel } from "./web-access.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn() } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};
let root: Root | undefined, container: HTMLDivElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  vi.resetAllMocks();
});
it.each([
  ["en", "tavily"],
  ["ro", "tavily"],
  ["de", "tavily"],
  ["en", "brave"],
  ["ro", "brave"],
  ["de", "brave"],
] as const)("names the selected provider while connection is pending: %s %s", async (language, provider) => {
  const user = await mount(language);
  await act(async () => user.selectOptions(container!.querySelector("#web-provider")!, provider));
  if (provider === "brave")
    await act(async () => user.type(container!.querySelector("#web-api-key")!, "owned-pending-key"));
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.mocked(api.invoke).mockImplementationOnce(async (_name, raw) => {
    await pending;
    return {
      ...(raw as object),
      apiKey: undefined,
      status: "pass",
      checkedAt: "2026-10-30T12:00:00Z",
      durationMs: 10,
    } as never;
  });
  await act(async () => user.click(container!.querySelector("[data-web-test]")!));
  try {
    const text = document.querySelector("dialog[open]")!.textContent;
    expect(text).toContain(provider === "tavily" ? "Tavily" : "Brave Search");
    expect(text).not.toContain("Exa");
  } finally {
    await act(async () => {
      release();
      await pending;
    });
  }
});
/** The list's secureStorage; a test of the unencrypted-storage notice sets it to false. */
let secure = true;
async function mount(language = "en", exaUnreadable = false) {
  await i18n.changeLanguage(language);
  let snapshot = {
    preferences: { enabled: true, provider: "exa", authentication: "anonymous" },
    keys: {
      exa: {
        keyConfigured: false,
        storage: null as string | null,
        ...(exaUnreadable ? { keyUnreadable: true as const } : {}),
      },
      tavily: { keyConfigured: false, storage: null as string | null },
      brave: { keyConfigured: false, storage: null as string | null },
    },
    secureStorage: secure,
    readOnly: false,
  };
  vi.mocked(api.invoke).mockImplementation(async (name, raw) => {
    if (name === "web.access.get") return structuredClone(snapshot) as never;
    if (name === "web.access.save") {
      const input = raw as {
        provider: "exa" | "tavily" | "brave";
        enabled: boolean;
        authentication: string;
        apiKey?: string;
      };
      snapshot = {
        ...snapshot,
        preferences: {
          ...snapshot.preferences,
          provider: input.provider,
          enabled: input.enabled,
          authentication: input.authentication,
        },
        keys: {
          ...snapshot.keys,
          [input.provider]: {
            keyConfigured: !!input.apiKey || snapshot.keys[input.provider].keyConfigured,
            storage: null,
          },
        },
      };
      return { status: "saved" } as never;
    }
    if (name === "web.access.test")
      return {
        ...(raw as object),
        status: "pass",
        checkedAt: "2026-10-30T12:00:00Z",
        durationMs: 10,
        apiKey: undefined,
      } as never;
    return {} as never;
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root!.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(WebAccessPanel),
      ),
    ),
  );
  await act(async () => {
    await new Promise((done) => setTimeout(done, 20));
  });
  return userEvent.setup();
}
it.each(["en", "ro", "de"])(
  "presents translated optional-key settings and tests in a single dismissible modal: %s",
  async (language) => {
    const user = await mount(language);
    expect(container!.querySelector<HTMLInputElement>("#web-enabled")?.checked).toBe(true);
    expect(container!.textContent).not.toContain("webAccess.");
    await act(async () => user.click(container!.querySelector("[data-web-test]")!));
    const dialog = document.querySelector("dialog[open]")!;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).not.toContain("webAccess.");
    expect(dialog.querySelectorAll("button")).toHaveLength(1);
    await act(async () => user.click(dialog.querySelector("[data-web-close]")!));
    expect(document.querySelector("dialog[open]")).toBeNull();
  },
);
it("saves explicit API-key mode and clears the password draft without echoing a stored key", async () => {
  const user = await mount();
  const save = () => container!.querySelector<HTMLButtonElement>("[data-settings-save]")!;
  // Save sits in the page header and stays disabled until the page has a change; Cancel drops the draft.
  expect(save().disabled).toBe(true);
  await act(async () => user.click(container!.querySelector("#web-enabled")!));
  expect(save().disabled).toBe(false);
  await act(async () => user.click(container!.querySelector("[data-settings-cancel]")!));
  expect(save().disabled).toBe(true);
  await act(async () => user.selectOptions(container!.querySelector("#web-authentication")!, "api-key"));
  const key = "private-draft-exa-key-012345";
  await act(async () => user.type(container!.querySelector("#web-api-key")!, key));
  await act(async () => user.click(save()));
  expect(api.invoke).toHaveBeenCalledWith(
    "web.access.save",
    expect.objectContaining({ authentication: "api-key", apiKey: key }),
  );
  expect(container!.querySelector<HTMLInputElement>("#web-api-key")?.value).toBe("");
  expect(container!.textContent).not.toContain(key);
});
it.each(["en", "ro", "de", "fr"])(
  "says a saved key that cannot be decrypted here must be entered again, until a new key is saved (U11): %s",
  async (language) => {
    const user = await mount(language, true);
    const notice = () => container!.querySelector("[data-web-key-unreadable]");
    expect(notice()?.textContent).toBe(i18n.t("webAccess.keyUnreadable"));
    expect(notice()?.textContent).not.toContain("webAccess.");
    await act(async () => user.selectOptions(container!.querySelector("#web-authentication")!, "api-key"));
    await act(async () => user.type(container!.querySelector("#web-api-key")!, "owned-new-exa-key"));
    await act(async () => user.click(container!.querySelector("[data-settings-save]")!));
    expect(notice()).toBeNull();
  },
);

it.each(["en", "ro", "de"])(
  "selects providers and clears cross-provider draft keys with translated capability labels: %s",
  async (language) => {
    const user = await mount(language);
    const select = container!.querySelector("#web-provider")!;
    await act(async () => user.selectOptions(select, "tavily"));
    await act(async () => user.selectOptions(container!.querySelector("#web-authentication")!, "api-key"));
    await act(async () => user.type(container!.querySelector("#web-api-key")!, "unsaved-tavily-key"));
    await act(async () => user.selectOptions(select, "brave"));
    expect(container!.querySelector<HTMLInputElement>("#web-api-key")?.value).toBe("");
    expect(container!.querySelectorAll("#web-authentication option")).toHaveLength(1);
    expect(container!.querySelector<HTMLButtonElement>("[data-web-test]")?.disabled).toBe(true);
    expect(container!.textContent).not.toContain("webAccess.");
    await act(async () => user.type(container!.querySelector("#web-api-key")!, "owned-brave-draft"));
    await act(async () => user.click(container!.querySelector("[data-web-test]")!));
    expect(api.invoke).toHaveBeenCalledWith(
      "web.access.test",
      expect.objectContaining({ provider: "brave", authentication: "api-key", apiKey: "owned-brave-draft" }),
    );
    expect(document.querySelector("dialog[open]")?.textContent).toContain("Brave Search");
  },
);

// REQ-UX-99837616
it("says keys are saved without encryption only when the system offers none", async () => {
  secure = false;
  try {
    await mount("en");
    const notice = container!.querySelector("[data-storage-notice]");
    expect(notice?.textContent).toBe(i18n.t("providers.unencryptedNotice"));
  } finally {
    secure = true;
  }
  await act(async () => root?.unmount());
  container?.remove();
  await mount("en");
  expect(container!.querySelector("[data-storage-notice]")).toBeNull();
});
