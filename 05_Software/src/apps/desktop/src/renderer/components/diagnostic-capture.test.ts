// @vitest-environment jsdom
// REQ-FUNC-c3ab7fe5 REQ-SEC-e7d03547
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import type { DiagnosticCaptureStatus } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import i18n from "../i18n.js";
import { DiagnosticCapture } from "./diagnostic-capture.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn(), subscribe: vi.fn(() => () => {}) } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const WB = "wb_01JDWB0000000000000000000A";
const RUN = "01JDRVN0000000000000000001";
const SECOND = "01JDRVN0000000000000000002";
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

it.each(["en", "ro", "de", "fr"])(
  "starts, shows, stops and exports a capture with an explicitly previewed excerpt in %s",
  async (language) => {
    await i18n.changeLanguage(language);
    let capture: DiagnosticCaptureStatus | null = null;
    const calls: [string, unknown][] = [];
    vi.mocked(api.invoke).mockImplementation((async (channel: string, request: Record<string, unknown>) => {
      calls.push([channel, request]);
      const base = {
        id: "01JDCAPTRE0000000000000000",
        workbenchId: WB,
        veraVersion: "0.5.0",
        minutes: 15,
        startedAt: "2026-12-03T10:00:00.000Z",
        deadline: "2026-12-03T10:15:00.000Z",
        incomplete: false,
        counts: { events: 3, global: 0, lost: 0, bytes: 300, writeErrors: 0 },
      };
      switch (channel) {
        case "diagnostics.capture.active":
          return { captures: capture?.active ? [{ workbenchId: WB, deadline: base.deadline }] : [] };
        case "diagnostics.capture.status":
          return { capture };
        case "diagnostics.capture.start":
          capture = { ...base, minutes: request.minutes as 15, active: true };
          return { capture };
        case "diagnostics.capture.stop":
          capture = { ...base, active: false, stoppedAt: "2026-12-03T10:05:00.000Z", stopReason: "user" };
          return { capture };
        case "diagnostics.capture.runs":
          return {
            runs: [
              { id: RUN, label: "vera/shell", startedAt: base.startedAt, end: "exited", exitCode: 3 },
              { id: SECOND, label: "echo-tools/echo", startedAt: base.startedAt, end: "exited", exitCode: 0 },
              {
                id: "01JDRVN0000000000000000003",
                label: "running",
                startedAt: base.startedAt,
                end: "running",
                exitCode: null,
              },
            ],
          };
        case "diagnostics.capture.preview":
          // The first run's preview answers after the second one.
          await new Promise((resolve) => setTimeout(resolve, request.runId === RUN ? 15 : 0));
          return {
            text: request.runId === RUN ? "error: exit 3 [REDACTED]" : "echo done",
            truncated: false,
            masked: request.runId === RUN,
          };
        case "diagnostics.capture.export":
          return { exported: true };
      }
      throw Error(`unexpected ${channel}`);
    }) as never);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();
    try {
      await act(async () =>
        root.render(
          createElement(
            QueryClientProvider,
            { client },
            createElement(DiagnosticCapture, { workbenchId: WB, readOnly: false }),
          ),
        ),
      );
      await settle();
      const select = container.querySelector<HTMLSelectElement>("[data-capture-minutes]");
      expect([...(select?.options ?? [])].map((option) => option.value)).toEqual([
        "15",
        "30",
        "60",
        "120",
        "240",
      ]);
      await user.selectOptions(select as HTMLSelectElement, "15");
      await user.click(container.querySelector('[data-action="capture-start"]') as HTMLElement);
      await settle();
      expect(calls).toContainEqual(["diagnostics.capture.start", { workbenchId: WB, minutes: 15 }]);
      expect(container.querySelector('[data-capture-state="active"]')?.textContent).toBeTruthy();
      await user.click(container.querySelector('[data-action="capture-stop"]') as HTMLElement);
      await settle();
      expect(
        container.querySelector('[data-capture-state="stopped"]')?.getAttribute("data-capture-reason"),
      ).toBe("user");
      await user.click(container.querySelector('[data-action="capture-export-choose"]') as HTMLElement);
      await settle();
      // Nothing is selected until the user checks a run; checking it shows the masked preview first.
      expect(container.querySelector("[data-capture-preview]")).toBeNull();
      const boxes = container.querySelectorAll<HTMLInputElement>('[data-action="capture-excerpt"]');
      const button = (action: string) =>
        container.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;
      expect(button("capture-deselect-all").disabled).toBe(true);
      expect(boxes[2]?.disabled).toBe(true);
      await user.click(boxes[0] as HTMLElement);
      await user.click(button("capture-select-all"));
      expect([...boxes].map((box) => box.checked)).toEqual([true, true, false]);
      await user.click(button("capture-deselect-all"));
      await settle();
      expect([...boxes].every((box) => !box.checked)).toBe(true);
      expect(container.querySelector("[data-capture-preview]")).toBeNull();
      await user.click(button("capture-select-all"));
      await settle();
      expect([...container.querySelectorAll("[data-capture-preview]")].map((pre) => pre.textContent)).toEqual(
        ["error: exit 3 [REDACTED]", "echo done"],
      );
      expect(container.querySelector<HTMLButtonElement>('[data-action="capture-export"]')?.disabled).toBe(
        false,
      );
      await user.click(container.querySelector('[data-action="capture-export"]') as HTMLElement);
      await settle();
      expect(calls).toContainEqual([
        "diagnostics.capture.export",
        { workbenchId: WB, captureId: "01JDCAPTRE0000000000000000", excerpts: [RUN, SECOND] },
      ]);
      expect(container.querySelector("[data-capture-exported]")).not.toBeNull();
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  },
);

it("offers no start for a read-only workbench", async () => {
  vi.mocked(api.invoke).mockImplementation((async () => ({ capture: null })) as never);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    await act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(DiagnosticCapture, { workbenchId: WB, readOnly: true }),
        ),
      ),
    );
    await settle();
    expect(container.querySelector<HTMLButtonElement>('[data-action="capture-start"]')?.disabled).toBe(true);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
