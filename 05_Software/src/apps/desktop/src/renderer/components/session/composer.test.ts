// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { api } from "../../api/index.js";
import "../../i18n.js";
import { AttachmentsContext } from "./attachments.js";
import { SessionWorkspace } from "./workspace.js";

vi.mock("../../api/index.js", async () => {
  const { createMockApi } = await import("../../mocks/mockApi.js");
  return { api: createMockApi().api, usingMocks: true };
});
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
let root: Root | undefined;
let container: HTMLDivElement | undefined;
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  await api.invoke("workbench.close", {});
});
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}
async function mountWorkspace(folder: string, addImages = vi.fn(), defaultModelRef?: string) {
  const bench = await api.invoke("workbench.create", { folder, name: "Composer" });
  const session = await api.invoke("session.create", { workbenchId: bench.config.id });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(
          AttachmentsContext.Provider,
          {
            value: {
              full: false,
              list: () => [],
              remove: () => {},
              clear: () => {},
              addImages,
              imageDraft: () => ({ pending: false, images: [] }),
            },
          },
          createElement(SessionWorkspace, {
            id: session.id,
            workbenchId: bench.config.id,
            changed: () => {},
            readOnly: false,
            defaultModelRef,
          }),
        ),
      ),
    ),
  );
  await settle();
  return { view: container, workbenchId: bench.config.id, sessionId: session.id };
}
function dragEvent(type: string, files: File[]) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    value: { types: ["Files"], files, dropEffect: "none", getData: () => "" },
  });
  return event;
}

test("the default model is named in the message box", async () => {
  const label = (view: HTMLElement) =>
    view.querySelector<HTMLSelectElement>("[data-model-picker]")?.options[0]?.textContent;
  await api.invoke("providers.save", { provider: "openai", apiKey: "fixture-key" });
  const { models } = await api.invoke("providers.models", { id: "openai" });
  const model = models[0];
  const { view } = await mountWorkspace("/mock/composer-default", vi.fn(), model?.reference);
  await vi.waitFor(() => expect(label(view)).toBe(`Default: ${model?.name}`));
  await act(async () => root?.unmount());
  container?.remove();
  const other = await mountWorkspace("/mock/composer-gone", vi.fn(), "custom:gone/model");
  expect(label(other.view)).toBe("Default: custom:gone/model");
});

test("a file dropped on the conversation, not only on the message box, is attached (U13)", async () => {
  const addImages = vi.fn();
  const { view, workbenchId, sessionId } = await mountWorkspace("/mock/composer-drop", addImages);
  const transcript = view.querySelector("[data-transcript]") as HTMLElement;
  expect(transcript).toBeTruthy();
  const image = new File(["png"], "scope.png", { type: "image/png" });
  const over = dragEvent("dragover", [image]);
  transcript.dispatchEvent(over);
  expect(over.defaultPrevented).toBe(true);
  const drop = dragEvent("drop", [image]);
  await act(async () => transcript.dispatchEvent(drop));
  expect(drop.defaultPrevented).toBe(true);
  expect(addImages).toHaveBeenCalledExactlyOnceWith(workbenchId, sessionId, [image]);
  const input = view.querySelector("#chat-message") as HTMLTextAreaElement;
  await act(async () => input.dispatchEvent(dragEvent("drop", [image])));
  expect(addImages).toHaveBeenCalledTimes(2);
});

test("the message box has one resize observer for its life, not one per keystroke (P8)", async () => {
  const observed: Element[] = [];
  const original = globalThis.ResizeObserver;
  onTestFinished(() => {
    globalThis.ResizeObserver = original;
  });
  globalThis.ResizeObserver = class {
    observe(target: Element) {
      observed.push(target);
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  const { view } = await mountWorkspace("/mock/composer-resize");
  const input = view.querySelector("#chat-message") as HTMLTextAreaElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  for (const text of ["a", "ab", "abc", "abcd"])
    await act(async () => {
      setter?.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  expect(input.value).toBe("abcd");
  expect(observed.filter((target) => target === input)).toHaveLength(1);
});
