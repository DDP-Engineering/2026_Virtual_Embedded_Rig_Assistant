// @vitest-environment jsdom
import { type VeraError, veraErrorSchema } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import i18n from "../i18n.js";
import { ErrorMessage } from "./error-message.js";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
async function shown(error: unknown) {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(createElement(ErrorMessage, { error })));
  const alert = container.querySelector("[role=alert]");
  const result = { key: alert?.getAttribute("data-i18n"), text: alert?.textContent };
  await act(async () => root.unmount());
  return result;
}
it.each(veraErrorSchema.shape.code.options)("has its own message for the error code %s", async (code) => {
  const { key, text } = await shown({ code, messageKey: `errors.${code}` } satisfies VeraError);
  expect(key).toBe(`errors.${code}`);
  expect(text).toBeTruthy();
  expect(text).not.toBe(key);
});
it("shows an unknown key by its code, and anything that is not an error as an internal error", async () => {
  expect((await shown({ code: "PROVIDER", messageKey: "provider.someNewKey" })).key).toBe("errors.PROVIDER");
  expect((await shown(new Error("boom"))).key).toBe("errors.INTERNAL");
});

it.each([
  ["INVALID", "workbench.databaseIncompatible", { reason: "schema 99" }],
  ["BUSY", "workbench.databaseLocked", undefined],
  ["INTERNAL", "provider.credentialsUnsaved", undefined],
] as const)("shows the %s error %s with its own message", async (code, messageKey, params) => {
  const { key, text } = await shown({ code, messageKey, ...(params ? { params } : {}) });
  expect(key).toBe(messageKey);
  expect(text).toBeTruthy();
  expect(text).not.toBe(messageKey);
  if (params) expect(text).toContain(params.reason);
});

it("says a provider failure had no details instead of an empty message", async () => {
  expect(
    (await shown({ code: "PROVIDER", messageKey: "provider.failure", params: { message: "overloaded" } }))
      .text,
  ).toBe("Provider error: overloaded");
  expect(
    (await shown({ code: "PROVIDER", messageKey: "provider.failure", params: { message: " " } })).text,
  ).toBe("The model provider returned an error without details. Retry the turn.");
  expect((await shown({ code: "PROVIDER", messageKey: "provider.failure" })).text).toContain(
    "without details",
  );
});

it("says something was not found without naming an operation it does not have", async () => {
  expect(await shown({ code: "NOT_FOUND", messageKey: "errors.NOT_FOUND" })).toMatchObject({
    key: "errors.NOT_FOUND",
    text: "It was not found. It may have been moved, renamed or deleted.",
  });
  expect(
    (await shown({ code: "NOT_FOUND", messageKey: "errors.NOT_FOUND", params: { operation: "probe" } })).text,
  ).toBe("The requested operation probe was not found.");
});

it("distinguishes a provider size refusal from the local file limit", async () => {
  expect(await shown({ code: "PROVIDER", messageKey: "provider.requestTooLarge" })).toMatchObject({
    key: "provider.requestTooLarge",
    text: expect.stringContaining("provider rejected the request because it was too large"),
  });
  expect(
    await shown({ code: "IMAGE_TOO_LARGE", messageKey: "errors.IMAGE_TOO_LARGE", params: { maxMB: 41 } }),
  ).toMatchObject({ text: "An image can be at most 41 MiB." });
});

it.each(["en", "ro", "de", "fr"])("names the address that cannot be reached in %s", async (language) => {
  await i18n.changeLanguage(language);
  const endpoint = "http://127.0.0.1:1234/v1";
  const { text } = await shown({ code: "OFFLINE", messageKey: "errors.OFFLINE", params: { endpoint } });
  await i18n.changeLanguage("en");
  expect(text).toContain(endpoint);
});

it("says an unreachable model provider is offline, not a generic network error", async () => {
  expect(await shown({ code: "OFFLINE", messageKey: "errors.providerOffline" })).toMatchObject({
    key: "errors.providerOffline",
    text: "The model provider cannot be reached. Check your internet connection, then retry.",
  });
});
