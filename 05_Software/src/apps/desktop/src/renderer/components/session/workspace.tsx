// REQ-UX-4bea0001 REQ-REL-4bea0006 REQ-REL-4bea0004 REQ-UX-f20cb322

import {
  type ChatDetail,
  type DictationRecordingMode,
  questionAnswerMax,
  type SessionSummary,
  type TurnConfiguration,
  veraErrorSchema,
} from "@vera/shared";
import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { useSessionView } from "../../hooks/session-view.js";
import { useTurnCapacity } from "../../hooks/use-turn-capacity.js";
import { globalShortcutBlocked, ShortcutContext, shortcutCommand } from "../../lib/shortcuts.js";
import { useChatVisible } from "../documents/document-split.js";
import { CHAT, useDocumentTabs } from "../documents/viewer-context.js";
import { ErrorBoundary } from "../error-boundary.js";
import { ErrorMessage } from "../error-message.js";
import { BrowserControls } from "./browser-controls.js";
import { Composer, type ComposerState } from "./composer.js";
import { DelegatedTurnOutcome } from "./delegation-links.js";
import { MemoryProposalCard } from "./memory-proposal-card.js";
import { confirmPendingQuestionFocus, pendingQuestionFocus } from "./question-focus.js";
import { SessionInspector } from "./session-inspector.js";
import { TRANSCRIPT_FOLLOW, Transcript } from "./transcript.js";
import { searchMatch } from "./transcript-projection.js";
import { ContextIndicator } from "./usage-meter.js";

const pendingSends = new Set<string>();
/** A transcript search mounts and marks every row, so it follows the typing once it pauses (3.4). */
const SEARCH_DELAY_MS = 250;
/** The CSS highlight that marks the searched text (`::highlight(transcript-search)` in styles.css). */
const SEARCH_HIGHLIGHT = "transcript-search";

/**
 * Marks each occurrence of the searched text in a matching message and scrolls to the first one.
 * Scrolling the whole message to the middle left the word off screen in a long reply (U6).
 */
function revealMatch(message: HTMLElement, term: string): void {
  const needle = term.toLocaleLowerCase();
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node && needle; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    const lower = text.toLocaleLowerCase();
    // Lower case can change a text's length (rarely); its offsets then do not map back.
    if (lower.length !== text.length) continue;
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length)) {
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + needle.length);
      ranges.push(range);
    }
  }
  if (typeof Highlight !== "undefined" && typeof CSS !== "undefined" && CSS.highlights)
    CSS.highlights.set(SEARCH_HIGHLIGHT, new Highlight(...ranges));
  // A match split by formatting has no single text node: the message itself is then scrolled to.
  (ranges[0]?.startContainer.parentElement ?? message).scrollIntoView({ block: "center" });
}
function clearMatch(): void {
  if (typeof CSS !== "undefined" && CSS.highlights) CSS.highlights.delete(SEARCH_HIGHLIGHT);
}
/** Controls where Escape already means "leave this control": there it never asks to stop the turn. */
const OWN_ESCAPE =
  "select, input, textarea:not(#chat-message), [contenteditable], [role=combobox], [role=listbox], [role=menu], [role=menuitem], details[open]";

/** Escape asks to stop the running turn from the conversation, not from a picker, field or menu. */
function escapeStopsTurn(target: EventTarget | null): boolean {
  return !(target instanceof Element) || !target.closest(OWN_ESCAPE);
}
const sendUpdates = new EventTarget();

export function SessionWorkspace({
  id,
  dictationMode,
  defaultModelRef,
  workbenchId,
  changed,
  readOnly,
  browserEnabled = false,
  archived = false,
  detail = "normal",
  delegation,
  openPlan,
  focusTranscript = false,
  questionFocusId,
  transcriptOpened,
  composerFocusRequest = 0,
  composerFocusQuiet = false,
  composerFocused,
}: {
  id?: string | undefined;
  defaultModelRef?: string | null | undefined;
  dictationMode?: DictationRecordingMode | undefined;
  workbenchId: string;
  changed: () => void;
  readOnly: boolean;
  browserEnabled?: boolean;
  archived?: boolean;
  detail?: ChatDetail;
  delegation?: SessionSummary["delegation"];
  openPlan?: () => void;
  focusTranscript?: boolean;
  questionFocusId?: string | undefined;
  transcriptOpened?: (id: string) => void;
  composerFocusRequest?: number;
  /** The request focuses the message box only when the Chat tab is already shown. */
  composerFocusQuiet?: boolean;
  /** Called once a focus request is taken, so the app drops it and never replays it. */
  composerFocused?: () => void;
}) {
  const { t } = useTranslation();
  const bindings = useContext(ShortcutContext);
  const { view, error, retry, projection } = useSessionView(id, changed, workbenchId);
  const nextStepInput = useRef<((text: string) => void) | null>(null);
  const insertNextStep = useCallback((step: string) => nextStepInput.current?.(step), []);
  const [failure, setFailure] = useState<unknown>();
  const turns = useTurnCapacity();
  // A send refused at the turn limit shows the limit until capacity frees, then that a turn can start.
  const turnSlotFree =
    veraErrorSchema.safeParse(failure).data?.code === "TURN_LIMIT" &&
    !!turns.capacity &&
    turns.capacity.active < turns.capacity.limit;
  const [actionPending, setPending] = useState(false);
  const sendKey = `${workbenchId}/${id}`;
  const sending = useSyncExternalStore(
    useCallback(
      (notify) => {
        sendUpdates.addEventListener(sendKey, notify);
        return () => sendUpdates.removeEventListener(sendKey, notify);
      },
      [sendKey],
    ),
    () => pendingSends.has(sendKey),
  );
  const pending = actionPending || sending;
  const [feedbackRestored, setFeedbackRestored] = useState(false);
  const restoring = useRef(false);
  const scopeGeneration = useRef(0);
  useEffect(() => {
    void id;
    void workbenchId; // Also invalidate coincident session IDs in a replacement workbench.
    scopeGeneration.current++;
    restoring.current = false;
    setPending(false);
    setFailure(undefined);
    setFeedbackRestored(false);
    return () => {
      scopeGeneration.current++;
    };
  }, [id, workbenchId]);
  const [search, setSearch] = useState("");
  /** The query the transcript shows; the box stays responsive while a long transcript re-renders. */
  const [appliedSearch, setAppliedSearch] = useState("");
  useEffect(() => {
    if (!search) {
      setAppliedSearch("");
      return;
    }
    const timer = window.setTimeout(() => setAppliedSearch(search), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [search]);
  /** The match Enter last scrolled to; -1 before the first step of a query. */
  const searchStep = useRef(-1);
  const [searching, setSearching] = useState(false);
  const [inspector, setInspector] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const workspace = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const lastComposerFocus = useRef(0);
  const composerView = useRef<
    { id: string; workbenchId: string; state: ComposerState; reviewing: boolean } | undefined
  >(undefined);
  if (view && id) {
    const { mode, modelRef, status, activeTurnId, reasoning } = view.state;
    // Retain control metadata, never disclosed history, while a privacy refresh hides the view.
    composerView.current = {
      id,
      workbenchId,
      state: { mode, modelRef, status, activeTurnId, reasoning },
      reviewing: view.state.planReviews.some((review) => review.turnId === activeTurnId),
    };
  }
  const controls =
    composerView.current?.id === id && composerView.current?.workbenchId === workbenchId
      ? composerView.current
      : undefined;
  const activeReview = controls?.reviewing ?? false;
  const activeTurnId = controls?.state.activeTurnId;
  const composerReady = !!view && !readOnly && !pending && !activeReview;
  // Behind a document tab (TASK-79f6ffd3) the conversation is hidden: a composer focus request
  // (Attach as context) shows the Chat tab first; window shortcuts wait until it is shown.
  const tabs = useDocumentTabs();
  const shown = useChatVisible(tabs?.active);
  const latestReply =
    composerReady && shown && !archived && !activeTurnId
      ? view?.state.items.findLast((item) => item.kind === "user" || item.kind === "assistant")
      : undefined;
  const nextStepOnTab =
    latestReply?.kind === "assistant" && !latestReply.streaming ? latestReply.nextSteps?.[0] : undefined;
  const selectTab = tabs?.select;
  const pendingTranscriptFocus = useRef<
    { sessionId: string; workbenchId: string; questionId: string | undefined; checking: boolean } | undefined
  >(undefined);
  useEffect(() => {
    if (!id || !focusTranscript) return;
    pendingTranscriptFocus.current = {
      sessionId: id,
      workbenchId,
      questionId: questionFocusId,
      checking: false,
    };
    // An explicit Chat selection, even while Chat is shown, so stored document tabs restored
    // afterwards for a session opened the first time do not replace it.
    selectTab?.(CHAT);
    transcriptOpened?.(id);
  }, [id, workbenchId, focusTranscript, questionFocusId, selectTab, transcriptOpened]);
  useEffect(() => {
    void focusTranscript; // A new request can arrive in an already loaded conversation.
    const target = pendingTranscriptFocus.current;
    if (!target || !id || !view || !shown || target.checking) return;
    if (target.sessionId !== id || target.workbenchId !== workbenchId) {
      pendingTranscriptFocus.current = undefined;
      return;
    }
    const question =
      target.questionId && !readOnly ? { ...target, questionId: target.questionId } : undefined;
    const node = workspace.current;
    const card = question && pendingQuestionFocus(question, workbenchId, id, view.state, node);
    if (!question || !node || !card) {
      pendingTranscriptFocus.current = undefined;
      heading.current?.focus();
      return;
    }
    target.checking = true;
    const generation = scopeGeneration.current;
    const focused = document.activeElement;
    const aboutPlan = view.state.questions.some(
      (item) => item.questionId === question.questionId && item.aboutPlan,
    );
    void confirmPendingQuestionFocus(question, card, node, (pendingCard) => {
      if (target !== pendingTranscriptFocus.current) return;
      pendingTranscriptFocus.current = undefined;
      if (generation !== scopeGeneration.current) return;
      if (pendingCard && aboutPlan) openPlan?.();
      if (document.activeElement !== focused) return;
      (pendingCard ?? heading.current)?.focus();
    });
  }, [id, workbenchId, view, shown, focusTranscript, readOnly, openPlan]);
  const waitingFocus = pendingTranscriptFocus.current;
  const revealQuestionId = focusTranscript
    ? questionFocusId
    : waitingFocus?.sessionId === id && waitingFocus?.workbenchId === workbenchId
      ? waitingFocus.questionId
      : undefined;
  // A request is taken once: it shows the Chat tab once and focuses the composer when it can.
  const pendingFocus = useRef(false);
  useEffect(() => {
    if (!composerFocusRequest || composerFocusRequest === lastComposerFocus.current) return;
    lastComposerFocus.current = composerFocusRequest;
    composerFocused?.();
    if (!shown && composerFocusQuiet) return;
    pendingFocus.current = true;
    if (!shown) tabs?.select(CHAT);
  }, [composerFocusRequest, composerFocusQuiet, composerFocused, shown, tabs]);
  useEffect(() => {
    void composerFocusRequest;
    if (!pendingFocus.current || !shown || !composerReady) return;
    const input = workspace.current?.querySelector<HTMLTextAreaElement>("#chat-message:not(:disabled)");
    if (input) {
      input.focus();
      pendingFocus.current = false;
    }
  }, [composerFocusRequest, composerReady, shown]);
  function closeSearch() {
    clearMatch();
    setSearching(false);
    setSearch("");
    workspace.current?.querySelector<HTMLElement>("[data-transcript]")?.focus();
  }
  const stopDialog = useRef<HTMLDialogElement>(null);
  const stopOrigin = useRef<HTMLElement | null>(null);
  const showLatest = () =>
    workspace.current?.querySelector("[data-transcript]")?.dispatchEvent(new Event(TRANSCRIPT_FOLLOW));
  async function send(text: string, images?: string[], configuration?: TurnConfiguration) {
    if (
      !id ||
      !view ||
      (!text.trim() && !images?.length) ||
      pending ||
      pendingSends.has(sendKey) ||
      restoring.current ||
      readOnly ||
      activeReview ||
      view?.state.status === "awaiting_approval"
    )
      return false;
    const generation = scopeGeneration.current;
    pendingSends.add(sendKey);
    sendUpdates.dispatchEvent(new Event(sendKey));
    setFailure(undefined);
    try {
      const question = view.state.questions.find((item) => item.outcome === null);
      if (question) {
        if (configuration) return false;
        const reply = text.trim();
        if (images?.length || reply.length > questionAnswerMax) {
          setFailure({
            code: "INVALID",
            messageKey: images?.length ? "question.replyTextOnly" : "question.replyTooLong",
          });
          return false;
        }
        await api.invoke("session.question.answer", {
          workbenchId,
          sessionId: id,
          questionId: question.questionId,
          reply: { kind: "text", text: reply },
        });
        changed();
        if (generation === scopeGeneration.current) showLatest();
        return true;
      }
      await api.invoke("session.send", {
        sessionId: id,
        text,
        ...(images?.length && { images }),
        ...(configuration && { configuration }),
      });
      changed();
      if (generation === scopeGeneration.current) showLatest();
      return true;
    } catch (e) {
      if (generation !== scopeGeneration.current) return false;
      // At the Concurrent turns limit the message stays unsent in the composer (REQ-UX-f20cb322).
      const refusal = veraErrorSchema.safeParse(e);
      if (refusal.success && refusal.data.code === "TURN_LIMIT")
        turns.refused(Number(refusal.data.params?.limit) || 1);
      setFailure(e);
      return false;
    } finally {
      pendingSends.delete(sendKey);
      sendUpdates.dispatchEvent(new Event(sendKey));
    }
  }
  async function retryRequest(images?: string[]) {
    if (!id || !view || pending || restoring.current || readOnly || archived || activeReview) return;
    const last = view.state.items.findLast(
      (item) => item.kind === "user" && (images === undefined || !item.pending),
    );
    if (last?.kind !== "user") return;
    if (!last.reviewId) {
      void send(last.text, images ?? last.images);
      return;
    }
    const generation = scopeGeneration.current;
    restoring.current = true;
    setPending(true);
    setFailure(undefined);
    setFeedbackRestored(false);
    try {
      await api.invoke("session.plan.review.restore", {
        workbenchId,
        sessionId: id,
        expectedFeedbackRevision: view.state.planFeedbackRevision,
        reviewId: last.reviewId,
      });
      if (generation !== scopeGeneration.current) return;
      retry();
      changed();
      setFeedbackRestored(true);
    } catch (error) {
      if (generation !== scopeGeneration.current) return;
      setFailure(error);
      if (veraErrorSchema.safeParse(error).data?.code === "CONFLICT") retry();
    } finally {
      if (generation === scopeGeneration.current) {
        restoring.current = false;
        setPending(false);
      }
    }
  }
  async function stop() {
    if (!id || actionPending || readOnly) return;
    const generation = scopeGeneration.current;
    setPending(true);
    setFailure(undefined);
    try {
      await api.invoke("session.stop", { sessionId: id });
      changed();
    } catch (e) {
      if (generation === scopeGeneration.current) setFailure(e);
    } finally {
      if (generation === scopeGeneration.current) setPending(false);
    }
  }
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (!shown) return;
      const command = shortcutCommand(event, bindings);
      if (command === "focusComposer" || command === "focusModel") {
        const target = workspace.current?.querySelector<HTMLElement>(
          command === "focusComposer" ? "#chat-message:not(:disabled)" : "[data-model-picker]:not(:disabled)",
        );
        if (target) {
          event.preventDefault();
          target.focus();
        }
        return;
      }
      if (command === "find") {
        event.preventDefault();
        setSearching(true);
        searchInput.current?.focus();
      }
      if (globalShortcutBlocked(event)) return;
      if (
        event.key === "Escape" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !readOnly &&
        !actionPending &&
        activeTurnId &&
        !stopDialog.current?.open &&
        escapeStopsTurn(event.target)
      ) {
        event.preventDefault();
        stopOrigin.current = document.activeElement as HTMLElement;
        stopDialog.current?.showModal();
        stopDialog.current?.querySelector<HTMLElement>("[data-stop-confirm]")?.focus();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [bindings, activeTurnId, readOnly, actionPending, shown]);
  useEffect(() => {
    if (searching) searchInput.current?.focus();
  }, [searching]);
  if (!id) return <p>{t("chat.select")}</p>;
  const planSteps = view?.state.todos.length ?? 0;
  return (
    <section ref={workspace} className="session-workspace" aria-label={t("chat.conversation")}>
      {readOnly && <p role="status">{t("documents.readOnly")}</p>}
      <header className="session-heading">
        <h2 ref={heading} tabIndex={-1}>
          {view?.state.title || t("chat.untitled")}
        </h2>
        {openPlan && planSteps > 0 && (
          <div className="chat-plan-indicator" data-plan-available>
            <span role="status">
              {planSteps === 1 ? t("plan.availableOne") : t("plan.available", { count: planSteps })}
            </span>
            <button type="button" onClick={openPlan}>
              {t("plan.open")}
            </button>
          </div>
        )}
      </header>
      {view && shown && browserEnabled && !readOnly && !archived && (
        <BrowserControls
          key={`browser/${workbenchId}/${id}`}
          sessionId={id}
          workbenchId={workbenchId}
          stop={() => void stop()}
          stopPending={actionPending}
          turnActive={!!view.state.activeTurnId}
        />
      )}
      <DelegatedTurnOutcome child={delegation} />
      {error !== undefined && (
        <>
          <ErrorMessage error={error} />
          <button type="button" onClick={retry}>
            {t("settings.retry")}
          </button>
        </>
      )}
      {!view && error === undefined && <p role="status">{t("home.loading")}</p>}
      {searching && (
        <div className="transcript-search">
          <label>
            {t("chat.search")}
            <input
              ref={searchInput}
              type="search"
              aria-describedby="transcript-search-status"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                searchStep.current = -1;
                clearMatch();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  // Enter before the pause ends still steps through the matches of what was typed.
                  if (appliedSearch !== search) flushSync(() => setAppliedSearch(search));
                  const matches = workspace.current?.querySelectorAll<HTMLElement>(
                    '[data-search-match="true"]',
                  );
                  if (!matches?.length) return;
                  const direction = e.shiftKey ? -1 : 1;
                  const current = e.shiftKey && searchStep.current === -1 ? 0 : searchStep.current;
                  searchStep.current = (current + direction + matches.length) % matches.length;
                  const match = matches[searchStep.current];
                  if (match) revealMatch(match, search);
                  return;
                }
                if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.stopPropagation();
                  closeSearch();
                }
              }}
            />
          </label>
          <p id="transcript-search-status" role="status">
            {appliedSearch
              ? t("chat.searchMatches", {
                  count:
                    view?.state.items.filter((item) => searchMatch(item, appliedSearch.toLocaleLowerCase()))
                      .length ?? 0,
                })
              : t("chat.searchHint")}
          </p>
          <button type="button" onClick={closeSearch}>
            {t("panel.close")}
          </button>
        </div>
      )}
      {view && (
        // A transcript that fails to render leaves the composer usable.
        <ErrorBoundary panel>
          <Transcript
            workbenchId={workbenchId}
            detail={detail}
            state={view.state}
            revealQuestionId={revealQuestionId}
            reasoning={view.reasoning}
            updates={view.updates}
            inputs={view.inputs}
            retry={(images) => void retryRequest(images)}
            continueTurn={() => void send(t("chatDetail.continueMessage"))}
            search={appliedSearch}
            sessionId={id}
            disabled={readOnly || archived}
            nextStepPreviewMessage={nextStepOnTab ? latestReply?.id : undefined}
            onNextStep={
              controls && !readOnly && !archived && !activeReview && !actionPending
                ? insertNextStep
                : undefined
            }
          />
        </ErrorBoundary>
      )}
      {shown && id && view?.state.memoryReview && (
        <MemoryProposalCard
          key={`${workbenchId}/${id}/${view.state.memoryReview.proposalId}/${projection}`}
          workbenchId={workbenchId}
          sessionId={id}
          review={view.state.memoryReview}
          disabled={readOnly || archived}
        />
      )}
      {failure !== undefined && !turnSlotFree && <ErrorMessage error={failure} />}
      {turnSlotFree && (
        <p role="status" data-i18n="chat.turnSlotFree">
          {t("chat.turnSlotFree")}
        </p>
      )}
      {feedbackRestored && <p role="status">{t("plan.feedbackRestored")}</p>}
      {controls && (
        <Composer
          key={`${workbenchId}/${id}`}
          sessionId={id}
          dropZone={workspace}
          dictationMode={dictationMode}
          chatVisible={shown}
          workbenchId={workbenchId}
          nextStepInput={nextStepInput}
          nextStepOnTab={nextStepOnTab}
          state={controls.state}
          answeringQuestion={!!view?.state.questions.some((question) => question.outcome === null)}
          awaitingMemory={!!view?.state.memoryReview && !view.state.memoryReview.receipt}
          waitingForReply={
            view?.state.status === "running" &&
            !view.state.items.findLast(
              (item) =>
                (item.kind === "tool" || (item.kind === "assistant" && item.text.length > 0)) &&
                item.turnId === view.state.activeTurnId,
            )
          }
          inspectorControls={
            view ? <ContextIndicator state={view.state} open={() => setInspector(true)} /> : undefined
          }
          disabled={readOnly}
          // While the view reloads (a model change, a privacy refresh) or an action settles (Stop, a
          // model or mode change), the draft stays editable, so keys typed meanwhile are kept; only
          // sending and the action's own controls wait.
          draftDisabled={activeReview}
          controlsDisabled={actionPending}
          sendDisabled={pending || !view}
          awaitingSend={sending}
          archived={archived}
          send={send}
          stop={() => void stop()}
          setMode={async (mode) => {
            setPending(true);
            setFailure(undefined);
            try {
              await api.invoke("session.mode.set", {
                sessionId: id,
                mode,
                ...(mode === "bypass" && { acknowledged: true as const }),
              });
              changed();
            } finally {
              setPending(false);
            }
          }}
          setModel={async (modelRef) => {
            setPending(true);
            setFailure(undefined);
            try {
              await api.invoke("session.model.set", { sessionId: id, modelRef });
              changed();
            } catch (e) {
              setFailure(e);
            } finally {
              setPending(false);
            }
          }}
        />
      )}
      {view && inspector && (
        <SessionInspector
          state={view.state}
          defaultModelRef={defaultModelRef}
          close={() => setInspector(false)}
        />
      )}

      <dialog
        ref={stopDialog}
        className="pinned-dialog"
        aria-labelledby="stop-title"
        onClose={() => {
          const origin = stopOrigin.current;
          if (origin?.isConnected && origin !== document.body) origin.focus();
          else
            (
              workspace.current?.querySelector<HTMLElement>("#chat-message:not(:disabled)") ??
              workspace.current?.querySelector<HTMLElement>("[data-transcript]")
            )?.focus();
        }}
      >
        <h3 id="stop-title">{t("chat.stopConfirm")}</h3>
        <div className="workbench-actions">
          <button
            type="button"
            onClick={() => {
              stopDialog.current?.close();
            }}
          >
            {t("workbench.cancel")}
          </button>
          <button
            type="button"
            data-stop-confirm
            onClick={() => {
              stopDialog.current?.close();
              void stop();
            }}
          >
            {t("chat.stop")}
          </button>
        </div>
      </dialog>
    </section>
  );
}
