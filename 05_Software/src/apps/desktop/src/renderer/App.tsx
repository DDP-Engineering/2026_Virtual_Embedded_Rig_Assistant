import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type ActivitySessionTarget,
  resolveFileOpenMode,
  type SessionSummary,
  type WorkbenchSnapshot,
} from "@vera/shared";
import { Activity } from "lucide-react";
import {
  Activity as KeepMounted,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { api } from "./api/index.js";
import { ActivityView } from "./components/activity-view.js";
import { useConfirmation } from "./components/confirmation-dialog.js";
import { DocsTab } from "./components/documents/docs-tab.js";
import { DocumentTabs } from "./components/documents/document-tabs.js";
import { GitReview } from "./components/documents/git-review.js";
import { WorkbenchIndexStatus } from "./components/documents/index-status.js";
import { DocumentViewerProvider } from "./components/documents/viewer-context.js";
import { ErrorMessage, OPEN_PROVIDERS } from "./components/error-message.js";
import { HelpContext, HelpView } from "./components/help.js";
import {
  clearedLibraryFilters,
  initialLibraryState,
  type LibraryState,
  libraryStateKey,
} from "./components/plugin-library.js";
import { Plugins } from "./components/plugins.js";
import { RunsTab } from "./components/runs-tab.js";
import { ArtifactsTab } from "./components/session/artifacts-tab.js";
import { type Attachments, AttachmentsContext } from "./components/session/attachments.js";
import { BookmarksTab } from "./components/session/bookmarks-tab.js";
import { ChangesTab } from "./components/session/changes-tab.js";
import { restoreWithdrawnText } from "./components/session/composer-drafts.js";
import { ContextTab } from "./components/session/context-tab.js";
import { PlanTab } from "./components/session/plan-tab.js";
import { SessionBookmarksProvider } from "./components/session/session-bookmarks.js";
import { SessionList } from "./components/session/session-list.js";
import { SessionWorkspace } from "./components/session/workspace.js";
import { useSettingsSections } from "./components/settings-sections.js";
import { Shell } from "./components/shell.js";
import { UpdateBanner } from "./components/updates.js";
import { Workbench } from "./components/workbench.js";
import type { ConfigSection } from "./components/workbench-config-form.js";
import { WorkbenchCreate } from "./components/workbench-create.js";
import { WorkbenchEditor } from "./components/workbench-editor.js";
import { WorkbenchNavigation } from "./components/workbench-navigation.js";
import { useImageDrafts } from "./hooks/image-drafts.js";
import { SessionViewProvider } from "./hooks/session-view.js";
import { usePreferences } from "./hooks/use-preferences.js";
import { useRunPresentation } from "./hooks/use-run-presentation.js";
import { useSessionActivity } from "./hooks/use-session-activity.js";
import { ATTACHMENT_LIMIT, addAttachment } from "./lib/attachments.js";
import { removeTabs } from "./lib/document-tabs-store.js";
import { screenHelpPage } from "./lib/help-pages.js";
import { playNotificationSound } from "./lib/notification-sound.js";
import { globalShortcutBlocked, ShortcutContext, shortcutCommand } from "./lib/shortcuts.js";

// Loaded on first open, not at start (D4): Settings and its panels, and the terminal with xterm.
const Settings = lazy(() =>
  import("./components/settings.js").then(({ Settings }) => ({ default: Settings })),
);
const TerminalTab = lazy(() =>
  import("./components/terminal-tab.js").then(({ TerminalTab }) => ({ default: TerminalTab })),
);
/** The folder of the workbench open when VERA last ran; the next start reopens it (F9). */
const LAST_WORKBENCH_KEY = "vera.workbench.last";

export function App() {
  const { t } = useTranslation();
  const { confirm, confirmation } = useConfirmation();
  const [settings, setSettings] = useState(false);
  const [plugins, setPlugins] = useState(false);
  /** The open help page; Help is a detour like Plugins, so hidden drafts survive it. */
  const [help, setHelp] = useState<string>();
  const [newWorkbench, setNewWorkbench] = useState(false);
  const [editor, setEditor] = useState<WorkbenchSnapshot>();
  const [editorRequest, setEditorRequest] = useState<{ section: ConfigSection }>();
  const [createdCount, setCreatedCount] = useState(0);
  const [createFolder, setCreateFolder] = useState<{ path: string; request: number }>();
  const editorDirty = useRef(false);
  const attentionNavigation = useRef(false);
  const editorOrigin = useRef<HTMLElement | null>(null);
  const restoreEditorFocus = useRef(false);
  const setEditorDirty = useCallback((dirty: boolean) => {
    editorDirty.current = dirty;
  }, []);
  const settingsDirty = useRef(false);
  const setSettingsDirty = useCallback((dirty: boolean) => {
    settingsDirty.current = dirty;
  }, []);
  const confirmDiscard = useCallback(
    () => confirm({ title: t("projects.discardChanges"), accept: t("projects.discard") }),
    [confirm, t],
  );
  /**
   * False when the engineer keeps unsaved workbench editor or Settings page edits instead of navigating away
   * (REQ-UX-6a1c936e). Confirming discards once the page with the draft unmounts; its unmount reports it
   * clean, so a navigation that does not happen after all (a cancelled folder picker) keeps the guard.
   */
  const leaveEditor = useCallback(
    () =>
      !attentionNavigation.current && ((!editorDirty.current && !settingsDirty.current) || confirmDiscard()),
    [confirmDiscard],
  );
  /** Help is a detour that keeps the workbench editor mounted, but it unmounts a Settings page. */
  const leaveSettings = useCallback(() => !settingsDirty.current || confirmDiscard(), [confirmDiscard]);
  const openEditor = useCallback((value: WorkbenchSnapshot, section?: ConfigSection) => {
    editorOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditorRequest(section ? { section } : undefined);
    setEditor(value);
  }, []);
  const closeEditor = useCallback(() => {
    restoreEditorFocus.current = true;
    setEditor(undefined);
  }, []);
  useEffect(() => {
    if (editor || !restoreEditorFocus.current) return;
    restoreEditorFocus.current = false;
    const origin = editorOrigin.current;
    editorOrigin.current = null;
    // A menu item that opened the editor is gone once its menu closed; fall back to the overview Edit.
    if (origin && origin !== document.body && origin.isConnected && origin.getClientRects().length > 0)
      origin.focus();
    else document.querySelector<HTMLElement>('[data-action="edit-workbench-overview"]')?.focus();
  }, [editor]);
  const [section, setSettingsSection] = useState("appearance");
  /** Another Settings page asks first while the open one has unsaved changes. */
  const setSection = useCallback(
    async (next: string) => {
      if (next === section) return true;
      if (!(await leaveEditor())) return false;
      setSettingsSection(next);
      return true;
    },
    [section, leaveEditor],
  );
  useEffect(() => {
    const main = document.getElementById("main-content");
    if (settings && section && main) main.scrollTop = 0;
  }, [section, settings]);
  const client = useQueryClient();
  const [chat, setChat] = useState(false);
  const [activeSession, setActiveSession] = useState<string>();
  const operationBusy = useRef(false);
  const [sessionPending, setSessionPending] = useState(false);
  const [notificationToken, setNotificationToken] = useState<string>();
  const [activityOpen, setActivityOpen] = useState(false);
  const sessionActivity = useSessionActivity();
  const [linkedTranscript, setLinkedTranscript] = useState<{
    sessionId: string;
    workbenchId: string | undefined;
    questionId: string | undefined;
  }>();
  const [composerFocus, setComposerFocus] = useState<{ id: string; request: number; quiet?: boolean }>();
  const composerFocusSequence = useRef(0);
  // Docs tree entries attached to each session's next message (TASK-2fef1397).
  const [attached, setAttached] = useState<Record<string, readonly string[]>>({});
  const [sessionError, setSessionError] = useState<unknown>();
  const [sessionErrorAt, setSessionErrorAt] = useState<"list" | "navigation">("navigation");
  const bench = useQuery({
    queryKey: ["workbench.active"],
    queryFn: () => api.invoke("workbench.config.get", {}),
    retry: false,
  });
  const benchId = bench.data?.config.id;
  const benchFolder = bench.data?.folder;
  const indexLease = bench.data?.indexLease;
  const [filesRequest, setFilesRequest] = useState<{ indexLease: number; sequence: number }>();
  const [planRequest, setPlanRequest] = useState<ActivitySessionTarget & { sequence: number }>();
  const chatShown = chat && !settings && !plugins && !newWorkbench && !editor && help === undefined;
  const shownSessionId = chatShown ? activeSession : undefined;
  const shownSession = useMemo<ActivitySessionTarget | undefined>(
    () =>
      benchFolder && benchId && shownSessionId
        ? { folder: benchFolder, workbenchId: benchId, sessionId: shownSessionId }
        : undefined,
    [benchFolder, benchId, shownSessionId],
  );
  useEffect(() => {
    void api.invoke("session.view.set", { session: shownSession ?? null }).catch(() => {});
  }, [shownSession]);
  const openPlan = useCallback(() => {
    if (!shownSession) return;
    setPlanRequest((last) => ({
      ...shownSession,
      sequence: (last?.sequence ?? 0) + 1,
    }));
  }, [shownSession]);
  useRunPresentation(benchId);
  const readOnly = bench.data?.readOnly ?? false;
  const benchFailure = bench.isError && (bench.error as { code?: string }).code !== "NOT_FOUND";

  useEffect(() => {
    if (editor && editor.config.id !== benchId) setEditor(undefined);
  }, [benchId, editor]);
  const sessions = useQuery({
    queryKey: ["session.list", benchId],
    queryFn: () => api.invoke("session.list", { workbenchId: benchId }),
    enabled: !!benchId,
    refetchInterval: 2000,
  });
  const changed = useCallback(() => {
    void client.invalidateQueries({ queryKey: ["session.list"] });
    void client.invalidateQueries({ queryKey: ["session.search"] });
  }, [client]);
  useEffect(() => {
    if (!benchId) return;
    return api.subscribe("workbench", benchId, (event) => {
      if (event.type === "session.delegations.changed")
        void client.invalidateQueries({ queryKey: ["session.list", benchId] });
    });
  }, [benchId, client]);
  const selected = sessions.data?.find(({ id }) => id === activeSession);
  const benchChanged = useCallback(
    (active?: WorkbenchSnapshot, configOnly = false) => {
      if (!configOnly) {
        setLinkedTranscript(undefined);
        if (active) {
          // A copied workbench can reuse the stored id, but its Files data belongs to the old folder.
          client.removeQueries({
            predicate: ({ queryKey: [channel, owner] }) =>
              owner === active.config.id &&
              typeof channel === "string" &&
              (channel.startsWith("docs.") || channel === "downloads.list"),
          });
        }
        setNewWorkbench(false);
        setPlugins(false);
        setHelp(undefined);
        setActiveSession(undefined);
        setChat(false);
      }
      client.setQueryData(["workbench.active"], active ?? null);
      changed();
    },
    [client, changed],
  );
  /**
   * After the active workbench closes only what belonged to it goes (its session and chat). A page
   * the user opened while the close was pending, such as New Workbench or Plugins, stays open.
   */
  const benchClosed = useCallback(() => {
    // A workbench the engineer closed is not reopened at the next start.
    try {
      localStorage.removeItem(LAST_WORKBENCH_KEY);
    } catch {
      /* Disabled storage. */
    }
    setLinkedTranscript(undefined);
    setActiveSession(undefined);
    setChat(false);
    client.setQueryData(["workbench.active"], null);
    changed();
  }, [client, changed]);
  const recent = useQuery({
    queryKey: ["workbench.recent"],
    queryFn: () => api.invoke("workbench.recent", {}),
  });
  useEffect(
    () =>
      api.subscribe("app", (event) => {
        if (event.type === "session.notification.clicked") setNotificationToken(event.token);
        else if (event.type === "session.notification.sound") void playNotificationSound(event.sound);
        else if (event.type !== "provider.test.step" && event.type !== "plugins.provision.progress")
          void client.invalidateQueries({ queryKey: ["workbench.recent"] });
      }),
    [client],
  );
  const activeWorkbench = useMemo(() => {
    const folder = bench.data?.folder ?? recent.data?.find((entry) => entry.id === benchId)?.folder;
    return bench.data && folder ? { ...bench.data, folder, readOnly } : undefined;
  }, [bench.data, benchId, recent.data, readOnly]);
  /**
   * Shows a session of the shown workbench, or of `workbenchId` when the caller has just brought that one
   * forward; callers have already confirmed leaving a dirty editor.
   */
  const openSession = useCallback(
    (id: string, linked = false, workbenchId = benchId, questionId?: string) => {
      setLinkedTranscript(linked ? { sessionId: id, workbenchId, questionId } : undefined);
      setComposerFocus(undefined);
      setActiveSession(id);
      setChat(true);
      setPlugins(false);
      setHelp(undefined);
      setNewWorkbench(false);
      setSettings(false);
      setEditor(undefined);
      if (workbenchId)
        try {
          localStorage.setItem(`vera.session.${workbenchId}`, id);
        } catch {
          /* Disabled storage. */
        }
    },
    [benchId],
  );
  const select = useCallback(
    async (id: string) => {
      if (!(await leaveEditor())) return;
      openSession(id);
      // A chosen session is read and answered: typing goes to its message box, not the list row.
      // Quiet: a session showing one of its documents keeps that tab.
      setComposerFocus({ id, request: ++composerFocusSequence.current, quiet: true });
    },
    [leaveEditor, openSession],
  );
  const clearLinkedTranscript = useCallback((id: string) => {
    setLinkedTranscript((current) => (current?.sessionId === id ? undefined : current));
  }, []);
  const selectLinkedSession = useCallback(
    async (id: string) => {
      if (await leaveEditor()) openSession(id, true);
    },
    [leaveEditor, openSession],
  );
  useEffect(() => {
    if (!benchId || !sessions.data) return;
    if (activeSession && sessions.data.some((s) => s.id === activeSession)) return;
    // A session opened in a workbench just brought forward may be newer than its cached list.
    if (activeSession && sessions.isFetching) return;
    let remembered: string | null = null;
    try {
      remembered = localStorage.getItem(`vera.session.${benchId}`);
    } catch {
      /* Disabled storage. */
    }
    const id = sessions.data.find((s) => s.id === remembered)?.id ?? sessions.data[0]?.id;
    setActiveSession(id);
  }, [benchId, sessions.data, sessions.isFetching, activeSession]);
  const operation = useCallback(
    /** `at` places a failure: a session list action shows it above the rows it acted on. */
    async (action: () => Promise<void>, at: "list" | "navigation" = "navigation") => {
      if (operationBusy.current) return false;
      operationBusy.current = true;
      setSessionPending(true);
      setSessionError(undefined);
      try {
        await action();
        changed();
        return true;
      } catch (e) {
        setSessionErrorAt(at);
        setSessionError(e);
        return false;
      } finally {
        operationBusy.current = false;
        setSessionPending(false);
      }
    },
    [changed],
  );
  // F9: a start reopens the workbench that was open when VERA last ran, and its last session.
  const lastFolder = activeWorkbench?.folder;
  useEffect(() => {
    if (!lastFolder) return;
    try {
      localStorage.setItem(LAST_WORKBENCH_KEY, lastFolder);
    } catch {
      /* Disabled storage. */
    }
  }, [lastFolder]);
  /** A page the engineer opened while the start was reopening the workbench; it stays shown. */
  const otherPage = useRef(false);
  otherPage.current = settings || plugins || help !== undefined || newWorkbench || !!editor;
  const restoreStarted = useRef(false);
  const [restoreChat, setRestoreChat] = useState(false);
  useEffect(() => {
    if (restoreStarted.current || bench.isPending || !recent.data) return;
    restoreStarted.current = true;
    if (bench.data || benchFailure) return;
    let folder: string | null = null;
    try {
      folder = localStorage.getItem(LAST_WORKBENCH_KEY);
    } catch {
      /* Disabled storage. */
    }
    // Only a listed workbench whose folder is still there; a missing one stays listed for removal.
    const entry = recent.data.find((row) => row.folder === folder && !row.missing);
    if (!entry) return;
    void operation(async () => {
      const opened = await api.invoke("workbench.open", { folder: entry.folder }).catch(() => undefined);
      // A workbench the engineer opened meanwhile stays the shown one.
      if (!opened || client.getQueryData(["workbench.active"])) return;
      benchChanged(opened, true);
      if (!otherPage.current) setRestoreChat(true);
      await recent.refetch();
    });
  }, [
    bench.isPending,
    bench.data,
    benchFailure,
    recent.data,
    recent.refetch,
    operation,
    client,
    benchChanged,
  ]);
  useEffect(() => {
    if (!restoreChat || !benchId || !sessions.data) return;
    // Waits for the effect above that selects the remembered session.
    if (sessions.data.length > 0 && !activeSession) return;
    setRestoreChat(false);
    if (!activeSession || otherPage.current) return;
    setChat(true);
    setComposerFocus({ id: activeSession, request: ++composerFocusSequence.current, quiet: true });
  }, [restoreChat, benchId, sessions.data, activeSession]);
  const showVerifiedSession = useCallback(
    (target: { workbench: WorkbenchSnapshot; sessionId: string }, questionId?: string) => {
      if (target.workbench.folder !== bench.data?.folder || target.workbench.config.id !== benchId)
        benchChanged(target.workbench);
      openSession(target.sessionId, true, target.workbench.config.id, questionId);
    },
    [bench.data?.folder, benchId, benchChanged, openSession],
  );
  const navigateToAttention = useCallback(
    async (action: () => Promise<void>) => {
      if (operationBusy.current || !(await leaveEditor())) return;
      attentionNavigation.current = true;
      try {
        await operation(action);
      } finally {
        attentionNavigation.current = false;
      }
    },
    [leaveEditor, operation],
  );
  const openActivitySession = useCallback(
    async (target: ActivitySessionTarget & { completionId?: string }, questionId?: string) => {
      let opened = false;
      await navigateToAttention(async () => {
        const result = await api.invoke("session.activity.open", target);
        if (!result) return;
        setActivityOpen(false);
        showVerifiedSession(result, questionId);
        opened = true;
        void recent.refetch();
      });
      return opened;
    },
    [navigateToAttention, recent.refetch, showVerifiedSession],
  );
  useEffect(() => {
    if (!notificationToken || activityOpen || sessionPending || operationBusy.current) return;
    setNotificationToken(undefined);
    void navigateToAttention(async () => {
      const target = await api.invoke("session.notification.open", { token: notificationToken });
      if (target) showVerifiedSession(target, target.questionId);
    });
  }, [notificationToken, activityOpen, sessionPending, navigateToAttention, showVerifiedSession]);
  /** Creates (or reuses an empty) session and opens it; `then` receives its id. */
  const createWith = useCallback(
    async (then?: (id: string) => void) => {
      if (!benchId || readOnly || sessionPending || !(await leaveEditor())) return;
      void operation(async () => {
        const session = await api.invoke("session.create", { workbenchId: benchId, reuseEmpty: true });
        client.setQueryData<SessionSummary[]>(["session.list", benchId], (old) => [
          session,
          ...(old ?? []).filter((row) => row.id !== session.id),
        ]);
        openSession(session.id);
        setComposerFocus({ id: session.id, request: ++composerFocusSequence.current });
        then?.(session.id);
      }).catch(() => {});
    },
    [benchId, readOnly, sessionPending, openSession, operation, client, leaveEditor],
  );
  const create = useCallback(() => createWith(), [createWith]);
  const { imageDraft, addImages, clearImages } = useImageDrafts();
  const activeRow = sessions.data?.find((row) => row.id === activeSession);
  const imageSessionLocked =
    activeRow?.archived ||
    activeRow?.status === "awaiting_approval" ||
    (!!benchId && !!activeSession && imageDraft(benchId, activeSession).pending);
  const attachToChat = useCallback(
    async (add: (id: string) => void) => {
      if (!activeSession) return createWith(add);
      if (!(await leaveEditor())) return;
      add(activeSession);
      openSession(activeSession);
      setComposerFocus({ id: activeSession, request: ++composerFocusSequence.current });
    },
    [activeSession, createWith, leaveEditor, openSession],
  );
  const attachments = useMemo<Attachments>(
    () => ({
      imageDraft,
      addImages,
      clearImages,
      attachImage:
        benchId && !readOnly && !imageSessionLocked
          ? (path) => attachToChat((id) => void addImages(benchId, id, [path]))
          : undefined,
      list: (id) => attached[id] ?? [],
      remove: (id, path) =>
        setAttached((all) => ({ ...all, [id]: (all[id] ?? []).filter((p) => p !== path) })),
      clear: (id, paths) =>
        setAttached((all) => ({ ...all, [id]: (all[id] ?? []).filter((p) => !paths.includes(p)) })),
      full: !!activeSession && (attached[activeSession]?.length ?? 0) >= ATTACHMENT_LIMIT,
      // A chat opens to take the entry: the active session's, or a new or reused empty one.
      attach:
        benchId && !readOnly
          ? (path) =>
              attachToChat((id) =>
                setAttached((all) => ({ ...all, [id]: addAttachment(all[id] ?? [], path) })),
              )
          : undefined,
    }),
    [
      attached,
      activeSession,
      benchId,
      readOnly,
      attachToChat,
      imageDraft,
      addImages,
      clearImages,
      imageSessionLocked,
    ],
  );
  const focusHeading = useCallback((node: HTMLHeadingElement | null) => node?.focus(), []);
  const info = useQuery({ queryKey: ["app.info"], queryFn: () => api.getAppInfo() });
  const { snapshot, mutation } = usePreferences(info.data?.locale ?? "en");
  const [settingsSaveSection, setSettingsSaveSection] = useState<string>();
  const emptyCanvas =
    !settings &&
    !plugins &&
    help === undefined &&
    !newWorkbench &&
    !activeWorkbench &&
    !bench.isPending &&
    !benchFailure &&
    !info.isPending &&
    !snapshot.isPending &&
    !info.isError &&
    !snapshot.isError;
  // First run, or every provider removed: the empty screen says what is missing.
  const noModel = !!snapshot.data && !snapshot.data.settings.defaultModel;
  const sections = useSettingsSections();

  /** False when the engineer stays; opening Settings while it is shown leaves nothing, so it never asks. */
  const navigate = useCallback(
    async (value: boolean, nextSection?: string) => {
      if (value && settings && nextSection !== undefined) return setSection(nextSection);
      if (!value && (plugins || help !== undefined)) {
        if (!(await leaveSettings())) return false;
        setPlugins(false);
        setHelp(undefined);
        return true;
      }
      if (!(value && settings) && !(await leaveEditor())) return false;
      if (nextSection !== undefined) setSettingsSection(nextSection);
      setSettings(value);
      setPlugins(false);
      setHelp(undefined);
      setNewWorkbench(false);
      setEditor(undefined);
      // Settings is a detour: leaving it shows the conversation again when one was open.
      if (!value && !settings) setChat(false);
      return true;
    },
    [leaveEditor, leaveSettings, help, plugins, settings, setSection],
  );
  // An error about the model or its credential offers a button to the page that fixes it.
  useEffect(() => {
    const open = () => {
      void navigate(true, "providers");
    };
    window.addEventListener(OPEN_PROVIDERS, open);
    return () => window.removeEventListener(OPEN_PROVIDERS, open);
  }, [navigate]);
  const clearComposerFocus = useCallback(() => setComposerFocus(undefined), []);
  // Documents open as tabs of the chat area, so opening one shows it (TASK-79f6ffd3).
  const revealChat = useCallback(async () => {
    if (!(await leaveEditor())) return;
    setChat(true);
    setSettings(false);
    setPlugins(false);
    setHelp(undefined);
    setNewWorkbench(false);
    setEditor(undefined);
  }, [leaveEditor]);
  const showNewWorkbench = useCallback(async () => {
    if (!(await leaveEditor())) return;
    setNewWorkbench(true);
    setEditor(undefined);
    setSettings(false);
    setPlugins(false);
    setHelp(undefined);
    setChat(false);
  }, [leaveEditor]);
  const showPlugins = async () => {
    if (attentionNavigation.current || (settings && !(await leaveSettings()))) return;
    // Installing a package is a reversible detour; the editor remains its draft owner.
    setPlugins(true);
    setHelp(undefined);
    setSettings(false);
  };
  const browsePlugins = () => {
    client.setQueryData<LibraryState>(libraryStateKey, (current) => ({
      ...(current ?? initialLibraryState),
      ...clearedLibraryFilters,
      page: 1,
    }));
    void showPlugins();
  };
  /** Opens Help as a detour: hidden drafts (New Workbench, the workbench editor) stay mounted. */
  const showHelp = useCallback(
    async (page: string) => {
      if (attentionNavigation.current || !(await leaveSettings())) return;
      setHelp(page);
      setSettings(false);
      setPlugins(false);
    },
    [leaveSettings],
  );
  const helpPage = screenHelpPage({
    help: help !== undefined,
    settings,
    section,
    plugins,
    workbench: newWorkbench || !!editor || !!activeWorkbench,
    chat: chat && !!benchId,
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key !== "F1" || event.ctrlKey || event.metaKey || globalShortcutBlocked(event)) return;
      event.preventDefault();
      void showHelp(helpPage);
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [helpPage, showHelp]);
  const openWorkbench = useCallback(async () => {
    if (sessionPending || !(await leaveEditor())) return;
    void operation(async () => {
      const result = await api.invoke("app.chooseFolder", {});
      if (!result.folder) return;
      const found = await api.invoke("workbench.inspect", { folder: result.folder });
      if (!found.existing) {
        // A plain project folder is not a workbench yet: New Workbench continues with it.
        setCreateFolder((current) => ({ path: found.folder, request: (current?.request ?? 0) + 1 }));
        setNewWorkbench(true);
        setEditor(undefined);
        setSettings(false);
        setPlugins(false);
        setHelp(undefined);
        setChat(false);
        return;
      }
      benchChanged(await api.invoke("workbench.open", { folder: found.folder }));
      setSettings(false);
      await recent.refetch();
    });
  }, [sessionPending, operation, benchChanged, recent.refetch, leaveEditor]);
  const bindings = snapshot.data?.settings.keyboardShortcuts;
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const command = shortcutCommand(event, bindings);
      switch (command) {
        case "settings":
          void navigate(true);
          break;
        case "shortcuts":
          void navigate(true, "shortcuts");
          break;
        case "newSession":
          if (!benchId || readOnly || sessionPending) return;
          void create();
          break;
        case "newWorkbench":
          void showNewWorkbench();
          break;
        case "openWorkbench":
          if (sessionPending) return;
          void openWorkbench();
          break;
        default:
          return;
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [bindings, navigate, create, benchId, readOnly, sessionPending, showNewWorkbench, openWorkbench]);
  const navigation = settings ? (
    <div
      className="settings-tabs"
      role="tablist"
      aria-label={t("settings.title")}
      aria-orientation="vertical"
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const index = sections.findIndex(({ id }) => id === section);
        const next =
          event.key === "ArrowDown"
            ? (index + 1) % sections.length
            : event.key === "ArrowUp"
              ? (index + sections.length - 1) % sections.length
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? sections.length - 1
                  : undefined;
        if (next === undefined) return;
        event.preventDefault();
        const id = sections[next]?.id;
        if (id)
          void setSection(id).then((opened) => {
            if (opened) document.getElementById(`settings-tab-${id}`)?.focus();
          });
      }}
    >
      {sections.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`settings-tab-${id}`}
          data-section={id}
          aria-selected={section === id}
          aria-controls="settings-panel"
          tabIndex={section === id ? 0 : -1}
          onClick={() => setSection(id)}
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  ) : (
    <>
      <WorkbenchNavigation
        entries={recent.data ?? []}
        activeId={benchId}
        activeFolder={bench.data?.folder}
        indexingStatus={
          benchId &&
          indexLease !== undefined && (
            <WorkbenchIndexStatus
              workbenchId={benchId}
              indexLease={indexLease}
              open={() => setFilesRequest((last) => ({ indexLease, sequence: (last?.sequence ?? 0) + 1 }))}
            />
          )
        }
        disabled={sessionPending}
        settingsLoading={!snapshot.data}
        open={async (folder) => {
          const resume = plugins && folder === editor?.folder && folder === activeWorkbench?.folder;
          if (!(await (resume ? leaveSettings() : leaveEditor()))) return false;
          return operation(async () => {
            if (folder !== activeWorkbench?.folder)
              benchChanged(await api.invoke("workbench.open", { folder }));
            setNewWorkbench(false);
            setPlugins(false);
            setHelp(undefined);
            setChat(false);
            if (!resume) setEditor(undefined);
            await recent.refetch();
          });
        }}
        pin={(folder, value) =>
          void operation(async () => {
            await api.invoke("workbench.recent", { pin: { folder, value } });
            await recent.refetch();
          })
        }
        move={(folder, offset) =>
          operation(async () => {
            await api.invoke("workbench.recent", { move: { folder, offset } });
            await recent.refetch();
          })
        }
        edit={async (folder) => {
          if (!(await (folder === editor?.folder ? leaveSettings() : leaveEditor()))) return;
          await operation(async () => {
            const value =
              folder === activeWorkbench?.folder
                ? activeWorkbench
                : await api.invoke("workbench.open", { folder });
            if (value) {
              if (value.indexLease !== indexLease) benchChanged(value);
              setNewWorkbench(false);
              setPlugins(false);
              setHelp(undefined);
              setChat(false);
              openEditor(value);
            }
          });
        }}
        reveal={(folder) =>
          void operation(async () => {
            await api.invoke("workbench.recent", { reveal: folder });
          })
        }
        close={async () => {
          if (!(await leaveEditor())) return;
          await operation(async () => {
            await api.invoke("workbench.close", {});
            benchClosed();
          });
        }}
        openSession={openActivitySession}
        activity={sessionActivity.data}
        stopSession={(id) => {
          // Stop leaves the sidebar usable and the shown workbench and session as they are.
          setSessionError(undefined);
          // Stop withdraws the session's queued messages. Only the shown session's subscription puts
          // their text back in its composer, so for another session the text is read first (U4).
          // A session of a background workbench is out of reach of session.get and of this composer.
          const own = sessionActivity.data?.some(
            (row) => row.workbenchId === benchId && row.sessions.some((session) => session.id === id),
          );
          const queued =
            benchId && own && id !== shownSessionId
              ? api.invoke("session.get", { sessionId: id }).then(
                  ({ snapshot }) =>
                    snapshot.items
                      .flatMap((item) =>
                        item.kind === "user" && item.pending && !item.parentSessionId ? [item.text] : [],
                      )
                      .join("\n\n"),
                  () => "",
                )
              : Promise.resolve("");
          void queued
            .then(() => api.invoke("session.stop", { sessionId: id }))
            .then(
              async () => {
                if (benchId) restoreWithdrawnText(benchId, id, await queued);
                changed();
                void client.invalidateQueries({ queryKey: ["session.activity"] });
              },
              (e) => {
                setSessionErrorAt("navigation");
                setSessionError(e);
              },
            );
        }}
        remove={async (folder) => {
          if (folder === activeWorkbench?.folder && !(await leaveEditor())) return;
          await operation(async () => {
            if (folder === activeWorkbench?.folder) {
              await api.invoke("workbench.close", {});
              benchClosed();
            }
            await api.invoke("workbench.recent", { remove: folder });
            await recent.refetch();
          });
        }}
      >
        {benchId && (
          <SessionList
            key={benchId}
            workbenchId={benchId}
            openLinked={selectLinkedSession}
            sessions={sessions.data ?? []}
            active={activeSession}
            select={select}
            create={create}
            disabled={readOnly || sessionPending}
            error={sessionErrorAt === "list" ? sessionError : undefined}
            rename={(id, title) =>
              operation(async () => {
                await api.invoke("session.rename", { sessionId: id, title });
              }, "list")
            }
            archive={(id, archived) =>
              operation(async () => {
                await api.invoke("session.archive.set", { sessionId: id, archived });
              }, "list")
            }
            move={(id, offset) =>
              operation(async () => {
                await api.invoke("session.move", { workbenchId: benchId, sessionId: id, offset });
                // Refresh before the list is enabled again so focus returns to the moved row.
                await client.invalidateQueries({ queryKey: ["session.list", benchId] });
              }, "list")
            }
            moveDisabled={!snapshot.data}
            remove={(id) =>
              operation(async () => {
                await api.invoke("session.delete", { sessionId: id });
                if (benchId && benchFolder)
                  removeTabs(localStorage, { folder: benchFolder, workbenchId: benchId, sessionId: id });
                if (id === activeSession) {
                  setActiveSession(undefined);
                  try {
                    localStorage.removeItem(`vera.session.${benchId}`);
                  } catch {}
                }
              }, "list")
            }
          />
        )}
      </WorkbenchNavigation>
      {sessions.isError && (
        <>
          <ErrorMessage error={sessions.error} />
          <button type="button" onClick={changed}>
            {t("settings.retry")}
          </button>
        </>
      )}
      {/* A session list action's failure shows above its rows instead (E6). */}
      {sessionError !== undefined && !(benchId && sessionErrorAt === "list") && (
        <ErrorMessage error={sessionError} />
      )}
    </>
  );
  return (
    <ShortcutContext.Provider value={bindings}>
      {confirmation}
      <HelpContext.Provider value={showHelp}>
        <AttachmentsContext.Provider value={attachments}>
          <DocumentViewerProvider
            scope={JSON.stringify([benchFolder, benchId, activeSession])}
            sessionId={activeSession}
            workbenchId={benchId ?? ""}
            workbenchFolder={benchFolder}
            gitLease={bench.data?.config.interface.git_status ? indexLease : undefined}
            reveal={revealChat}
          >
            {/* One session view per window (PERF-05): the chat and its side tabs share one read. */}
            <SessionViewProvider
              key={`${bench.data?.folder ?? ""}/${benchId ?? ""}`}
              workbenchId={benchId}
              // Kept while Settings, Help or Plugins cover the chat, so returning shows it at once
              // instead of reading and folding the whole session again.
              id={benchId ? activeSession : undefined}
              changed={changed}
            >
              <SessionBookmarksProvider
                sessionId={benchId && chatShown ? activeSession : undefined}
                disabled={readOnly || (selected?.archived ?? true)}
              >
                <Shell
                  workbenchId={benchId}
                  panelAvailable={!!benchId && !settings}
                  showFilesRequest={
                    filesRequest?.indexLease === indexLease ? filesRequest?.sequence : undefined
                  }
                  showPlanRequest={
                    planRequest &&
                    planRequest.folder === shownSession?.folder &&
                    planRequest.workbenchId === shownSession.workbenchId &&
                    planRequest.sessionId === shownSession.sessionId
                      ? planRequest.sequence
                      : undefined
                  }
                  visibleTabs={bench.data?.config.interface.right_panel_tabs}
                  configurePanelTabs={
                    activeWorkbench
                      ? async () => {
                          if (!(await leaveEditor())) return;
                          setSettings(false);
                          setNewWorkbench(false);
                          setPlugins(false);
                          setHelp(undefined);
                          setChat(false);
                          openEditor(activeWorkbench, "interface");
                        }
                      : undefined
                  }
                  settings={settings}
                  newSelected={newWorkbench}
                  pluginsSelected={plugins}
                  newWorkbench={showNewWorkbench}
                  openWorkbench={openWorkbench}
                  showPlugins={showPlugins}
                  navigate={navigate}
                  showHelp={() => showHelp("index")}
                  canOpenHelpTab={() => chatShown && !!benchId && !attentionNavigation.current}
                  detour={plugins || help !== undefined}
                  activity={
                    <ActivityView
                      open={activityOpen}
                      setOpen={setActivityOpen}
                      activity={sessionActivity.data}
                      activityError={sessionError ?? sessionActivity.error}
                      workbenches={recent.data}
                      pending={sessionPending}
                      shownSession={shownSession}
                      openSession={openActivitySession}
                    />
                  }
                  navigation={navigation}
                  context={
                    benchId && chatShown ? (
                      <ContextTab workbenchId={benchId} readOnly={readOnly} />
                    ) : undefined
                  }
                  docs={
                    benchId && indexLease !== undefined && !settings ? (
                      <DocsTab
                        key={indexLease}
                        workbenchId={benchId}
                        indexLease={indexLease}
                        gitEnabled={bench.data?.config.interface.git_status ?? false}
                        fileOpenMode={resolveFileOpenMode(
                          snapshot.data?.settings.fileOpenMode,
                          bench.data?.config.interface.file_open_mode,
                        )}
                        readOnly={readOnly}
                        editExclusions={async () => {
                          if (!activeWorkbench || !(await leaveSettings())) return;
                          // Like Edit in the workbench list: the editor replaces the other views.
                          setNewWorkbench(false);
                          setPlugins(false);
                          setHelp(undefined);
                          setChat(false);
                          openEditor(activeWorkbench, "documents");
                        }}
                      />
                    ) : undefined
                  }
                  changes={
                    bench.data?.config.interface.git_status || (benchId && activeSession && chatShown) ? (
                      <>
                        {benchId && bench.data?.config.interface.git_status && indexLease !== undefined && (
                          <GitReview
                            key={`${benchId}:${indexLease}`}
                            workbenchId={benchId}
                            indexLease={indexLease}
                          />
                        )}
                        {benchId && activeSession && chatShown && (
                          <>
                            <ChangesTab workbenchId={benchId} sessionId={activeSession} />
                            <ArtifactsTab workbenchId={benchId} sessionId={activeSession} />
                          </>
                        )}
                      </>
                    ) : undefined
                  }
                  plan={
                    benchId && activeSession && chatShown ? (
                      <PlanTab
                        workbenchId={benchId}
                        sessionId={activeSession}
                        readOnly={readOnly}
                        archived={selected?.archived ?? true}
                      />
                    ) : undefined
                  }
                  bookmarks={
                    benchId && activeSession && chatShown ? (
                      <BookmarksTab
                        sessionId={activeSession}
                        readOnly={readOnly}
                        archived={selected?.archived ?? true}
                      />
                    ) : undefined
                  }
                  runs={
                    benchId && !settings ? (
                      <RunsTab
                        key={benchId}
                        workbenchId={benchId}
                        sessions={sessions.data}
                        currentSessionId={shownSessionId}
                      />
                    ) : undefined
                  }
                  terminal={
                    benchId && !settings ? (
                      <Suspense fallback={null}>
                        <TerminalTab key={benchId} workbenchId={benchId} />
                      </Suspense>
                    ) : undefined
                  }
                >
                  <UpdateBanner
                    onOpen={() => {
                      void navigate(true, "updates");
                    }}
                  />
                  <div
                    className={`page-content${settings ? " settings-content" : ""}`}
                    hidden={chatShown || emptyCanvas}
                    inert={sessionPending && attentionNavigation.current}
                  >
                    <h2
                      hidden={
                        !settings && !plugins && help === undefined && !newWorkbench && !activeWorkbench
                      }
                      className="page-title"
                      key={settings ? "settings" : "welcome"}
                      ref={focusHeading}
                      tabIndex={-1}
                    >
                      {settings
                        ? t("settings.title")
                        : help !== undefined
                          ? t("help.title")
                          : plugins
                            ? t("projects.plugins")
                            : newWorkbench
                              ? t("projects.new")
                              : editor
                                ? t("projects.edit")
                                : t("overview.title")}
                    </h2>
                    {(info.isPending || snapshot.isPending) && (
                      <p role="status" data-i18n="home.loading">
                        {t("home.loading")}
                      </p>
                    )}
                    {benchFailure && <ErrorMessage error={bench.error} />}
                    {(info.isError || snapshot.isError) && (
                      <>
                        <ErrorMessage error={info.error ?? snapshot.error} />
                        <button
                          type="button"
                          onClick={() => {
                            void info.refetch();
                            void snapshot.refetch();
                          }}
                        >
                          {t("settings.retry")}
                        </button>
                      </>
                    )}
                    {settings && snapshot.data && (
                      <Suspense fallback={<p role="status">{t("home.loading")}</p>}>
                        <Settings
                          section={section}
                          snapshot={snapshot.data}
                          info={info.data}
                          saving={mutation.isPending}
                          error={settingsSaveSection === section ? mutation.error : undefined}
                          update={(patch) => {
                            setSettingsSaveSection(section);
                            return mutation.mutateAsync(patch).then(
                              () => true,
                              () => false,
                            );
                          }}
                          dirtyChanged={setSettingsDirty}
                        />
                      </Suspense>
                    )}
                    {/* Stays mounted while hidden so an unsaved draft survives navigation. */}
                    <div hidden={settings || plugins || help !== undefined || !newWorkbench}>
                      <WorkbenchCreate
                        key={createdCount}
                        folder={createFolder}
                        shown={!settings && !plugins && help === undefined && newWorkbench}
                        created={(value) => {
                          setCreatedCount((count) => count + 1);
                          // The folder Open Workbench handed over is used: the next New Workbench starts empty (U7).
                          setCreateFolder(undefined);
                          benchChanged(value);
                          // The next thing a user does with a new workbench is ask something.
                          const workbenchId = value.config.id;
                          void operation(async () => {
                            const session = await api.invoke("session.create", {
                              workbenchId,
                              reuseEmpty: true,
                            });
                            client.setQueryData<SessionSummary[]>(["session.list", workbenchId], (old) => [
                              session,
                              ...(old ?? []).filter((row) => row.id !== session.id),
                            ]);
                            openSession(session.id, false, workbenchId);
                            setComposerFocus({ id: session.id, request: ++composerFocusSequence.current });
                          });
                        }}
                        busy={sessionPending}
                      />
                    </div>
                    {editor && (
                      <WorkbenchEditor
                        key={editor.config.id}
                        browsePlugins={browsePlugins}
                        openMemorySource={(id) => void selectLinkedSession(id)}
                        shown={!settings && !plugins && help === undefined && !newWorkbench}
                        workbench={editor}
                        request={editorRequest}
                        close={closeEditor}
                        dirtyChanged={setEditorDirty}
                        saved={(value) => {
                          benchChanged(value, true);
                          void recent.refetch();
                        }}
                      />
                    )}
                    <div
                      hidden={
                        settings ||
                        plugins ||
                        help !== undefined ||
                        newWorkbench ||
                        !!editor ||
                        !activeWorkbench
                      }
                    >
                      {info.data && snapshot.data && (
                        <Workbench
                          active={activeWorkbench}
                          showIndexDetails={
                            !chat && !settings && !plugins && help === undefined && !newWorkbench && !editor
                          }
                          changed={benchChanged}
                          closed={benchClosed}
                          sessionPending={sessionPending}
                          sessions={sessions.data}
                          sessionsError={sessions.error}
                          retrySessions={() => void sessions.refetch()}
                          edit={() => activeWorkbench && openEditor(activeWorkbench)}
                          selectSession={select}
                        />
                      )}
                    </div>
                    {help !== undefined && !settings && <HelpView page={help} open={setHelp} />}
                    {plugins && (
                      <Plugins
                        dirtyChanged={setSettingsDirty}
                        workbench={
                          activeWorkbench
                            ? {
                                id: activeWorkbench.config.id,
                                name: activeWorkbench.config.name,
                                readOnly: activeWorkbench.readOnly,
                              }
                            : undefined
                        }
                      />
                    )}
                  </div>
                  {emptyCanvas && (
                    <div
                      className={`empty-workbench${noModel ? " with-setup" : ""}`}
                      data-empty-workbench
                      role="img"
                      aria-label="VERA"
                    >
                      <Activity aria-hidden="true" />
                      <span>VERA</span>
                    </div>
                  )}
                  {emptyCanvas && noModel && (
                    <div className="empty-workbench-setup" data-empty-setup>
                      <ErrorMessage error={{ code: "INVALID", messageKey: "provider.noProvider" }} />
                    </div>
                  )}
                  {/* Settings, Help and Plugins hide the conversation instead of unmounting it (F9): its
                      search, open disclosures and place survive, while hidden it is out of the focus
                      order and the accessibility tree, and its effects (shortcuts, timers, observers)
                      are released until it shows again. */}
                  {chat && benchId && !newWorkbench && !editor && (
                    <KeepMounted mode={chatShown ? "visible" : "hidden"}>
                      <DocumentTabs
                        chat={
                          <SessionWorkspace
                            key={`${benchId}/${activeSession}`}
                            id={activeSession}
                            dictationMode={snapshot.data?.settings.dictationRecordingMode}
                            workbenchId={benchId}
                            defaultModelRef={
                              bench.data?.config.agent.model ?? snapshot.data?.settings.defaultModel
                            }
                            detail={bench.data?.config.chat.detail ?? "normal"}
                            changed={changed}
                            readOnly={readOnly}
                            browserEnabled={
                              snapshot.data?.settings.interactiveBrowser === true &&
                              bench.data?.config.interactive_browser === true
                            }
                            archived={selected?.archived ?? true}
                            delegation={selected?.delegation}
                            openPlan={openPlan}
                            focusTranscript={
                              !!linkedTranscript &&
                              linkedTranscript.sessionId === activeSession &&
                              linkedTranscript.workbenchId === benchId
                            }
                            questionFocusId={linkedTranscript?.questionId}
                            transcriptOpened={clearLinkedTranscript}
                            composerFocusRequest={
                              composerFocus && composerFocus.id === activeSession ? composerFocus.request : 0
                            }
                            composerFocusQuiet={composerFocus?.quiet === true}
                            composerFocused={clearComposerFocus}
                          />
                        }
                      />
                    </KeepMounted>
                  )}
                </Shell>
              </SessionBookmarksProvider>
            </SessionViewProvider>
          </DocumentViewerProvider>
        </AttachmentsContext.Provider>
      </HelpContext.Provider>
    </ShortcutContext.Provider>
  );
}
