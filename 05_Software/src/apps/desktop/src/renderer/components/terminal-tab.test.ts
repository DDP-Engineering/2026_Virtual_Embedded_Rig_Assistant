// @vitest-environment jsdom
import { type TerminalSummary, terminalInputLimit, veraError, type WorkbenchEvent } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import { setAppAdvanced } from "../hooks/app-advanced.js";
import i18n from "../i18n.js";
import { TerminalNavigation } from "./terminal-navigation.js";
import { TerminalTab } from "./terminal-tab.js";

const native = vi.hoisted(() => ({
  input: (_data: string) => {},
  resize: (_size: { cols: number; rows: number }) => {},
  write: vi.fn(),
  reset: vi.fn(),
  dispose: vi.fn(),
  created: vi.fn(),
  fit: vi.fn(),
  focus: vi.fn(),
  workbenchEvent: (_event: WorkbenchEvent) => {},
}));
vi.mock("../api/index.js", () => ({
  api: {
    invoke: vi.fn(),
    subscribe: (_topic: string, _owner: string, onEvent: typeof native.workbenchEvent) => {
      native.workbenchEvent = onEvent;
      return () => {
        native.workbenchEvent = () => {};
      };
    },
  },
}));
vi.mock("../lib/terminal-document.js", () => ({
  terminalDocument: (document: Document) => ({ document, open: (fn: () => void) => fn(), dispose: () => {} }),
}));
vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    options: { disableStdin: boolean; fontSize: number };
    constructor(options: { disableStdin: boolean; fontSize: number }) {
      this.options = { ...options };
      native.created(this);
    }
    loadAddon() {}
    open() {}
    focus = native.focus;
    reset = native.reset;
    write(data: string, parsed?: () => void) {
      native.write(data);
      queueMicrotask(() => {
        if (data.includes("\x1b[c") && !this.options.disableStdin) native.input("\x1b[?1;2c");
        parsed?.();
      });
    }
    dispose = native.dispose;
    onData(listener: typeof native.input) {
      native.input = listener;
      return { dispose() {} };
    }
    onResize(listener: typeof native.resize) {
      native.resize = listener;
      return { dispose() {} };
    }
  },
}));
vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    fit = native.fit;
  },
}));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const initialRevision = { output: 1 };
afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

it("forwards a paste intact at the text limit and explains a rejected paste", async () => {
  const owner = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const row: TerminalSummary = {
    id: "00000000-0000-4000-8000-000000000001",
    number: 1,
    shared: false,
    shell: "bash",
    dispatchEligible: false,
    running: true,
  };
  vi.mocked(api.invoke).mockImplementation(async (channel) => {
    if (channel === "terminal.list") return [row] as never;
    if (channel === "terminal.output")
      return { ...row, output: "$ ", start: 0, revision: initialRevision } as never;
    return {} as never;
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const wrap = (text: string) => `\x1b[200~${text}\x1b[201~`;
  try {
    await act(async () => root.render(createElement(TerminalTab, { workbenchId: owner })));
    const paste = wrap("x".repeat(terminalInputLimit));
    await act(async () => native.input(paste));
    expect(api.invoke).toHaveBeenCalledWith("terminal.input", {
      workbenchId: owner,
      id: row.id,
      data: paste,
    });

    for (const data of ["x".repeat(terminalInputLimit + 1), wrap("x".repeat(terminalInputLimit + 1))]) {
      await act(async () => native.input(data));
      expect(api.invoke).not.toHaveBeenCalledWith("terminal.input", expect.objectContaining({ data }));
      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        i18n.t("terminal.inputTooLong", { limit: terminalInputLimit }),
      );
    }
    await act(async () => native.input("short text"));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("takes keyboard focus only for a terminal the user creates or selects, not on every mount", async () => {
  const owner = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const first: TerminalSummary = {
    id: "00000000-0000-4000-8000-000000000001",
    number: 1,
    shared: false,
    shell: "bash",
    dispatchEligible: false,
    running: true,
  };
  const second = { ...first, id: "00000000-0000-4000-8000-000000000002", number: 2 };
  let rows = [first];
  vi.mocked(api.invoke).mockImplementation(async (channel) => {
    if (channel === "terminal.list") return rows as never;
    if (channel === "terminal.create") {
      rows = [first, second];
      return second as never;
    }
    if (channel === "terminal.output")
      return { ...first, output: "$ ", start: 0, revision: initialRevision } as never;
    return {} as never;
  });
  const container = document.createElement("div");
  document.body.append(container);
  let root = createRoot(container);
  const tab = (number: number) =>
    [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((button) =>
      button.textContent?.startsWith(i18n.t("terminal.name", { number })),
    );
  try {
    await act(async () => root.render(createElement(TerminalTab, { workbenchId: owner })));
    expect(container.querySelector("[data-terminal-id]")).not.toBeNull();
    expect(native.focus).not.toHaveBeenCalled();
    await act(async () =>
      [...container.querySelectorAll("button")]
        .find((button) => button.getAttribute("aria-label") === i18n.t("terminal.new"))
        ?.click(),
    );
    expect(container.querySelector("[data-terminal-id]")?.getAttribute("data-terminal-id")).toBe(second.id);
    expect(native.focus).toHaveBeenCalledTimes(1);
    await act(async () => tab(1)?.click());
    expect(container.querySelector("[data-terminal-id]")?.getAttribute("data-terminal-id")).toBe(first.id);
    expect(native.focus).toHaveBeenCalledTimes(2);
    await act(async () => tab(1)?.click());
    expect(native.focus).toHaveBeenCalledTimes(2);
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(createElement(TerminalTab, { workbenchId: owner })));
    expect(container.querySelector("[data-terminal-id]")).not.toBeNull();
    expect(native.focus).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("clears a polling failure once the terminal answers again, but keeps a failed action's error", async () => {
  vi.useFakeTimers();
  const owner = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const row: TerminalSummary = {
    id: "00000000-0000-4000-8000-000000000001",
    number: 1,
    shared: false,
    shell: "bash",
    dispatchEligible: false,
    running: true,
  };
  let outputFails = true;
  vi.mocked(api.invoke).mockImplementation(async (channel) => {
    if (channel === "terminal.list") return [row] as never;
    if (channel === "terminal.output") {
      if (outputFails) throw veraError("OFFLINE");
      return { ...row, output: "$ ", start: 0, revision: initialRevision } as never;
    }
    if (channel === "terminal.consent") throw veraError("DENIED");
    return {} as never;
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const alert = () => container.querySelector('[role="alert"]')?.getAttribute("data-i18n");
  try {
    await act(async () => root.render(createElement(TerminalTab, { workbenchId: owner })));
    expect(alert()).toBe("errors.OFFLINE");
    outputFails = false;
    await act(async () => vi.advanceTimersByTimeAsync(300));
    expect(alert()).toBeUndefined();
    await act(async () => container.querySelector<HTMLInputElement>(".terminal-consent input")?.click());
    expect(alert()).toBe("errors.DENIED");
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(alert()).toBe("errors.DENIED");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("switches both Silverline palettes on the mounted terminal without losing history", async () => {
  const row: TerminalSummary = {
    id: "00000000-0000-4000-8000-000000000001",
    number: 1,
    shared: false,
    shell: "bash",
    dispatchEligible: false,
    running: true,
  };
  vi.mocked(api.invoke).mockImplementation(async (channel) => {
    if (channel === "terminal.list") return [row] as never;
    if (channel === "terminal.output")
      return { ...row, output: "history", start: 0, revision: initialRevision } as never;
    return {} as never;
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(createElement(TerminalTab, { workbenchId: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C" })),
    );
    const term = native.created.mock.calls[0]?.[0] as {
      options: { theme?: Record<string, string | string[]> };
    };
    for (const [theme, background, foreground] of [
      ["silverline-light", "#dcdcdc", "#171717"],
      ["silverline-dark", "#111111", "#f1f1f1"],
    ] as const) {
      await act(async () => {
        document.documentElement.dataset.theme = theme;
      });
      expect(term.options.theme).toMatchObject({ background, foreground });
      const extended = term.options.theme?.extendedAnsi;
      expect(extended).toHaveLength(240);
      expect(extended?.[196 - 16]).toBe("#363636");
      for (const color of Object.values(term.options.theme ?? {}).flat()) {
        expect(color).toMatch(/^#([0-9a-f]{2})\1\1$/);
      }
    }
    expect(native.created).toHaveBeenCalledTimes(1);
    expect(native.dispose).not.toHaveBeenCalled();
    expect(native.write).toHaveBeenCalledExactlyOnceWith("history");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    delete document.documentElement.dataset.theme;
  }
});

it("updates the mounted terminal font and refits immediately when code text size changes", async () => {
  const owner = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const row: TerminalSummary = {
    id: "00000000-0000-4000-8000-000000000001",
    number: 1,
    shared: false,
    shell: "bash",
    dispatchEligible: false,
    running: true,
  };
  vi.mocked(api.invoke).mockImplementation(async (channel) => {
    if (channel === "terminal.list") return [row] as never;
    if (channel === "terminal.output")
      return { ...row, output: "retained shell history", start: 0, revision: initialRevision } as never;
    return {} as never;
  });
  const documentRoot = document.documentElement;
  const previous = documentRoot.style.getPropertyValue("--code-font-size");
  documentRoot.style.setProperty("--code-font-size", "20px");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(createElement(TerminalTab, { workbenchId: owner })));
    const term = native.created.mock.calls[0]?.[0] as {
      options: { fontSize: number; theme?: { background: string; black?: string; brightBlack?: string } };
    };
    expect(term.options.fontSize).toBe(20);
    await act(async () => {
      documentRoot.dataset.theme = "soft-crt";
    });
    expect(term.options.theme?.background).toBe("#09100c");
    for (const [theme, background] of [
      ["ivory-terminal", "#fcf8ed"],
      ["sage-terminal", "#f6faf4"],
      ["dos-classic", "#0b137c"],
      ["cobalt-89", "#0d1e56"],
      ["program-desk-92", "#161616"],
      ["field-console", "#0a140c"],
      ["glacier", "#e6f1ef"],
      ["night-orbit", "#0c101c"],
    ] as const) {
      await act(async () => {
        documentRoot.dataset.theme = theme;
      });
      expect(term.options.theme?.background).toBe(background);
      if (theme === "night-orbit") {
        const luminance = (hex: string) => {
          const linear = (offset: number) => {
            const srgb = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
            return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
        };
        for (const foreground of [term.options.theme?.black, term.options.theme?.brightBlack]) {
          expect(foreground).toMatch(/^#[0-9a-f]{6}$/);
          expect(
            (luminance(foreground ?? "") + 0.05) / (luminance(background) + 0.05),
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    await act(async () => {
      delete documentRoot.dataset.theme;
    });
    expect(term.options.theme).toEqual({});
    const restored = term.options.theme;
    await act(async () => {
      documentRoot.dataset.theme = "dark";
    });
    expect(term.options.theme).toBe(restored);
    const surface = container.querySelector(".terminal-surface");
    Object.defineProperties(surface, { clientWidth: { value: 600 }, clientHeight: { value: 300 } });
    for (const size of [10, 12, 14, 16, 20, 24]) {
      const fits = native.fit.mock.calls.length;
      await act(async () => documentRoot.style.setProperty("--code-font-size", `${size}px`));
      expect(term.options.fontSize).toBe(size);
      expect(native.fit).toHaveBeenCalledTimes(fits + 1);
    }
    await act(async () => documentRoot.style.removeProperty("--code-font-size"));
    expect(term.options.fontSize).toBe(14);
    expect(native.created).toHaveBeenCalledTimes(1);
    expect(native.dispose).not.toHaveBeenCalled();
    expect(native.write).toHaveBeenCalledExactlyOnceWith("retained shell history");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    delete documentRoot.dataset.theme;
    if (previous) documentRoot.style.setProperty("--code-font-size", previous);
    else documentRoot.style.removeProperty("--code-font-size");
  }
});

it.each(["en", "ro", "de", "fr"])(
  "keeps %s consent and input isolated between user terminal tabs",
  async (language) => {
    await i18n.changeLanguage(language);
    vi.useFakeTimers();
    const owner = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
    let rows: TerminalSummary[] = [];
    let delayList = false;
    let releaseList: (() => void) | undefined;
    vi.mocked(api.invoke).mockImplementation(async (channel, request) => {
      const args = request as { id?: string; shared?: boolean };
      if (channel === "terminal.list") {
        const snapshot = structuredClone(rows);
        if (delayList) {
          delayList = false;
          return await new Promise((resolve) => {
            releaseList = () => resolve(snapshot as never);
          });
        }
        return snapshot as never;
      }
      if (channel === "terminal.create") {
        const row = {
          id: `00000000-0000-4000-8000-00000000000${rows.length + 1}`,
          number: rows.length + 1,
          shared: false,
          shell: "bash" as const,
          dispatchEligible: false,
          running: true,
        };
        rows.push(row);
        return { ...row } as never;
      }
      if (channel === "terminal.output")
        return {
          ...rows.find((row) => row.id === args.id),
          output: "shell output",
          start: 0,
          revision: initialRevision,
        } as never;
      if (channel === "terminal.consent") {
        rows = rows.map((row) => (row.id === args.id ? { ...row, shared: args.shared === true } : row));
        return { ...rows.find((row) => row.id === args.id) } as never;
      }
      if (channel === "terminal.close") rows = rows.filter((row) => row.id !== args.id);
      return {} as never;
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(createElement(TerminalTab, { workbenchId: owner })));
      expect(container.querySelectorAll('[role="tab"]')).toHaveLength(1);
      expect(container.querySelector("label")?.textContent).toBe(i18n.t("terminal.consent"));
      const checkbox = () => container.querySelector<HTMLInputElement>('input[type="checkbox"]');
      expect(checkbox()?.checked).toBe(false);
      delayList = true;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      await act(async () => checkbox()?.click());
      expect(checkbox()?.checked).toBe(true);
      await act(async () => releaseList?.());
      expect(checkbox()?.checked).toBe(true);
      const buttons = () => [...container.querySelectorAll<HTMLButtonElement>("button")];
      await act(async () =>
        buttons()
          .find((button) => button.getAttribute("aria-label") === i18n.t("terminal.new"))
          ?.click(),
      );
      expect(checkbox()?.checked).toBe(false);
      expect(container.querySelectorAll('[role="tab"]')).toHaveLength(2);
      await act(async () => container.querySelector<HTMLButtonElement>('[role="tab"]')?.click());
      expect(checkbox()?.checked).toBe(true);
      await act(async () => {
        native.input("pwd\r");
        native.resize({ cols: 60, rows: 20 });
      });
      expect(api.invoke).toHaveBeenCalledWith("terminal.input", {
        workbenchId: owner,
        id: rows[0]?.id,
        data: "pwd\r",
      });
      expect(api.invoke).toHaveBeenCalledWith("terminal.resize", {
        workbenchId: owner,
        id: rows[0]?.id,
        cols: 60,
        rows: 20,
      });
      await act(async () =>
        buttons()
          .find((button) => button.getAttribute("aria-label") === i18n.t("terminal.close"))
          ?.click(),
      );
      expect(rows).toHaveLength(1);
      expect(checkbox()?.checked).toBe(false);
      expect(native.write).toHaveBeenCalledWith("shell output");
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
    expect(native.dispose).toHaveBeenCalled();
  },
);

it("renders restored and replaced history without resending terminal replies, while live queries and typing still work", async () => {
  vi.useFakeTimers();
  const owner = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const row: TerminalSummary = {
    id: "00000000-0000-4000-8000-000000000001",
    number: 1,
    shared: false,
    shell: "bash",
    dispatchEligible: false,
    running: true,
  };
  let output = "history\x1b[c";
  vi.mocked(api.invoke).mockImplementation(async (channel) => {
    if (channel === "terminal.list") return [row] as never;
    if (channel === "terminal.output")
      return { ...row, output, start: 0, revision: initialRevision } as never;
    return {} as never;
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const inputs = () => vi.mocked(api.invoke).mock.calls.filter(([channel]) => channel === "terminal.input");
  try {
    await act(async () => root.render(createElement(TerminalTab, { workbenchId: owner })));
    expect(native.write).toHaveBeenCalledWith(output);
    expect(inputs()).toHaveLength(0);
    output += "live\x1b[c";
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(inputs()).toHaveLength(1);
    expect(inputs()[0]?.[1]).toMatchObject({ data: "\x1b[?1;2c" });
    output = "replaced history\x1b[c";
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(inputs()).toHaveLength(1);
    await act(async () => native.input("ordinary user input"));
    expect(inputs()).toHaveLength(2);
    expect(inputs()[1]?.[1]).toMatchObject({ data: "ordinary user input" });
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it("appends only the new tail when the host trims the head of a full buffer", async () => {
  vi.useFakeTimers();
  const owner = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const row: TerminalSummary = {
    id: "00000000-0000-4000-8000-000000000001",
    number: 1,
    shared: false,
    shell: "bash",
    dispatchEligible: false,
    running: true,
  };
  let snapshot: {
    output: string;
    start: number;
    revision: typeof initialRevision;
    unchanged?: true;
    append?: true;
    running?: boolean;
  } = { output: "line 1\nline 2\n", start: 0, revision: initialRevision };
  vi.mocked(api.invoke).mockImplementation(async (channel) => {
    if (channel === "terminal.list") return [row] as never;
    if (channel === "terminal.output") return { ...row, ...snapshot } as never;
    return {} as never;
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const next = async (value: typeof snapshot) => {
    snapshot = value;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
  };
  try {
    await act(async () => root.render(createElement(TerminalTab, { workbenchId: owner })));
    expect(native.write).toHaveBeenLastCalledWith("line 1\nline 2\n");
    await next({ output: "", start: 0, revision: initialRevision, unchanged: true });
    expect(api.invoke).toHaveBeenLastCalledWith("terminal.output", {
      workbenchId: owner,
      id: row.id,
      append: true,
      revision: initialRevision,
    });
    expect(native.write).toHaveBeenCalledTimes(1);
    expect(native.reset).not.toHaveBeenCalled();
    snapshot = { append: true, output: "line 3\n", start: 7, revision: { output: 2 } };
    await act(async () => {
      native.workbenchEvent({ type: "terminal.output.changed", id: row.id });
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(native.write).toHaveBeenLastCalledWith("line 3\n");
    const latest = { output: 3 };
    await next({ output: "line 9\n", start: 60, revision: latest });
    expect(native.write).toHaveBeenLastCalledWith("line 9\n");
    expect(native.reset).not.toHaveBeenCalled();
    await next({ output: "", start: 60, revision: latest, unchanged: true, running: false });
    expect(native.write).toHaveBeenCalledTimes(3);
    expect(native.created.mock.calls[0]?.[0]).toMatchObject({ options: { disableStdin: true } });
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it.each(["panel", "chat"])(
  "answers %s startup queries once and does not answer them again after remount",
  async (source) => {
    vi.useFakeTimers();
    const owner = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
    const row: TerminalSummary = {
      id: "00000000-0000-4000-8000-000000000002",
      number: 2,
      shared: false,
      shell: "bash",
      dispatchEligible: false,
      running: true,
    };
    let created = source === "chat";
    const terminalView = createElement(TerminalTab, { workbenchId: owner });
    const view =
      source === "chat"
        ? createElement(
            TerminalNavigation.Provider,
            {
              value: {
                workbenchId: owner,
                available: true,
                target: { id: row.id, fresh: true },
                reveal() {},
              },
            },
            terminalView,
          )
        : terminalView;
    vi.mocked(api.invoke).mockImplementation(async (channel) => {
      if (channel === "terminal.list") return (created ? [row] : []) as never;
      if (channel === "terminal.create") {
        created = true;
        return row as never;
      }
      if (channel === "terminal.output")
        return { ...row, output: "startup\x1b[c", start: 0, revision: initialRevision } as never;
      return {} as never;
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const inputs = () => vi.mocked(api.invoke).mock.calls.filter(([channel]) => channel === "terminal.input");
    try {
      await act(async () => root.render(view));
      expect(inputs()).toHaveLength(1);
      expect(inputs()[0]?.[1]).toMatchObject({ data: "\x1b[?1;2c" });
      await act(async () => root.render(null));
      await act(async () => root.render(view));
      expect(inputs()).toHaveLength(1);
      expect(
        vi.mocked(api.invoke).mock.calls.filter(([channel]) => channel === "terminal.create"),
      ).toHaveLength(source === "chat" ? 0 : 1);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  },
);

it.each([true, false])(
  "suspends terminal I/O during close and recovers correctly (success: %s)",
  async (success) => {
    vi.useFakeTimers();
    const owner = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
    const row: TerminalSummary = {
      id: "00000000-0000-4000-8000-000000000001",
      number: 1,
      shared: false,
      shell: "bash",
      dispatchEligible: false,
      running: true,
    };
    let rows = [row],
      finished = false;
    let finishClose: (() => void) | undefined;
    const failures: ((error: unknown) => void)[] = [];
    vi.mocked(api.invoke).mockImplementation(async (channel) => {
      if (channel === "terminal.list") return rows as never;
      if (channel === "terminal.create") {
        rows = [{ ...row, id: "00000000-0000-4000-8000-000000000002", number: 2 }];
        return rows[0] as never;
      }
      if (channel === "terminal.close")
        return await new Promise<never>((resolve, reject) => {
          finishClose = () => {
            finished = true;
            if (success) {
              rows = [];
              resolve({} as never);
            } else reject(veraError("DENIED"));
          };
        });
      if (["terminal.output", "terminal.input", "terminal.resize"].includes(channel)) {
        if (!finished) return await new Promise<never>((_resolve, reject) => failures.push(reject));
        return { ...rows[0], output: "ready", start: 0, revision: initialRevision } as never;
      }
      return {} as never;
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const ioCalls = () =>
      vi
        .mocked(api.invoke)
        .mock.calls.filter(([channel]) =>
          ["terminal.output", "terminal.input", "terminal.resize"].includes(channel),
        );
    try {
      await act(async () => root.render(createElement(TerminalTab, { workbenchId: owner })));
      await act(async () => {
        native.input("pwd\r");
        native.resize({ cols: 60, rows: 20 });
      });
      expect(failures).toHaveLength(3);
      await act(async () =>
        container.querySelector<HTMLButtonElement>(".terminal-actions button:last-child")?.click(),
      );
      await act(async () => {
        for (const reject of failures) reject(veraError("NOT_FOUND"));
      });
      expect(container.querySelector('[role="alert"]')).toBeNull();
      const calls = ioCalls().length;
      await act(async () => {
        native.input("ignored while closing");
        native.resize({ cols: 80, rows: 24 });
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(ioCalls()).toHaveLength(calls);
      await act(async () => finishClose?.());
      if (success) {
        expect(container.querySelectorAll('[role="tab"]')).toHaveLength(0);
        expect(container.querySelector('[role="alert"]')).toBeNull();
        await act(async () =>
          container.querySelector<HTMLButtonElement>(".terminal-actions button")?.click(),
        );
        expect(container.querySelector("[data-terminal-id]")?.getAttribute("data-terminal-id")).toBe(
          rows[0]?.id,
        );
      } else {
        expect(container.querySelectorAll('[role="tab"]')).toHaveLength(1);
        expect(container.querySelector('[role="alert"]')?.getAttribute("data-i18n")).toBe("errors.DENIED");
        await act(async () => vi.advanceTimersByTimeAsync(250));
        expect(ioCalls().length).toBeGreaterThan(calls);
      }
      expect(native.write).toHaveBeenCalledWith("ready");
    } finally {
      if (!finished) await act(async () => finishClose?.());
      await act(async () => root.unmount());
      container.remove();
    }
  },
);
it("opens a view with the resolved scrollback and disables New at the resolved count", async () => {
  const owner = "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C";
  const row: TerminalSummary = {
    id: "00000000-0000-4000-8000-000000000001",
    number: 1,
    shared: false,
    shell: "bash",
    dispatchEligible: false,
    running: true,
  };
  vi.mocked(api.invoke).mockImplementation(async (channel) => {
    if (channel === "terminal.list") return [row] as never;
    if (channel === "terminal.output")
      return { ...row, output: "", start: 0, revision: initialRevision } as never;
    return {} as never;
  });
  const newButton = (container: HTMLElement) =>
    [...container.querySelectorAll("button")].find(
      (button) => button.getAttribute("aria-label") === i18n.t("terminal.new"),
    ) as HTMLButtonElement;
  const open = async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(createElement(TerminalTab, { workbenchId: owner })));
    return { container, root };
  };
  try {
    let view = await open();
    expect(native.created.mock.calls[0]?.[0]).toMatchObject({ options: { scrollback: 3000 } });
    expect(newButton(view.container).disabled).toBe(false);
    await act(async () => view.root.unmount());
    view.container.remove();
    setAppAdvanced({ terminalScrollback: 10000, terminals: 1 });
    view = await open();
    expect(native.created.mock.calls[1]?.[0]).toMatchObject({ options: { scrollback: 10000 } });
    expect(newButton(view.container).disabled).toBe(true);
    await act(async () => view.root.unmount());
    view.container.remove();
  } finally {
    setAppAdvanced(undefined);
  }
});

it("asks in VERA before a link of the terminal opens in the browser", async () => {
  await i18n.changeLanguage("en");
  const row: TerminalSummary = {
    id: "00000000-0000-4000-8000-000000000001",
    number: 1,
    shared: false,
    shell: "bash",
    dispatchEligible: false,
    running: true,
  };
  vi.mocked(api.invoke).mockImplementation(async (channel) => {
    if (channel === "terminal.list") return [row] as never;
    if (channel === "terminal.output")
      return { ...row, output: "$ ", start: 0, revision: initialRevision } as never;
    return {} as never;
  });
  HTMLDialogElement.prototype.showModal ??= () => {};
  HTMLDialogElement.prototype.close ??= () => {};
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(createElement(TerminalTab, { workbenchId: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C" })),
    );
    const linkHandler = native.created.mock.lastCall?.[0].options.linkHandler;
    await act(async () => linkHandler.activate(new MouseEvent("click"), "file:///etc/passwd"));
    expect(document.querySelector("[data-web-open]")).toBeNull();
    await act(async () => linkHandler.activate(new MouseEvent("click"), "https://example.com/docs"));
    const open = document.querySelector<HTMLButtonElement>("[data-web-open]");
    expect(open?.closest("dialog")?.textContent).toContain("https://example.com/docs");
    expect(api.invoke).not.toHaveBeenCalledWith("app.openExternal", expect.anything());
    await act(async () => open?.click());
    expect(api.invoke).toHaveBeenCalledWith("app.openExternal", {
      url: "https://example.com/docs",
      confirmed: true,
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
