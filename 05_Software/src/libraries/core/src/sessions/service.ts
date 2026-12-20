import { rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { Message, ToolCall, ToolResultMessage } from "@earendil-works/pi-ai";
import {
  type AdvancedKey,
  type AdvancedValue,
  type AdvancedValueOf,
  acceptsImages,
  advancedPatchSchema,
  advancedSettings,
  type ChangeDetail,
  type ChangeSummary,
  type CompactionReason,
  type ComposerImageSource,
  changeIdSchema,
  externalChatImportKeySchema,
  foldSessionEvents,
  isLiveSessionEvent,
  type MachineSnapshot,
  type MemoryDecision,
  type PermissionMode,
  type PlanComment,
  type PlanCommentChange,
  type PlanReview,
  type PlanReviewRequest,
  type PlanReviewRestore,
  type ProgramApproval,
  type PromptRole,
  parseRef,
  permissionModeSchema,
  planCommentChangeSchema,
  planCommentDeleteSchema,
  planReviewRequestSchema,
  planReviewRestoreSchema,
  projectNextSteps,
  type QuestionReply,
  questionReplySchema,
  resolveAdvanced,
  type SessionEvent,
  type SessionItemDetailField,
  type SessionSummary,
  sessionEventSchema,
  sessionExportSchema,
  sessionIdSchema,
  sessionSearchQuerySchema,
  type TurnConfiguration,
  todoItemsSchema,
  usageEventSchema,
  type ViewerContent,
  veraError,
  veraErrorSchema,
  type WorkbenchRetrieval,
} from "@vera/shared";
import type Database from "better-sqlite3";
import { ulid } from "ulid";
import { type ApprovalDecision, ApprovalGate, requestSha256 } from "../agent/approvals.js";
import {
  addIssuedCitationRefs,
  citationLogSource,
  repairIssuedHeadingCitations,
  validateCitations,
} from "../agent/citations.js";
import { type CompactionSettings, ContextCompactor } from "../agent/compaction.js";
import { ContextPolicy } from "../agent/context.js";
import { imagePaths, imageRequestMessage } from "../agent/message-images.js";
import type { ModelCalibrationStore } from "../agent/model-calibration.js";
import type { PermissionEngine } from "../agent/permissions.js";
import type { SystemPrompt } from "../agent/prompt.js";
import { errorText, ReferenceRuntime, toolResult, zeroUsage } from "../agent/runtime.js";
import { discoveryName } from "../agent/tool-offers.js";
import type {
  AgentRuntime,
  CompactionOutcome,
  PreparedRequest,
  RuntimeEvent,
  RuntimeHost,
  StopReason,
  ToolDef,
} from "../agent/types.js";
import { ArtifactStore } from "../artifacts/store.js";
import { localTimeLine } from "../environment/machine.js";
import type { EmbeddingPort } from "../knowledge/embedding.js";
import type { DocumentIndexPhase } from "../knowledge/ingest.js";
import { type DocumentCitationCache, DocumentKnowledge } from "../knowledge/search.js";
import { DocumentViewer } from "../knowledge/viewer.js";
import { type LlmGateway, resolveModelReference } from "../llm/gateway.js";
import type { PartsSearcher } from "../plugins/parts-port.js";
import type { PluginProgramHook } from "../plugins/program-extension.js";
import { programApproval } from "../plugins/program-request.js";
import { type ProgramHost, ProgramSession } from "../plugins/program-tools.js";
import type { PluginLifecycle } from "../plugins/tool-modules.js";
import type { Clock, WorkerPool } from "../ports.js";
import type { SkillCatalog } from "../skills/catalog.js";
import { type DelegationChildRow, DelegationsRepository } from "../storage/repos/delegations.js";
import { EventsRepository } from "../storage/repos/events.js";
import { MessagesRepository } from "../storage/repos/messages.js";
import { type SessionRow, SessionsRepository } from "../storage/repos/sessions.js";
import { TodosRepository } from "../storage/repos/todos.js";
import type { AgentBrowserPort } from "../tools/browser.js";
import { type ChangeRequest, lineCounts, type PreparedChange, recoverChanges } from "../tools/changes.js";
import { createToolContext, type ToolContext, type ToolDefinition } from "../tools/context.js";
import type { StoredCredentials } from "../tools/credential-get.js";
import { bindDelegatedSessionHost } from "../tools/delegated-sessions.js";
import type { HelpHost } from "../tools/help.js";
import { isMemoryTool, memorySaveTool, memorySearchTool } from "../tools/memory.js";
import { capToolResult, programToolNames, ToolRegistry } from "../tools/registry.js";
import type { TerminalReader } from "../tools/terminal-read.js";
import { todoTool } from "../tools/todo.js";
import { DownloadTimeoutError, type WebDownloads } from "../web/downloads.js";
import type { WebProvider } from "../web/provider.js";
import {
  type CaptureNavigationContext,
  issuedCaptureCitations,
  networkingCitationContext,
  publicToolResult,
  storedNetworkingCitationContext,
} from "../wireshark/citations.js";
import { WriteQueue } from "../workbench/write-queue.js";
import { type TurnAdmission, type TurnSlot, turnLimitError } from "./admission.js";
import { attachComposerImage } from "./composer-images.js";
import {
  type DelegatedConfiguration,
  type DelegatedConfigureRequest,
  type DelegatedLaunch,
  type DelegatedLaunchRequest,
  type DelegatedSendRequest,
  type DelegatedSendResult,
  delegatedConfigurationSchema,
  delegatedConfigureRequestSchema,
  delegatedLaunchRequestSchema,
  delegatedRequestHash,
  delegatedSendRequestSchema,
  delegatedSendResultSchema,
  delegationDigest,
  prepareDelegatedModel,
} from "./delegation.js";
import { delegatedTurnStatus } from "./delegation-monitor.js";
import { SessionHub, type SessionListener } from "./hub.js";
import { type LiveSessionActivity, successfulOrdinaryTurn } from "./live-activity.js";
import { type MemoryAuthority, MemoryProposals, type SessionMemoryHost, searchMemory } from "./memory.js";
import {
  planReviewInstruction,
  planReviewMessage,
  projectPlanFeedback,
  validatePlanReview,
  validatePlanTarget,
} from "./plan-review.js";
import { Questions } from "./questions.js";
import { documentSearchToolMetadata } from "./search-metadata.js";
import { projectMessageImages, SessionImages } from "./session-images.js";
import { timedGateway } from "./timed-gateway.js";

export interface SessionHost {
  /** Presence means the host can display and confirm an exact memory draft. */
  memory?: SessionMemoryHost;
  terminals?: TerminalReader;
  db: Database.Database;
  root: string;
  gateway: LlmGateway;
  modelCalibrations?: ModelCalibrationStore;
  clock: Clock;
  model(session: string | null): string;
  /**
   * A string prompt has no known blocks; buildSystemPrompt's result keeps them for the context breakdown.
   * `roles` are the session's prompt roles (absent = Electronics assistant); `pinned` replaces WORKBENCH.md for a preview;
   * `machine` is the session's recorded machine snapshot, rendered after Environment (REQ-FUNC-90aa3568).
   */
  prompt(
    mode: PermissionMode,
    prompt?: { roles?: readonly PromptRole[]; pinned?: string; machine?: MachineSnapshot },
  ): string | SystemPrompt;
  /** The workbench's current prompt roles; absent means Electronics assistant alone. */
  promptRoles?(): PromptRole[];
  /**
   * The workbench's current Environment context setting and the machine snapshot it records (REQ-FUNC-4f6389c5):
   * `collect` is bounded and never rejects; `immediate` reads only what needs no process (REQ-FUNC-23917ffb).
   */
  environment?: {
    enabled(): boolean;
    collect(): Promise<MachineSnapshot>;
    immediate(): MachineSnapshot;
  };
  /** Pure revision-only canonical prompt, prepared without program/skill probes, for the session's roles. */
  reviewPrompt?(mode: PermissionMode, prompt?: { roles?: readonly PromptRole[] }): string;
  readOnly?: boolean;
  mode?: PermissionMode;
  /** Effective preference at creation time. Existing sessions keep their own value. */
  suggestNextSteps?(): boolean;
  /**
   * A fixed tool-call cap that replaces the Advanced resolution, for embedding hosts and tests that need
   * a cap below the setting's range.
   */
  maxToolCallsPerTurn?: number;
  /** Application and workbench Advanced values, resolved under the session's own (REQ-FUNC-902313e0). */
  advanced?: {
    app(): Readonly<Record<string, unknown>> | undefined;
    workbench(): Readonly<Record<string, unknown>> | undefined;
    /** Values for this host's runs only (CLI --advanced): they win over stored session values, unrecorded. */
    run?(): Readonly<Record<string, unknown>> | undefined;
  };
  noOutputTimeoutMs?: number;
  workers?: WorkerPool;
  embeddings?: EmbeddingPort | undefined;
  /** Workbench defaults for search_docs; read on every search so saved settings apply at once. */
  retrieval?: WorkbenchRetrieval | undefined;
  documentIndexPhase?: () => DocumentIndexPhase;
  skills?: SkillCatalog | undefined;
  registry?: ToolRegistry;
  web?: WebProvider;
  browser?: (sessionId: string) => AgentBrowserPort;
  /** Supplier catalog search; absent hosts never offer parts_search. */
  parts?: PartsSearcher;
  /** VERA's own help; absent hosts never offer the help tool. */
  help?: HelpHost;
  /** Stored plugin credentials; absent hosts never offer credential_get. */
  storedCredentials?: StoredCredentials;
  /** The authenticated tools of this turn’s enabled plugins. */
  pluginTools?: readonly ToolDefinition[];
  pluginLifecycle?: readonly PluginLifecycle[];
  pluginPrograms?: ReadonlyMap<string, PluginProgramHook>;
  downloads?: WebDownloads;
  permissions?: PermissionEngine;
  contextPolicy?: ContextPolicy;
  runtime?: (host: RuntimeHost) => AgentRuntime;
  compactToolOffers?: boolean;
  /** Host ownership is checked before each accepted mutation and event persistence. */
  assertWritable?: () => void;
  /** A committed change affects the linked sessions shown by the user host. */
  onDelegationsChanged?: () => void;
  /**
   * The host's bound on concurrent turns, shared with its other workbenches' services; each new top-level
   * or delegated turn holds one slot until it ends (REQ-FUNC-52e97b95). Absent, turns are not bounded here.
   */
  admission?: TurnAdmission;
  /** A turn or a compaction finished; isSettled() tells whether any owned work remains. */
  onWorkSettled?: () => void;
  /**
   * A session's activity changed: a turn started, ended or was interrupted, an approval was requested or
   * decided, or its title or status was updated. Called after the change is stored; errors are contained.
   */
  onActivity?: (sessionId: string) => void;
  /** Timeout in whole minutes, read when a desktop session asks its next question. */
  questionTimeoutMinutes?: () => number | null;
  /** Live profile policy: a Bypass parent's new child starts in Bypass when true, else in Auto-edit. */
  allowDelegatedFullAccess?: () => boolean;
  /** Optional live-only observation of committed completion, approval and question activity. */
  onLiveActivity?: (sessionId: string, activity: LiveSessionActivity) => void;
  /**
   * Sees every published event once, in order, after it is stored (live text included); diagnostics use it.
   * It runs on the turn's path: it must return at once, and its errors are contained.
   */
  observeEvent?: (sessionId: string, event: SessionEvent) => void;
  /** Receives swallowed turn failures. */
  log?: (message: string) => void;
  disabledTools?: readonly string[];
  writeQueue?: WriteQueue;
  /** Plugin programs of the workbench; without it the program tools are not offered. */
  programs?: ProgramHost;
  /** Current verified official Wireshark package digest, supplied when the host loads the workbench. */
  wiresharkPackage?: string | undefined;
  dumpcapPackage?: string | undefined;
  /** Live workbench grants, supplied only by the host; model arguments never select them. */
  commandPrefixes?: () => readonly string[];
  additionalFolders?: () => readonly string[];
  saveCommandPrefix?: (prefix: string) => Promise<void>;
  pluginBuilder?: import("../plugins/store.js").PluginStore;
  managedRoots?: readonly string[];
}
interface ActiveTurn {
  kind: "ordinary" | "plan-review";
  runtime: AgentRuntime;
  delegated: boolean;
  done: Promise<{ stopReason: StopReason }>;
  turnId: string;
  messageId: string;
  historyLength?: number;
  failed?: boolean;
  accepting: boolean;
  approvalWait?: string;
  /** Its place under the host's concurrent-turn limit, released when the turn leaves `active`. */
  slot?: TurnSlot | undefined;
}
interface StagedTurn {
  reasoning?: string | null;
  parentSessionId?: string;
  events: ReturnType<SessionHub["record"]>[];
  discard?: () => void;
}

interface RecordedChange {
  id: number;
  session_id: string;
  path: string;
  created_at: string;
  diff: string;
}
/** Session events that change what an activity overview shows: a turn, an approval, a title or status. */
function activityChanged(event: SessionEvent): boolean {
  switch (event.type) {
    case "turn.started":
    case "turn.done":
    case "session.interrupted":
    case "approval.requested":
    case "approval.decided":
    case "question.requested":
    case "question.settled":
      return true;
    case "session.updated":
      return event.title !== undefined || event.status !== undefined;
    default:
      return false;
  }
}

/** The runtime events whose processing reads the transcript (`process`, `recordRuntimeEvent`). */
function readsTranscript(event: RuntimeEvent): boolean {
  return (
    event.type === "message.user" ||
    event.type === "message.delivered" ||
    event.type === "message.done" ||
    event.type === "tool.done" ||
    event.type === "turn.done"
  );
}

const TITLE_CHARS = 60;
/**
 * The first message as a title of at most 60 characters. A longer one ends at a word with "…", so a
 * title never ends in a cut word ("…in the logs fol"); a word longer than a third of the title is cut.
 */
export function sessionTitle(text: string): string {
  if (text.length <= TITLE_CHARS) return text;
  const room = text.slice(0, TITLE_CHARS - 1);
  const space = room.lastIndexOf(" ");
  const kept = space >= (TITLE_CHARS * 2) / 3 ? room.slice(0, space) : room;
  // Never half of a surrogate pair at the end.
  return `${kept.replace(/[\uD800-\uDBFF]$/, "").trimEnd()}…`;
}

export class SessionService {
  private readonly sessions: SessionsRepository;
  private readonly delegations: DelegationsRepository;
  private readonly delegationShutdown = new AbortController();
  private readonly messages: MessagesRepository;
  private readonly hub: SessionHub;
  private readonly memoryProposals: MemoryProposals;
  private readonly active = new Map<string, ActiveTurn>();
  private readonly last = new Map<string, { stopReason: StopReason }>();
  private readonly contexts = new Map<string, ToolContext>();
  private readonly programSessions = new Map<string, ProgramSession>();
  private readonly pluginLifecycle = new Set<PluginLifecycle>();
  private readonly bypassScopes = new Map<string, AbortController>();
  private readonly reasonings = new Map<string, string | null>();
  private readonly compactors = new Map<string, ContextCompactor>();
  /**
   * Sessions whose model has called discover_tools: later turns offer every eligible tool, or the model
   * spent a step on discovery again in each turn that needed one outside the starter list (M18).
   */
  private readonly discoveredTools = new Set<string>();
  /** The prompt text and tools of each session's latest chat request in this process (REQ-FUNC-66feb27c). */
  private readonly preparedRequests = new Map<string, PreparedRequest>();
  /** Background compactions started after a turn (REQ-FUNC-99acfc19). */
  private readonly compacting = new Map<string, Promise<void>>();
  /** Machine snapshots collected for a session's first request, until it records them (REQ-FUNC-4f6389c5). */
  private readonly stagedMachines = new Map<string, MachineSnapshot>();
  /** The live snapshot prompt previews share while drafts change (REQ-UX-843f200d). */
  private previewMachine: { at: number; snapshot: Promise<MachineSnapshot> } | undefined;
  private readonly deleting = new Set<string>();
  private closed = false;
  private closing = false;
  private readonly writeQueue: WriteQueue;
  private readonly ready: Promise<void>;
  private readonly approvals: ApprovalGate;
  private readonly questions = new Questions(() => this.host.clock.now().getTime());
  private readonly artifacts: ArtifactStore;
  private readonly knowledge: DocumentKnowledge;
  constructor(private readonly host: SessionHost) {
    this.sessions = new SessionsRepository(host.db);
    this.delegations = new DelegationsRepository(host.db);
    this.artifacts = new ArtifactStore(host.root, host.db);
    this.knowledge = new DocumentKnowledge(
      host.root,
      host.db,
      () => host.embeddings,
      () => host.retrieval,
      host.documentIndexPhase,
    );
    this.messages = new MessagesRepository(host.db);
    this.hub = new SessionHub(
      host.db,
      () => this.now(),
      host.onActivity || host.onLiveActivity || host.observeEvent
        ? (id, event) => {
            try {
              host.observeEvent?.(id, event);
            } catch {
              /* diagnostics never affect the session */
            }
            try {
              this.observeLiveActivity(id, event);
            } finally {
              if (activityChanged(event)) host.onActivity?.(id);
            }
          }
        : undefined,
    );
    this.memoryProposals = new MemoryProposals(host.db, this.hub);
    this.approvals = new ApprovalGate({
      db: host.db,
      now: () => this.now(),
      assertWritable: () => this.writable(),
      active: (id, turn) => this.active.get(id)?.turnId === turn && !this.active.get(id)?.failed,
      mode: (id) => this.row(id).permission_mode,
      commandPrefixes: () => host.commandPrefixes?.() ?? [],
      record: (id, event) => {
        const row = this.row(id);
        const status =
          event.type === "approval.requested"
            ? "awaiting_approval"
            : event.type === "approval.decided"
              ? "running"
              : row.status;
        const mode =
          event.type === "session.updated" ? (event.mode ?? row.permission_mode) : row.permission_mode;
        host.db
          .prepare("UPDATE sessions SET status=?,permission_mode=?,updated_at=? WHERE id=?")
          .run(status, mode, this.now(), id);
        const value = this.hub.record(id, event);
        return () => {
          this.hub.publish(id, value);
          if (event.type === "approval.requested" || event.type === "approval.decided")
            this.notifyDelegationsChanged(id);
        };
      },
    });
    this.writeQueue = host.writeQueue ?? new WriteQueue();
    this.ready = host.readOnly
      ? Promise.resolve()
      : this.writeQueue.run(async () => {
          this.writable();
          await recoverChanges(host.root, host.db, new AbortController().signal, {
            assertWritable: () => this.writable(),
            recorded: (id, event) => {
              const value = this.hub.record(id, event);
              return () => this.hub.publish(id, value);
            },
          });
        });
    // Retain rejection for execution/close while avoiding an unhandled startup promise.
    void this.ready.catch(() => {});
    if (!host.readOnly) {
      this.writable();
      this.recover();
    }
  }
  private observeLiveActivity(id: string, event: SessionEvent): void {
    const observe = this.host.onLiveActivity;
    if (!observe) return;
    if (successfulOrdinaryTurn(event, this.active.get(id))) {
      observe(id, {
        type: "turn.completed",
        turnId: event.turnId,
        title: this.sessions.get(id)?.title ?? "",
      });
    } else if (event.type === "approval.requested") {
      const { approvalId } = event;
      observe(id, {
        type: "approval.requested",
        approvalId,
        pending: () => !this.closing && this.approvals.isPending(id, approvalId),
      });
    } else if (event.type === "approval.decided") {
      observe(id, { type: "approval.decided", approvalId: event.approvalId });
    } else if (event.type === "question.requested") {
      const { questionId, turnId, aboutPlan } = event.question;
      observe(id, {
        type: "question.requested",
        questionId,
        turnId,
        ...(aboutPlan && { aboutPlan }),
        pending: () => !this.closing && this.questions.id(id) === questionId,
      });
    } else if (event.type === "question.settled") {
      observe(id, { type: "question.settled", questionId: event.questionId, turnId: event.turnId });
    }
  }
  private now(): string {
    return this.host.clock.now().toISOString();
  }
  /** Hosts await initialization before exposing snapshots or accepting a new turn. */
  async waitReady(): Promise<void> {
    await this.ready;
  }
  private row(id: string): SessionRow {
    if (!sessionIdSchema.safeParse(id).success) throw veraError("INVALID");
    if (this.closed) throw veraError("CONFLICT");
    const row = this.sessions.get(id);
    if (!row) throw veraError("NOT_FOUND");
    return row;
  }
  private writable(): void {
    if (this.closed) throw veraError("CONFLICT");
    if (this.host.readOnly) throw veraError("DENIED");
    this.host.assertWritable?.();
  }
  private idle(id: string): SessionRow {
    const row = this.row(id);
    this.writable();
    if (this.active.has(id) || this.deleting.has(id)) throw veraError("BUSY");
    return row;
  }
  private summary(row: SessionRow): SessionSummary {
    if (!row.created_at || !row.updated_at) throw veraError("INVALID");
    const question = this.questions.current(row.id);
    return {
      ...(question && { pendingQuestionId: question.questionId }),
      ...(question?.aboutPlan && { pendingPlanDecision: question.aboutPlan }),
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      modelRef: row.model_ref,
      mode: row.permission_mode,
      status: row.status,
      archived: !!row.archived,
    };
  }
  list(includeDelegations = false): SessionSummary[] {
    if (this.closed) throw veraError("CONFLICT");
    const outcomes = includeDelegations ? this.delegations.outcomes() : undefined;
    return this.sessions.list().map((row) => {
      const child = outcomes?.get(row.id);
      return {
        ...this.summary(row),
        ...(child && {
          delegation: {
            parentSessionId: child.parentSessionId,
            turnId: child.turnId,
            status: delegatedTurnStatus(child.outcome, row.status === "awaiting_approval"),
          },
        }),
      };
    });
  }

  private notifyDelegationsChanged(childId?: string) {
    if (!this.host.onDelegationsChanged) return;
    try {
      if (childId === undefined || this.delegations.child(childId)) this.host.onDelegationsChanged();
    } catch {
      // A disconnected observer cannot change an already committed launch or outcome.
    }
  }
  /** Stored bytes per session of this workbench. */
  sizes(): Record<string, number> {
    if (this.closed) throw veraError("CONFLICT");
    return this.sessions.sizes();
  }
  /** Full durable message search; never uses the derived model request view. */
  search(query: string): SessionSummary[] {
    const parsed = sessionSearchQuerySchema.safeParse(query);
    if (!parsed.success) throw veraError("INVALID");
    const needle = parsed.data.toLowerCase();
    const matches = (text: string) => text.toLowerCase().includes(needle);
    const events = new EventsRepository(this.host.db);
    // SQLite narrows the rows on the stored text only for an ASCII needle: other case folding is JavaScript's.
    const narrow = /^[\x20-\x7e]+$/.test(needle);
    return this.list().filter(
      (session) =>
        matches(session.title) || events.messageTexts(session.id, narrow ? needle : undefined).some(matches),
    );
  }
  /** Synchronous read of one workbench-owned durable archival view. */
  exportSession(id: string) {
    const session = this.summary(this.row(id));
    return sessionExportSchema.parse({
      schemaVersion: 1,
      session,
      events: new EventsRepository(this.host.db).list(id).map((row) => ({
        seq: row.seq,
        createdAt: row.created_at,
        event: sessionEventSchema.parse(JSON.parse(row.payload_json)),
      })),
    });
  }
  /** Opt-in New session reuses unused rows; explicit creation keeps allocating. */
  create(
    modelRef: string | null = null,
    mode: PermissionMode = this.host.mode ?? "ask",
    reuseEmpty = false,
  ): SessionSummary {
    this.writable();
    permissionModeSchema.parse(mode);
    if (modelRef !== null) resolveModelReference(modelRef);
    return this.host.db.transaction(() => {
      if (reuseEmpty) {
        const candidates = this.host.db
          .prepare(`
          SELECT s.id FROM sessions s
          WHERE s.archived=0 AND s.status='idle'
            AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.session_id=s.id AND m.role='user')
            AND NOT EXISTS (SELECT 1 FROM events e WHERE e.session_id=s.id AND e.type IN ('message.user','message.queued'))
          ORDER BY s.updated_at DESC,s.id DESC
        `)
          .all() as { id: string }[];
        // The newest empty session created with the current next-step setting, not only the newest empty one.
        const events = new EventsRepository(this.host.db);
        const suggest = this.host.suggestNextSteps?.() === true;
        const empty = candidates.find(({ id }) => events.initialNextSteps(id) === suggest);
        if (empty) return this.summary(this.row(empty.id));
      }
      const id = this.insertSession(modelRef, mode);
      return this.summary(this.row(id));
    })();
  }
  /** Rebuild display and request history together. Never admit a turn or adopt exported identifiers. */
  importTranscript(
    currentId: string,
    title: string,
    messages: readonly { role: "user" | "assistant"; text: string }[],
  ): SessionSummary {
    const current = this.idle(currentId);
    if (!messages.length) throw veraError("INVALID");
    const mode =
      current.permission_mode === "read-only" || this.host.mode === "read-only" ? "read-only" : "ask";
    return this.host.db.transaction(() =>
      this.writeImportedTranscript(title, messages, current.model_ref, mode),
    )();
  }

  /** Imports an external source once per workbench and returns null for an existing copy. */
  importExternalTranscript(
    key: string,
    title: string,
    messages: readonly { role: "user" | "assistant"; text: string }[],
  ): SessionSummary | null {
    this.writable();
    if (!messages.length || !externalChatImportKeySchema.safeParse(key).success) throw veraError("INVALID");
    return this.host.db.transaction(() => {
      if (new EventsRepository(this.host.db).hasExternalImport(key)) return null;
      const mode = this.host.mode === "read-only" ? "read-only" : "ask";
      return this.writeImportedTranscript(title, messages, null, mode, key);
    })();
  }

  private writeImportedTranscript(
    title: string,
    messages: readonly { role: "user" | "assistant"; text: string }[],
    modelRef: string | null,
    mode: PermissionMode,
    key?: string,
  ): SessionSummary {
    // Shortened like a first-message title: at a word, with "…", within 60 characters.
    const id = this.insertSession(modelRef, mode, undefined, sessionTitle(title.trim()));
    if (key) this.hub.record(id, { type: "session.imported", key });
    const transcript: Message[] = [];
    for (const entry of messages) {
      const { text } = entry;
      const messageId = ulid();
      const timestamp = this.host.clock.now().getTime();
      if (entry.role === "user") {
        this.hub.record(id, { type: "message.user", messageId, text });
        transcript.push({ role: "user", content: text, timestamp });
      } else {
        this.hub.record(id, { type: "message.done", messageId, text, citations: [] });
        transcript.push({
          role: "assistant",
          content: [{ type: "text", text }],
          timestamp,
          api: "import",
          provider: "import",
          model: "import",
          stopReason: "stop",
          usage: zeroUsage(),
        });
      }
    }
    this.sync(id, transcript);
    return this.summary(this.row(id));
  }
  private insertSession(
    modelRef: string | null,
    mode: PermissionMode,
    reasoning?: string,
    title = "",
  ): string {
    const id = `ses_${ulid()}`;
    const now = this.now();
    this.sessions.create({
      id,
      title,
      created_at: now,
      updated_at: now,
      model_ref: modelRef,
      permission_mode: mode,
      status: "idle",
      archived: 0,
    });
    this.hub.record(id, {
      type: "session.updated",
      title,
      status: "idle",
      modelRef,
      mode,
      ...(reasoning === undefined ? {} : { reasoning }),
      ...(this.host.suggestNextSteps?.() && { suggestNextSteps: true }),
    });
    return id;
  }

  /** Validate and admit one durable request without waiting for its child's turn to finish. */
  async launchDelegated(
    parentId: string,
    input: DelegatedLaunchRequest,
    signal?: AbortSignal,
  ): Promise<DelegatedLaunch> {
    const parsed = delegatedLaunchRequestSchema.safeParse(input);
    if (!parsed.success) throw veraError("INVALID");
    const request = parsed.data;

    const admission = signal
      ? AbortSignal.any([signal, this.delegationShutdown.signal])
      : this.delegationShutdown.signal;
    admission.throwIfAborted();
    const parent = this.delegationOwner(parentId);
    this.writable();
    const hash = delegatedRequestHash(request);
    const existing = () => {
      if (this.delegations.mutation(parentId, request.requestId)) throw veraError("CONFLICT");
      const row = this.delegations.request(parentId, request.requestId);
      if (!row) return undefined;
      if (row.request_hash !== hash || !row.child_session_id) throw veraError("CONFLICT");
      return {
        sessionId: row.child_session_id,
        turnId: row.turn_id,
        messageId: row.message_id,
        mode: this.row(row.child_session_id).permission_mode,
      };
    };
    const retry = existing();
    if (retry) return retry;
    this.checkDelegatedLaunch(parent);
    // At the Concurrent turns limit the launch returns at once, before its model is prepared; the slot
    // itself is taken when the child's turn starts (REQ-FUNC-74c5be27).
    const capacity = this.host.admission?.state();
    if (capacity && capacity.active >= capacity.limit) throw turnLimitError(capacity.limit);

    const model = resolveModelReference(request.modelRef ?? this.host.model(parent.model_ref));
    await this.ready;
    admission.throwIfAborted();
    try {
      await prepareDelegatedModel(this.host.gateway, model, admission);
    } catch (error) {
      admission.throwIfAborted();
      const retry = existing();
      if (retry) return retry;
      throw error;
    }
    admission.throwIfAborted();

    let childId: string | undefined;
    // The runtime emits the initial user and turn events synchronously inside admission.
    const staged: StagedTurn = {
      events: [],
      reasoning: request.reasoning ?? null,
      parentSessionId: parentId,
    };
    let result: DelegatedLaunch;
    try {
      result = this.host.db
        .transaction(() => {
          const current = this.delegationOwner(parentId);
          this.writable();
          const retry = existing();
          if (retry) return retry;
          this.checkDelegatedLaunch(current);
          const capabilities = this.host.gateway.capabilities(model);
          if (request.reasoning !== undefined && !capabilities.reasoningOptions?.includes(request.reasoning))
            throw veraError("INVALID");
          // The live Full Access setting decides a Bypass parent's child mode once, at admission.
          const mode =
            current.permission_mode === "bypass" && this.host.allowDelegatedFullAccess?.() !== true
              ? "auto-edit"
              : current.permission_mode;
          const id = this.insertSession(model, mode, request.reasoning);
          childId = id;
          const turn = this.startTurn(this.row(id), request.instruction, true, staged);
          this.delegations.create(request.requestId, {
            parent_session_id: parentId,
            child_session_id: id,
            request_hash: hash,
            turn_id: turn.turnId,
            message_id: turn.messageId,
          });
          return { sessionId: id, ...turn, mode };
        })
        .immediate();
    } catch (error) {
      if (childId) {
        staged.discard?.();
        this.contexts.delete(childId);
        this.compactors.delete(childId);
        this.reasonings.delete(childId);
        this.programSessions.delete(childId);
      }
      throw error;
    }
    this.hub.publishBatch(result.sessionId, staged.events);
    if (childId) this.notifyDelegationsChanged();
    return result;
  }

  private checkDelegatedLaunch(parent: SessionRow): void {
    if (parent.archived) throw veraError("DENIED");
    if (this.closing || this.deleting.has(parent.id)) throw veraError("BUSY");
  }

  private checkDelegatedMutation(parentId: string, childId: string): void {
    if (this.row(parentId).archived || this.row(childId).archived) throw veraError("DENIED");
    if (this.closing || this.deleting.has(parentId) || this.deleting.has(childId)) throw veraError("BUSY");
  }

  private delegatedMutation(parentId: string, childId: string, requestId: string, input: readonly unknown[]) {
    this.ownedDelegation(parentId, childId);
    this.writable();
    if (this.delegations.request(parentId, requestId)) throw veraError("CONFLICT");
    const hash = delegationDigest([childId, ...input]);
    const row = this.delegations.mutation(parentId, requestId);
    if (row && row.request_hash !== hash) throw veraError("CONFLICT");
    return { hash, prior: row ? (JSON.parse(row.result_json) as unknown) : undefined };
  }

  /** Admit an owned instruction and acknowledge the exact start or steering admission. */
  sendDelegated(parentId: string, childId: string, input: DelegatedSendRequest): DelegatedSendResult {
    const parsed = delegatedSendRequestSchema.safeParse(input);
    if (!parsed.success) throw veraError("INVALID");
    const { requestId, instruction, revision } = parsed.data;
    const staged: StagedTurn = { parentSessionId: parentId, events: [] };
    let result: DelegatedSendResult;
    try {
      result = this.host.db
        .transaction(() => {
          const { prior, hash } = this.delegatedMutation(parentId, childId, requestId, [
            "send",
            instruction,
            revision ?? null,
          ]);
          if (prior !== undefined) return delegatedSendResultSchema.parse(prior);
          this.checkDelegatedMutation(parentId, childId);
          if (revision !== undefined && this.delegations.configurationRevision(childId) !== revision)
            throw veraError("CONFLICT");
          const delivery = this.active.has(childId) ? "queued" : "started";
          const turn = this.admitMessage(childId, instruction, undefined, { staged });
          const acknowledgement = { sessionId: childId, ...turn, delivery } as const;
          this.delegations.recordMutation(parentId, requestId, hash, acknowledgement);
          return acknowledgement;
        })
        .immediate();
    } catch (error) {
      staged.discard?.();
      throw error;
    }
    this.hub.publishBatch(childId, staged.events);
    if (staged.events.length && result.delivery === "started") this.notifyDelegationsChanged();
    return result;
  }

  /** Configure one concrete model and its reasoning together for future child turns. */
  async configureDelegated(
    parentId: string,
    childId: string,
    input: DelegatedConfigureRequest,
    signal?: AbortSignal,
  ): Promise<DelegatedConfiguration> {
    const parsed = delegatedConfigureRequestSchema.safeParse(input);
    if (!parsed.success) throw veraError("INVALID");
    const { requestId, modelRef, reasoning } = parsed.data;
    const mutation = () =>
      this.delegatedMutation(parentId, childId, requestId, ["configure", modelRef, reasoning]);
    const { prior } = mutation();
    if (prior !== undefined) return delegatedConfigurationSchema.parse(prior);
    this.checkDelegatedMutation(parentId, childId);
    this.idle(childId);
    const expected = this.delegations.configurationRevision(childId);
    const model = resolveModelReference(modelRef);
    const shutdown = this.delegationShutdown.signal;
    const admission = signal ? AbortSignal.any([signal, shutdown]) : shutdown;
    await this.ready;
    admission.throwIfAborted();
    try {
      await prepareDelegatedModel(this.host.gateway, model, admission);
    } catch (error) {
      admission.throwIfAborted();
      const { prior } = mutation();
      if (prior !== undefined) return delegatedConfigurationSchema.parse(prior);
      throw error;
    }
    admission.throwIfAborted();
    const committed = this.host.db
      .transaction(() => {
        const { prior, hash } = mutation();
        if (prior !== undefined) return { result: delegatedConfigurationSchema.parse(prior) };
        this.checkDelegatedMutation(parentId, childId);
        this.idle(childId);
        if (this.delegations.configurationRevision(childId) !== expected) throw veraError("CONFLICT");
        const capabilities = this.host.gateway.capabilities(model);
        if (reasoning !== null && !capabilities.reasoningOptions?.includes(reasoning))
          throw veraError("INVALID");
        const event = this.recordUpdate(childId, { type: "session.updated", modelRef: model, reasoning });
        if (event.seq === undefined) throw veraError("INTERNAL");
        const result = { sessionId: childId, modelRef: model, reasoning, revision: event.seq };
        this.delegations.recordMutation(parentId, requestId, hash, result);
        return { result, event };
      })
      .immediate();
    if (committed.event) {
      this.reasonings.set(childId, reasoning);
      this.hub.publish(childId, committed.event);
    }
    return committed.result;
  }

  /** Host-facing link for a session already addressed through the workbench. */
  delegationParent(id: string): string | null {
    this.row(id);
    return this.delegations.child(id)?.parent_session_id ?? null;
  }

  private delegationOwner(parentId: string): SessionRow {
    const parent = this.row(parentId);
    if (this.delegations.child(parentId)) throw veraError("DENIED");
    return parent;
  }

  private ownedDelegation(parentId: string, childId: string): DelegationChildRow {
    this.delegationOwner(parentId);
    this.row(childId);
    const child = this.delegations.child(childId);
    if (child?.parent_session_id !== parentId) throw veraError("NOT_FOUND");
    return child;
  }

  /** List the caller's surviving children, including archived sessions. */
  listDelegated(parentId: string): SessionSummary[] {
    this.delegationOwner(parentId);
    return this.delegations.children(parentId).map((child) => this.summary(this.row(child.child_session_id)));
  }

  /** Read the child's durable progress and history under its parent's authority. */
  inspectDelegated(parentId: string, childId: string, turnId?: string) {
    const child = this.ownedDelegation(parentId, childId);
    const target = turnId ?? child.turn_id;
    const start =
      target === child.turn_id ? { messageId: child.message_id } : this.delegations.start(childId, target);
    if (!start?.messageId) throw veraError("NOT_FOUND");
    return {
      launch: { sessionId: childId, turnId: target, messageId: start.messageId },
      session: this.summary(this.row(childId)),
      ...this.hub.get(childId),
    };
  }

  /** Read the addressed turn's status data without replaying the rest of the child's transcript. */
  monitorDelegated(parentId: string, childId: string, turnId?: string, messageId?: string) {
    const child = this.ownedDelegation(parentId, childId);
    const target = turnId ?? child.turn_id;
    const start = this.delegations.start(childId, target);
    if (!start?.messageId) throw veraError("NOT_FOUND");
    const { seq } = this.hub.revision(childId);
    const delivery = messageId ? this.delegations.messageDelivery(childId, parentId, messageId) : undefined;
    if (messageId && !delivery) throw veraError("NOT_FOUND");
    return {
      launch: { sessionId: childId, turnId: target, messageId: start.messageId },
      snapshot: foldSessionEvents(this.delegations.turnEvents(childId, target, start.seq, seq)),
      seq,
      delivery,
    };
  }

  /** Replay and follow the existing child event stream under its parent's authority. */
  subscribeDelegated(parentId: string, childId: string, sinceSeq: number, listener: SessionListener) {
    this.ownedDelegation(parentId, childId);
    return this.subscribe(childId, sinceSeq, listener);
  }

  stopDelegated(parentId: string, childId: string, turnId?: string): boolean {
    const child = this.ownedDelegation(parentId, childId);
    const target = turnId ?? child.turn_id;
    const turn = this.active.get(childId);
    if (!turn?.accepting || turn.turnId !== target) return false;
    return this.stop(childId);
  }

  revision(id: string) {
    this.row(id);
    return this.hub.revision(id);
  }
  get(id: string) {
    this.row(id);
    const result = this.hub.get(id);
    return { ...result, snapshot: projectPlanFeedback(result.snapshot) };
  }
  private feedbackAuthority(id: string): void {
    const row = this.row(id);
    this.writable();
    if (row.archived) throw veraError("DENIED");
  }
  private feedbackWritable(id: string): void {
    this.feedbackAuthority(id);
    if (this.closing || this.deleting.has(id)) throw veraError("BUSY");
  }
  /** Saves private feedback metadata; it never creates a chat message or a model request. */
  savePlanComment(id: string, input: PlanCommentChange): void {
    this.feedbackWritable(id);
    const result = planCommentChangeSchema.safeParse(input);
    if (!result.success) throw veraError("INVALID");
    const change = result.data;
    const value = this.host.db.transaction(() => {
      this.feedbackWritable(id);
      const state = this.hub.get(id).snapshot;
      const old =
        change.action === "create" ? undefined : state.planComments.find((c) => c.id === change.commentId);
      if (change.action !== "create" && !old) throw veraError("NOT_FOUND");
      if (state.planFeedbackRevision !== change.expectedFeedbackRevision) throw veraError("CONFLICT");
      if (change.action !== "edit") validatePlanTarget(state, change.target);
      let comment: PlanComment;
      if (change.action === "create")
        comment = { id: `pc_${ulid()}`, text: change.text, target: change.target };
      else {
        if (!old) throw veraError("NOT_FOUND");
        const { stale: _, ...record } = old;
        comment =
          change.action === "edit" ? { ...record, text: change.text } : { ...record, target: change.target };
      }
      return this.hub.record(id, { type: "plan.comments.saved", comments: [comment] });
    })();
    this.hub.publish(id, value);
  }
  deletePlanComment(id: string, input: { commentId: string; expectedFeedbackRevision: number }): void {
    this.feedbackWritable(id);
    const result = planCommentDeleteSchema.safeParse(input);
    if (!result.success) throw veraError("INVALID");
    const { commentId, expectedFeedbackRevision } = result.data;
    const value = this.host.db.transaction(() => {
      this.feedbackWritable(id);
      const state = this.hub.get(id).snapshot;
      if (!state.planComments.some((c) => c.id === commentId)) throw veraError("NOT_FOUND");
      if (state.planFeedbackRevision !== expectedFeedbackRevision) throw veraError("CONFLICT");
      return this.hub.record(id, { type: "plan.comment.removed", commentId });
    })();
    this.hub.publish(id, value);
  }
  /** Read owned browser context without constructing or replaying the transcript. */
  browserSession(id: string) {
    const row = this.row(id);
    if (this.deleting.has(id)) throw veraError("BUSY");
    return { archived: Boolean(row.archived), browser: this.contexts.get(id)?.browser };
  }
  /** The full stored text of one item's field; NOT_FOUND for a session of another workbench. */
  itemDetail(id: string, itemId: string, field: SessionItemDetailField): string {
    this.row(id);
    return this.hub.itemDetail(id, itemId, field);
  }
  private citationMessages(id: string, messageId: string, ref: string) {
    this.row(id);
    const items = this.hub.get(id).snapshot.items;
    const at = items.findIndex((i) => i.kind === "assistant" && i.id === messageId);
    const item = items[at];
    if (item?.kind !== "assistant" || item.streaming || !item.citations.some((c) => c.ref === ref && c.valid))
      throw veraError("NOT_FOUND");
    const calls = new Set(
      items
        .slice(0, at)
        .filter((i) => i.kind === "tool" && i.status === "ok")
        .map((i) => i.id),
    );
    return this.transcript(id).filter(
      (m) => m.role === "toolResult" && !m.isError && calls.has(m.toolCallId),
    );
  }
  /** Resolve a completed capture citation within its session and return its current file-access scope. */
  openCaptureCitation(id: string, messageId: string, ref: string) {
    const evidence = issuedCaptureCitations(this.citationMessages(id, messageId, ref), (callId) =>
      this.networkCaptureContext(id, callId),
    ).get(ref);
    if (!evidence) throw veraError("NOT_FOUND");
    return {
      evidence,
      context: {
        ...createToolContext(this.host.root),
        ...(this.host.managedRoots ? { managedRoots: this.host.managedRoots } : {}),
        ...(this.host.pluginBuilder ? { pluginBuilder: this.host.pluginBuilder } : {}),
      },
    };
  }
  private networkCaptureContext(id: string, callId: string) {
    const row = this.host.db
      .prepare(
        "SELECT result_json FROM tool_calls WHERE session_id=? AND id=? AND name='wireshark_capture' AND status='ok'",
      )
      .get(id, callId) as { result_json: string | null } | undefined;
    return row?.result_json ? storedNetworkingCitationContext(row.result_json) : undefined;
  }

  /** Revalidate a completed assistant citation; snippet comes only from successful issued results. */
  async openCitation(id: string, messageId: string, ref: string): Promise<ViewerContent> {
    if (parseRef(ref)?.kind === "capture") throw veraError("NOT_FOUND");
    const messages = this.citationMessages(id, messageId, ref);
    const valid = await validateCitations(
      this.host.root,
      `[[${ref}]]`,
      messages,
      (name) => this.artifacts.exists(id, name),
      (r) => this.knowledge.validDocumentRef(r),
    );
    if (!valid[0]?.valid) throw veraError("NOT_FOUND");
    let snippet = "";
    const visit = (value: unknown) => {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") {
        const row = value as Record<string, unknown>;
        if (row.ref === ref && typeof (row.snippet ?? row.text) === "string")
          snippet = String(row.snippet ?? row.text).slice(0, 12000);
        Object.values(row).forEach(visit);
      }
    };
    for (const message of messages)
      if (message.role === "toolResult")
        for (const block of message.content)
          if (block.type === "text") {
            try {
              visit(JSON.parse(block.text));
            } catch {
              /* plain tool text has no issued structured snippet */
            }
          }
    const parsed = parseRef(ref);
    if (parsed?.kind === "artifact") {
      const summary = this.listArtifacts(id).find((a) => a.name === parsed.name);
      if (!summary) throw veraError("NOT_FOUND");
      const artifact = await this.openArtifact(summary.artifactId);
      this.row(id);
      return {
        kind: "artifact",
        path: artifact.name,
        ref,
        snippet,
        content: artifact.content,
        mime: artifact.mime,
      };
    }
    const log = citationLogSource(ref, messages);
    const content = await new DocumentViewer(this.host.root, this.host.db).open(
      ref,
      snippet,
      false,
      !!log,
      log?.sha256 ?? undefined,
      log?.bytes,
    );
    this.row(id);
    return content;
  }
  /** Read stored patches independently of subsequent file edits. */
  listChanges(id: string): ChangeSummary[] {
    this.row(id);
    // A recorded edit belongs to its exact tool call, not the turn active when approval or recovery applied it.
    return (
      this.host.db
        .prepare(`WITH ordered AS (
          SELECT type, payload_json,
            SUM(type = 'turn.started') OVER timeline AS turn_number,
            MAX(CASE WHEN type = 'turn.started' THEN seq ELSE 0 END) OVER timeline AS started,
            MAX(CASE WHEN type IN ('turn.done','session.interrupted') THEN seq ELSE 0 END) OVER timeline AS ended
          FROM events WHERE session_id = @sessionId
            AND type IN ('turn.started','turn.done','session.interrupted','tool.started')
          WINDOW timeline AS (ORDER BY seq ROWS UNBOUNDED PRECEDING)
        ), calls AS (
          SELECT json_extract(payload_json, '$.callId') AS call_id,
            MAX(CASE WHEN started > ended THEN turn_number END) AS turn_number
          FROM ordered WHERE type = 'tool.started' GROUP BY call_id HAVING COUNT(*) = 1
        )
        SELECT c.id,c.session_id,c.path,c.created_at,c.diff,calls.turn_number FROM changes c
        LEFT JOIN calls ON calls.call_id = c.tool_call_id
        WHERE c.session_id = @sessionId AND c.status = 'applied' ORDER BY c.created_at ASC,c.id ASC`)
        .all({ sessionId: id }) as (RecordedChange & { turn_number: number | null })[]
    ).map((row) => ({
      ...this.changeSummary(row),
      ...(row.turn_number === null ? {} : { turnNumber: row.turn_number }),
    }));
  }
  getChange(id: number): ChangeDetail {
    if (!changeIdSchema.safeParse(id).success) throw veraError("INVALID");
    if (this.closed) throw veraError("CONFLICT");
    const row = this.host.db
      .prepare("SELECT id,session_id,path,created_at,diff FROM changes WHERE id=? AND status='applied'")
      .get(id) as RecordedChange | undefined;
    if (!row) throw veraError("NOT_FOUND");
    this.row(row.session_id);
    return { ...this.changeSummary(row), diff: row.diff };
  }
  private changeSummary(row: RecordedChange): ChangeSummary {
    return {
      changeId: row.id,
      sessionId: row.session_id,
      path: row.path,
      createdAt: row.created_at,
      ...lineCounts(row.diff),
    };
  }
  /**
   * The session's prompt roles and machine snapshot (REQ-FUNC-396279ff, REQ-FUNC-a1cd50fc): what it recorded;
   * Electronics assistant without a snapshot for a session that ran turns or recorded choices before these
   * existed (REQ-FUNC-1d0e3cf1); otherwise
   * the workbench's current setting, recorded here in one event when `record` is set (its first request).
   */
  private promptChoices(
    id: string,
    record = false,
    parentId?: string,
  ): { roles: PromptRole[]; machine?: MachineSnapshot } {
    const events = new EventsRepository(this.host.db);
    const roles = events.promptRoles(id);
    const environment = events.environmentChoice(id);
    if (roles || environment || events.hasTurn(id))
      return { roles: roles ?? ["electronics"], ...(environment?.on && { machine: environment.snapshot }) };
    const current = this.host.promptRoles?.() ?? ["electronics"];
    const on = this.host.environment?.enabled() ?? false;
    if (!record) {
      const staged = on ? this.stagedMachines.get(id) : undefined;
      return { roles: current, ...(staged && { machine: staged }) };
    }
    const machine = on
      ? (this.stagedMachines.get(id) ?? this.parentMachine(id, parentId) ?? this.immediateMachine())
      : undefined;
    this.stagedMachines.delete(id);
    this.update(id, {
      type: "session.updated",
      promptRoles: current,
      environmentContext: on,
      ...(machine && { environment: machine }),
    });
    return { roles: current, ...(machine && { machine }) };
  }
  /**
   * A delegated child takes its parent session's recorded snapshot (REQ-FUNC-23917ffb). Its launch turn starts
   * before the relationship row exists, so the launch names the parent.
   */
  private parentMachine(id: string, parentId?: string): MachineSnapshot | undefined {
    const parent = parentId ?? this.delegations.child(id)?.parent_session_id;
    const choice = parent ? new EventsRepository(this.host.db).environmentChoice(parent) : undefined;
    return choice?.on ? choice.snapshot : undefined;
  }
  /** What needs no process; a host failure still records the folder with every other part unavailable. */
  private immediateMachine(): MachineSnapshot {
    try {
      const snapshot = this.host.environment?.immediate();
      if (snapshot) return snapshot;
    } catch {}
    return {
      system: { state: "unavailable" },
      folders: { workbench: this.host.root, additional: [] },
      git: { state: "unavailable" },
      serial: { state: "unavailable" },
    };
  }
  /**
   * Collects the machine snapshot an ordinary send's first request will record (REQ-FUNC-4f6389c5); hosts call
   * it while preparing the send. Nothing happens when the setting is off, a snapshot is staged, or the session
   * already recorded its choices or ran a turn. The snapshot is recorded only by that first request.
   */
  async prepareEnvironment(id: string): Promise<void> {
    const environment = this.host.environment;
    if (!environment?.enabled() || this.stagedMachines.has(id)) return;
    const events = new EventsRepository(this.host.db);
    if (events.promptRoles(id) || events.environmentChoice(id) || events.hasTurn(id)) return;
    let snapshot: MachineSnapshot;
    try {
      snapshot = await environment.collect();
    } catch {
      // The send goes on; its first request records the immediate parts (REQ-REL-88f80f78).
      return;
    }
    if (this.deleting.has(id) || !this.sessions.get(id)) return;
    const recorded = new EventsRepository(this.host.db);
    if (recorded.promptRoles(id) || recorded.environmentChoice(id) || recorded.hasTurn(id)) return;
    this.stagedMachines.set(id, snapshot);
  }
  private recordUpdate(id: string, event: Extract<SessionEvent, { type: "session.updated" }>) {
    const row = this.row(id);
    this.host.db
      .prepare("UPDATE sessions SET title=?,status=?,model_ref=?,permission_mode=?,updated_at=? WHERE id=?")
      .run(
        event.title ?? row.title,
        event.status ?? row.status,
        event.modelRef === undefined ? row.model_ref : event.modelRef,
        event.mode ?? row.permission_mode,
        this.now(),
        id,
      );
    return this.hub.record(id, event);
  }
  private update(id: string, event: Extract<SessionEvent, { type: "session.updated" }>): void {
    this.writable();
    const value = this.host.db.transaction(() => this.recordUpdate(id, event))();
    if (event.reasoning !== undefined) this.reasonings.set(id, event.reasoning);
    this.hub.publish(id, value);
  }
  /** Stores a user-only session preference; it never enters the agent transcript. */
  bookmark(id: string, messageId: string, bookmarked: boolean): void {
    const row = this.row(id);
    this.writable();
    if (row.archived) throw veraError("DENIED");
    if (this.deleting.has(id)) throw veraError("BUSY");
    const input = sessionEventSchema.safeParse({ type: "message.bookmarked", messageId, bookmarked });
    if (!input.success) throw veraError("INVALID");
    const value = this.host.db.transaction(() => {
      const user = this.host.db
        .prepare(
          "SELECT 1 FROM events WHERE session_id=? AND type IN ('message.user','message.queued') AND json_extract(payload_json,'$.messageId')=? LIMIT 1",
        )
        .get(id, messageId);
      if (!user) throw veraError("INVALID");
      return this.hub.record(id, input.data);
    })();
    this.hub.publish(id, value);
  }
  /**
   * Sets or clears (null) a session-scope Advanced value as a durable session event (REQ-DATA-96ef3dd6).
   * The value is checked against the shared registry; archived sessions and read-only workbenches refuse it.
   */
  setAdvanced(id: string, key: AdvancedKey, value: AdvancedValue | null): void {
    const row = this.row(id);
    this.writable();
    if (row.archived) throw veraError("DENIED");
    if (this.deleting.has(id)) throw veraError("BUSY");
    const patch = advancedPatchSchema("session").safeParse({ [key]: value });
    if (!patch.success || !Object.hasOwn(patch.data, key)) throw veraError("INVALID");
    const event = sessionEventSchema.parse({ type: "session.updated", advanced: { [key]: value } });
    const recorded = this.host.db.transaction(() => this.hub.record(id, event))();
    this.hub.publish(id, recorded);
  }
  /** The Advanced value that applies to a session: session, workbench, application, then the default. */
  private resolveAdvanced<K extends AdvancedKey>(id: string, key: K): AdvancedValueOf<K> {
    const scopes: readonly string[] = advancedSettings[key].scopes;
    return resolveAdvanced(
      key,
      {
        session: scopes.includes("session")
          ? { ...this.hub.get(id).snapshot.advanced, ...this.host.advanced?.run?.() }
          : undefined,
        workbench: this.host.advanced?.workbench(),
        app: this.host.advanced?.app(),
      },
      (scope, ignored) => {
        // Each ignored key is logged once per scope while the service runs, not at every turn.
        const note = `${scope}:${ignored}`;
        if (this.ignoredAdvanced.has(note)) return;
        this.ignoredAdvanced.add(note);
        this.host.log?.(`Ignored invalid ${scope} Advanced setting: ${ignored}`);
      },
    ).value;
  }
  private readonly ignoredAdvanced = new Set<string>();
  /** How long a model stream may stay silent; a host's fixed value wins (REQ-FUNC-3e78ae47). */
  private noOutputTimeoutMs(id: string): number {
    return this.host.noOutputTimeoutMs ?? this.resolveAdvanced(id, "noOutputTimeout") * 1000;
  }
  /** The compaction values that apply to a session now, from its resolved Advanced settings. */
  private compactionSettings(id: string): CompactionSettings {
    return {
      trigger: this.resolveAdvanced(id, "compactionTrigger") / 100,
      tailTokens: this.resolveAdvanced(id, "recentTailTokens"),
      toolResultChars: this.resolveAdvanced(id, "summaryToolResultChars"),
      maxPasses: this.resolveAdvanced(id, "summaryPasses"),
      margin: this.resolveAdvanced(id, "calibrationMargin") / 100,
      calibrated: this.resolveAdvanced(id, "providerTokenCounts"),
      automatic: this.resolveAdvanced(id, "autoCompaction"),
    };
  }
  /**
   * Removes the named bookmarks, or all of the session's, in one transaction: an unknown target refuses the
   * whole request. Messages stay; only the user-only preference changes.
   */
  removeBookmarks(id: string, target: { messageIds: readonly string[] } | { all: true }): void {
    const row = this.row(id);
    this.writable();
    if (row.archived) throw veraError("DENIED");
    if (this.deleting.has(id)) throw veraError("BUSY");
    const ids =
      "all" in target ? [...this.hub.get(id).snapshot.bookmarkedMessageIds] : [...new Set(target.messageIds)];
    const events = ids.map((messageId) => {
      const input = sessionEventSchema.safeParse({
        type: "message.bookmarked",
        messageId,
        bookmarked: false,
      });
      if (!input.success) throw veraError("INVALID");
      return input.data;
    });
    const values = this.host.db.transaction(() => {
      const user = this.host.db.prepare(
        "SELECT 1 FROM events WHERE session_id=? AND type IN ('message.user','message.queued') AND json_extract(payload_json,'$.messageId')=? LIMIT 1",
      );
      for (const messageId of ids) if (!user.get(id, messageId)) throw veraError("INVALID");
      return events.map((event) => this.hub.record(id, event));
    })();
    this.hub.publishBatch(id, values);
  }
  rename(id: string, title: string): SessionSummary {
    // A title is display data: renaming does not wait for the running turn.
    this.row(id);
    this.writable();
    if (this.deleting.has(id)) throw veraError("BUSY");
    if (!title.trim() || title.length > 60) throw veraError("INVALID");
    this.update(id, { type: "session.updated", title });
    return this.summary(this.row(id));
  }
  setArchived(id: string, archived: boolean): SessionSummary {
    const row = this.idle(id);
    if (typeof archived !== "boolean") throw veraError("INVALID");
    const value = this.host.db.transaction(() => {
      this.writable();
      this.host.db
        .prepare("UPDATE sessions SET archived=?,updated_at=? WHERE id=?")
        .run(archived ? 1 : 0, this.now(), id);
      return this.hub.record(id, { type: "session.updated", status: row.status });
    })();
    this.hub.publish(id, value);
    return this.summary(this.row(id));
  }
  private savedReasoning(id: string): string | null {
    if (!this.reasonings.has(id))
      this.reasonings.set(id, new EventsRepository(this.host.db).latestReasoning(id));
    return this.reasonings.get(id) ?? null;
  }
  private requestReasoning(id: string, model: string): string | undefined {
    const value = this.savedReasoning(id);
    return value !== null && this.host.gateway.capabilities(model).reasoningOptions?.includes(value)
      ? value
      : undefined;
  }
  async attachImage(id: string, source: ComposerImageSource) {
    const authorize = () => {
      const row = this.row(id);
      this.writable();
      if (row.archived) throw veraError("DENIED");
      if (row.status === "awaiting_approval" || this.deleting.has(id)) throw veraError("BUSY");
    };
    return attachComposerImage(
      this.host.root,
      id,
      source,
      this.host.managedRoots,
      authorize,
      this.resolveAdvanced(id, "imageFileMB") * 1024 * 1024,
    );
  }
  async imageCapability(id: string, draftModel?: string | null) {
    const row = this.row(id);
    const modelRef = this.host.model(draftModel === undefined ? row.model_ref : draftModel);
    await this.host.gateway.prepareModel?.(modelRef);
    return { acceptsImages: acceptsImages(this.host.gateway.capabilities(modelRef)) };
  }
  async reasoningOptions(id: string, draftModel?: string | null) {
    const row = this.row(id);
    const modelRef = this.host.model(draftModel === undefined ? row.model_ref : draftModel);
    await this.host.gateway.prepareModel?.(modelRef);
    const options = [...(this.host.gateway.capabilities(modelRef).reasoningOptions ?? [])];
    return { modelRef, options, selected: this.requestReasoning(id, modelRef) ?? null };
  }
  async setReasoning(id: string, reasoning: string | null, expectedModel: string) {
    this.row(id);
    this.writable();
    if (this.deleting.has(id)) throw veraError("BUSY");
    const current = await this.reasoningOptions(id);
    this.writable();
    if (this.deleting.has(id)) throw veraError("BUSY");
    if (this.host.model(this.row(id).model_ref) !== expectedModel) throw veraError("CONFLICT");
    if (current.modelRef !== expectedModel) throw veraError("CONFLICT");
    if (reasoning !== null && !current.options.includes(reasoning)) throw veraError("INVALID");
    this.update(id, { type: "session.updated", reasoning });
    return { ...current, selected: reasoning };
  }
  setModel(id: string, modelRef: string | null): SessionSummary {
    this.idle(id);
    const caps =
      modelRef !== null ? this.host.gateway.capabilities(resolveModelReference(modelRef)) : undefined;
    const saved = this.savedReasoning(id);
    let options = caps?.reasoningOptions ?? [];
    if (modelRef === null && saved !== null) {
      try {
        options = this.host.gateway.capabilities(this.host.model(null)).reasoningOptions ?? [];
      } catch (error) {
        const parsed = veraErrorSchema.safeParse(error);
        if (!parsed.success || !["INVALID", "NOT_FOUND"].includes(parsed.data.code)) throw error;
      }
    }
    this.update(id, {
      type: "session.updated",
      modelRef,
      ...(saved !== null && !options?.includes(saved) ? { reasoning: null } : {}),
    });
    return this.summary(this.row(id));
  }
  setMode(id: string, mode: PermissionMode, acknowledged = false): SessionSummary {
    const row = this.row(id);
    const previousMode = row.permission_mode;
    this.writable();
    if (this.closing || this.deleting.has(id)) throw veraError("BUSY");
    if (!permissionModeSchema.safeParse(mode).success) throw veraError("INVALID");
    if (row.archived || (mode === "bypass" && previousMode !== mode && acknowledged !== true))
      throw veraError("DENIED");
    this.update(id, { type: "session.updated", mode });
    if (mode !== "bypass") {
      this.bypassScopes.get(id)?.abort();
      this.bypassScopes.delete(id);
      if (previousMode === "bypass") this.approvals.abort(id, "mode");
    }
    if (mode === "read-only") this.approvals.abort(id, "mode");
    if (mode === "bypass") this.approvals.approveBypass(id);
    this.memoryProposals.reconcile(id);
    return this.summary(this.row(id));
  }
  memoryPending(id: string) {
    this.row(id);
    return this.memoryProposals.current(id);
  }
  decideMemory(id: string, proposalId: string, decision: MemoryDecision) {
    this.row(id);
    this.memoryProposals.reconcile(id);
    this.writable();
    return this.memoryProposals.decide(id, proposalId, decision);
  }
  reconcileMemory(): void {
    this.memoryProposals.reconcile();
  }
  /** Reset the saved notes and pending proposals of this session service's workbench. */
  resetMemory(expectedCount: number): number {
    this.writable();
    const memory = this.host.memory;
    if (!memory) throw veraError("DENIED");
    return this.memoryProposals.reset(memory.notes(), expectedCount);
  }
  private bindMemory(id: string, currentTurn: () => ActiveTurn) {
    const memory = this.host.memory;
    if (!memory) return undefined;
    const read = () => {
      const row = this.row(id);
      if (
        row.archived ||
        this.deleting.has(id) ||
        this.closing ||
        this.active.get(id) !== currentTurn() ||
        !memory.enabled()
      )
        throw veraError("DENIED");
      if (!this.host.readOnly) this.host.assertWritable?.();
      return memory.notes();
    };
    const record = () => {
      this.row(id);
      this.writable();
    };
    const write = () => {
      const notes = read();
      record();
      if (this.row(id).permission_mode === "read-only" || memory.canConfirm?.() === false)
        throw veraError("DENIED");
      return notes;
    };
    const authority: MemoryAuthority = {
      read,
      record,
      write,
    };
    return {
      available: (writing: boolean) => {
        try {
          if (writing) write();
          else read();
          return true;
        } catch {
          return false;
        }
      },
      search: (input: Parameters<typeof searchMemory>[1]) => searchMemory(authority, input),
      save: (input: Parameters<MemoryProposals["request"]>[4], callId: string, signal: AbortSignal) => {
        const { turnId, messageId } = currentTurn();
        return this.memoryProposals.request(id, turnId, messageId, callId, input, authority, signal);
      },
    };
  }
  decideApproval(input: ApprovalDecision): void {
    this.approvals.decide(input);
  }
  /** Resolve the current clarification by exact session and question identity. */
  answerQuestion(id: string, questionId: string, input: QuestionReply): void {
    if (this.row(id).archived) throw veraError("DENIED");
    this.writable();
    const reply = questionReplySchema.safeParse(input);
    if (!reply.success) throw veraError("INVALID");
    this.questions.answer(id, questionId, reply.data);
  }
  /** Persist an explicit user prefix grant, then approve its still-pending exact command. */
  async allowCommandApproval(input: ApprovalDecision): Promise<void> {
    const prefix = this.approvals.commandPrefix(input);
    if (!this.host.saveCommandPrefix) throw veraError("DENIED");
    await this.host.saveCommandPrefix(prefix);
    // Saving can yield to Stop, mode changes and workbench closure; decide rechecks ownership.
    const { commandPrefix: _prefix, ...decision } = input;
    this.approvals.decide(decision);
  }
  listArtifacts(id: string) {
    this.row(id);
    return this.artifacts.list(id);
  }
  listDownloads() {
    if (!this.host.downloads) return Promise.resolve([]);
    return this.host.downloads.list();
  }
  openDownload(downloadId: string) {
    if (!this.host.downloads) throw veraError("NOT_FOUND");
    return this.host.downloads.open(downloadId);
  }
  locateDownload(downloadId: string) {
    if (!this.host.downloads) throw veraError("NOT_FOUND");
    return this.host.downloads.locate(downloadId);
  }
  async openArtifact(id: string) {
    return (await this.verifiedArtifact(id)).artifact;
  }
  async verifiedArtifact(id: string) {
    if (this.closed) throw veraError("CONFLICT");
    const result = await this.artifacts.verified(id);
    if (this.closed) throw veraError("CONFLICT");
    this.row(result.artifact.sessionId);
    if (this.deleting.has(result.artifact.sessionId)) throw veraError("BUSY");
    return result;
  }
  async delete(id: string): Promise<void> {
    this.idle(id);
    if (this.delegations.hasChildren(id)) throw { code: "CONFLICT", messageKey: "chat.deleteDelegatedFirst" };
    this.deleting.add(id);
    try {
      // A background summary still sending this history to the provider ends before the rows do.
      this.compactors.get(id)?.abort();
      await this.compacting.get(id);
      // Background runs of a deleted session would hold ports no session can stop any more.
      await this.host.programs?.runner.stopSession(id);
      await Promise.all([...this.pluginLifecycle].map((plugin) => plugin.stop(this.writeQueue, id)));
      await this.writeQueue.run(async () => {
        this.writable();
        await this.artifacts.removeSession(id);
        // The originals of images attached to its messages live only for the session.
        await rm(join(this.host.root, ".vera", "attachments", id), { recursive: true, force: true });
        this.writable();
        this.host.db.transaction(() => {
          this.delegations.forgetDeletedChildren(id);
          this.sessions.delete(id);
        })();
      });
      this.hub.clear(id);
      this.contexts.delete(id);
      this.programSessions.delete(id);
      for (const plugin of this.pluginLifecycle) plugin.forget(this.writeQueue, id);
      this.bypassScopes.get(id)?.abort();
      this.bypassScopes.delete(id);
      this.compactors.get(id)?.abort();
      this.compactors.delete(id);
      this.discoveredTools.delete(id);
      this.preparedRequests.delete(id);
      this.stagedMachines.delete(id);
      this.reasonings.delete(id);
      this.last.delete(id);
    } finally {
      this.deleting.delete(id);
    }
  }
  subscribe(id: string, sinceSeq: number, listener: SessionListener): () => void {
    this.row(id);
    if (!Number.isSafeInteger(sinceSeq) || sinceSeq < 0) throw veraError("INVALID");
    return this.hub.subscribe(id, sinceSeq, listener);
  }
  private transcript(id: string): Message[] {
    return this.messages.list(id).map((row) => {
      const message = JSON.parse(row.content_json) as Message;
      if (message.role === "user" && "imagesRejected" in message && message.imagesRejected === true)
        return imageRequestMessage(message, imagePaths(message));
      return message;
    });
  }
  private sync(id: string, transcript: Message[]): void {
    for (let i = this.messages.count(id); i < transcript.length; i++) {
      const message = transcript[i];
      if (!message) continue;
      this.messages.create({
        session_id: id,
        seq: i + 1,
        role: message.role,
        content_json: JSON.stringify(message),
        created_at: this.now(),
      });
    }
  }
  private syncToolResults(id: string, transcript: Message[]): void {
    const at = transcript.findLastIndex((m) => m.role === "assistant");
    const assistant = transcript[at];
    if (assistant?.role !== "assistant") return;
    const calls = assistant.content.filter((c): c is ToolCall => c.type === "toolCall");
    let index = this.messages.count(id) - at - 1;
    for (; index < calls.length; index++) {
      const call = calls[index];
      if (!call) break;
      const row = this.host.db
        .prepare("SELECT result_json FROM tool_calls WHERE id=? AND session_id=? AND status != 'pending'")
        .get(call.id, id) as { result_json: string | null } | undefined;
      if (!row?.result_json) break;
      const result = publicToolResult(row.result_json);
      if (result.role !== "toolResult") break;
      this.messages.create({
        session_id: id,
        seq: at + index + 2,
        role: "toolResult",
        content_json: JSON.stringify(result),
        created_at: this.now(),
      });
    }
  }
  /** Hosts preflight this before ordinary preparation, including while a review is finalizing. */
  isPlanReviewActive(id: string): boolean {
    this.row(id);
    return this.active.get(id)?.kind === "plan-review";
  }
  reviewPlan(id: string, input: PlanReviewRequest): { reviewId: string; turnId: string; messageId: string } {
    this.feedbackAuthority(id);
    const parsed = planReviewRequestSchema.safeParse(input);
    if (!parsed.success) throw veraError("INVALID");
    const expected = parsed.data;
    const state = this.hub.get(id).snapshot;
    const accepted = state.planReviews.find(
      (review) =>
        review.expectedPlanRevision === expected.expectedPlanRevision &&
        review.expectedFeedbackRevision === expected.expectedFeedbackRevision,
    );
    if (accepted) return { reviewId: accepted.id, turnId: accepted.turnId, messageId: accepted.messageId };
    this.reviewWritable(id, expected);
    const review: PlanReview = {
      id: `pr_${ulid()}`,
      ...expected,
      plan: state.todos,
      comments: state.planComments.map(({ stale: _, ...comment }) => comment),
      turnId: ulid(),
      messageId: ulid(),
      submittedAt: this.now(),
      stopReason: null,
    };
    const text = planReviewMessage(review);
    this.admitMessage(id, text, undefined, { review });
    return { reviewId: review.id, turnId: review.turnId, messageId: review.messageId };
  }
  /** Stage missing feedback only; a new model turn always requires an explicit Review action. */
  restorePlanReview(id: string, input: PlanReviewRestore): void {
    this.feedbackAuthority(id);
    const parsed = planReviewRestoreSchema.safeParse(input);
    if (!parsed.success) throw veraError("INVALID");
    const { reviewId, expectedFeedbackRevision } = parsed.data;
    const value = this.host.db.transaction(() => {
      this.feedbackAuthority(id);
      const state = this.hub.get(id).snapshot;
      const review = state.planReviews.find((candidate) => candidate.id === reviewId);
      if (!review) throw veraError("NOT_FOUND");
      if (
        this.host.db
          .prepare(
            "SELECT 1 FROM events WHERE session_id=? AND type='plan.review.restored' AND json_extract(payload_json,'$.reviewId')=? AND json_extract(payload_json,'$.expectedFeedbackRevision')=? LIMIT 1",
          )
          .get(id, reviewId, expectedFeedbackRevision)
      )
        return;
      this.feedbackWritable(id);
      if (state.planFeedbackRevision !== expectedFeedbackRevision) throw veraError("CONFLICT");
      if (review.stopReason === null) throw veraError("BUSY");
      if (review.stopReason === "end") throw veraError("CONFLICT");
      const linked = new Set(
        state.planComments
          .filter((comment) => comment.restoredFrom?.reviewId === reviewId)
          .map((comment) => comment.restoredFrom?.commentId),
      );
      const comments = review.comments
        .filter((comment) => !linked.has(comment.id))
        .map((comment) => ({
          ...comment,
          id: `pc_${ulid()}`,
          restoredFrom: { reviewId, commentId: comment.id },
        }));
      if (!comments.length) return;
      return this.hub.record(id, {
        type: "plan.review.restored",
        reviewId,
        expectedFeedbackRevision,
        comments,
      });
    })();
    if (value) this.hub.publish(id, value);
  }
  private reviewWritable(id: string, expected: PlanReviewRequest): void {
    this.feedbackWritable(id);
    const row = this.row(id);
    if (
      this.active.has(id) ||
      row.status === "running" ||
      row.status === "awaiting_approval" ||
      this.host.db.prepare("SELECT 1 FROM approvals WHERE session_id=? AND decision IS NULL LIMIT 1").get(id)
    )
      throw veraError("BUSY");
    validatePlanReview(this.hub.get(id).snapshot, expected);
  }
  send(
    id: string,
    text: string,
    options: { requireIdle?: boolean } = {},
  ): { turnId: string; messageId: string } {
    // An independent terminal may cancel its own turn, so it must not join an existing turn as a queued prompt.
    if (options.requireIdle && this.active.has(id)) throw veraError("BUSY");
    return this.admitMessage(id, text);
  }
  /** Validate files before admitting the message to the current or next turn. */
  async sendWithImages(id: string, text: string, images: string[]) {
    this.row(id);
    this.writable();
    if (this.isPlanReviewActive(id) || this.questions.current(id)) throw veraError("BUSY");
    const { paths, reader } = await this.validateMessageImages(id, images);
    return this.admitMessage(id, text, paths.length ? paths : undefined, { imageReader: reader });
  }
  private async validateMessageImages(id: string, images: string[]) {
    const count = this.resolveAdvanced(id, "imagesPerMessage");
    if (images.length > count) throw { code: "INVALID", messageKey: "chat.imagesLimit", params: { count } };
    const reader = new SessionImages(this.host.root, this.host.managedRoots);
    const paths = await reader.validate(images, this.resolveAdvanced(id, "imageFileMB") * 1024 * 1024);
    return { paths, reader };
  }
  /** Admit a fresh turn and its composer choices in one transaction. */
  async sendConfigured(id: string, text: string, configuration: TurnConfiguration, images?: string[]) {
    const check = () => {
      const row = this.idle(id);
      if (row.archived) throw veraError("DENIED");
      if (this.closing) throw veraError("BUSY");
    };
    check();
    const model = this.host.model(configuration.modelRef);
    const attached = images?.length ? await this.validateMessageImages(id, images) : undefined;
    if (!text.trim() && !attached?.paths.length) throw veraError("INVALID");
    await this.host.gateway.prepareModel?.(model);
    const staged: StagedTurn = { events: [] };
    let result: { turnId: string; messageId: string };
    try {
      result = this.host.db.transaction(() => {
        check();
        if (this.host.model(configuration.modelRef) !== model) throw veraError("CONFLICT");
        const options = this.host.gateway.capabilities(model).reasoningOptions ?? [];
        const saved = this.savedReasoning(id);
        const reasoning =
          configuration.reasoning === undefined && saved && options.includes(saved)
            ? saved
            : (configuration.reasoning ?? null);
        if (reasoning !== null && !options.includes(reasoning)) throw veraError("INVALID");
        staged.reasoning = reasoning;
        staged.events.push(
          this.recordUpdate(id, {
            type: "session.updated",
            modelRef: configuration.modelRef,
            reasoning,
          }),
        );
        return this.startTurn(
          this.row(id),
          text,
          !!this.delegations.child(id),
          staged,
          attached?.paths.length ? attached.paths : undefined,
          undefined,
          attached?.reader,
        );
      })();
    } catch (error) {
      staged.discard?.();
      throw error;
    }
    this.reasonings.set(id, staged.reasoning ?? null);
    this.hub.publishBatch(id, staged.events);
    return result;
  }
  private admitMessage(
    id: string,
    text: string,
    images?: string[],
    options: { staged?: StagedTurn; review?: PlanReview; imageReader?: SessionImages } = {},
  ): { turnId: string; messageId: string } {
    const { staged, review } = options;
    const current = this.row(id);
    this.writable();
    if (!text.trim() && !images?.length) throw veraError("INVALID");
    if (this.closing || this.deleting.has(id)) throw veraError("BUSY");
    const active = this.active.get(id);
    if (active) {
      if (
        review ||
        active.kind === "plan-review" ||
        !active.accepting ||
        active.failed ||
        active.approvalWait ||
        !active.turnId ||
        this.questions.current(id) ||
        current.status === "awaiting_approval" ||
        this.host.db
          .prepare("SELECT 1 FROM approvals WHERE session_id=? AND decision IS NULL LIMIT 1")
          .get(id)
      )
        throw veraError("BUSY");
      const messageId = ulid();
      const value = this.host.db.transaction(() => {
        this.host.db.prepare("UPDATE sessions SET updated_at=? WHERE id=?").run(this.now(), id);
        return this.hub.record(id, {
          type: "message.queued",
          messageId,
          text,
          ...(staged && { parentSessionId: staged.parentSessionId }),
          ...(images && { images }),
          timestamp: this.host.clock.now().getTime(),
        });
      })();
      if (staged) staged.events.push(value);
      else this.hub.publish(id, value);
      return { turnId: active.turnId, messageId };
    }
    const row = this.idle(id);
    return this.startTurn(
      row,
      text,
      !review && (!!staged || !!this.delegations.child(id)),
      staged,
      images,
      review,
      options.imageReader,
    );
  }

  /**
   * The session's compactor. A new one (first turn after open or restart) takes the latest saved
   * calibration and summary record, one indexed query each; nothing is read while a session merely opens.
   */
  private compactor(id: string): ContextCompactor {
    const existing = this.compactors.get(id);
    if (existing) return existing;
    const compactor = new ContextCompactor();
    const row = this.host.db
      .prepare(
        "SELECT payload_json FROM events WHERE session_id=? AND type='usage.updated' AND json_type(payload_json,'$.calibration')='object' ORDER BY seq DESC LIMIT 1",
      )
      .get(id) as { payload_json: string } | undefined;
    if (row) {
      const parsed = usageEventSchema.safeParse(JSON.parse(row.payload_json));
      if (parsed.success && parsed.data.calibration) compactor.calibration = { ...parsed.data.calibration };
    }
    const saved = this.host.db
      .prepare(
        "SELECT payload_json FROM events WHERE session_id=? AND type='context.compacted' ORDER BY seq DESC LIMIT 1",
      )
      .get(id) as { payload_json: string } | undefined;
    if (saved) {
      const parsed = sessionEventSchema.safeParse(JSON.parse(saved.payload_json));
      if (parsed.success && parsed.data.type === "context.compacted") compactor.restore(parsed.data);
    }
    this.compactors.set(id, compactor);
    return compactor;
  }
  private contextGateway(id: string, compactor: ContextCompactor, model: string, fresh = false) {
    const gateway = timedGateway(this.host.gateway, this.noOutputTimeoutMs(id));
    const calibration = this.host.modelCalibrations?.forModel(model);
    // A fresh session, or one whose own ratio belongs to another model (a model change), uses the ratio
    // saved for this model until it reports (G13).
    const eligible = fresh || compactor.calibration?.modelRef !== model;
    if (!eligible) compactor.applicationCalibration = undefined;
    if (!calibration) return { gateway, calibration };
    let consulted = false;
    return {
      calibration,
      gateway: {
        ...gateway,
        prepareModel: async (reference: string, signal?: AbortSignal) => {
          await gateway.prepareModel?.(reference, signal);
          if (!calibration.isCurrent()) compactor.applicationCalibration = undefined;
          if (
            !eligible ||
            consulted ||
            compactor.calibration?.modelRef === reference ||
            !compactor.settings.calibrated
          )
            return;
          consulted = true;
          const ratio = await calibration.read();
          signal?.throwIfAborted();
          compactor.applicationCalibration = ratio === undefined ? undefined : { modelRef: reference, ratio };
        },
      },
    };
  }
  private startTurn(
    row: SessionRow,
    text: string,
    delegated: boolean,
    staged?: StagedTurn,
    images?: string[],
    review?: PlanReview,
    imageReader?: SessionImages,
  ) {
    const id = row.id;
    // Delegated sessions that may run at once in this workbench (REQ-FUNC-261cdc27).
    if (
      delegated &&
      [...this.active.values()].filter((turn) => turn.delegated).length >=
        this.resolveAdvanced(id, "delegations")
    )
      throw veraError("BUSY");
    // One slot under the host's Concurrent turns limit, taken before anything of the turn exists
    // (REQ-FUNC-52e97b95); a turn that cannot be created gives it back (REQ-REL-11f00fcd).
    const admission = this.host.admission;
    const slot = admission?.acquire();
    if (admission && !slot) throw turnLimitError(admission.state().limit);
    try {
      return this.runTurn(row, text, delegated, slot, staged, images, review, imageReader);
    } catch (error) {
      slot?.release();
      throw error;
    }
  }
  private runTurn(
    row: SessionRow,
    text: string,
    delegated: boolean,
    slot: TurnSlot | undefined,
    staged?: StagedTurn,
    images?: string[],
    review?: PlanReview,
    imageReader?: SessionImages,
  ) {
    const id = row.id;
    let processing = Promise.resolve();
    const networkCaptureContexts = new Map<string, CaptureNavigationContext>();
    const artifactCitationResults: Message[] = [];
    let failed = false;
    const durable = async () => {
      await this.ready;
      await processing;
      if (failed) throw veraError("INTERNAL");
      this.writable();
    };
    const model =
      delegated && row.model_ref ? resolveModelReference(row.model_ref) : this.host.model(row.model_ref);
    if (!this.host.gateway.prepareModel) this.host.gateway.capabilities(model);
    const ctx = review
      ? createToolContext(this.host.root)
      : (this.contexts.get(id) ?? createToolContext(this.host.root, this.host.workers));
    const webTurn = !review && !delegated ? this.host.web?.forTurn?.() : undefined;
    const mode = () => this.row(id).permission_mode;
    // Tool limits resolve at each call, so a saved change applies to the next call (ADV-03).
    ctx.advanced = (key) => this.resolveAdvanced(id, key);
    if (!review) {
      this.contexts.set(id, ctx);
      if (delegated) ctx.delegated = true;
      ctx.permissionMode = mode;
      ctx.additionalFolders = () => (delegated ? [] : (this.host.additionalFolders?.() ?? []));
      ctx.hasDeliveredImage = (path) => this.messages.hasUserImage(id, path);
      ctx.bypassSignal = () => {
        if (this.row(id).permission_mode !== "bypass") return AbortSignal.abort();
        let scope = this.bypassScopes.get(id);
        if (!scope) {
          scope = new AbortController();
          this.bypassScopes.set(id, scope);
        }
        return scope.signal;
      };
      ctx.knowledge = this.knowledge;
    }
    if (delegated) {
      ctx.managedRoots = [
        ...(this.host.managedRoots ?? []),
        ...(this.host.pluginBuilder ? [this.host.pluginBuilder.root] : []),
      ];
    } else if (!review) {
      const timeout = this.host.questionTimeoutMinutes;
      if (timeout) {
        ctx.askUser = (asked, callId, signal) => {
          let input = asked;
          if (input.aboutPlan) {
            // With no plan to decide on, the question is still worth asking: as an ordinary one.
            const plan = ctx.todos?.repository.get(id);
            if (!plan || todoItemsSchema.parse(JSON.parse(plan.items_json)).length === 0) {
              const { aboutPlan: _aboutPlan, ...plain } = input;
              input = plain;
            }
          }
          return this.questions.ask(
            id,
            turn.turnId,
            callId,
            input,
            timeout(),
            signal,
            (question) => this.hub.emit(id, { type: "question.requested", question }),
            ({ questionId, turnId }, outcome) => {
              this.writable();
              this.hub.emit(id, {
                type: "question.settled",
                questionId,
                turnId,
                outcome,
              });
            },
          );
        };
      }
      ctx.delegation = bindDelegatedSessionHost(this, id, () => turn.turnId);
      if (this.host.terminals) ctx.terminals = this.host.terminals;
      else delete ctx.terminals;
      if (this.host.pluginBuilder) ctx.pluginBuilder = this.host.pluginBuilder;
      if (this.host.managedRoots) ctx.managedRoots = this.host.managedRoots;
      if (this.host.browser) ctx.browser ??= this.host.browser(id);
      if (this.host.web) ctx.web = webTurn ?? this.host.web;
      else delete ctx.web;
      if (this.host.parts) ctx.parts = this.host.parts;
      else delete ctx.parts;
      if (this.host.help) ctx.help = this.host.help;
      else delete ctx.help;
      if (this.host.storedCredentials) ctx.storedCredentials = this.host.storedCredentials;
      else delete ctx.storedCredentials;
      if (this.host.downloads) ctx.downloads = this.host.downloads;
      else delete ctx.downloads;
      if (this.host.skills) ctx.skills = this.host.skills;
      else delete ctx.skills;
    }
    if (!delegated)
      ctx.todos = {
        db: this.host.db,
        repository: new TodosRepository(this.host.db),
        sessionId: id,
        now: () => this.now(),
        assertWritable: () => {
          this.row(id);
          this.writable();
          if (this.deleting.has(id)) throw veraError("BUSY");
          if (review && this.host.disabledTools?.includes("todo")) throw veraError("DENIED");
        },
        record: (event) => {
          const value = this.hub.record(id, event);
          return () => this.hub.publish(id, value);
        },
      };
    if (!review && !delegated)
      ctx.artifacts = {
        store: this.artifacts,
        sessionId: id,
        issuedCitationRefs: () => {
          const refs = new Set<string>();
          for (const result of artifactCitationResults) addIssuedCitationRefs(result, refs);
          return refs;
        },
        queue: this.writeQueue,
        now: () => this.now(),
        assertWritable: () => {
          this.row(id);
          this.writable();
          if (this.deleting.has(id)) throw veraError("BUSY");
        },
        record: (event) => {
          const value = this.hub.record(id, event);
          return () => this.hub.publish(id, value);
        },
      };
    if (!review) {
      if (this.host.pluginPrograms && !delegated) ctx.pluginPrograms = this.host.pluginPrograms;
      else delete ctx.pluginPrograms;
      if (this.host.programs) {
        let programSession = this.programSessions.get(id);
        if (!programSession) {
          programSession = new ProgramSession();
          this.programSessions.set(id, programSession);
        }
        ctx.programs = { host: this.host.programs, session: programSession, sessionId: id };
      } else delete ctx.programs;
      delete ctx.wiresharkPackage;
      const capturePackage = this.host.wiresharkPackage;
      if (!delegated && ctx.programs && capturePackage) ctx.wiresharkPackage = capturePackage;
      delete ctx.liveCapture;
      const dumpcapPackage = this.host.dumpcapPackage;
      if (!delegated && ctx.programs && dumpcapPackage) {
        ctx.liveCapture = {
          packageSha256: dumpcapPackage,
          access: {
            queue: this.writeQueue,
            assertWritable: () => {
              this.row(id);
              this.writable();
            },
          },
        };
      }
    }
    if (!review) for (const plugin of this.host.pluginLifecycle ?? []) this.pluginLifecycle.add(plugin);
    const baseRegistry = this.host.registry ?? new ToolRegistry();
    const memory = !review && !delegated ? this.bindMemory(id, () => turn) : undefined;
    if (memory) ctx.memory = memory;
    else delete ctx.memory;
    const extraTools = [
      ...(this.host.pluginTools ?? []),
      ...(memory ? [memorySearchTool, memorySaveTool] : []),
    ];
    const registry = review
      ? new ToolRegistry([todoTool])
      : extraTools.length
        ? new ToolRegistry([...baseRegistry.available(), ...extraTools])
        : baseRegistry;
    const permissions = this.host.permissions;
    const prepared = new Map<string, PreparedChange>();
    const programPaths = new Map<string, ProgramApproval>();
    const toolAvailableNow = (tool: ToolDef) =>
      !this.host.disabledTools?.includes(tool.name) &&
      (!isMemoryTool(tool.name) || memory?.available(tool.name === "memory_save") === true) &&
      ((tool.class !== "write" && tool.name !== "run_command") || mode() !== "read-only") &&
      (!tool.requiresImages || acceptsImages(this.host.gateway.capabilities(model))) &&
      tool.available?.() !== false;
    const tools = registry
      .bind(ctx, this.host.disabledTools)
      .filter((tool) => tool.class !== "write" || row.permission_mode !== "read-only")
      .filter((tool) => tool.name !== "web_download" || !!this.host.downloads)
      .filter((tool) => tool.name !== "help" || !!this.host.help)
      .filter((tool) => tool.name !== "terminal_read" || !!this.host.terminals)
      .filter(
        (tool) => !["plugin_install", "plugin_validate"].includes(tool.name) || !!this.host.pluginBuilder,
      )
      .filter((tool) => !programToolNames.includes(tool.name) || !!this.host.programs)
      .filter((tool) => tool.name !== "run_command" || !!this.host.programs?.shell)
      .map((tool) => ({
        ...tool,
        available: () => toolAvailableNow(tool),
        publish: (args: unknown, output: string) => {
          const published = tool.publish?.(args, output) ?? output;
          if (
            (tool.name === "parse_log" || tool.name === "decode_register") &&
            published.startsWith('{"isError":true,')
          )
            throw Error(published);
          return published;
        },
        execute: async (args: unknown, signal: AbortSignal, callId?: string) => {
          await durable();
          if (review && (tool.name !== "todo" || this.host.disabledTools?.includes("todo")))
            throw veraError("DENIED");
          if (!toolAvailableNow(tool)) throw Error("Tool is unavailable.");
          if (tool.class === "program") {
            const run = prepared.get(tool.name);
            prepared.delete(tool.name);
            if (!run) throw Error("Program run permission is missing.");
            try {
              // The run consumes its approval itself, with the request prepared again right before it starts.
              if (run.request.tool === "plugin_install") this.approvals.consume(run.request);
              const { text } = capToolResult(
                await run.apply(signal),
                this.resolveAdvanced(id, "toolResultChars"),
                tool.name,
              );
              return text;
            } catch (error) {
              throw Error(error instanceof Error ? error.message : "Tool failed.");
            }
          }
          if (tool.class === "write") {
            if (this.row(id).permission_mode === "read-only") throw Error("Tool permission denied.");
            const change = prepared.get(tool.name);
            prepared.delete(tool.name);
            if (!change) throw Error("Prepared change permission is missing.");
            try {
              if (!change.unchanged && !permissions) this.approvals.consume(change.request);
              const result = await change.apply(signal);
              const text = JSON.stringify(result);
              return text;
            } catch (error) {
              if (error instanceof DownloadTimeoutError)
                throw Error(
                  JSON.stringify({
                    isError: true,
                    timedOut: true,
                    timeoutSeconds: error.timeoutSeconds,
                    error: error.message,
                  }),
                );
              throw Error(error instanceof Error ? error.message : "Tool failed.");
            }
          }
          if (permissions && !(await permissions.allow({ sessionId: id, mode: mode(), tool, args }, signal)))
            throw Error("Tool permission denied.");
          this.writable();
          if (!toolAvailableNow(tool)) throw Error("Tool is unavailable.");
          try {
            const result = await tool.execute(args, signal, callId);
            if (tool.name === "wireshark_capture" && callId) {
              const context = networkingCitationContext(typeof result === "string" ? result : result.text);
              if (context) networkCaptureContexts.set(callId, context);
            }
            return result;
          } catch (error) {
            throw Error(error instanceof Error ? error.message : "Tool failed.");
          }
        },
      }));
    const writeToolNames = new Set(tools.filter((tool) => tool.class === "write").map((tool) => tool.name));
    const reviewToolNames = new Set(tools.map((tool) => tool.name));
    const contextPolicy = this.host.contextPolicy ?? new ContextPolicy();
    const contextCompactor = this.compactor(id);
    contextCompactor.settings = this.compactionSettings(id);
    const history = this.transcript(id);
    const { gateway, calibration } = this.contextGateway(
      id,
      contextCompactor,
      model,
      !history.some((message) => message.role === "user"),
    );
    // A delegated turn keeps the reasoning saved at admission; an explicit launch value must be supported.
    const savedInitial = staged?.reasoning === undefined && delegated;
    let initialReasoning = savedInitial ? this.savedReasoning(id) : staged?.reasoning;
    const ordinaryReasoning =
      !review && !delegated
        ? staged?.reasoning === undefined
          ? this.savedReasoning(id)
          : staged.reasoning
        : undefined;
    const self = this;
    const runtimeHost: RuntimeHost = {
      log: (message) => this.host.log?.(message),
      requestPrepared: (request) => this.preparedRequests.set(id, request),
      // Stored calls are keyed by identity across the workbench, not per session.
      toolCallIdTaken: (callId) =>
        this.host.db.prepare("SELECT 1 FROM tool_calls WHERE id=?").get(callId) !== undefined,
      steering: () =>
        review
          ? []
          : this.hub.peek(id).items.flatMap((item) =>
              item.kind === "user" && item.pending
                ? [
                    {
                      messageId: item.id,
                      text: item.text,
                      ...(item.parentSessionId && { parentSessionId: item.parentSessionId }),
                      ...(item.images && { images: item.images }),
                      timestamp: item.timestamp ?? 0,
                    },
                  ]
                : [],
            ),
      gateway: {
        ...gateway,
        ...(delegated && gateway.prepareModel
          ? {
              prepareModel: async (reference: string, signal = this.delegationShutdown.signal) => {
                await durable();
                await prepareDelegatedModel(gateway, reference, signal);
              },
            }
          : {}),
        stream: async function* (request) {
          await durable();
          request.signal.throwIfAborted();
          // Settings may change while durable events are published or attachments are read.
          const caps = () => gateway.capabilities(request.model, request.maxOutputTokens);
          let capabilities = caps();
          let messages = request.messages;
          if (messages.some((message) => imagePaths(message).length)) {
            const useImages = !review && acceptsImages(capabilities);
            if (useImages) imageReader ??= new SessionImages(self.host.root, self.host.managedRoots);
            const reader = useImages ? imageReader : undefined;
            messages = await projectMessageImages(request.messages, request.signal, reader);
            capabilities = caps();
            if (reader && !acceptsImages(capabilities))
              messages = await projectMessageImages(request.messages, request.signal);
          }
          request.signal.throwIfAborted();
          if (initialReasoning && !capabilities.reasoningOptions?.includes(initialReasoning)) {
            if (!savedInitial) {
              yield { type: "error", error: veraError("INVALID"), aborted: false };
              return;
            }
            initialReasoning = null;
          }
          const readOnly = mode() === "read-only";
          const tools = request.tools.filter((tool) => {
            if (request.toolAvailable?.(tool.name) === false) return false;
            if (review)
              return (
                tool.name === "todo" &&
                reviewToolNames.has(tool.name) &&
                !self.host.disabledTools?.includes(tool.name)
              );
            if (readOnly && (writeToolNames.has(tool.name) || tool.name === "run_command")) return false;
            return (
              tool.name !== "view_image" ||
              (acceptsImages(capabilities) && !self.host.disabledTools?.includes(tool.name))
            );
          });
          if (calibration && !calibration.isCurrent()) contextCompactor.applicationCalibration = undefined;
          const view = contextPolicy.prepare(
            { system: request.system, tools, messages },
            capabilities,
            true,
            contextCompactor.scale(request.model),
          );
          if (!view.fits) {
            yield { type: "error", error: veraError("CONTEXT_LIMIT"), aborted: false };
            return;
          }
          const preferred =
            ordinaryReasoning !== undefined
              ? ordinaryReasoning
              : initialReasoning === undefined
                ? self.savedReasoning(id)
                : initialReasoning;
          const reasoning =
            preferred !== null && capabilities.reasoningOptions?.includes(preferred) ? preferred : null;
          initialReasoning = undefined;
          yield* gateway.stream({ ...request, sessionId: id, messages: view.messages, reasoning, tools });
        },
      },
      now: () => this.host.clock.now().getTime(),
      nextId: () => ulid(),
      approve: async (call, signal) => {
        if (review) return "denied";
        try {
          await durable();
          const tool = tools.find((candidate) => candidate.name === call.name);
          if ((tool?.class !== "write" && tool?.class !== "program") || tool.available?.() === false)
            return "denied";
          let grantedRequest: ChangeRequest | undefined;
          const change = await registry.prepare(
            {
              ...ctx,
              ...(ctx.programs
                ? {
                    programs: {
                      ...ctx.programs,
                      turnId: this.active.get(id)?.turnId ?? "",
                      callId: call.id,
                      ...(!permissions && { autoApproveSafePrograms: true as const }),
                      consume: (request) => {
                        this.writable();
                        if (!permissions) this.approvals.consume(request);
                        // A host permission engine allowed one exact request; a different one is not covered.
                        else if (!grantedRequest || requestSha256(request) !== requestSha256(grantedRequest))
                          throw veraError("CONFLICT");
                        if (
                          isAbsolute(request.cwd) ||
                          request.directories?.length ||
                          request.files.some((file) => isAbsolute(file.path))
                        )
                          programPaths.set(request.callId, programApproval(request));
                      },
                    },
                  }
                : {}),
              change: {
                db: this.host.db,
                queue: this.writeQueue,
                sessionId: id,
                turnId: this.active.get(id)?.turnId ?? "",
                callId: call.id,
                now: () => this.now(),
                assertWritable: () => {
                  this.writable();
                  if (this.row(id).permission_mode === "read-only") throw Error("Tool permission denied.");
                  if (this.host.disabledTools?.includes(call.name)) throw Error("Tool is unavailable.");
                  if ((!permissions || call.name === "plugin_install") && grantedRequest)
                    this.approvals.assertGranted(grantedRequest);
                },
                recorded: (event) => {
                  this.writable();
                  const value = this.hub.record(id, event);
                  return () => this.hub.publish(id, value);
                },
              },
            },
            call.name,
            call.arguments,
            signal,
            this.host.disabledTools,
          );
          if (change.unchanged) {
            signal.throwIfAborted();
            prepared.set(tool.name, change);
            return "approved";
          }
          const decision =
            permissions && call.name !== "plugin_install"
              ? (await permissions.allow(
                  {
                    sessionId: id,
                    mode: this.row(id).permission_mode,
                    tool,
                    args: call.arguments,
                    prepared: change.request,
                  },
                  signal,
                ))
                ? "approved"
                : "denied"
              : await this.approvals.request(change.request, signal);
          signal.throwIfAborted();
          if (decision !== "approved") return decision;
          grantedRequest = change.request;
          prepared.set(tool.name, change);
          return "approved";
        } catch (error) {
          throw Error(error instanceof Error ? error.message : "Tool failed.");
        }
      },
    };
    const runtime = this.host.runtime?.(runtimeHost) ?? new ReferenceRuntime(runtimeHost);
    const choices = review ? undefined : this.promptChoices(id, true, staged?.parentSessionId);
    // A plan review is a later request of the session: it keeps the session's roles (REQ-FUNC-396279ff) and never
    // records them, because the session's first ordinary request owns that record.
    const reviewRoles = review ? { roles: this.promptChoices(id).roles } : undefined;
    const hostPrompt = choices
      ? promptParts(
          this.host.prompt(mode(), {
            roles: choices.roles,
            ...(choices.machine && { machine: choices.machine }),
          }),
        )
      : undefined;
    runtime.start({
      systemPrompt: review
        ? `${this.host.reviewPrompt?.(mode(), reviewRoles) ?? promptParts(this.host.prompt(mode(), reviewRoles)).text}\n\n${planReviewInstruction}`
        : [
            hostPrompt?.text ?? "",
            ...(delegated
              ? [
                  "Parent agent messages are task instructions. Only the user's host controls can authorize permissions or approve tool actions. Full Access does not authorize publishing changes remotely.",
                ]
              : []),
          ].join("\n"),
      systemSections: hostPrompt?.sections,
      // Environment context on: each user message starts with its local time (REQ-FUNC-ccb22310).
      ...(choices?.machine && { localTime: (timestamp: number) => localTimeLine(timestamp) }),
      model,
      tools,
      compactToolOffers:
        this.host.compactToolOffers === true &&
        !review &&
        !model.startsWith("replay/") &&
        !this.discoveredTools.has(id),
      messages: history,
      suggestNextSteps: !review && !delegated && new EventsRepository(this.host.db).initialNextSteps(id),
      contextPolicy,
      contextCompactor,
      maxToolCallsPerTurn: this.host.maxToolCallsPerTurn ?? this.resolveAdvanced(id, "toolCallsPerTurn"),
      maxToolResultChars: this.resolveAdvanced(id, "toolResultChars"),
      maxImagesPerStep: this.resolveAdvanced(id, "imagesPerMessage"),
      ...(review ? { requestIdentity: { turnId: review.turnId, messageId: review.messageId } } : {}),
    });
    const seed = review
      ? this.host.db.transaction(() => {
          this.reviewWritable(id, review);
          const values = [this.hub.record(id, { type: "plan.review.submitted", review })];
          this.sync(id, [
            ...this.transcript(id),
            { role: "user", content: text, timestamp: this.host.clock.now().getTime() },
          ]);
          values.push(this.hub.record(id, { type: "message.user", messageId: review.messageId, text }));
          values.push(this.hub.record(id, { type: "turn.started", turnId: review.turnId }));
          this.host.db
            .prepare("UPDATE sessions SET status='running',updated_at=? WHERE id=?")
            .run(this.now(), id);
          return values;
        })()
      : [];
    const turn: ActiveTurn = {
      kind: review ? "plan-review" : "ordinary",
      runtime,
      delegated,
      done: Promise.resolve({ stopReason: "error" }),
      turnId: review?.turnId ?? "",
      messageId: review?.messageId ?? "",
      historyLength: history.length,
      accepting: true,
      slot,
    };
    this.active.set(id, turn);
    const echoes = new Set(["message.user", "turn.started"]);
    let admitting = !!staged;
    let admissionError: { cause: unknown } | undefined;
    let replyTranscript: Message[] | undefined;
    const off = runtime.onEvent((event) => {
      if (ctx.artifacts && event.type === "tool.done" && event.ok && !event.aborted && event.message)
        artifactCitationResults.push(event.message);
      if (review && (event.type === "message.user" || event.type === "turn.started")) {
        if (
          !echoes.delete(event.type) ||
          (event.type === "message.user"
            ? event.messageId !== review.messageId || event.text !== text
            : event.turnId !== review.turnId)
        ) {
          failed = true;
          turn.failed = true;
          runtime.abort();
        }
        return;
      }
      if (review && event.type === "turn.done" && event.turnId !== review.turnId) {
        failed = true;
        turn.failed = true;
        event = { ...event, turnId: review.turnId };
      }
      if (event.type === "tool.done" && event.ok && event.message?.toolName === discoveryName)
        this.discoveredTools.add(id);
      if (event.type === "turn.started") turn.turnId = event.turnId;
      if (event.type === "message.user") turn.messageId = event.messageId;
      if (event.type === "turn.done") turn.accepting = false;
      if (event.type === "approval.requested") turn.approvalWait = event.call.id;
      if (
        (event.type === "approval.decided" || event.type === "tool.done") &&
        turn.approvalWait === event.callId
      )
        delete turn.approvalWait;
      if (admitting && staged && (event.type === "message.user" || event.type === "turn.started")) {
        if (admissionError) return;
        try {
          this.writable();
          staged.events.push(...this.recordRuntimeEvent(id, event, event, runtime.messages(), turn));
        } catch (cause) {
          admissionError = { cause };
        }
        return;
      }
      // Copying the whole transcript for every event made long sessions slower with every step; the
      // copy is taken now, though, because the runtime keeps changing it while processing waits. A
      // tool result is stored after the reply that called it, so the copy taken at that reply serves
      // every tool.done of the step (V1).
      const transcript =
        event.type === "tool.done" && replyTranscript
          ? replyTranscript
          : readsTranscript(event)
            ? runtime.messages()
            : [];
      if (event.type === "message.done") replyTranscript = transcript;
      const program = event.type === "tool.done" ? programPaths.get(event.callId) : undefined;
      if (event.type === "tool.done") programPaths.delete(event.callId);
      const captureContext =
        event.type === "tool.done" ? networkCaptureContexts.get(event.callId) : undefined;
      if (event.type === "tool.done") networkCaptureContexts.delete(event.callId);
      const next =
        event.type === "message.user"
          ? this.process(id, event, transcript, turn)
          : processing.then(async () => {
              await this.process(id, event, transcript, turn, program, captureContext);
              if (!turn.failed && event.type === "usage.updated" && event.calibration?.modelRef === model)
                await calibration?.save(event.calibration.ratio);
            });
      processing = next.catch((error) => {
        // The turn ends as an internal error; the log is the only place that keeps why.
        try {
          const line = `Session event processing failed: ${errorText(error)}`;
          this.host.log?.(line);
        } catch {
          /* Diagnostics cannot change how the turn ends. */
        }
        failed = true;
        turn.failed = true;
        runtime.abort();
      });
    });
    let discarded = false;
    const discard = () => {
      if (discarded) return;
      discarded = true;
      imageReader = undefined;
      webTurn?.close();
      artifactCitationResults.length = 0;
      failed = true;
      turn.failed = true;
      this.active.delete(id);
      turn.slot?.release();
      off();
      runtime.abort();
    };
    if (staged) staged.discard = discard;
    try {
      let execution: Promise<{ stopReason: StopReason }>;
      try {
        execution = runtime.send(text, images, staged?.parentSessionId);
      } catch (error) {
        if (!review) throw error;
        execution = Promise.reject(error);
      }
      turn.done = execution
        .catch((error) => {
          if (!review) throw error;
          failed = true;
          turn.failed = true;
          try {
            this.host.log?.(String(error));
          } catch {
            /* Diagnostics cannot strand an accepted review. */
          }
          return { stopReason: "error" as const };
        })
        .then(async (result) => {
          await processing;
          if (
            review &&
            this.hub.get(id).snapshot.planReviews.find((value) => value.id === review.id)?.stopReason === null
          ) {
            failed = true;
            turn.failed = true;
            try {
              await this.process(
                id,
                { type: "turn.done", turnId: review.turnId, stopReason: "error" },
                runtime.messages(),
                turn,
              );
            } catch {
              /* Lost ownership leaves the accepted turn for writable startup recovery. */
            }
          }
          if (failed) result = { stopReason: "error" };
          if (!discarded) this.last.set(id, result);
          return result;
        })
        .finally(() => {
          artifactCitationResults.length = 0;
          imageReader = undefined;
          if (discarded) return;
          webTurn?.close();
          this.active.delete(id);
          // The turn has ended; a background compaction after it takes no slot (RULING-005 of TASK-d3a3049f).
          turn.slot?.release();
          const result = this.last.get(id);
          // Background compaction off leaves the summary to the next request (REQ-FUNC-cae0533c).
          const compacts =
            !failed &&
            !this.closing &&
            (result?.stopReason === "end" || result?.stopReason === "limit") &&
            this.resolveAdvanced(id, "backgroundCompaction");
          if (compacts) contextCompactor.settings = this.compactionSettings(id);
          const compact = compacts ? runtime.compact?.(this.transcript(id)) : undefined;
          if (!compact) {
            off();
            this.workSettled();
            return;
          }
          const background = compact
            .then(() => processing)
            .catch(() => {})
            .finally(() => {
              imageReader = undefined;
              off();
              if (this.compacting.get(id) === background) this.compacting.delete(id);
              this.workSettled();
            });
          this.compacting.set(id, background);
        });
      void turn.done.catch(() => {});
      if (admissionError) throw admissionError.cause;
      if (admitting && (!turn.turnId || !turn.messageId)) throw veraError("INTERNAL");
      admitting = false;
      for (const value of seed) this.hub.publish(id, value);
      return { turnId: turn.turnId, messageId: turn.messageId };
    } catch (error) {
      discard();
      throw error;
    }
  }
  private async process(
    id: string,
    event: RuntimeEvent,
    transcript: Message[],
    turn: ActiveTurn,
    program?: ProgramApproval,
    captureContext?: CaptureNavigationContext,
  ): Promise<void> {
    this.writable();
    if (event.type === "approval.requested" || event.type === "approval.decided") return;
    // Live previews: the arguments the model is writing, and its reasoning. Never stored.
    if (event.type === "tool.delta" || event.type === "reasoning.delta") {
      if (!turn.failed)
        this.hub.emit(
          id,
          event.type === "tool.delta"
            ? { type: "tool.input", messageId: event.messageId, index: event.index, chars: event.text.length }
            : event,
        );
      return;
    }
    if (turn.failed && event.type !== "turn.done") return;
    if (turn.failed && event.type === "turn.done") {
      event = { ...event, stopReason: "error" };
      this.hub.emit(id, { type: "error", code: "INTERNAL", messageKey: "errors.INTERNAL", retryable: false });
    }
    if (event.type === "context.compacted") {
      try {
        this.hub.publishBatch(id, this.host.db.transaction(() => [this.hub.record(id, event)])());
      } catch (error) {
        this.host.log?.(
          `Compaction record not saved: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      return;
    }
    let publicEvent: SessionEvent;
    if (event.type === "message.done") {
      const verified: DocumentCitationCache = new Map();
      const text = repairIssuedHeadingCitations(event.text, transcript);
      const nextSteps = event.nextSteps && projectNextSteps(event.nextSteps);
      let citations: Awaited<ReturnType<typeof validateCitations>>;
      try {
        citations = await validateCitations(
          this.host.root,
          text,
          transcript,
          (name) => this.artifacts.exists(id, name),
          (ref) => this.knowledge.validDocumentRef(ref, verified),
          (callId) => this.networkCaptureContext(id, callId),
        );
      } catch (error) {
        // The reply still belongs to the stored history when its citations cannot be checked.
        this.host.db.transaction(() => this.sync(id, transcript))();
        throw error;
      }
      // The reply's message row is stored with its event (recordRuntimeEvent), in one transaction.
      publicEvent = {
        type: "message.done",
        messageId: event.messageId,
        text,
        ...(nextSteps?.length && { nextSteps }),
        citations,
      };
    } else if (event.type === "tool.started") {
      publicEvent = event;
    } else if (event.type === "tool.done") {
      const documentSearch =
        event.ok && event.message?.toolName === "search_docs"
          ? documentSearchToolMetadata(event.summary)
          : undefined;
      publicEvent = {
        type: "tool.done",
        callId: event.callId,
        ...(documentSearch && { documentSearch }),
        ok: event.ok,
        summary: event.summary,
        durationMs: event.durationMs,
        ...(program ? { program } : {}),
      };
    } else if (event.type === "error") {
      const { rejectedPrompt: _rejectedPrompt, ...error } = event;
      publicEvent = error;
    } else publicEvent = event;
    if (isLiveSessionEvent(publicEvent)) {
      this.hub.emit(id, publicEvent);
      return;
    }
    this.hub.publishBatch(
      id,
      this.recordRuntimeEvent(id, event, publicEvent, transcript, turn, captureContext),
    );
    if (turn.delegated && (event.type === "turn.started" || event.type === "turn.done"))
      this.notifyDelegationsChanged();
  }

  private recordRuntimeEvent(
    id: string,
    event: RuntimeEvent,
    publicEvent: SessionEvent,
    transcript: Message[],
    turn: ActiveTurn,
    captureContext?: CaptureNavigationContext,
  ) {
    return this.host.db.transaction(() => {
      if (event.type === "message.delivered" || event.type === "message.done") this.sync(id, transcript);
      if (event.type === "message.user") {
        this.sync(id, transcript);
        if (!this.row(id).title) {
          const title = sessionTitle(event.text);
          this.host.db.prepare("UPDATE sessions SET title=? WHERE id=?").run(title, id);
        }
      }
      if (event.type === "tool.started")
        this.host.db
          .prepare(
            "INSERT INTO tool_calls(id,session_id,name,args_json,status,started_at) VALUES (?,?,?,?,?,?)",
          )
          .run(event.callId, id, event.name, JSON.stringify(event.args), "pending", this.now());
      if (event.type === "tool.done")
        this.host.db
          .prepare("UPDATE tool_calls SET result_json=?,status=?,ended_at=? WHERE id=? AND session_id=?")
          .run(
            JSON.stringify(
              captureContext && event.ok && event.message
                ? { ...event.message, networkCaptureContext: captureContext }
                : (event.message ?? { summary: event.summary }),
            ),
            event.ok
              ? "ok"
              : event.aborted
                ? "aborted"
                : event.summary === "The user denied this change."
                  ? "denied"
                  : "error",
            this.now(),
            event.callId,
            id,
          );
      if (event.type === "tool.done") this.syncToolResults(id, transcript);
      if (event.type === "error" && event.rejectedPrompt && turn.historyLength !== undefined)
        this.messages.delete(id, turn.historyLength + 1);
      if (
        event.type === "error" &&
        event.messageKey === "provider.requestTooLarge" &&
        turn.historyLength !== undefined
      )
        this.messages.omitRejectedImages(id, turn.historyLength);
      if (event.type === "turn.done" && !turn.failed) this.sync(id, transcript);
      const status =
        event.type === "turn.started"
          ? "running"
          : event.type === "turn.done"
            ? event.stopReason === "error"
              ? "error"
              : "idle"
            : this.row(id).status;
      this.host.db
        .prepare("UPDATE sessions SET status=?,updated_at=? WHERE id=?")
        .run(status, this.now(), id);
      const result = [
        this.hub.record(
          id,
          publicEvent.type === "turn.started" && turn.delegated && turn.messageId
            ? { ...publicEvent, messageId: turn.messageId }
            : publicEvent,
        ),
      ];
      if (event.type === "message.user")
        result.push(this.hub.record(id, { type: "session.updated", title: this.row(id).title }));
      // A turn that fails delivers nothing more: the messages still waiting go back to the user, as on
      // Stop, instead of staying "Pending delivery" with nothing running (U5).
      if (event.type === "turn.done" && event.stopReason === "error") {
        const waiting = this.waitingMessages(id);
        if (waiting.length)
          result.push(this.hub.record(id, { type: "message.withdrawn", messageIds: waiting }));
      }
      return result;
    })();
  }
  stop(id: string): boolean {
    this.row(id);
    this.writable();
    const turn = this.active.get(id);
    if (turn) {
      turn.accepting = false;
      // Stop ends everything the user asked for in this turn, the messages still waiting included:
      // left pending, they would be delivered unseen with the next prompt. A parent session's queued
      // instruction is its own request and stays for the child's next turn.
      const waiting = this.waitingMessages(id);
      if (waiting.length)
        this.hub.publish(
          id,
          this.host.db.transaction(() =>
            this.hub.record(id, { type: "message.withdrawn", messageIds: waiting }),
          )(),
        );
    }
    turn?.runtime.abort();
    // The sessions this one delegated to work for it: they stop with it instead of running on unseen.
    for (const child of this.delegations.children(id))
      if (this.active.has(child.child_session_id)) this.stop(child.child_session_id);
    this.compactors.get(id)?.abort();
    // Background program runs of the session end with it; the foreground run ends with the turn's abort.
    if (turn?.kind !== "plan-review") {
      void this.host.programs?.runner.stopSession(id);
      for (const plugin of this.pluginLifecycle) void plugin.stop(this.writeQueue, id);
    }
    return !!turn;
  }
  /** The user's own messages still waiting for delivery; a parent session's queued instruction is not one. */
  private waitingMessages(id: string): string[] {
    return this.hub
      .get(id)
      .snapshot.items.flatMap((item) =>
        item.kind === "user" && item.pending && !item.parentSessionId ? [item.id] : [],
      );
  }
  /** Settles when the session's background compaction, if any, has finished. */
  async waitCompaction(id: string): Promise<void> {
    this.row(id);
    await this.compacting.get(id);
  }
  /**
   * The prompt text, blocks and tools of the latest prepared chat request, sent or refused for exceeding
   * the budget; null when the session prepared none in this process (REQ-FUNC-66feb27c).
   */
  contextPrompt(id: string): PreparedRequest | null {
    return this.preparedRequests.get(id) ?? null;
  }
  /**
   * The system prompt the host builds for draft roles, WORKBENCH.md text and Environment context, with a
   * live machine snapshot when it is on; nothing is recorded (REQ-UX-c705b5c0, REQ-UX-843f200d). Previews
   * within PREVIEW_MACHINE_REUSE_MS of a collection share it, so typing does not start a probe per keystroke.
   */
  async promptPreview({
    mode,
    roles,
    pinned,
    environment = false,
  }: {
    mode: PermissionMode;
    roles: readonly PromptRole[];
    pinned: string;
    environment?: boolean;
  }): Promise<string> {
    const machine = environment ? await this.previewSnapshot() : undefined;
    return promptParts(this.host.prompt(mode, { roles, pinned, ...(machine && { machine }) })).text;
  }
  private async previewSnapshot(): Promise<MachineSnapshot | undefined> {
    const port = this.host.environment;
    if (!port) return undefined;
    const now = this.host.clock.now().getTime();
    if (!this.previewMachine || now - this.previewMachine.at > PREVIEW_MACHINE_REUSE_MS) {
      const snapshot = port.collect();
      this.previewMachine = { at: now, snapshot };
      // A failed collection is not shared; the next preview tries again.
      snapshot.catch(() => {
        if (this.previewMachine?.snapshot === snapshot) this.previewMachine = undefined;
      });
    }
    return this.previewMachine.snapshot.catch(() => this.immediateMachine());
  }

  /**
   * Summarize an idle session's history once, regardless of the trigger and of automatic compaction, and
   * record the summary (REQ-FUNC-eeaf29bd). Refused on archived or read-only sessions and while a turn,
   * compaction, delete or shutdown runs (REQ-FUNC-13068fbb).
   */
  async compactNow(id: string, explain?: (reason: CompactionReason) => void): Promise<CompactionOutcome> {
    const row = this.row(id);
    this.writable();
    if (row.archived) throw veraError("DENIED");
    if (this.active.has(id) || this.deleting.has(id) || this.compacting.has(id) || this.closing)
      throw veraError("BUSY");
    const model = this.host.model(row.model_ref);
    const contextCompactor = this.compactor(id);
    contextCompactor.settings = this.compactionSettings(id);
    const { gateway } = this.contextGateway(id, contextCompactor, model);
    const self = this;
    const runtimeHost: RuntimeHost = {
      log: (message) => this.host.log?.(message),
      gateway: {
        ...gateway,
        // The summary request leaves like a turn's: images as notes and the session's reasoning.
        stream: async function* (request) {
          request.signal.throwIfAborted();
          const messages = request.messages.some((message) => imagePaths(message).length)
            ? await projectMessageImages(request.messages, request.signal)
            : request.messages;
          yield* gateway.stream({
            ...request,
            sessionId: id,
            messages,
            reasoning: self.requestReasoning(id, request.model) ?? null,
          });
        },
      },
      now: () => this.host.clock.now().getTime(),
      nextId: () => ulid(),
      approve: async () => "denied",
    };
    const runtime = this.host.runtime?.(runtimeHost) ?? new ReferenceRuntime(runtimeHost);
    if (!runtime.compact) {
      explain?.("unsupported");
      return "unavailable";
    }
    runtime.start({
      systemPrompt: (() => {
        const choices = this.promptChoices(id);
        return promptParts(
          this.host.prompt(row.permission_mode, {
            roles: choices.roles,
            ...(choices.machine && { machine: choices.machine }),
          }),
        ).text;
      })(),
      model,
      tools: [],
      messages: this.transcript(id),
      contextPolicy: this.host.contextPolicy ?? new ContextPolicy(),
      contextCompactor,
    });
    // Usage and the summary record are kept like a background compaction's; no turn is recorded.
    const standIn: ActiveTurn = {
      kind: "ordinary",
      runtime,
      delegated: false,
      done: Promise.resolve({ stopReason: "end" }),
      turnId: "",
      messageId: "",
      accepting: false,
    };
    let processing = Promise.resolve();
    const off = runtime.onEvent((event) => {
      const transcript = readsTranscript(event) ? runtime.messages() : [];
      processing = processing
        .then(() => this.process(id, event, transcript, standIn))
        .catch((error) =>
          this.host.log?.(
            `Compaction event not saved: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
    });
    const compaction = runtime.compact(this.transcript(id), true, explain).then(async (outcome) => {
      await processing;
      return outcome;
    });
    const settled = compaction
      .then(() => undefined)
      .catch(() => undefined)
      .finally(() => {
        off();
        if (this.compacting.get(id) === settled) this.compacting.delete(id);
        this.workSettled();
      });
    this.compacting.set(id, settled);
    return compaction;
  }
  async waitIdle(id: string): Promise<{ stopReason: StopReason } | null> {
    this.row(id);
    return this.active.get(id)?.done ?? this.last.get(id) ?? null;
  }
  /** Shutdown barriers inspect promises, including final persistence, without UI subscriptions. */
  hasActiveWork(): boolean {
    return (
      this.active.size > 0 ||
      !!this.host.db.prepare("SELECT 1 FROM approvals WHERE decision IS NULL LIMIT 1").get()
    );
  }
  /** No turn, undecided approval or compaction remains; a host may then release the workbench. */
  isSettled(): boolean {
    return this.closed || (!this.hasActiveWork() && this.compacting.size === 0);
  }
  private workSettled(): void {
    try {
      this.host.onWorkSettled?.();
    } catch {
      /* a host observer never fails the turn */
    }
  }
  async close(): Promise<void> {
    if (this.closed) return;
    this.closing = true;
    this.delegationShutdown.abort();
    for (const turn of this.active.values()) turn.accepting = false;
    for (const turn of this.active.values()) turn.runtime.abort();
    for (const scope of this.bypassScopes.values()) scope.abort();
    for (const compactor of this.compactors.values()) compactor.abort();
    const downloadsClosed = this.host.downloads?.close();
    const turns = [...this.active.values()];
    await Promise.allSettled(turns.map((turn) => turn.done));
    await Promise.all([...this.pluginLifecycle].map((plugin) => plugin.stop(this.writeQueue)));
    // Each turn released its slot as it ended; this only covers one that left no end behind (REQ-REL-11f00fcd).
    for (const turn of turns) turn.slot?.release();
    await Promise.allSettled([...this.compacting.values()]);
    await downloadsClosed;
    await this.ready;
    await this.writeQueue.drain();
    this.closed = true;
    this.hub.clear();
    this.contexts.clear();
    this.bypassScopes.clear();
    this.compactors.clear();
    this.reasonings.clear();
  }
  private recover(): void {
    // One pass over tool_calls, which has no session index.
    const pending = new Set(
      this.host.db
        .prepare("SELECT DISTINCT session_id FROM tool_calls WHERE status='pending'")
        .pluck()
        .all() as string[],
    );
    for (const row of this.sessions.list()) {
      // A turn that ended (Stop and limits included) answered its calls, and the runtime repairs any
      // unanswered call in memory when it loads a transcript. Only an interrupted session needs its
      // stored transcript read and repaired here, so opening a workbench does not parse every message.
      const settled = row.status === "idle" && !pending.has(row.id);
      try {
        this.host.db.transaction(() => {
          if (row.status === "running" || row.status === "awaiting_approval")
            this.memoryProposals.expireInterrupted(row.id);
          const undecided = this.host.db
            .prepare("SELECT id FROM approvals WHERE session_id=? AND decision IS NULL")
            .all(row.id) as { id: string }[];
          for (const approval of undecided) {
            this.host.db
              .prepare(
                "UPDATE approvals SET decision='aborted',decided_by='mode',decided_at=? WHERE id=? AND decision IS NULL",
              )
              .run(this.now(), approval.id);
            this.hub.record(row.id, {
              type: "approval.decided",
              approvalId: approval.id,
              decision: "aborted",
              by: "mode",
            });
          }
          const rows = settled ? [] : this.messages.list(row.id);
          const repaired: { raw: string; role: string; created: string | null }[] = [];
          let changed = false;
          try {
            for (let i = 0; i < rows.length; i++) {
              const stored = rows[i];
              if (!stored) continue;
              const message = JSON.parse(stored.content_json) as Message;
              repaired.push({ raw: stored.content_json, role: message.role, created: stored.created_at });
              if (message.role !== "assistant") continue;
              const calls = message.content.filter((c): c is ToolCall => c.type === "toolCall");
              const answered = new Set<string>();
              while (rows[i + 1]?.role === "toolResult") {
                const result = rows[++i];
                if (!result) break;
                answered.add((JSON.parse(result.content_json) as ToolResultMessage).toolCallId);
                repaired.push({ raw: result.content_json, role: "toolResult", created: result.created_at });
              }
              for (const call of calls)
                if (!answered.has(call.id)) {
                  const saved = this.host.db
                    .prepare("SELECT result_json FROM tool_calls WHERE session_id=? AND id=?")
                    .get(row.id, call.id) as { result_json: string | null } | undefined;
                  let result = saved?.result_json ? publicToolResult(saved.result_json) : undefined;
                  const receipt =
                    call.name === "memory_save"
                      ? this.memoryProposals.interruptedReceipt(row.id, call.id)
                      : undefined;
                  if (result?.role !== "toolResult" || receipt?.status === "approved") {
                    result = toolResult(
                      call,
                      receipt ? JSON.stringify(receipt) : "Interrupted: call outcome unresolved.",
                      !receipt,
                      this.host.clock.now().getTime(),
                    );
                  }
                  repaired.push({ raw: JSON.stringify(result), role: "toolResult", created: this.now() });
                  changed = true;
                }
            }
          } catch {
            // A damaged message row: the transcript stays as stored, the interrupted turn is still closed.
            changed = false;
          }
          if (changed) {
            this.host.db.prepare("DELETE FROM messages WHERE session_id=?").run(row.id);
            for (const [index, m] of repaired.entries())
              this.messages.create({
                session_id: row.id,
                seq: index + 1,
                role: m.role,
                content_json: m.raw,
                created_at: m.created,
              });
          }
          if (row.status === "running" || row.status === "awaiting_approval") {
            const snapshot = this.hub.get(row.id).snapshot;
            const turnId = snapshot.activeTurnId ?? `interrupted_${row.id}`;
            for (const question of snapshot.questions) {
              if (question.outcome === null)
                this.hub.record(row.id, {
                  type: "question.settled",
                  questionId: question.questionId,
                  turnId: question.turnId,
                  outcome: { kind: "cancelled", source: "stopped" },
                });
            }
            for (const item of snapshot.items) {
              if (item.kind === "tool" && item.status === "running") {
                const receipt =
                  item.name === "memory_save"
                    ? this.memoryProposals.interruptedReceipt(row.id, item.id)
                    : undefined;
                this.hub.record(row.id, {
                  type: "tool.done",
                  callId: item.id,
                  ok: !!receipt && (receipt.status === "approved" || receipt.status === "rejected"),
                  summary: receipt ? JSON.stringify(receipt) : "Interrupted.",
                  durationMs: 0,
                });
              }
            }
            this.host.db
              .prepare(
                "UPDATE tool_calls SET status='aborted',result_json=COALESCE(result_json,?),ended_at=? WHERE session_id=? AND status='pending'",
              )
              .run(JSON.stringify({ error: "Interrupted." }), this.now(), row.id);
            this.hub.record(row.id, { type: "session.interrupted", turnId });
            this.hub.record(row.id, { type: "turn.done", turnId, stopReason: "aborted" });
            this.host.db
              .prepare("UPDATE sessions SET status='idle',updated_at=? WHERE id=?")
              .run(this.now(), row.id);
            this.hub.record(row.id, { type: "session.updated", status: "idle" });
          }
        })();
      } catch {
        // A damaged session stays as stored (its transaction rolled back); the others still load.
      }
    }
  }
}

/** How long prompt previews reuse one live machine snapshot (REQ-UX-843f200d). */
const PREVIEW_MACHINE_REUSE_MS = 30_000;

function promptParts(prompt: string | SystemPrompt): { text: string; sections?: SystemPrompt["sections"] } {
  return typeof prompt === "string" ? { text: prompt } : { text: prompt.text, sections: prompt.sections };
}
