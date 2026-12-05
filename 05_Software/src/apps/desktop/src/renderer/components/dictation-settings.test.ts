// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import type { DictationSnapshot } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { DictationSettings } from "./dictation-settings.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn() } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
it.each(["en", "ro", "de", "fr"])(
  "renders model roles, sizes and distinct states in %s",
  async (language) => {
    await i18n.changeLanguage(language);
    const container = document.createElement("div");
    const root = createRoot(container);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(api.invoke).mockResolvedValue({
      language: "auto",
      selectedModel: "whisper-small",
      models: [
        { id: "whisper-base", bytes: 79677901, status: "missing" },
        { id: "whisper-small", bytes: 251875316, status: "installed" },
      ],
    } as never);
    try {
      await act(async () =>
        root.render(
          createElement(
            QueryClientProvider,
            { client },
            createElement(DictationSettings, { saving: false, update: () => {} }),
          ),
        ),
      );
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      const text = container.textContent;
      for (const key of [
        "settings.dictation",
        "dictation.compact",
        "dictation.recommended",
        "dictation.missing",
        "dictation.inUse",
        "dictation.inUseBadge",
        "dictation.installed",
        "dictation.automatic",
        "dictation.columns.languages",
        "dictation.speeds.fast",
        "dictation.speeds.moderate",
        "dictation.accuracies.basic",
        "dictation.accuracies.good",
      ]) {
        const label = i18n.t(key, { model: i18n.t("dictation.small") });
        expect(label).not.toBe(key);
        expect(text).toContain(label);
      }
      for (const bytes of [79677901, 251875316]) {
        expect(text).toContain(
          new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(bytes / 1e6),
        );
      }
      // The model in use is named prominently and its row is marked.
      expect(container.querySelector("[data-dictation-current] strong")?.textContent).toBe(
        i18n.t("dictation.small"),
      );
      expect(container.querySelector('[aria-current="true"]')?.textContent).toContain(
        i18n.t("dictation.small"),
      );
      const select = container.querySelector<HTMLSelectElement>("#dictation-language");
      expect(select?.value).toBe("auto");
      expect(select?.querySelector('option[value="ro"]')?.textContent).toBe(
        new Intl.DisplayNames(language, { type: "language" }).of("ro"),
      );
    } finally {
      await act(async () => root.unmount());
      client.clear();
    }
  },
);

it("saves dictation preferences together and applies model operations directly", async () => {
  await i18n.changeLanguage("en");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  const base = { id: "whisper-base", bytes: 79_677_901 } as const;
  const small = { id: "whisper-small", bytes: 251_875_316 } as const;
  const missing = { ...base, status: "missing" } as const;
  const installed = { ...small, status: "installed" } as const;
  const noSelection: DictationSnapshot = {
    language: "auto",
    selectedModel: null,
    models: [missing, installed],
  };
  const pending: DictationSnapshot = {
    ...noSelection,
    models: [{ ...base, status: "downloading", receivedBytes: Math.floor(base.bytes / 3) }, installed],
  };
  const french: DictationSnapshot = { ...noSelection, language: "fr" };
  const update = vi.fn();
  const mock = vi.mocked(api.invoke);
  let snapshot: DictationSnapshot = {
    ...noSelection,
    models: [{ ...base, status: "failed", failure: "integrity", canRemove: false }, installed],
  };
  const modelChange = vi.fn<(request: unknown) => DictationSnapshot>();
  mock.mockReset().mockImplementation(async (channel, request) => {
    if (channel === "dictation.change") snapshot = modelChange(request);
    return snapshot as never;
  });
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  const click = async (label: string, selector = ".dictation-model-actions button") => {
    const button = [...container.querySelectorAll(selector)].find((node) => node.textContent === label);
    if (!button) throw new Error(`Missing button ${label}`);
    await act(async () => user.click(button));
    await settle();
  };
  try {
    await act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(DictationSettings, { saving: false, update }),
        ),
      ),
    );
    await settle();
    expect(container.textContent).toContain(i18n.t("dictation.integrity"));
    modelChange.mockReturnValueOnce(pending);
    await click(i18n.t("dictation.retry"));
    expect(modelChange).toHaveBeenLastCalledWith({ action: "download", id: base.id });
    expect(container.querySelector("progress")?.max).toBe(base.bytes);
    modelChange.mockReturnValueOnce(noSelection);
    await click(i18n.t("dictation.cancel"));
    expect(modelChange).toHaveBeenLastCalledWith({ action: "cancel", id: base.id });
    expect(container.querySelector("progress")).toBeNull();
    const select = container.querySelector<HTMLSelectElement>("#dictation-language");
    if (!select) throw new Error("Missing spoken language");
    await act(async () => user.selectOptions(select, "fr"));
    expect(update).not.toHaveBeenCalled();
    await click(i18n.t("workbench.cancel"), "[data-settings-cancel]");
    expect(select.value).toBe("auto");
    const mode = container.querySelector<HTMLSelectElement>("#dictation-recording-mode");
    if (!mode) throw new Error("Missing recording mode");
    await act(async () => {
      await user.selectOptions(select, "fr");
      await user.selectOptions(mode, "toggle");
    });
    await click(i18n.t("workbench.save"), "[data-settings-save]");
    expect(update).toHaveBeenCalledExactlyOnceWith({
      dictation: { language: "fr" },
      dictationRecordingMode: "toggle",
    });
    modelChange.mockReturnValueOnce({ ...french, selectedModel: small.id });
    await click(i18n.t("dictation.select"));
    expect(modelChange).toHaveBeenLastCalledWith({ action: "select", id: small.id });
    modelChange.mockReturnValueOnce({
      ...french,
      models: [missing, { ...small, status: "removal-failed" }],
    });
    await click(i18n.t("dictation.remove"));
    expect(modelChange).toHaveBeenLastCalledWith({ action: "remove", id: small.id });
    expect(container.textContent).toContain(i18n.t("dictation.noSelection"));
    expect(container.textContent).toContain(i18n.t("dictation.removalFailed"));
    modelChange.mockReturnValueOnce({
      ...french,
      models: [missing, { ...small, status: "missing" }],
    });
    await click(i18n.t("dictation.retry"));
    expect(modelChange).toHaveBeenLastCalledWith({ action: "remove", id: small.id });
    expect(container.textContent).not.toContain(i18n.t("dictation.removalFailed"));
  } finally {
    await act(async () => root.unmount());
    client.clear();
    container.remove();
  }
});
