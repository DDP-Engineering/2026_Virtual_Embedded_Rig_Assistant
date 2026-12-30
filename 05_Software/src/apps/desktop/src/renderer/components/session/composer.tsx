import { useQuery } from "@tanstack/react-query";
import {
  COMPOSER_IMAGE_ACCEPT,
  type DictationRecordingMode,
  defaultDictationRecordingMode,
  type PromptRole,
  rasterExtension,
  resolvePromptRoles,
  type SessionState,
  type TurnConfiguration,
  WORKBENCH_IMAGE_DRAG,
} from "@vera/shared";
import { ArrowUp, ImagePlus, Square, X } from "lucide-react";
import {
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../api/index.js";
import { insertDictation } from "../../dictation/draft-insertion.js";
import { useComposerDictation } from "../../dictation/use-composer-dictation.js";
import { useAppAdvanced } from "../../hooks/app-advanced.js";
import { useImageModelWarning } from "../../hooks/image-model-warning.js";
import { withMentions } from "../../lib/attachments.js";
import { ErrorMessage } from "../error-message.js";
import { chatModelGroups, modelName, useModelCatalog } from "../model-catalog.js";
import { PermissionPicker } from "../permission-picker.js";
import { roleDefined, roleName, useCustomRoleState } from "../prompt-role-labels.js";
import { useAttachments } from "./attachments.js";
import { draftKeyOf, drafts, draftUpdates } from "./composer-drafts.js";
import { DictationButton, DictationStatus } from "./dictation-button.js";
import { ImageAttachmentChip } from "./image-attachment-chip.js";
import { ReasoningPicker } from "./reasoning-picker.js";
import { RolePicker } from "./role-picker.js";

const turnDrafts = new Map<string, TurnConfiguration>();
function fitHeight(element: HTMLTextAreaElement) {
  element.style.height = "auto";
  element.style.height = `${element.scrollHeight}px`;
}

export type ComposerState = Pick<
  SessionState,
  "mode" | "modelRef" | "status" | "activeTurnId" | "reasoning" | "promptRoles"
> & { hasTurns?: boolean };

export function Composer({
  state,
  disabled,
  draftDisabled = false,
  controlsDisabled = false,
  sendDisabled: sendingLocked = false,
  awaitingSend = false,
  archived = false,
  send,
  stop,
  setModel,
  setMode,
  inspectorControls,
  dictationMode = defaultDictationRecordingMode,
  chatVisible = true,
  waitingForReply = false,
  awaitingMemory = false,
  answeringQuestion = false,
  sessionId,
  workbenchId,
  defaultModelRef,
  nextStepInput,
  nextStepOnTab,
  dropZone,
}: {
  dropZone?: RefObject<HTMLElement | null>;
  inspectorControls?: ReactNode;
  dictationMode?: DictationRecordingMode | undefined;
  chatVisible?: boolean;
  waitingForReply?: boolean;
  awaitingMemory?: boolean;
  answeringQuestion?: boolean;
  sessionId?: string;
  workbenchId?: string;
  defaultModelRef?: string | null | undefined;
  nextStepInput?: Ref<(text: string) => void>;
  nextStepOnTab?: string | undefined;
  state: ComposerState;
  disabled: boolean;
  draftDisabled?: boolean;
  controlsDisabled?: boolean;
  sendDisabled?: boolean;
  awaitingSend?: boolean;
  archived?: boolean;
  send: (text: string, images?: string[], configuration?: TurnConfiguration) => Promise<boolean>;
  stop: () => void;
  setModel: (reference: string | null) => Promise<void>;
  setMode: (mode: SessionState["mode"]) => Promise<void>;
}) {
  const { t } = useTranslation();
  const draftKey = sessionId && workbenchId ? draftKeyOf(workbenchId, sessionId) : undefined;
  const storedDraft = useSyncExternalStore(
    useCallback(
      (notify) => {
        if (!draftKey) return () => {};
        draftUpdates.addEventListener(draftKey, notify);
        return () => draftUpdates.removeEventListener(draftKey, notify);
      },
      [draftKey],
    ),
    () => (draftKey ? turnDrafts.get(draftKey) : undefined),
  );
  const { customRoles, loaded: customRolesLoaded } = useCustomRoleState();
  /** The staged configuration without a custom role deleted since it was staged. */
  const turnDraft = useMemo((): TurnConfiguration | undefined => {
    if (!storedDraft?.role || !customRolesLoaded || roleDefined(storedDraft.role, customRoles))
      return storedDraft;
    const { role: _deleted, ...rest } = storedDraft;
    return rest;
  }, [storedDraft, customRolesLoaded, customRoles]);
  const storeTurnDraft = (value?: TurnConfiguration) => {
    if (!draftKey) return;
    if (value) turnDrafts.set(draftKey, value);
    else turnDrafts.delete(draftKey);
    draftUpdates.dispatchEvent(new Event(draftKey));
  };
  const draft = useRef((draftKey ? drafts.get(draftKey) : undefined) ?? { text: "", revision: 0 });
  const [text, setText] = useState(draft.current.text);
  const shownKey = useRef(draftKey);
  const updateDraft = useCallback((value: string) => {
    if (draft.current.text === value) return;
    draft.current = { text: value, revision: draft.current.revision + 1 };
    setText(value);
    if (!shownKey.current) return;
    if (value) drafts.set(shownKey.current, draft.current);
    else drafts.delete(shownKey.current);
    draftUpdates.dispatchEvent(new Event(shownKey.current));
  }, []);
  useLayoutEffect(() => {
    const sync = () => {
      const saved = draftKey ? drafts.get(draftKey) : undefined;
      if (shownKey.current === draftKey && (saved ? draft.current === saved : !draft.current.text)) return;
      shownKey.current = draftKey;
      draft.current = saved ?? { text: "", revision: draft.current.revision + 1 };
      setText(draft.current.text);
    };
    sync();
    if (!draftKey) return;
    draftUpdates.addEventListener(draftKey, sync);
    return () => draftUpdates.removeEventListener(draftKey, sync);
  }, [draftKey]);
  const [token, setToken] = useState<{ start: number; end: number; query: string }>();
  const [matches, setMatches] = useState<string[]>([]);
  const [moreMatches, setMoreMatches] = useState(false);
  const [selected, setSelected] = useState(0);
  const [completionError, setCompletionError] = useState<unknown>();
  const [savingRole, setSavingRole] = useState<{ role: PromptRole | null }>();
  const [roleError, setRoleError] = useState<unknown>();
  const workbench = useQuery({
    queryKey: ["workbench.active"],
    queryFn: () => api.invoke("workbench.config.get", {}),
  });
  const [reasoningNotice, setReasoningNotice] = useState<HTMLDivElement | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const selection = useRef<{ revision: number; caret: number }>(undefined);
  useLayoutEffect(() => {
    const pending = selection.current;
    selection.current = undefined;
    if (pending && draft.current.revision === pending.revision && input.current?.value === text)
      input.current?.setSelectionRange(pending.caret, pending.caret);
  }, [text]);
  const attachments = useAttachments();
  const attached = sessionId ? (attachments?.list(sessionId) ?? []) : [];
  const imageDraft = sessionId && workbenchId ? attachments?.imageDraft?.(workbenchId, sessionId) : undefined;
  const images = imageDraft?.images ?? [];
  const maxImages = useAppAdvanced("imagesPerMessage");
  const tooManyImages = images.length > maxImages;
  useLayoutEffect(() => {
    const element = input.current;
    if (element && element.value === text) fitHeight(element);
  }, [text]);
  useLayoutEffect(() => {
    const element = input.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      fitHeight(element);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const running = !!state.activeTurnId;
  const selectedModel = turnDraft ? turnDraft.modelRef : state.modelRef;
  const savedReasoning = state.reasoning ?? null;
  const draftModel = selectedModel !== state.modelRef ? selectedModel : undefined;
  const workbenchRole = workbench.data
    ? (resolvePromptRoles(workbench.data.config, customRoles)[0] ?? null)
    : null;
  const ownRole = state.promptRoles ? (state.promptRoles[0] ?? null) : undefined;
  const recordedRole: PromptRole | null =
    ownRole !== undefined
      ? roleDefined(ownRole, customRoles)
        ? ownRole
        : workbenchRole
      : state.hasTurns || !workbench.data
        ? "electronics"
        : workbenchRole;
  const roleChanged = turnDraft?.role !== undefined && turnDraft.role !== recordedRole;
  const reasoningChanged = turnDraft?.reasoning !== undefined && turnDraft.reasoning !== savedReasoning;
  const stagedRole = roleChanged && turnDraft ? { role: turnDraft.role } : {};
  const selectedRole = savingRole ? savingRole.role : roleChanged ? (turnDraft?.role ?? null) : recordedRole;
  const configuration =
    turnDraft && (draftModel !== undefined || reasoningChanged || roleChanged) ? turnDraft : undefined;
  const waitForIdle = running && !!configuration && !answeringQuestion;
  const [sendAfterTurn, setSendAfterTurn] = useState(false);
  const stageSelections = (running && !draftDisabled) || !!turnDraft;
  const submitting = useRef(false);
  const locked = disabled || archived || draftDisabled;
  const suggestion = !locked && !text ? nextStepOnTab : undefined;
  const showsFirstStep = !locked && !!nextStepOnTab && (!text || text === nextStepOnTab);
  const sendingBlocked = locked || sendingLocked || state.status === "awaiting_approval";
  const refocus = useRef(false);
  useEffect(() => {
    if (locked || !refocus.current) return;
    refocus.current = false;
    if (!document.activeElement || document.activeElement === document.body) input.current?.focus();
  }, [locked]);
  const imageLocked = locked || archived || !sessionId || !workbenchId || !attachments?.addImages;
  const dictationEnabled = chatVisible && !locked && !archived;
  const readDraft = useCallback(
    () => ({ revision: draft.current.revision, caret: input.current?.selectionEnd ?? null }),
    [],
  );
  const insert = useCallback(
    (start: ReturnType<typeof readDraft>, transcript: string) => {
      const current = draft.current;
      const next = insertDictation(
        current.text,
        current.revision === start.revision ? start.caret : null,
        transcript,
      );
      if (next.text === current.text) return;
      selection.current = { revision: current.revision + 1, caret: next.caret };
      updateDraft(next.text);
      setToken(undefined);
      setMatches([]);
    },
    [updateDraft],
  );
  const acceptNextStep = useCallback(
    (text: string) => {
      if (locked) return;
      insert(readDraft(), text);
      input.current?.focus();
    },
    [locked, insert, readDraft],
  );
  useImperativeHandle(nextStepInput, () => acceptNextStep, [acceptNextStep]);
  const dictation = useComposerDictation({
    sessionId,
    enabled: dictationEnabled,
    mode: dictationMode,
    readDraft,
    insert,
  });
  function addImages(files: readonly (File | string)[]) {
    if (!imageLocked && sessionId && workbenchId && !submitting.current)
      void attachments?.addImages?.(workbenchId, sessionId, files);
  }
  const form = useRef<HTMLFormElement>(null);
  const dropHandlers = useRef({ over: (_event: DragEvent) => {}, drop: (_event: DragEvent) => {} });
  dropHandlers.current = {
    over: (event) => {
      const data = event.dataTransfer;
      if (!data?.types.some((type) => type === WORKBENCH_IMAGE_DRAG || type === "Files")) return;
      event.preventDefault();
      data.dropEffect = imageLocked || imageDraft?.pending ? "none" : "copy";
    },
    drop: (event) => {
      const data = event.dataTransfer;
      if (!data) return;
      if (data.types.includes(WORKBENCH_IMAGE_DRAG)) {
        event.preventDefault();
        const path = data.getData(WORKBENCH_IMAGE_DRAG);
        const owner = `${workbenchId}/`;
        if (workbenchId && path.startsWith(owner)) addImages([path.slice(owner.length)]);
        return;
      }
      const files = Array.from(data.files);
      if (!files.length) return;
      event.preventDefault();
      addImages(files);
    },
  };
  useEffect(() => {
    const zone = dropZone?.current ?? form.current;
    if (!zone) return;
    const over = (event: DragEvent) => dropHandlers.current.over(event);
    const drop = (event: DragEvent) => dropHandlers.current.drop(event);
    zone.addEventListener("dragover", over);
    zone.addEventListener("drop", drop);
    return () => {
      zone.removeEventListener("dragover", over);
      zone.removeEventListener("drop", drop);
    };
  }, [dropZone]);
  const { providers, subscription, subscriptionModels, catalog, models, connections } = useModelCatalog();
  const { imageModelPending, warnTextOnly } = useImageModelWarning(
    workbenchId,
    sessionId,
    state.modelRef,
    images.length > 0,
    [
      providers.dataUpdatedAt,
      catalog.dataUpdatedAt,
      subscription.dataUpdatedAt,
      subscriptionModels.dataUpdatedAt,
    ],
    draftModel,
  );
  const sendDisabled =
    sendingBlocked ||
    (waitForIdle && sendAfterTurn) ||
    imageDraft?.pending ||
    imageModelPending ||
    tooManyImages ||
    (!text.trim() && !attached.length && !images.length);
  useEffect(() => {
    let cancelled = false;
    setMatches([]);
    setMoreMatches(false);
    setCompletionError(undefined);
    setSelected(0);
    if (!token || locked) return;
    const timer = window.setTimeout(() => {
      void api
        .invoke("workbench.files", { query: token.query })
        .then(({ paths, truncated }) => {
          if (cancelled) return;
          setMatches(paths);
          setMoreMatches(truncated);
        })
        .catch((e) => {
          if (!cancelled) setCompletionError(e);
        });
    }, 150);
    return () => {
      window.clearTimeout(timer);
      cancelled = true;
    };
  }, [token, locked]);
  function detect(value: string, caret: number) {
    const match = /(?:^|\s)@([^\s@]*)$/.exec(value.slice(0, caret));
    setToken(
      match ? { start: caret - (match[1]?.length ?? 0) - 1, end: caret, query: match[1] ?? "" } : undefined,
    );
  }
  function choose(path: string) {
    if (!token) return;
    const value = `${text.slice(0, token.start)}${path} ${text.slice(token.end)}`;
    const caret = token.start + path.length + 1;
    updateDraft(value);
    setToken(undefined);
    setMatches([]);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(caret, caret);
    });
  }
  async function submit() {
    if (sendDisabled || submitting.current) return;
    if (waitForIdle) {
      setSendAfterTurn(true);
      input.current?.focus();
      return;
    }
    if (sessionId && workbenchId && attachments?.imageDraft?.(workbenchId, sessionId).pending) return;
    submitting.current = true;
    dictation.cancel();
    refocus.current = document.activeElement === input.current;
    const submitted = draft.current;
    const sentConfiguration = answeringQuestion ? undefined : configuration;
    const sentDraft = storedDraft;
    const sent = [...attached];
    const sentImages = images.map(({ path }) => path);
    try {
      const message = withMentions(submitted.text, sent);
      const accepted = sentConfiguration
        ? await send(message, sentImages.length ? sentImages : undefined, sentConfiguration)
        : await (sentImages.length ? send(message, sentImages) : send(message));
      if (accepted) {
        if (draftKey && sentConfiguration && turnDrafts.get(draftKey) === sentDraft) storeTurnDraft();
        const unsent = (current: { text: string } | undefined) =>
          current === submitted
            ? ""
            : current?.text.startsWith(submitted.text)
              ? current.text.slice(submitted.text.length).replace(/^\s+/, "")
              : undefined;
        if (draftKey) {
          const current = drafts.get(draftKey);
          const rest = unsent(current);
          if (current && rest !== undefined) {
            if (rest) drafts.set(draftKey, { text: rest, revision: current.revision + 1 });
            else drafts.delete(draftKey);
            draftUpdates.dispatchEvent(new Event(draftKey));
          }
        } else {
          const rest = unsent(draft.current);
          if (rest !== undefined) updateDraft(rest);
        }
        if (sessionId && sent.length) attachments?.clear(sessionId, sent);
        if (sessionId && workbenchId && sentImages.length)
          attachments?.clearImages?.(workbenchId, sessionId, sentImages);
        setToken(undefined);
        input.current?.focus();
      }
    } finally {
      submitting.current = false;
      if (!input.current?.disabled) refocus.current = false;
    }
  }
  const actionSeen = useRef(controlsDisabled);
  useEffect(() => {
    const actionStarted = controlsDisabled && !actionSeen.current;
    actionSeen.current = controlsDisabled;
    if (!sendAfterTurn) return;
    const content = !!text.trim() || attached.length > 0 || images.length > 0;
    if (!content || !configuration || locked || actionStarted) setSendAfterTurn(false);
    else if (running || dictation.phase !== "idle") return;
    else if (state.status !== "idle") setSendAfterTurn(false);
    else if (!sendDisabled && !submitting.current) {
      setSendAfterTurn(false);
      void submit();
    }
  });
  return (
    <div className="composer">
      {sessionId && (attached.length > 0 || images.length > 0) && (
        <ul className="composer-attachments" aria-label={t("chat.attachments")}>
          {images.map((image) => (
            <ImageAttachmentChip
              key={image.path}
              image={image}
              remove={() => {
                if (workbenchId) attachments?.clearImages?.(workbenchId, sessionId, [image.path]);
                input.current?.focus();
              }}
            />
          ))}
          {attached.map((path) => (
            <li key={path} className="attachment-chip" data-attachment={path} title={path}>
              <span>{path.split("/").at(-1)}</span>
              <button
                type="button"
                aria-label={t("chat.removeAttachment", { path })}
                onClick={() => {
                  attachments?.remove(sessionId, path);
                  input.current?.focus();
                }}
              >
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {warnTextOnly && (
        <p className="composer-image-warning" role="status">
          {t("chat.imagesTextOnly")}
        </p>
      )}
      {imageDraft?.error !== undefined && <ErrorMessage error={imageDraft.error} />}
      {(tooManyImages || (imageDraft?.full && images.length >= maxImages)) && (
        <p role="alert">{t("chat.imagesLimit", { count: maxImages })}</p>
      )}
      <div ref={setReasoningNotice} className="composer-reasoning-notice" />
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="sr-only" htmlFor="chat-message">
          {t("chat.message")}
        </label>
        <div className="composer-input" data-inline-next-step={showsFirstStep ? "true" : undefined}>
          <textarea
            id="chat-message"
            ref={input}
            rows={1}
            placeholder={
              suggestion ??
              (sessionId && selectedRole
                ? t("chat.messagePlaceholderRole", { role: roleName(t, selectedRole, customRoles) })
                : t("chat.messagePlaceholder"))
            }
            data-next-step={suggestion ? "true" : undefined}
            aria-label={t("chat.message")}
            aria-description={suggestion ? t("nextSteps.acceptWithTab", { suggestion }) : undefined}
            aria-autocomplete="list"
            aria-controls={matches.length ? "path-completions" : undefined}
            aria-activedescendant={matches.length ? `path-option-${selected}` : undefined}
            value={text}
            disabled={locked}
            onChange={(e) => {
              updateDraft(e.target.value);
              detect(e.target.value, e.target.selectionStart);
            }}
            onClick={(e) => detect(text, e.currentTarget.selectionStart)}
            onPaste={(event) => {
              const files = Array.from(event.clipboardData.files).filter(
                (file) => file.type.startsWith("image/") || rasterExtension(file.name),
              );
              if (!files.length || event.clipboardData.getData("text/plain")) return;
              event.preventDefault();
              addImages(files);
            }}
            onKeyUp={(e) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
                detect(text, e.currentTarget.selectionStart);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (matches.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                e.preventDefault();
                setSelected((n) => (n + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
              } else if (matches.length && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
                e.preventDefault();
                const path = matches[selected];
                if (path) choose(path);
              } else if (
                e.key === "Tab" &&
                suggestion &&
                !e.currentTarget.value &&
                !e.shiftKey &&
                !e.altKey &&
                !e.ctrlKey &&
                !e.metaKey
              ) {
                e.preventDefault();
                acceptNextStep(suggestion);
              } else if (e.key === "Escape" && token) {
                e.preventDefault();
                e.stopPropagation();
                setToken(undefined);
                setMatches([]);
              } else if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                // A key held since the previous control must not send a message that VERA put into the box.
                if (!e.repeat) void submit();
              }
            }}
          />
          {suggestion && (
            <button
              className="composer-next-step-key"
              type="button"
              tabIndex={-1}
              aria-label={t("nextSteps.insertSuggestion")}
              onClick={() => acceptNextStep(suggestion)}
            >
              <kbd>{t("nextSteps.tabKey")}</kbd>
            </button>
          )}
        </div>
        {matches.length > 0 && (
          <div id="path-completions" role="listbox" aria-label={t("chat.paths")} className="path-completions">
            {matches.map((path, index) => (
              <div
                id={`path-option-${index}`}
                role="option"
                aria-selected={selected === index}
                key={path}
                tabIndex={-1}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(path)}
                >
                  {path}
                </button>
              </div>
            ))}
          </div>
        )}
        {matches.length > 0 && moreMatches && (
          <p className="muted path-completions-more" data-path-more>
            {t("chat.morePaths")}
          </p>
        )}
        {completionError !== undefined && <ErrorMessage error={completionError} />}
        {roleError !== undefined && <ErrorMessage error={roleError} />}
        <div className="composer-controls">
          {sessionId && (
            <RolePicker
              role={selectedRole}
              customRoles={customRoles}
              disabled={locked || awaitingSend || controlsDisabled || !!savingRole}
              change={(role) => {
                setRoleError(undefined);
                if (stageSelections) {
                  storeTurnDraft(
                    draftModel === undefined && !reasoningChanged && role === recordedRole
                      ? undefined
                      : { ...(turnDraft ?? { modelRef: state.modelRef }), role },
                  );
                  return;
                }
                setSavingRole({ role });
                void api
                  .invoke("session.role.set", { sessionId, role })
                  .catch(setRoleError)
                  .finally(() => setSavingRole(undefined));
              }}
            />
          )}
          <label>
            <span className="sr-only">{t("chat.model")}</span>
            <select
              aria-label={t("chat.model")}
              data-model-picker
              disabled={locked || awaitingSend || controlsDisabled}
              value={selectedModel ?? ""}
              onChange={(e) => {
                const modelRef = e.target.value || null;
                if (!stageSelections) void setModel(modelRef);
                else
                  storeTurnDraft(
                    modelRef === state.modelRef && !roleChanged ? undefined : { modelRef, ...stagedRole },
                  );
              }}
            >
              <option value="">
                {defaultModelRef
                  ? t("chat.defaultModelNamed", { model: modelName(defaultModelRef, models) })
                  : t("chat.defaultModelShort")}
              </option>
              {selectedModel && !models.some((m) => m.reference === selectedModel) && (
                <option value={selectedModel}>
                  {selectedModel.startsWith("chatgpt/") && subscription.data?.connected === false
                    ? t("chat.modelUnavailable", { model: selectedModel })
                    : selectedModel}
                </option>
              )}
              {chatModelGroups(models, connections, t).map(({ id, label, options }) => (
                <optgroup key={id} label={label}>
                  {options.map(({ reference, label }) => (
                    <option key={reference} value={reference}>
                      {label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {sessionId && (
            <ReasoningPicker
              sessionId={sessionId}
              state={state}
              disabled={disabled || archived || awaitingSend || controlsDisabled}
              draftModel={draftModel}
              draftReasoning={turnDraft?.reasoning}
              stageReasoning={
                stageSelections
                  ? (reasoning) =>
                      storeTurnDraft(
                        draftModel === undefined && reasoning === savedReasoning && !roleChanged
                          ? undefined
                          : { modelRef: selectedModel, reasoning, ...stagedRole },
                      )
                  : undefined
              }
              catalogVersion={subscriptionModels.dataUpdatedAt + providers.dataUpdatedAt}
              noticeHost={reasoningNotice}
            />
          )}
          <PermissionPicker
            mode={state.mode}
            disabled={disabled || controlsDisabled}
            change={setMode}
            workbenchId={workbenchId}
          />
          <div className="composer-tools">
            {inspectorControls}
            {sessionId && (
              <DictationButton dictation={dictation} disabled={!dictationEnabled} mode={dictationMode} />
            )}
            {sessionId && workbenchId && attachments?.addImages && (
              <>
                <input
                  ref={picker}
                  type="file"
                  accept={COMPOSER_IMAGE_ACCEPT}
                  multiple
                  hidden
                  onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = "";
                    addImages(files);
                    input.current?.focus();
                  }}
                />
                <button
                  type="button"
                  disabled={imageLocked || imageDraft?.pending}
                  onClick={() => picker.current?.click()}
                  title={t("chat.attachImage")}
                  aria-label={t("chat.attachImage")}
                >
                  <ImagePlus aria-hidden="true" />
                </button>
              </>
            )}
            <button className="send-control" type="submit" data-action="send-message" disabled={sendDisabled}>
              <ArrowUp aria-hidden="true" />
              <span className="sr-only">{t("chat.send")}</span>
            </button>
            {running && (
              <button
                type="button"
                data-action="stop-session"
                disabled={disabled || controlsDisabled}
                onClick={() => {
                  setSendAfterTurn(false);
                  stop();
                  input.current?.focus();
                }}
              >
                <Square aria-hidden="true" />
                <span className="sr-only">{t("chat.stop")}</span>
              </button>
            )}
          </div>
        </div>
        {(waitForIdle || sendAfterTurn) && (
          <p role="status" data-next-turn-send={sendAfterTurn ? "held" : undefined}>
            {sendAfterTurn ? t("chat.nextTurnSendHeld") : t("chat.nextTurnSettingsWaiting")}
          </p>
        )}
        {sendAfterTurn && (
          <button
            type="button"
            data-action="cancel-next-turn-send"
            onClick={() => {
              setSendAfterTurn(false);
              input.current?.focus();
            }}
          >
            {t("chat.nextTurnSendCancel")}
          </button>
        )}
      </form>
      {(providers.isError || catalog.isError) && (
        <>
          <ErrorMessage error={providers.error ?? catalog.error} />
          <button
            type="button"
            onClick={() => {
              void providers.refetch();
              void catalog.refetch();
            }}
          >
            {t("settings.retry")}
          </button>
        </>
      )}
      <DictationStatus
        dictation={dictation}
        running={running}
        awaitingApproval={state.status === "awaiting_approval"}
        awaitingMemory={awaitingMemory}
        waitingTurnId={waitingForReply ? state.activeTurnId : null}
      />
    </div>
  );
}
