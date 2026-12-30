import { applySessionEvent, isLiveSessionEvent, type SessionEvent, type SessionState } from "@vera/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/index.js";
import { restoreDraft } from "../components/session/composer-drafts.js";

type View = {
  id: string;
  workbenchId: string | undefined;
  projection: number;
  state: SessionState;
  reasoning: Record<string, string>;
  updates: Record<string, string>;
  inputs: Record<string, number>;
};
const LIVE_TAIL = 500_000;
const RECONCILE_TIMEOUT_MS = 30_000;
const tail = (text: string) => (text.length > LIVE_TAIL ? text.slice(-LIVE_TAIL) : text);
function applyBatch(old: View, batch: readonly SessionEvent[]): View {
  let { state, reasoning, updates, inputs } = old;
  for (const event of batch) {
    state = applySessionEvent(state, event);
    if (event.type === "reasoning.delta") {
      if (reasoning === old.reasoning) reasoning = { ...reasoning };
      reasoning[event.messageId] = tail((reasoning[event.messageId] ?? "") + event.text);
    } else if (event.type === "tool.update") {
      if (updates === old.updates) updates = { ...updates };
      updates[event.callId] = tail((updates[event.callId] ?? "") + event.text);
    } else if (event.type === "tool.done" && Object.hasOwn(updates, event.callId)) {
      if (updates === old.updates) updates = { ...updates };
      delete updates[event.callId];
    } else if (event.type === "tool.input") {
      if (inputs === old.inputs) inputs = { ...inputs };
      inputs[event.messageId] = (inputs[event.messageId] ?? 0) + event.chars;
    } else if (event.type === "message.done" && Object.hasOwn(inputs, event.messageId)) {
      if (inputs === old.inputs) inputs = { ...inputs };
      delete inputs[event.messageId];
    } else if (event.type === "turn.done" || event.type === "session.interrupted") {
      if (Object.keys(inputs).length) inputs = {};
      // Reasoning whose message never finished: the next turn would show it as its own.
      const finished = new Set(state.items.map((item) => (item.kind === "assistant" ? item.id : undefined)));
      const kept = Object.entries(reasoning).filter(([id]) => finished.has(id));
      if (kept.length !== Object.keys(reasoning).length) reasoning = Object.fromEntries(kept);
    }
  }
  return { ...old, state, reasoning, updates, inputs };
}

export function useSessionEvents(id: string | undefined, changed: () => void, workbenchId?: string) {
  const [view, setView] = useState<View>();
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const shown = useRef<View>(undefined);
  useEffect(() => {
    shown.current = view;
  }, [view]);
  useEffect(() => {
    void attempt;
    let cancelled = false;
    let invalidated = false;
    let modelRef: string | null = null;
    let off: (() => void) | undefined;
    let seq = 0;
    let generation = 0;
    let eventVersion = 0;
    let loaded = false;
    let needsSnapshot = false;
    let checking = false;
    let runs = 0;
    let applied = 0;
    let release: number | undefined;
    let queue: SessionEvent[] = [];
    let frame = 0;
    const drop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      queue = [];
    };
    const flush = () => {
      const batch = queue;
      drop();
      if (batch.length) setView((old) => (old && old.id === id ? applyBatch(old, batch) : old));
    };
    const invalidate = () => {
      if (cancelled || invalidated) return;
      invalidated = true;
      drop();
      setView(undefined);
      setAttempt((n) => n + 1);
    };
    setView(undefined);
    setError(undefined);
    async function reconcile() {
      if (!id || cancelled || invalidated || checking) return;
      checking = true;
      const run = ++runs;
      const version = eventVersion;
      const guard = window.setTimeout(() => {
        if (run === runs) checking = false;
      }, RECONCILE_TIMEOUT_MS);
      release = guard;
      try {
        if (loaded) {
          const revision = await api.invoke("session.revision", { sessionId: id });
          if (
            cancelled ||
            invalidated ||
            eventVersion !== version ||
            (revision.seq === seq && !needsSnapshot)
          )
            return;
        }
        const { snapshot, seq: cursor } = await api.invoke("session.get", { sessionId: id });
        if (cancelled || invalidated || eventVersion !== version || run < applied) return;
        applied = run;
        seq = cursor;
        needsSnapshot = false;
        loaded = false;
        const current = ++generation;
        off?.();
        drop();
        setError(undefined);
        modelRef = snapshot.modelRef;
        setView({
          id,
          workbenchId,
          projection: attempt,
          state: snapshot,
          reasoning: {},
          updates: {},
          inputs: {},
        });
        off = api.subscribe("session", id, seq, (event: SessionEvent) => {
          if (cancelled || invalidated || current !== generation) return;
          if (
            event.type === "session.updated" &&
            event.modelRef !== undefined &&
            event.modelRef !== modelRef
          ) {
            invalidate();
            changed();
            return;
          }
          eventVersion++;
          if (event.type === "error") needsSnapshot = true;
          if (event.type === "message.withdrawn" && workbenchId && shown.current?.id === id) {
            const text = shown.current.state.items
              .flatMap((item) =>
                item.kind === "user" && item.pending && event.messageIds.includes(item.id) ? [item.text] : [],
              )
              .join("\n\n");
            restoreDraft(workbenchId, id, text);
          }
          const live = isLiveSessionEvent(event);
          if (!live) seq++;
          queue.push(event);
          if (!live) flush();
          else if (!frame) frame = requestAnimationFrame(flush);
          if (
            event.type === "turn.started" ||
            event.type === "turn.done" ||
            event.type === "session.updated" ||
            event.type === "approval.requested" ||
            event.type === "approval.decided" ||
            event.type === "question.requested" ||
            event.type === "question.settled"
          )
            changed();
        });
        loaded = true;
        changed();
      } catch (failure) {
        if (!cancelled && !invalidated && !loaded) setError(failure);
      } finally {
        window.clearTimeout(guard);
        if (run === runs) checking = false;
      }
    }
    const check = () => void reconcile();
    check();
    // A window in the tray catches up on focus.
    const timer = id ? window.setInterval(() => document.hidden || check(), 2000) : undefined;
    window.addEventListener("focus", check);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.clearTimeout(release);
      window.removeEventListener("focus", check);
      off?.();
      drop();
    };
  }, [id, workbenchId, changed, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return {
    view:
      view && view.id === id && view.workbenchId === workbenchId && view.projection === attempt
        ? view
        : undefined,
    error,
    retry,
    projection: attempt,
  };
}
