// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ProviderList, providerSaveSchema } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import "../i18n.js";
import { PresetModelEditor } from "./preset-model-editor.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn() } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
afterEach(() => vi.clearAllMocks());

const provider: ProviderList["custom"][number] = {
  id: "custom:preset-deadbeef-0000-4000-8000-000000000003",
  slug: "preset-deadbeef-0000-4000-8000-000000000003",
  name: "Curated",
  baseUrl: "https://models.example.test/v1",
  preset: { id: "test-limits", binding: "default" },
  model: "main",
  contextWindow: 65536,
  maxOutputTokens: 8192,
  enabledModels: ["main", "other"],
  modelLimits: [{ id: "kept", contextWindow: 32768, maxOutputTokens: 2048 }],
  configured: true,
  hint: null,
  storage: "encrypted",
};
const capabilities = { input: ["text"], safetyMargin: 1024, inputBudget: 1000 } as const;

async function render(modelId: string, connection = provider) {
  vi.mocked(api.invoke).mockResolvedValue({
    reachability: "pass",
    models: [
      {
        ...capabilities,
        id: "main",
        name: "Main",
        reference: `${provider.id}/main`,
        contextWindow: 65536,
        maxOutputTokens: 8192,
      },
      {
        ...capabilities,
        id: "other",
        name: "Other",
        reference: `${provider.id}/other`,
        contextWindow: 131072,
        maxOutputTokens: 4096,
        contextVerified: true,
      },
    ],
  } as never);
  const save = vi.fn(async (_request: unknown, done: () => void) => done());
  const close = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(PresetModelEditor, { provider: connection, modelId, disabled: false, save, close }),
      ),
    ),
  );
  for (let tries = 0; tries < 20 && !container.querySelector("[data-preset-model-output]"); tries++)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  const input = (name: string) => container.querySelector<HTMLInputElement>(`[data-preset-model-${name}]`);
  const type = async (name: string, value: string) =>
    act(async () => {
      const field = input(name);
      if (!field) throw Error(`missing ${name}`);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const submit = async () =>
    act(async () => container.querySelector<HTMLButtonElement>('button[type="submit"]')?.click());
  return {
    container,
    input,
    type,
    submit,
    save,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it("names the largest output or the smallest context that would be accepted", async () => {
  const view = await render("kept");
  const alert = () => view.container.querySelector('[role="alert"]')?.textContent;
  try {
    expect(alert()).toBeUndefined();
    await view.type("output", "16384");
    await view.type("context", "4096");
    expect(alert()).toContain("at most 3,071 output tokens");
    await view.type("output", "3071");
    expect(alert()).toBeUndefined();
    await view.type("context", "1025");
    expect(alert()).toContain("at least 1,026 tokens");
    await view.type("context", "1026");
    await view.type("output", "1");
    expect(alert()).toBeUndefined();
  } finally {
    await view.unmount();
  }
});

it("saves another model's output in the connection's per-model limits, keeping the known context", async () => {
  const view = await render("other");
  try {
    expect(view.input("context")?.readOnly).toBe(true);
    expect(view.input("context")?.value).toBe("131072");
    expect(view.input("output")?.value).toBe("4096");
    await view.type("output", "32768");
    await view.submit();
    expect(view.save).toHaveBeenCalledTimes(1);
    const request = view.save.mock.calls[0]?.[0] as { config: Record<string, unknown> };
    expect(request.config.modelLimits).toEqual([
      { id: "kept", contextWindow: 32768, maxOutputTokens: 2048 },
      { id: "other", contextWindow: 131072, maxOutputTokens: 32768 },
    ]);
    expect(request.config).toMatchObject({ model: "main", maxOutputTokens: 8192 });
    expect(request.config).not.toHaveProperty("configured");
  } finally {
    await view.unmount();
  }
});

it("saves limits of a connection with observed tool support and an unreadable key", async () => {
  const view = await render("main", { ...provider, supportsTools: true, keyUnreadable: true });
  try {
    await view.type("output", "16384");
    await view.submit();
    const request = providerSaveSchema.parse(view.save.mock.calls[0]?.[0]);
    expect(request).toMatchObject({ config: { maxOutputTokens: 16384 } });
    expect(request).not.toHaveProperty("config.supportsTools");
  } finally {
    await view.unmount();
  }
});

it("edits the main model through the connection's own limits and refuses an output that fills the context", async () => {
  const view = await render("main");
  try {
    await view.type("output", "65000");
    expect(view.container.querySelector('[role="alert"]')).not.toBeNull();
    await view.type("output", "16384");
    await view.submit();
    const request = view.save.mock.calls[0]?.[0] as { config: Record<string, unknown> };
    expect(request.config).toMatchObject({ contextWindow: 65536, maxOutputTokens: 16384 });
    expect(request.config.modelLimits).toEqual(provider.modelLimits);
  } finally {
    await view.unmount();
  }
});
