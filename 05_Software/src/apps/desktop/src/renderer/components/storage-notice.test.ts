// @vitest-environment jsdom
// REQ-UX-99837616
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import i18n from "../i18n.js";
import { StorageNotice } from "./storage-notice.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root | undefined, container: HTMLDivElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
});

async function render(secureStorage: boolean | undefined, language = "en") {
  await i18n.changeLanguage(language);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(createElement(StorageNotice, { secureStorage })));
  return container.querySelector("[data-storage-notice]");
}

it("says keys are saved without encryption only when the system offers none", async () => {
  const notice = await render(false);
  expect(notice?.getAttribute("role")).toBe("note");
  expect(notice?.textContent).toBe(i18n.t("providers.unencryptedNotice"));
  expect(notice?.textContent).toMatch(/without encryption/);
  await act(async () => root?.unmount());
  expect(await render(true)).toBeNull();
  await act(async () => root?.unmount());
  expect(await render(undefined)).toBeNull();
});

it.each(["ro", "de", "fr"])("translates the notice in %s", async (language) => {
  const notice = await render(false, language);
  expect(notice?.textContent).toBeTruthy();
  expect(notice?.textContent).not.toBe("providers.unencryptedNotice");
  expect(notice?.textContent).not.toMatch(/without encryption/);
});
