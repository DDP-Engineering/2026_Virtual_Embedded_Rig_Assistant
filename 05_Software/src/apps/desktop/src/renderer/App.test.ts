// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App.js";
import { api } from "./api/index.js";
import "./i18n.js";

vi.mock("./api/index.js", async () => {
  const { createMockApi } = await import("./mocks/mockApi.js");
  return { api: createMockApi().api, usingMocks: true };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));

let root: Root;
let container: HTMLDivElement;
let folder: string;
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)));
async function start() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(App),
      ),
    ),
  );
  await settle();
}
async function stop() {
  await act(async () => root.unmount());
  container.remove();
}
const shown = () => container.querySelector('[data-workbench="active"] .overview-folder')?.textContent;

beforeEach(async () => {
  folder = `/mock/${crypto.randomUUID()}`;
  await api.invoke("workbench.create", { folder, name: "Rig" });
  await start();
  expect(shown()).toBe(folder);
});
afterEach(async () => {
  await stop();
  await api.invoke("workbench.close", {});
  localStorage.clear();
});

test("opens the last workbench again after VERA closed it to quit", async () => {
  await act(async () => api.invoke("workbench.close", {}));
  await settle();
  expect(shown()).toBeUndefined();
  await stop();
  await start();
  await vi.waitFor(() => expect(shown()).toBe(folder));
});

test("starts without a workbench after the user closed the last one", async () => {
  const user = userEvent.setup();
  await act(async () => user.click(container.querySelector('[data-action="close-workbench"]') as Element));
  await settle();
  expect(shown()).toBeUndefined();
  await stop();
  await start();
  await settle();
  expect(shown()).toBeUndefined();
});
