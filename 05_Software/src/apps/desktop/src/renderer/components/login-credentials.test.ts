// @vitest-environment jsdom
// REQ-UX-4d0fa72e
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import type { LoginCredentialList } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { LoginCredentialsPanel } from "./login-credentials.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn() } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root | undefined, container: HTMLDivElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  vi.resetAllMocks();
});
const PASSWORD = "typed-pi-password";

/** The list's secureStorage; a test of the unencrypted-storage notice sets it to false. */
let secure = true;
async function mount(language: string) {
  await i18n.changeLanguage(language);
  let list: LoginCredentialList = {
    credentials: [
      { ref: "bench-pi", username: "pi", host: "192.168.1.40", note: "Bench 2", storage: "encrypted" },
    ],
    secureStorage: secure,
  };
  vi.mocked(api.invoke).mockImplementation(async (name, raw) => {
    const input = raw as { ref: string; username: string };
    if (name === "loginCredentials.list") return structuredClone(list) as never;
    if (name === "loginCredentials.save") {
      list = {
        ...list,
        credentials: [
          ...list.credentials.filter((entry) => entry.ref !== input.ref),
          { ref: input.ref, username: input.username, storage: "encrypted" },
        ],
      };
      return { status: "saved" } as never;
    }
    if (name === "loginCredentials.remove") {
      list = { ...list, credentials: list.credentials.filter((entry) => entry.ref !== input.ref) };
      return {} as never;
    }
    throw Error(`Unexpected channel ${name}`);
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root!.render(createElement(QueryClientProvider, { client }, createElement(LoginCredentialsPanel))),
  );
  await vi.waitFor(() => expect(container!.querySelector('[data-login="bench-pi"]')).not.toBeNull());
  return userEvent.setup();
}
const button = (scope: ParentNode, label: string) =>
  [...scope.querySelectorAll("button")].find((element) => element.textContent === label)!;
const field = (label: string) =>
  [...container!.querySelectorAll("label")]
    .find((element) => element.textContent?.startsWith(label))!
    .querySelector("input, textarea") as HTMLInputElement;
const saves = () =>
  vi
    .mocked(api.invoke)
    .mock.calls.filter(([name]) => name === "loginCredentials.save")
    .map(([, request]) => request);

it.each(["en", "ro", "de", "fr"])("lists, adds, edits and removes logins: %s", async (language) => {
  const user = await mount(language);
  const t = i18n.getFixedT(language);
  expect(container!.textContent).toContain(t("settings.logins"));
  const entry = container!.querySelector('[data-login="bench-pi"]')!;
  expect(entry.textContent).toContain("pi");
  expect(entry.textContent).toContain("192.168.1.40");
  expect(entry.textContent).toContain("Bench 2");
  expect(container!.textContent).not.toMatch(/logins\.|settings\./);
  expect(field(t("logins.password")).type).toBe("password");

  await act(async () => user.type(field(t("logins.name")), "lab-switch"));
  await act(async () => user.type(field(t("logins.username")), "admin"));
  await act(async () => user.type(field(t("logins.password")), PASSWORD));
  await act(async () => user.type(field(t("logins.host")), "10.0.0.2"));
  await act(async () => user.click(button(container!, t("logins.save"))));
  await vi.waitFor(() => expect(container!.querySelector('[data-login="lab-switch"]')).not.toBeNull());
  expect(saves()).toEqual([{ ref: "lab-switch", username: "admin", password: PASSWORD, host: "10.0.0.2" }]);
  expect(field(t("logins.password")).value).toBe("");
  expect(container!.innerHTML).not.toContain(PASSWORD);

  await act(async () =>
    user.click(button(container!.querySelector('[data-login="bench-pi"]')!, t("logins.edit"))),
  );
  expect(field(t("logins.name")).value).toBe("bench-pi");
  expect(field(t("logins.name")).readOnly).toBe(true);
  expect(field(t("logins.username")).value).toBe("pi");
  expect(field(t("logins.host")).value).toBe("192.168.1.40");
  expect(field(t("logins.note")).value).toBe("Bench 2");
  expect(field(t("logins.password")).value).toBe("");
  await act(async () => user.clear(field(t("logins.username"))));
  await act(async () => user.type(field(t("logins.username")), "root"));
  await act(async () => user.click(button(container!, t("logins.save"))));
  await vi.waitFor(() => expect(saves()).toHaveLength(2));
  expect(saves()[1]).toEqual({ ref: "bench-pi", username: "root", host: "192.168.1.40", note: "Bench 2" });

  await act(async () =>
    user.click(button(container!.querySelector('[data-login="lab-switch"]')!, t("logins.remove"))),
  );
  await vi.waitFor(() => expect(container!.querySelector('[data-login="lab-switch"]')).toBeNull());
  expect(api.invoke).toHaveBeenCalledWith("loginCredentials.remove", { ref: "lab-switch" });
});

it("needs a password before saving a new login", async () => {
  const user = await mount("en");
  const t = i18n.getFixedT("en");
  await act(async () => user.type(field(t("logins.name")), "lab"));
  await act(async () => user.type(field(t("logins.username")), "admin"));
  expect(button(container!, t("logins.save")).disabled).toBe(true);
});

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
