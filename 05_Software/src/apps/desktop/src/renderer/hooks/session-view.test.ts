// @vitest-environment jsdom
// REQ-REL-4bea0006
import { emptySessionState, type SessionEvent, type SessionState } from "@vera/shared";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../api/index.js";
import { SessionViewProvider, useSessionView } from "./session-view.js";

vi.mock("../api/index.js", () => ({ api: { invoke: vi.fn(), subscribe: vi.fn() } }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const id = "ses_00000000000000000000000001",
  wb = "wb_00000000000000000000000001";
const changed = vi.fn();
let root: Root, container: HTMLDivElement, latest: ReturnType<typeof useSessionView>;
let onSession: (event: SessionEvent) => void;
let active: number, peak: number, state: SessionState, seq: number;
type Snapshot = { snapshot: SessionState; seq: number };
let load: () => Promise<Snapshot>;
function snapshot(text = "first"): SessionState {
  return { ...emptySessionState(), todos: [{ text, status: "pending" }] };
}
function Probe() {
  latest = useSessionView(id, changed);
  return createElement("output", null, latest.view ? JSON.stringify(latest.view.state) : "Loading");
}
async function mount(workbenchId = wb) {
  await act(async () =>
    root.render(
      createElement(
        SessionViewProvider,
        { key: workbenchId, id, workbenchId, changed },
        createElement(Probe, { key: "chat" }),
        createElement(Probe, { key: "plan" }),
      ),
    ),
  );
}
const gets = () => vi.mocked(api.invoke).mock.calls.filter(([channel]) => channel === "session.get").length;
beforeEach(() => {
  vi.useFakeTimers();
  active = 0;
  peak = 0;
  seq = 7;
  state = snapshot();
  load = async () => ({ snapshot: state, seq });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(api.invoke).mockImplementation(async (channel) =>
    channel === "session.revision" ? ({ seq } as never) : ((await load()) as never),
  );
  vi.mocked(api.subscribe).mockImplementation((...args: unknown[]) => {
    onSession = args[3] as typeof onSession;
    active++;
    peak = Math.max(peak, active);
    return () => {
      active--;
    };
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  expect(active).toBe(0);
  container.remove();
  vi.useRealTimers();
  vi.resetAllMocks();
});

it("forces one fresh shared projection when the effective session model changes", async () => {
  await mount();
  expect(gets()).toBe(1);
  state = { ...state, modelRef: "replay/new" };
  seq++;
  await act(async () => onSession({ type: "session.updated", modelRef: "replay/new" }));
  expect(gets()).toBe(2);
  expect(latest.projection).toBe(1);
  expect(latest.view?.state.modelRef).toBe("replay/new");
  seq++;
  await act(async () => onSession({ type: "session.updated", modelRef: "replay/new" }));
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(gets()).toBe(2);
  expect(active).toBe(1);
  expect(peak).toBe(1);
});

it("keys shared transport by workbench even for coincident session IDs", async () => {
  await mount();
  let resolve = (_value: Snapshot) => {};
  load = () =>
    new Promise((done) => {
      resolve = done;
    });
  await mount("wb_00000000000000000000000002");
  expect(latest.view).toBeUndefined();
  expect(gets()).toBe(2);
  await act(async () => resolve({ snapshot: snapshot("second"), seq }));
  expect(container.textContent).toContain("second");
  expect(container.textContent).not.toContain("first");
  expect(active).toBe(1);
  expect(peak).toBe(1);
});

it("ignores the old subscription while a model change reloads, and installs only the new projection", async () => {
  await mount();
  const old = onSession;
  const pending: Array<(value: Snapshot) => void> = [];
  load = () => new Promise((resolve) => pending.push(resolve));
  seq++;
  await act(async () => old({ type: "session.updated", modelRef: "replay/a" }));
  expect(gets()).toBe(2);
  expect(latest.view).toBeUndefined();
  await act(async () => {
    old({ type: "session.updated", modelRef: "replay/b" });
    old({ type: "message.delta", messageId: "late", text: "stale" });
  });
  expect(gets()).toBe(2);
  expect(latest.view).toBeUndefined();
  await act(async () => pending[0]?.({ snapshot: { ...snapshot("current"), modelRef: "replay/a" }, seq }));
  expect(container.textContent).toContain("current");
  expect(container.textContent).not.toContain("stale");
  expect(latest.projection).toBe(1);
  expect(active).toBe(1);
  expect(peak).toBe(1);
});
