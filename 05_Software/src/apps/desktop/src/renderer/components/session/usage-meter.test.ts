// @vitest-environment jsdom
// REQ-UX-d1b480e0. Execution deferred by direct user instruction.
import { emptySessionState } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import i18n from "../../i18n.js";
import { ContextIndicator, UsageMeter } from "./usage-meter.js";

it.each(["en", "ro", "de", "fr"])(
  "presents translated status and request view tokens in %s",
  async (language) => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const element = document.createElement("div");
    const root = createRoot(element);
    const state = emptySessionState();
    state.usage = {
      inputTokens: 17,
      outputTokens: 3,
      contextTokens: 1200,
      requestViewTokens: 1200,
      contextWindow: 16384,
      inputBudgetTokens: 14000,
      compactionStatus: "completed",
      estimated: true,
    };
    try {
      await i18n.changeLanguage(language);
      await act(async () => root.render(createElement(UsageMeter, { state })));
      expect(element.querySelector(".usage-meter")?.firstElementChild?.className).toBe("usage-summary");
      const status = element.querySelector('[role="status"]');
      expect(status?.textContent).toBe(i18n.t("chat.compaction.completed"));
      expect(status?.parentElement?.firstElementChild?.textContent).toBe(
        i18n.t("chat.contextPercent", { percent: 7 }),
      );
      expect(element.querySelector(".usage-bar")?.textContent).toContain(`(${i18n.t("chat.estimated")})`);
      // Each figure is a label/value row, with the number formatted for the language.
      const rows = new Map(
        [...element.querySelectorAll(".usage-row")].map((row) => [
          row.querySelector("dt")?.textContent,
          row.querySelector("dd")?.textContent,
        ]),
      );
      const n = (value: number) => new Intl.NumberFormat(language).format(value);
      expect(rows.get(i18n.t("chat.requestView"))).toBe(n(1200));
      expect(rows.get(i18n.t("chat.estimated"))).toBe(n(1200));
      expect(rows.get(i18n.t("chat.window"))).toBe(n(16384));
      expect(rows.get(i18n.t("chat.inputBudget"))).toBe(n(14000));
    } finally {
      await act(async () => root.unmount());
      await i18n.changeLanguage("en");
    }
  },
);

it("shows the input budget in the composer and both denominators in details", async () => {
  const state = emptySessionState();
  state.usage = {
    inputTokens: 0,
    outputTokens: 0,
    contextTokens: 20_000,
    requestViewTokens: 23_125,
    contextWindow: 32_768,
    estimated: true,
  };
  const element = document.createElement("div");
  const root = createRoot(element);
  const renderIndicator = () =>
    act(async () => root.render(createElement(ContextIndicator, { state, open: () => {} })));
  try {
    for (const budget of [undefined, 0]) {
      state.usage.inputBudgetTokens = budget;
      await renderIndicator();
      expect(element.textContent).toBe("—");
      expect(element.querySelector("button")?.title).toContain(i18n.t("chat.contextUnknown"));
    }
    state.usage.inputBudgetTokens = 22_937;
    await renderIndicator();
    expect(element.textContent).toBe("101%");
    expect(element.querySelector("button")?.title).toContain("Input budget used: 101%");
    expect(element.querySelector("button")?.title).toContain(i18n.t("chat.estimated"));
    await act(async () => root.render(createElement(UsageMeter, { state })));
    expect(element.textContent).toContain("Input budget used: 101%");
    expect(element.textContent).toContain("Context window used: 71%");
    expect(element.querySelector("meter")?.value).toBe(100);
    state.usage.requestViewTokens = 22_938;
    await renderIndicator();
    expect(element.textContent).toBe("101%");
  } finally {
    await act(async () => root.unmount());
  }
});

it("marks the indicator while the history summary runs and keeps the percentage", async () => {
  const state = emptySessionState();
  state.usage = {
    inputTokens: 0,
    outputTokens: 0,
    contextTokens: 455,
    contextWindow: 1000,
    inputBudgetTokens: 500,
  };
  const element = document.createElement("div");
  const root = createRoot(element);
  const button = () => element.querySelector("button");
  try {
    await act(async () => root.render(createElement(ContextIndicator, { state, open: () => {} })));
    expect(button()?.hasAttribute("data-compacting")).toBe(false);
    expect(button()?.title).not.toContain(i18n.t("chat.compaction.running"));
    state.usage = { ...state.usage, compactionStatus: "running" };
    await act(async () => root.render(createElement(ContextIndicator, { state, open: () => {} })));
    expect(button()?.hasAttribute("data-compacting")).toBe(true);
    expect(button()?.title).toContain(i18n.t("chat.compaction.running"));
    expect(element.textContent).toBe("91%");
  } finally {
    await act(async () => root.unmount());
  }
});
