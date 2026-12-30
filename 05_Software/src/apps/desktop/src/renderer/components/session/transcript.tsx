import type { ChatDetail, SessionQuestion, SessionState } from "@vera/shared";
import {
  memo,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { appAdvancedValue } from "../../hooks/app-advanced.js";
import { useElapsedSeconds } from "../../hooks/use-elapsed-seconds.js";
import { DownloadCard } from "../documents/downloads.js";
import { useDocumentViewer } from "../documents/viewer-context.js";
import { ErrorMessage } from "../error-message.js";
import { HelpContext, helpCitationKey } from "../help.js";
import { ApprovalCard } from "./approval-card.js";
import { BookmarkButton } from "./bookmark-button.js";
import { BranchButton, type Branching, BranchingContext } from "./branch-button.js";
import { BranchOrigin } from "./branch-origin.js";
import { Disclosure } from "./disclosure.js";
import { ExternalSourceScope } from "./external-source-link.js";
import { ImageRetry } from "./image-retry.js";
import { Markdown } from "./markdown.js";
import { CopyAction } from "./message-actions.js";
import { PromptUsage } from "./prompt-usage.js";
import { QuestionCard } from "./question-card.js";
import { RetrievalNotice } from "./retrieval-notice.js";
import { LIVE_PROGRAM_TOOLS, RunningCommand } from "./running-command.js";
import { useBookmarkJump, useSessionBookmarks } from "./session-bookmarks.js";
import { ToolDetails } from "./tool-details.js";
import { TranscriptImages } from "./transcript-images.js";
import { contentOffset, scrollTarget } from "./transcript-navigation.js";
import { type NavigatorMessage, TranscriptNavigator } from "./transcript-navigator.js";
import {
  branchPoints,
  programFailed,
  rowKey,
  searchMatch,
  streamingBlocks,
  type ToolItem,
  transcriptRows,
} from "./transcript-projection.js";
import { TranscriptScroll } from "./transcript-scroll.js";

const windowRows = () => ({
  first: appAdvancedValue("transcriptRows"),
  chunk: appAdvancedValue("transcriptChunkRows"),
});
const IDLE_TIMEOUT_MS = 250;
const END_SLACK = 80;
export const TRANSCRIPT_FOLLOW = "vera:transcript-follow";
function whenIdle(callback: () => void): () => void {
  if (typeof requestIdleCallback !== "function") {
    const timer = setTimeout(callback, 0);
    return () => clearTimeout(timer);
  }
  const handle = requestIdleCallback(callback, { timeout: IDLE_TIMEOUT_MS });
  return () => cancelIdleCallback(handle);
}
const NO_INPUTS: Record<string, number> = {};
/**
 * Where the user was reading a session when they branched it: the first row in view, and how far the view starts
 * below its top. The session opens there once.
 */
const readingPlaces = new Map<string, { row: string; below: number }>();
export function Transcript({
  state,
  reasoning,
  updates,
  inputs = NO_INPUTS,
  retry,
  continueTurn,
  search,
  workbenchId,
  sessionId,
  disabled = false,
  detail = "normal",
  revealQuestionId,
  onNextStep,
  nextStepPreviewMessage,
  branching,
  openOriginal,
}: {
  detail?: ChatDetail;
  state: SessionState;
  reasoning: Record<string, string>;
  updates: Record<string, string>;
  inputs?: Record<string, number>;
  retry: (images?: string[]) => void;
  continueTurn?: (() => void) | undefined;
  search: string;
  workbenchId?: string | undefined;
  sessionId?: string | undefined;
  disabled?: boolean;
  revealQuestionId?: string | undefined;
  onNextStep?: ((text: string) => void) | undefined;
  nextStepPreviewMessage?: string | undefined;
  /** Without it there are no branch buttons. */
  branching?: Branching | undefined;
  /** Opens the original of a branch, while it exists. */
  openOriginal?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const bookmarks = useSessionBookmarks(sessionId, state.bookmarkedMessageIds, disabled || !sessionId);
  const { jump } = useBookmarkJump(sessionId);
  const scroll = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const transcriptId = useId();
  const following = useRef(true);
  const away = useRef(false);
  const lastTop = useRef(0);
  const [showLatest, setShowLatest] = useState(false);
  const suspended = useRef<number | null>(null);
  const [anchors] = useState(() => new Map<string, HTMLElement>());
  const [highlight, setHighlight] = useState<{ sessionId: string | undefined; id: string } | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const shownSession = useRef(sessionId);
  const [shownCounts] = useState(windowRows);
  const rowCounts = useRef(shownCounts);
  const settledMax = useRef(0);
  const [start, setStart] = useState<number | null>(null);
  const toTop = useRef(false);
  const mountAll = useRef(false);
  const latestShown = useRef(false);
  useLayoutEffect(() => {
    if (shownSession.current === sessionId) return;
    shownSession.current = sessionId;
    rowCounts.current = windowRows();
    clearTimeout(highlightTimer.current);
    suspended.current = null;
    toTop.current = false;
    mountAll.current = false;
    setHighlight(null);
    setStart(null);
  }, [sessionId]);
  const rows = useMemo(() => transcriptRows(state, detail), [state, detail]);
  const branches = useMemo(() => branchPoints(state), [state]);
  const question = state.questions.at(-1);
  const revealIndex =
    revealQuestionId &&
    question?.questionId === revealQuestionId &&
    question.turnId === state.activeTurnId &&
    question.outcome === null
      ? rows.findLastIndex(
          (row) => row.kind === "item" && row.item.kind === "tool" && row.item.id === question.callId,
        )
      : -1;
  const place = start === null && sessionId ? readingPlaces.get(sessionId) : undefined;
  const placeIndex = place ? rows.findIndex((row) => rowKey(row) === place.row) : -1;
  const first = search
    ? 0
    : Math.min(
        start ?? Number.POSITIVE_INFINITY,
        Math.max(0, rows.length - rowCounts.current.first),
        revealIndex < 0 ? Number.POSITIVE_INFINITY : revealIndex,
        placeIndex < 0 ? Number.POSITIVE_INFINITY : Math.max(0, placeIndex - rowCounts.current.chunk),
      );
  const shown = useMemo(() => (first ? rows.slice(first) : rows), [rows, first]);
  // The rows on screen: a transition can render older rows some time before it shows them.
  const shownRows = useRef(shown);
  useLayoutEffect(() => {
    shownRows.current = shown;
  }, [shown]);
  const readingPlace = useCallback(() => {
    if (!scroll.current || following.current) return undefined;
    const top = scroll.current.getBoundingClientRect().top + scroll.current.clientTop;
    const elements = [...(content.current?.children ?? [])];
    const index = elements.findIndex((element) => element.getBoundingClientRect().bottom > top);
    const row = shownRows.current[index];
    return row && { row: rowKey(row), below: top - (elements[index]?.getBoundingClientRect().top ?? top) };
  }, []);
  const branchingHere = useMemo<Branching | undefined>(
    () =>
      branching && {
        ...branching,
        create: async (beforeTurnId, takeMessage) => {
          const place = readingPlace();
          const opened = await branching.create(beforeTurnId, takeMessage);
          if (opened && sessionId && place) readingPlaces.set(sessionId, place);
          return opened;
        },
      },
    [branching, sessionId, readingPlace],
  );
  const hasRows = rows.length > 0;
  const prependChunk = useCallback(() => {
    startTransition(() => setStart(Math.max(0, first - rowCounts.current.chunk)));
  }, [first]);
  useEffect(() => {
    if (search || (start === null && hasRows) || (revealIndex >= 0 && start !== first)) {
      if (start !== first) setStart(first);
      return;
    }
    if (!start) return;
    if (mountAll.current) {
      const timer = setTimeout(prependChunk, 0);
      return () => clearTimeout(timer);
    }
    return whenIdle(() => {
      if (!mountAll.current) prependChunk();
    });
  }, [search, start, first, hasRows, revealIndex, prependChunk]);
  const shownFirst = useRef(first);
  useEffect(() => {
    const node = scroll.current;
    if (!node) return;
    const follow = () => {
      toTop.current = false;
      suspended.current = null;
      away.current = false;
      following.current = true;
      node.scrollTop = node.scrollHeight;
      lastTop.current = node.scrollTop;
      latestShown.current = false;
      setShowLatest(false);
    };
    node.addEventListener(TRANSCRIPT_FOLLOW, follow);
    return () => node.removeEventListener(TRANSCRIPT_FOLLOW, follow);
  }, []);
  useEffect(() => {
    const node = scroll.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!node.clientHeight) return;
      if (following.current && !away.current && suspended.current === null && !toTop.current) {
        node.scrollTop = node.scrollHeight;
        lastTop.current = node.scrollTop;
      }
    });
    observer.observe(node);
    if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const node = scroll.current;
    if (!node || following.current || Math.abs(node.scrollTop - lastTop.current) < 2) return;
    node.scrollTop = lastTop.current;
  }, []);
  useLayoutEffect(() => {
    const node = scroll.current;
    const place = sessionId ? readingPlaces.get(sessionId) : undefined;
    if (!sessionId || !place || !node?.clientHeight) return;
    readingPlaces.delete(sessionId);
    const element =
      content.current?.children[shownRows.current.findIndex((row) => rowKey(row) === place.row)];
    if (!element) return;
    following.current = false;
    away.current = true;
    node.scrollTop = contentOffset(node)(element) + place.below;
    lastTop.current = node.scrollTop;
  }, [sessionId]);
  const lastReasoning = Object.keys(reasoning).at(-1);
  const thinking =
    detail !== "verbose" &&
    Boolean(state.activeTurnId) &&
    lastReasoning !== undefined &&
    !Object.keys(inputs).length &&
    !state.items.some((item) => item.kind === "assistant" && item.id === lastReasoning);
  useLayoutEffect(() => {
    void [state, reasoning, updates, inputs, detail];
    const node = scroll.current;
    if (!node) return;
    const prepended = shownFirst.current !== first;
    shownFirst.current = first;
    const atPreviousEnd = !prepended && node.scrollTop >= settledMax.current - END_SLACK;
    const returned = atPreviousEnd && node.scrollTop > lastTop.current + 1;
    if (toTop.current) {
      if (!first) toTop.current = false;
      node.scrollTop = 0;
    } else if (
      suspended.current === null &&
      (returned || (!away.current && (following.current || atPreviousEnd)))
    ) {
      away.current = false;
      following.current = true;
      node.scrollTop = node.scrollHeight;
      lastTop.current = node.scrollTop;
    }
    settledMax.current = node.scrollHeight - node.clientHeight;
  }, [state, reasoning, updates, inputs, detail, first]);
  useEffect(() => () => clearTimeout(highlightTimer.current), []);
  function mountHistory(pinTop: boolean) {
    toTop.current = pinTop;
    if (mountAll.current) return;
    mountAll.current = true;
    prependChunk();
  }
  const navigate = (id: string) => {
    const node = scroll.current;
    const element = anchors.get(id);
    if (!node) return false;
    toTop.current = false;
    if (!element?.isConnected) {
      mountAll.current = true;
      setStart(0);
      return false;
    }
    following.current = false;
    node.scrollTop = scrollTarget(contentOffset(node)(element), node.scrollHeight, node.clientHeight);
    suspended.current = node.scrollTop;
    clearTimeout(highlightTimer.current);
    setHighlight({ sessionId, id });
    highlightTimer.current = setTimeout(() => setHighlight(null), 1500);
    return true;
  };
  const retryRef = useRef(retry);
  retryRef.current = retry;
  const onRetry = useCallback((images?: string[]) => retryRef.current(images), []);
  const latestError = useMemo(() => {
    const index = state.items.findLastIndex((i) => i.kind === "error" || i.kind === "user");
    const item = state.items[index];
    return item?.kind === "error" ? item.id : undefined;
  }, [state.items]);
  const retryPrompt = useMemo(
    () => (latestError ? state.items.findLast((item) => item.kind === "user" && !item.pending) : undefined),
    [latestError, state.items],
  );
  // Without a reply or a tool call the session holds nothing that Compact now could summarize.
  const summarizable = useMemo(
    () => state.items.some((item) => item.kind === "assistant" || item.kind === "tool"),
    [state.items],
  );
  const userMessages = useMemo(() => {
    const messages = new Map<string, NavigatorMessage>();
    for (const item of state.items)
      if (item.kind === "user")
        messages.set(item.id, { id: item.id, text: item.text, pending: !!item.pending });
      else if (item.kind === "assistant" && item.text)
        for (const id of item.replyToMessageIds ?? []) {
          const user = messages.get(id);
          if (user && !user.pending && user.reply === undefined) user.reply = item.text;
        }
    return [...messages.values()];
  }, [state.items]);
  const approvalsByCall = useMemo(() => {
    const byCall = new Map<string, Approval[]>();
    for (const approval of state.approvals)
      byCall.set(approval.callId, [...(byCall.get(approval.callId) ?? []), approval]);
    return byCall;
  }, [state.approvals]);
  const questions = useMemo(
    () => new Map(state.questions.map((question) => [question.callId, question])),
    [state.questions],
  );
  const needle = search.toLocaleLowerCase();
  const latestTurn = state.turns.at(-1);
  const stopped =
    !state.activeTurnId &&
    latestTurn !== undefined &&
    (latestTurn.stopReason === "aborted" || state.interrupted.includes(latestTurn.turnId));
  const turnLimit = !state.activeTurnId && latestTurn?.stopReason === "limit" ? latestTurn.limit : undefined;
  const toolLimit = turnLimit === "toolCalls" || turnLimit === "output";
  const previousTurn = state.turns.at(-2);
  const outputAgain =
    turnLimit === "output" && previousTurn?.stopReason === "limit" && previousTurn.limit === "output";
  return (
    <BranchingContext value={branchingHere}>
      {bookmarks.error !== undefined && <ErrorMessage error={bookmarks.error} />}
      <div className="transcript-frame" data-chat-detail={detail}>
        <TranscriptScroll viewport={scroll} content={content} controls={transcriptId} />
        <TranscriptNavigator
          key={sessionId ?? ""}
          viewport={scroll}
          content={content}
          anchors={anchors}
          messages={userMessages}
          live={!!state.activeTurnId}
          controls={transcriptId}
          onNavigate={navigate}
          bookmarked={bookmarks.has}
          bookmarkDisabled={() => disabled || !sessionId}
          bookmarkBusy={(id) => bookmarks.busy(id)}
          onBookmark={bookmarks.toggle}
          jump={jump}
        />
        <div
          className="transcript"
          ref={scroll}
          id={transcriptId}
          data-transcript
          role="log"
          aria-label={t("chat.transcript")}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable transcript receives keyboard scrolling and a visible focus ring.
          tabIndex={0}
          onKeyDown={(e) => {
            if (
              !first ||
              e.target !== e.currentTarget ||
              e.key !== "Home" ||
              !e.ctrlKey ||
              e.altKey ||
              e.metaKey ||
              e.shiftKey ||
              e.nativeEvent.isComposing ||
              e.defaultPrevented
            )
              return;
            e.preventDefault();
            following.current = false;
            away.current = true;
            suspended.current = null;
            mountHistory(true);
            e.currentTarget.scrollTop = 0;
          }}
          onScroll={(e) => {
            const node = e.currentTarget;
            const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
            const atEnd = distance < END_SLACK;
            if (node.scrollTop < lastTop.current - 1 && distance >= 2) away.current = true;
            else if (atEnd) away.current = false;
            lastTop.current = node.scrollTop;
            if (
              !atEnd &&
              following.current &&
              !away.current &&
              suspended.current === null &&
              !toTop.current &&
              node.clientHeight
            ) {
              node.scrollTop = node.scrollHeight;
              lastTop.current = node.scrollTop;
              return;
            }
            if (latestShown.current !== !atEnd) {
              latestShown.current = !atEnd;
              setShowLatest(!atEnd);
            }
            settledMax.current = node.scrollHeight - node.clientHeight;
            if (first > 0 && !atEnd && node.scrollTop < node.clientHeight) mountHistory(node.scrollTop < 1);
            else if (node.scrollTop >= 1) toTop.current = false;
            if (suspended.current !== null && (!atEnd || Math.abs(node.scrollTop - suspended.current) < 2))
              return;
            suspended.current = null;
            following.current = atEnd && !away.current;
          }}
        >
          <div className="transcript-content" ref={content}>
            {shown.map((row) => {
              const key = rowKey(row);
              if (row.kind === "branch-origin")
                return <BranchOrigin key={key} title={state.branchedFrom?.title ?? ""} open={openOriginal} />;
              if (row.kind === "compacted")
                return (
                  <p className="branch-origin" data-compacted key={key}>
                    <span>{t("chat.compacted")}</span>
                  </p>
                );
              if (row.kind === "retrieval-notice")
                return <RetrievalNotice key={key} turnId={row.turnId} limitations={row.limitations} />;
              if (row.kind === "external-group")
                return (
                  <div className="transcript-item tool" data-external-tool-group key={key}>
                    <Disclosure title={t("chatDetail.operations", { count: row.tools.length })}>
                      {row.tools.map((item) => (
                        <ToolDetails
                          key={item.id}
                          item={item}
                          update={updates[item.id]}
                          sessionId={sessionId}
                          approvals={approvalsByCall.get(item.id) ?? NO_APPROVALS}
                        />
                      ))}
                    </Disclosure>
                  </div>
                );
              if (row.kind === "group")
                return (
                  <ToolGroupRow
                    key={key}
                    tools={row.tools}
                    updates={updates}
                    sessionId={sessionId}
                    workbenchId={workbenchId}
                  />
                );
              const item = row.item;
              if (item.kind === "tool")
                return (
                  <ToolRow
                    key={key}
                    item={item}
                    detail={detail}
                    update={updates[item.id]}
                    approvals={approvalsByCall.get(item.id) ?? NO_APPROVALS}
                    question={questions.get(item.id)}
                    workbenchId={workbenchId}
                    sessionId={sessionId}
                    disabled={disabled}
                    mode={state.mode}
                  />
                );
              if (item.kind === "error")
                return (
                  <ErrorRow
                    key={key}
                    item={item}
                    canRetry={
                      item.id === latestError &&
                      !state.activeTurnId &&
                      item.retryable &&
                      (!disabled || item.messageKey !== "provider.requestTooLarge")
                    }
                    retry={onRetry}
                    imageRetry={
                      item.id === latestError &&
                      item.messageKey === "provider.requestTooLarge" &&
                      retryPrompt?.kind === "user" &&
                      retryPrompt.images?.length
                        ? retryPrompt
                        : undefined
                    }
                    compactSession={
                      item.id === latestError && summarizable && !state.activeTurnId && !disabled
                        ? sessionId
                        : undefined
                    }
                  />
                );
              return (
                <MessageRow
                  key={key}
                  item={item}
                  match={searchMatch(item, needle)}
                  highlighted={
                    item.kind === "user" && highlight?.sessionId === sessionId && highlight?.id === item.id
                  }
                  sessionId={sessionId}
                  anchors={anchors}
                  workbenchId={workbenchId}
                  detail={detail}
                  reasoningText={
                    detail === "verbose" && item.kind === "assistant" ? reasoning[item.id] : undefined
                  }
                  bookmarked={bookmarks.has(item.id)}
                  bookmarkDisabled={disabled || !sessionId}
                  bookmarkBusy={bookmarks.busy(item.id)}
                  onBookmark={bookmarks.toggle}
                  onNextStep={onNextStep}
                  previewFirstStep={nextStepPreviewMessage === item.id}
                  branchBefore={branches.get(item)}
                />
              );
            })}
            {!state.items.length && <p className="muted">{t("chat.empty")}</p>}
            {detail === "verbose" &&
              Object.entries(reasoning)
                .filter(([id]) => !state.items.some((item) => item.kind === "assistant" && item.id === id))
                .map(([id, text]) => (
                  <Disclosure className="reasoning" key={id} title={t("chat.reasoning")}>
                    <pre>{text}</pre>
                  </Disclosure>
                ))}
            {thinking && (
              <p className="muted" data-reasoning-status role="status">
                {t("chat.thinking")} <ThinkingTime key={lastReasoning} />
              </p>
            )}
            {Object.entries(inputs).map(([id, size]) => (
              <p className="muted" data-tool-input key={`input/${id}`} role="status">
                {t("chat.writingTool", { size: size.toLocaleString() })}
              </p>
            ))}
            {stopped && (
              <p className="muted" data-chat-stopped role="status">
                {t("chatDetail.stopped")}
              </p>
            )}
            {toolLimit && (
              <div className="turn-limit-notice" data-turn-limit>
                <p role="status">
                  {outputAgain
                    ? t("chatDetail.outputLimitAgain")
                    : turnLimit === "output"
                      ? t("chatDetail.outputLimit")
                      : t("chatDetail.toolLimit")}
                </p>
                {continueTurn && (
                  <button
                    type="button"
                    data-action="continue-turn"
                    disabled={disabled}
                    onClick={continueTurn}
                  >
                    {t("chatDetail.continue")}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        {showLatest && (
          <button
            type="button"
            className="transcript-latest"
            onClick={() => scroll.current?.dispatchEvent(new Event(TRANSCRIPT_FOLLOW))}
          >
            {t("chat.latestMessage")}
          </button>
        )}
      </div>
    </BranchingContext>
  );
}
type Item = SessionState["items"][number];
type Approval = SessionState["approvals"][number];
/** Seconds since this reasoning began, hidden from screen readers so the status is not read each second. */
function ThinkingTime() {
  const { t } = useTranslation();
  return <span aria-hidden="true">{t("chat.thinkingTime", { seconds: useElapsedSeconds() })}</span>;
}
const NO_APPROVALS: Approval[] = [];
const MessageRow = memo(function MessageRow({
  item,
  match,
  highlighted,
  sessionId,
  anchors,
  workbenchId,
  detail,
  reasoningText,
  bookmarked,
  bookmarkDisabled,
  bookmarkBusy,
  onBookmark,
  onNextStep,
  previewFirstStep,
  branchBefore,
}: {
  item: Extract<Item, { kind: "user" | "assistant" }>;
  match: boolean;
  highlighted: boolean;
  sessionId: string | undefined;
  anchors: Map<string, HTMLElement>;
  workbenchId: string | undefined;
  detail: ChatDetail;
  reasoningText: string | undefined;
  bookmarked: boolean;
  bookmarkDisabled: boolean;
  bookmarkBusy: boolean;
  onBookmark: (id: string, value: boolean) => void;
  onNextStep: ((text: string) => void) | undefined;
  previewFirstStep: boolean;
  /** The turn to branch before, or null for the end; without it the message has no branch button. */
  branchBefore: string | null | undefined;
}) {
  const { t } = useTranslation();
  const openDocument = useDocumentViewer();
  const openHelp = useContext(HelpContext);
  const { kind, id } = item;
  const anchor = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      anchors.set(id, node);
      return () => {
        if (anchors.get(id) === node) anchors.delete(id);
      };
    },
    [anchors, id],
  );
  const onCitation = useMemo(
    () =>
      kind === "assistant" && sessionId
        ? (ref: string) => {
            const help = helpCitationKey(ref);
            if (help !== undefined && openHelp) openHelp(help);
            else openDocument?.({ sessionId, messageId: id, ref });
          }
        : undefined,
    [kind, id, sessionId, openDocument, openHelp],
  );
  const branch = branchBefore !== undefined && (
    <BranchButton beforeTurnId={branchBefore} takeMessage={kind === "user"} text={item.text} />
  );
  return (
    <article
      ref={kind === "user" ? anchor : undefined}
      data-message-kind={kind}
      aria-label={kind === "assistant" ? t("home.title") : undefined}
      data-nav-highlight={highlighted ? "" : undefined}
      className={`transcript-item ${kind}`}
      data-search-match={match ? "true" : undefined}
    >
      {match && <span className="sr-only">{t("chat.searchMatch")}</span>}
      {reasoningText && (
        <Disclosure className="reasoning" title={t("chat.reasoning")}>
          <pre>{reasoningText}</pre>
        </Disclosure>
      )}
      {item.kind === "user" ? (
        <>
          <strong data-parent-instruction={item.parentSessionId ? "" : undefined}>
            {item.parentSessionId ? t("delegation.instruction") : t("chat.you")}
          </strong>
          {branch}
          <BookmarkButton
            bookmarked={bookmarked}
            disabled={bookmarkDisabled}
            busy={bookmarkBusy}
            onToggle={() => onBookmark(id, !bookmarked)}
          />
          {item.pending && (
            <span role="status" data-message-pending>
              {t("chat.pending")}
            </span>
          )}
          <Markdown text={item.text} sessionId={sessionId} workbenchId={workbenchId} />
          {!!item.images?.length && workbenchId && (
            <TranscriptImages key={workbenchId} workbenchId={workbenchId} paths={item.images} />
          )}
          {detail === "verbose" && (item.usage || item.timestamp !== undefined) && (
            <PromptUsage usage={item.usage} timestamp={item.timestamp} />
          )}
        </>
      ) : (
        <ExternalSourceScope>
          {branch}
          {!item.streaming && <CopyAction text={item.text} response />}
          {item.streaming ? (
            streamingBlocks(item.text).map((block, index) => (
              <Markdown key={String(index)} text={block} sessionId={sessionId} assistantActions streaming />
            ))
          ) : (
            <Markdown
              text={item.text}
              citations={item.citations}
              onCitation={onCitation}
              sessionId={sessionId}
              captureMessageId={id}
              workbenchId={workbenchId}
              assistantActions
            />
          )}
          {!item.streaming && !!item.nextSteps?.length && (
            <fieldset
              className="suggested-next-steps"
              data-first-step-in-composer={previewFirstStep ? "true" : undefined}
              aria-label={t("nextSteps.suggestions")}
              disabled={!onNextStep}
            >
              {item.nextSteps.map((step) => (
                <button key={step} type="button" onClick={() => onNextStep?.(step)}>
                  {step}
                </button>
              ))}
            </fieldset>
          )}
          {item.streaming && <span role="status">{t("chat.streaming")}</span>}
        </ExternalSourceScope>
      )}
    </article>
  );
});
const ToolRow = memo(function ToolRow({
  item,
  detail,
  update,
  approvals,
  question,
  workbenchId,
  sessionId,
  disabled,
  mode,
}: {
  item: ToolItem;
  detail: ChatDetail;
  update: string | undefined;
  approvals: Approval[];
  question: SessionQuestion | undefined;
  workbenchId: string | undefined;
  sessionId: string | undefined;
  disabled: boolean;
  mode: SessionState["mode"];
}) {
  const failed = item.status === "error" || programFailed(item);
  const compactError = detail === "minimal" && failed;
  const completedCommands = compactError
    ? approvals.filter(
        (approval) =>
          approval.decision && (approval.tool === "run_command" || approval.tool === "run_program"),
      )
    : NO_APPROVALS;
  return (
    <article data-message-kind="tool" className="transcript-item tool">
      {(detail === "verbose" || failed) && (
        <ToolDetails
          item={item}
          update={update}
          sessionId={sessionId}
          compactError={compactError}
          approvals={compactError ? completedCommands : undefined}
        />
      )}
      {workbenchId && item.status === "running" && LIVE_PROGRAM_TOOLS.has(item.name) && (
        <RunningCommand workbenchId={workbenchId} item={item} />
      )}
      {item.name === "web_download" && item.status === "ok" && (
        <DownloadCard result={item.preview ?? item.summary ?? ""} />
      )}
      {question && (
        <QuestionCard
          key={question.questionId}
          question={question}
          workbenchId={workbenchId}
          sessionId={sessionId}
          disabled={disabled}
        />
      )}
      {approvals
        .filter((approval) => !completedCommands.includes(approval))
        .map((approval) => (
          <ApprovalCard
            key={approval.approvalId}
            approval={approval}
            completed={item.status !== "running"}
            sessionId={sessionId}
            disabled={disabled}
            mode={mode}
          />
        ))}
    </article>
  );
});
type BudgetRefusal = { needed: number; fixed: number; budget: number; window: number; earlier: number };
/** The figures that VERA's own budget refusal carries; a refusal by the model server carries none. */
function budgetRefusal(params: Extract<Item, { kind: "error" }>["params"]): BudgetRefusal | undefined {
  const { neededTokens, fixedTokens, inputBudgetTokens, contextWindow, earlierMessages } = params ?? {};
  if (
    typeof neededTokens !== "number" ||
    typeof fixedTokens !== "number" ||
    typeof inputBudgetTokens !== "number" ||
    typeof contextWindow !== "number" ||
    typeof earlierMessages !== "number"
  )
    return undefined;
  return {
    needed: neededTokens,
    fixed: fixedTokens,
    budget: Math.max(0, inputBudgetTokens),
    window: contextWindow,
    earlier: earlierMessages,
  };
}
const ErrorRow = memo(function ErrorRow({
  item,
  canRetry,
  retry,
  imageRetry,
  compactSession,
}: {
  item: Extract<Item, { kind: "error" }>;
  canRetry: boolean;
  retry: (images?: string[]) => void;
  imageRetry?: Extract<Item, { kind: "user" }> | undefined;
  compactSession?: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const refusal = item.code === "CONTEXT_LIMIT" ? budgetRefusal(item.params) : undefined;
  const number = new Intl.NumberFormat(i18n.resolvedLanguage ?? i18n.language);
  const figures = refusal && {
    needed: number.format(refusal.needed),
    fixed: number.format(refusal.fixed),
    budget: number.format(refusal.budget),
    window: number.format(refusal.window),
  };
  const [compacting, setCompacting] = useState(false);
  const [compacted, setCompacted] = useState<"none" | "completed" | "unavailable" | "failed">();
  const compact = async () => {
    if (!compactSession || compacting) return;
    setCompacting(true);
    setCompacted(undefined);
    try {
      const { status } = await api.invoke("session.compact", { sessionId: compactSession });
      setCompacted(status);
    } catch {
      setCompacted("failed");
    } finally {
      setCompacting(false);
    }
  };
  return (
    <article data-message-kind="error" className="transcript-item error">
      <ErrorMessage
        error={{
          code: item.code,
          messageKey: item.messageKey,
          params: { ...item.params, ...(item.retryAfter ? { retryAfter: item.retryAfter } : {}) },
        }}
      />
      {item.code === "CONTEXT_LIMIT" && (
        <p role="alert">
          {figures && refusal.fixed >= refusal.budget
            ? t("chat.contextTooSmall", figures)
            : figures && refusal.earlier === 0
              ? t("chat.contextFirstMessage", figures)
              : t("chat.contextAdvice")}
        </p>
      )}
      {item.code === "CONTEXT_LIMIT" && compactSession && (
        <>
          <button
            type="button"
            data-action="compact-session"
            disabled={compacting}
            onClick={() => void compact()}
          >
            {t("advanced.compactNow")}
          </button>
          {compacting && <span role="status">{t("advanced.compacting")}</span>}
          {compacted === "completed" && <span role="status">{t("advanced.compacted.completed")}</span>}
          {compacted === "none" && <span role="status">{t("advanced.compacted.none")}</span>}
          {compacted === "unavailable" && <span role="status">{t("advanced.compacted.unavailable")}</span>}
          {compacted === "failed" && <span role="status">{t("advanced.compacted.failed")}</span>}
        </>
      )}
      {canRetry &&
        (imageRetry?.images ? (
          <ImageRetry paths={imageRetry.images} hasText={!!imageRetry.text.trim()} retry={retry} />
        ) : (
          <button type="button" onClick={() => retry()}>
            {t("settings.retry")}
          </button>
        ))}
    </article>
  );
});
function ToolGroupRow({
  tools,
  updates,
  sessionId,
  workbenchId,
}: {
  tools: ToolItem[];
  updates: Record<string, string>;
  sessionId: string | undefined;
  workbenchId: string | undefined;
}) {
  const { t } = useTranslation();
  const running = tools.find((tool) => tool.status === "running");
  return (
    <div className="transcript-item tool" data-tool-group>
      <Disclosure
        title={
          <>
            {t("chatDetail.operations", { count: tools.length })}
            {running ? ` · ${t("chat.running")} · ${running.name}` : ""}
          </>
        }
      >
        {tools.map((item) => (
          <ToolDetails key={item.id} item={item} update={updates[item.id]} sessionId={sessionId} />
        ))}
      </Disclosure>
      {workbenchId && running && LIVE_PROGRAM_TOOLS.has(running.name) && (
        <RunningCommand workbenchId={workbenchId} item={running} />
      )}
    </div>
  );
}
