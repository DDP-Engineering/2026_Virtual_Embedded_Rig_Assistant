// @vitest-environment jsdom

import userEvent from "@testing-library/user-event";
import type { ProviderList, ProviderSave } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { LmStudioEditor } from "./lmstudio-editor.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn() } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const baseUrl = "http://localhost:1234/v1";
const discovered = {
  baseUrl,
  models: [
    { id: "big", name: "Big", reasoningOptions: ["low", "high"], maxContextWindow: 1_048_576 },
    {
      id: "running",
      name: "Running",
      reasoningOptions: [],
      maxContextWindow: 262144,
      loadedContextWindow: 65536,
    },
  ],
};
let root: Root | undefined;
let container: HTMLDivElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
  vi.clearAllMocks();
});
async function discover(
  initial: ProviderList["custom"][number] | null,
  models: unknown[] = discovered.models,
) {
  await i18n.changeLanguage("en");
  vi.mocked(api.invoke).mockResolvedValue({ baseUrl, models } as never);
  const save = vi.fn(async (_request: ProviderSave, done: () => void) => done());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root?.render(createElement(LmStudioEditor, { initial, disabled: false, save, close: () => {} })),
  );
  const user = userEvent.setup();
  await act(async () =>
    user.click(container?.querySelector('[data-action="discover-models"]') as HTMLElement),
  );
  const form = container;
  return {
    user,
    save,
    test: (models: unknown[], address = baseUrl) => {
      vi.mocked(api.invoke).mockResolvedValue({ baseUrl: address, models } as never);
      return act(async () =>
        user.click(form.querySelector('[data-action="discover-models"]') as HTMLElement),
      );
    },
    failedTest: () => {
      vi.mocked(api.invoke).mockRejectedValueOnce(new Error("offline"));
      return act(async () =>
        user.click(form.querySelector('[data-action="discover-models"]') as HTMLElement),
      );
    },
    typeContext: (value: string) =>
      act(async () => {
        const field = form.querySelector('.provider-parameter-grid input[type="number"]') as HTMLInputElement;
        await user.clear(field);
        await user.type(field, value);
      }),
    context: () =>
      form.querySelector<HTMLInputElement>('.provider-parameter-grid input[type="number"]')?.value,
    select: (id: string) =>
      act(async () =>
        user.selectOptions(form.querySelector("[data-discovered-model]") as HTMLSelectElement, id),
      ),
    type: (selector: string, value: string) =>
      act(async () => {
        const field = form.querySelector(selector) as HTMLInputElement;
        await user.clear(field);
        await user.type(field, value);
      }),
    images: () => form.querySelector<HTMLInputElement>('input[role="switch"]') as HTMLInputElement,
    toggleImages: () =>
      act(async () => user.click(form.querySelector('input[role="switch"]') as HTMLElement)),
    submit: () =>
      act(async () =>
        user.click(form.querySelector('[data-provider-action="save-lmstudio"]') as HTMLElement),
      ),
  };
}

it("starts a model that is not loaded at 32,768 tokens, whatever its maximum", async () => {
  const editor = await discover(null);
  // The loaded model is selected first and keeps the context it is loaded with.
  expect(editor.context()).toBe("65536");
  expect(container?.querySelector("[data-model-loaded]")?.textContent).toContain("65536");
  await editor.select("big");
  expect(editor.context()).toBe("32768");
  expect(container?.querySelector("[data-model-maximum]")?.textContent).toContain("1048576");
  await editor.submit();
  expect(editor.save.mock.calls[0]?.[0]).toMatchObject({
    config: {
      model: "big",
      contextWindow: 32768,
      maxOutputTokens: 8192,
      models: [
        { id: "big", contextWindow: 32768, maxOutputTokens: 8192 },
        { id: "running", contextWindow: 65536 },
      ],
    },
  });
});

it("keeps the saved context of a model on a new discovery", async () => {
  const saved = {
    id: "big",
    name: "Big",
    reasoningOptions: [],
    contextWindow: 100_000,
    maxOutputTokens: 16384,
  };
  const editor = await discover({
    id: "custom:lm-studio",
    slug: "lm-studio",
    name: "LM Studio",
    baseUrl,
    model: "big",
    contextWindow: 100_000,
    maxOutputTokens: 16384,
    protocol: "lmstudio",
    models: [saved],
    configured: true,
    hint: null,
    storage: null,
  } as ProviderList["custom"][number]);
  await editor.submit();
  expect(editor.save.mock.calls[0]?.[0]).toMatchObject({
    config: { model: "big", contextWindow: 100_000, models: [{ id: "big", contextWindow: 100_000 }, {}] },
  });
});

it("keeps a saved connection's limits when a Test fails before a good one", async () => {
  const saved = {
    id: "big",
    name: "Big",
    reasoningOptions: [],
    contextWindow: 100_000,
    maxOutputTokens: 16384,
  };
  const editor = await discover({
    id: "custom:lm-studio",
    slug: "lm-studio",
    name: "LM Studio",
    baseUrl,
    model: "big",
    contextWindow: 100_000,
    maxOutputTokens: 16384,
    protocol: "lmstudio",
    models: [saved],
    configured: true,
    hint: null,
    storage: null,
  } as ProviderList["custom"][number]);
  await editor.failedTest();
  expect(container?.querySelector("[data-discovered-model]")).toBeNull();
  await editor.test(discovered.models);
  await editor.submit();
  expect(editor.save.mock.calls[0]?.[0]).toMatchObject({
    config: {
      model: "big",
      contextWindow: 100_000,
      maxOutputTokens: 16384,
      models: [{ id: "big", contextWindow: 100_000, maxOutputTokens: 16384 }, { id: "running" }],
    },
  });
});

it("keeps the limits the user typed when a Test fails before a good one", async () => {
  const editor = await discover(null);
  await editor.typeContext("40000");
  await editor.failedTest();
  expect(editor.context()).toBeUndefined();
  await editor.test(discovered.models);
  expect(editor.context()).toBe("40000");
  // The other model's limits are still the proposal and follow the new discovery.
  await editor.select("big");
  expect(editor.context()).toBe("32768");
});

it("proposes again on a new Test until the user changes the limits", async () => {
  const big = (loadedContextWindow?: number) => [
    { ...discovered.models[0], ...(loadedContextWindow && { loadedContextWindow }) },
  ];
  const editor = await discover(null);
  await editor.select("big");
  expect(editor.context()).toBe("32768");
  // The user loads the model in LM Studio and tests again: the untouched proposal follows the loaded context.
  await editor.test(big(131072) as typeof discovered.models);
  expect(editor.context()).toBe("131072");
  await editor.test(big(8192) as typeof discovered.models);
  expect(editor.context()).toBe("8192");
  // The proposal covers the limits only: what the user chose beside them stays.
  const temperature = () => container?.querySelector<HTMLInputElement>("[data-model-temperature]");
  const reasoning = () => container?.querySelector<HTMLSelectElement>("[data-model-reasoning]");
  await act(async () => {
    await editor.user.type(temperature() as HTMLInputElement, "0.2");
    await editor.user.selectOptions(reasoning() as HTMLSelectElement, "high");
  });
  await editor.test(big(32768) as typeof discovered.models);
  expect(editor.context()).toBe("32768");
  expect(temperature()?.value).toBe("0.2");
  expect(reasoning()?.value).toBe("high");
  // A value the user typed is theirs: a later Test keeps it while the model can hold it.
  await editor.typeContext("16384");
  await editor.test(big(65536) as typeof discovered.models);
  expect(editor.context()).toBe("16384");
});

const vision = [
  { id: "sees", name: "Sees", reasoningOptions: [], supportsImages: true },
  { id: "also", name: "Also", reasoningOptions: [], supportsImages: true },
  { id: "reads", name: "Reads", reasoningOptions: [], supportsImages: false },
];

it("turns on images for the models LM Studio reports and leaves a switch the user turned off", async () => {
  const editor = await discover(null, vision);
  await editor.select("reads");
  expect(editor.images().checked).toBe(false);
  await editor.select("sees");
  expect(editor.images().checked).toBe(true);
  await editor.toggleImages();
  await editor.test(vision as never);
  await editor.select("sees");
  expect(editor.images().checked).toBe(false);
  await editor.failedTest();
  await editor.test(vision as never);
  await editor.select("sees");
  expect(editor.images().checked).toBe(false);
  await editor.submit();
  expect(editor.save.mock.calls[0]?.[0]).toMatchObject({
    config: {
      imageModels: ["also"],
      models: [{ id: "sees", supportsImages: true }, { id: "also" }, { id: "reads" }],
    },
  });
});

it("turns on images in a saved connection only for models it did not know as accepting them", async () => {
  const limits = { contextWindow: 32768, maxOutputTokens: 8192 };
  const editor = await discover(
    {
      id: "custom:lm-studio",
      slug: "lm-studio",
      name: "LM Studio",
      baseUrl,
      model: "sees",
      ...limits,
      protocol: "lmstudio",
      models: [
        { ...vision[0], ...limits },
        { id: "also", name: "Also", reasoningOptions: [], ...limits },
      ],
      imageModels: ["reads"],
      configured: true,
      hint: null,
      storage: null,
    } as unknown as ProviderList["custom"][number],
    vision,
  );
  await editor.submit();
  expect(editor.save.mock.calls[0]?.[0]).toMatchObject({ config: { imageModels: ["reads", "also"] } });
});

it("keeps the image choices of each address apart and through an edited key", async () => {
  const other = "http://other:1234/v1";
  const saved = {
    id: "custom:lm-studio",
    slug: "lm-studio",
    name: "LM Studio",
    baseUrl,
    model: "sees",
    contextWindow: 32768,
    maxOutputTokens: 8192,
    protocol: "lmstudio",
    models: [{ ...vision[0], contextWindow: 32768, maxOutputTokens: 8192 }],
    imageModels: ["reads"],
    configured: true,
    hint: null,
    storage: null,
  } as unknown as ProviderList["custom"][number];
  const editor = await discover(saved, [vision[0]]);
  await editor.type("[data-discovery-endpoint]", "http://other:1234");
  await editor.test(vision, other);
  await editor.type("[data-discovery-endpoint]", "http://localhost:1234");
  await editor.test([vision[0]]);
  await editor.submit();
  // Turned off here before; the other server turned it on only for itself.
  expect(editor.save.mock.calls[0]?.[0]).toMatchObject({ config: { imageModels: ["reads"] } });
});

it("does not turn on images at a second address that reports none, and restores a choice after a key edit", async () => {
  const editor = await discover(null, vision);
  await editor.select("sees");
  await editor.toggleImages();
  await editor.type('input[type="password"]', "k");
  await editor.test(vision);
  await editor.select("sees");
  expect(editor.images().checked).toBe(false);
  await editor.type("[data-discovery-endpoint]", "http://other:1234");
  await editor.test([{ ...vision[1], supportsImages: false }], "http://other:1234/v1");
  await editor.submit();
  expect(editor.save.mock.calls[0]?.[0]).toMatchObject({ config: { imageModels: [] } });
});
