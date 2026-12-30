// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CustomEditor, withApiPath } from "./custom-provider-editor.js";

it("adds the API path to a server address that has none and leaves a given path alone", () => {
  expect(withApiPath("http://localhost:11434")).toBe("http://localhost:11434/v1");
  expect(withApiPath(" http://localhost:11434/ ")).toBe("http://localhost:11434/v1");
  expect(withApiPath("http://localhost:11434/v1")).toBe("http://localhost:11434/v1");
  expect(withApiPath("https://host/api/openai/v1")).toBe("https://host/api/openai/v1");
});

it.each([
  ["ollama", "ollama"],
  ["other", undefined],
] as const)("saves a new %s connection with the protocol %s", async (preset, protocol) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const save = vi.fn(async () => {});
  await act(async () =>
    root.render(
      createElement(CustomEditor, {
        initial: null,
        preset,
        disabled: false,
        save,
        close: () => {},
        remove: () => {},
      }),
    ),
  );
  await act(async () =>
    container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(save).toHaveBeenCalledTimes(1);
  const [request] = save.mock.calls[0] as unknown as [{ config: { protocol?: string } }];
  expect(request.config.protocol).toBe(protocol);
  await act(async () => root.unmount());
  container.remove();
});
