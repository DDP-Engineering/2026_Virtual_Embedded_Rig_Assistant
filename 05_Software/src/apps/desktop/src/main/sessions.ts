import {
  type AgentBrowserPort,
  browserToolNames,
  buildSystemPrompt,
  type Clock,
  collectMachineSnapshot,
  type EmbeddingPort,
  gitHead,
  type HelpLibrary,
  immediateMachineSnapshot,
  type LiveSessionActivity,
  type LoadedPlugin,
  loadPluginTools,
  type ModelCalibrationStore,
  officialCapturePlugin,
  officialDumpcapPlugin,
  officialPartsPlugin,
  type PartsProvider,
  type PermissionEngine,
  type PluginLifecycle,
  type PluginProgramHook,
  type PluginStore,
  type ProcessHost,
  type ProgramCredentials,
  type ProgramHost,
  type ProgramPromptEntry,
  type ProgramResolver,
  type ProgramRunner,
  programPromptEntries,
  SessionService,
  type SettingsService,
  type SkillCatalog,
  type StoredCredentials,
  type TerminalReader,
  type ToolDefinition,
  type ToolModuleTrust,
  ToolRegistry,
  type TurnAdmission,
  unavailablePartsTools,
  unavailableWebTools,
  type WebDownloads,
  type WebProvider,
  type WorkbenchService,
  type WorkerPool,
} from "@vera/core";
import {
  type EmbeddingModelId,
  type EventEnvelope,
  type HelpLanguage,
  type MachineSnapshot,
  type MemoryDecision,
  type PermissionMode,
  type PromptRole,
  partsSearchDefaults,
  type QuestionReply,
  resolveEnvironmentContext,
  resolveMemoryEnabled,
  resolveNextSteps,
  resolvePromptRoles,
  type SessionEvent,
  type SessionSummary,
  sessionSubscriptionSchema,
  sessionUnsubscriptionSchema,
  type TerminalCapability,
  veraError,
  veraErrorSchema,
  type WorkbenchConfig,
  type WorkbenchSnapshot,
} from "@vera/shared";
import type { DiagnosticOwner, DiagnosticsHub } from "./diagnostics.js";
import { authorizedSender, type InvokeSender, type RendererTarget } from "./ipc-router.js";
import type { ProviderGateway } from "./provider-gateway.js";
import { createSessionTransport } from "./session-events.js";

export { planReviewHandlers } from "./plan-review.js";

export interface SessionScope {
  workbenchId: string;
  db: ReturnType<WorkbenchService["getDatabase"]>;
}

/** What a queued session operation prepares first: metadata only (default), review context, or an ordinary send. */
export interface RunPreparation {
  purpose?: "metadata" | "review" | "ordinary";
  scope?: SessionScope;
  ordinarySessionId?: string;
}

export class SessionsHost {
  /** Runtime restrictions are independent of the workbench selection. */
  capabilities(mode: PermissionMode, images: boolean, sessionId: string) {
    const disabled = this.disabledTools(false);
    const browser = this.options.browser?.(this.options.workbench.getSnapshot(), sessionId);
    const restriction = (tool: ToolDefinition): TerminalCapability["reason"] => {
      if (mode === "read-only" && (tool.class === "write" || tool.name === "run_command")) return "readOnly";
      if (tool.name === "view_image" && !images) return "images";
      if (disabled.includes(tool.name)) return "settings";
      if (tool.name === "run_program" && !this.programEntries.some((p) => !p.missing)) return "program";
      const command = browserToolNames.find((name) => name === tool.name);
      if (command && !browser?.available(command)) return "browser";
      return undefined;
    };
    return [...new ToolRegistry().available(), ...this.pluginTools].map((tool) => ({
      name: tool.name,
      description: tool.description,
      reason: restriction(tool),
    }));
  }
  private disabledTools(workbench = true) {
    const settings = this.options.settings.get().settings;
    return [
      ...(workbench ? (this.config?.tools.disabled ?? []) : []),
      ...unavailableWebTools(settings.webAccess),
      ...unavailablePartsTools(
        settings.webAccess.enabled,
        settings.partsSearch ?? partsSearchDefaults,
        this.partsPlugin,
      ),
    ];
  }
  private service: SessionService | undefined;
  private db: ReturnType<WorkbenchService["getDatabase"]> | undefined;
  private config: WorkbenchConfig | undefined;
  private pinned = "";
  private skills: SkillCatalog | undefined;
  private skillMetadata: { name: string; description: string }[] = [];
  private programHost: ProgramHost | undefined;
  /** The last resolved run_command shell, for the prompt; refreshed whenever a prompt is built. */
  private shellLabel: string | undefined;
  private async refreshShell(): Promise<void> {
    const shell = this.programHost?.shell;
    if (!shell) {
      this.shellLabel = undefined;
      return;
    }
    await shell.resolve().then(
      ({ executable, kind }) => {
        const name = executable
          .replace(/^.*[\\/]/, "")
          .replace(/\.exe$/i, "")
          .toLowerCase();
        this.shellLabel =
          name === "pwsh"
            ? "PowerShell 7 (pwsh)"
            : name === "powershell"
              ? // Under Constrained Language the pipe starts with a byte-order mark and loses non-ASCII text.
                "Windows PowerShell 5.1 (no && or ||; use ; and if ($?); give a native program a file argument, not piped text: the pipe can add a byte-order mark)"
              : kind === "cmd"
                ? "cmd.exe (one line; use & or &&)"
                : kind;
      },
      () => {
        this.shellLabel = undefined;
      },
    );
  }
  private programEntries: ProgramPromptEntry[] = [];
  /** The prompt entries are reused until this key changes: workbench, generation and plugin skills. */
  private programKey = "";
  private programGeneration = 0;
  /** The enabled plugins and their tools are reused until this key changes: workbench, enabled list, generation. */
  private pluginKey = "";
  private loadedPlugins: LoadedPlugin[] = [];
  /** Whether the open workbench has the official parts-search plugin loaded; refreshed by run(). */
  private partsPlugin = false;
  private wiresharkPackage: string | undefined;
  private dumpcapPackage: string | undefined;
  private pluginTools: readonly ToolDefinition[] = [];
  private pluginLifecycle: readonly PluginLifecycle[] = [];
  private pluginPrograms: ReadonlyMap<string, PluginProgramHook> = new Map();
  private readonly subscriptions = new Map<string, () => void>();
  private queue = Promise.resolve();
  private pending = 0;
  private shutdown = false;
  constructor(
    private readonly options: {
      workbench: WorkbenchService;
      terminals?: (workbenchId: string) => TerminalReader;
      settings: SettingsService;
      canConfirmMemory?: () => boolean;
      allowDelegatedFullAccess?: () => boolean;
      modelCalibrations?: ModelCalibrationStore;
      gateway: () => ProviderGateway;
      /** A swallowed turn failure, with the workbench it happened in. */
      log?: (message: string, owner: DiagnosticOwner) => void;
      /** Diagnostic routing: every published session event and model request of the workbench. */
      diagnostics?: Pick<DiagnosticsHub, "sessionEvent" | "gateway">;
      clock: Clock;
      workers: WorkerPool;
      embeddings?: (model: EmbeddingModelId) => EmbeddingPort;
      version: string;
      target: () => RendererTarget | undefined;
      emit: (event: EventEnvelope) => unknown;
      permissions?: PermissionEngine;
      web?: WebProvider;
      browser?: (workbench: WorkbenchSnapshot, sessionId: string) => AgentBrowserPort;
      /** Supplier catalog search; offered only with the official parts-search plugin of the workbench. */
      parts?: PartsProvider;
      downloads?: (root: string) => WebDownloads;
      /** Plugin program runs; each workbench supplies its enabled plugins. */
      programs?: {
        runner: ProgramRunner;
        resolver: ProgramResolver;
        credentials?: ProgramCredentials;
        shell?: ProgramHost["shell"];
      };
      pluginBuilder?: PluginStore;
      toolModuleTrust?: ToolModuleTrust;
      managedRoots?: readonly string[];
      /** VERA's help for the agent's help tool: the app help and the interface language. */
      help?: { app: HelpLibrary; language: () => HelpLanguage };
      /** Runs the Git and serial-port probes of a session's machine snapshot (REQ-FUNC-4f6389c5). */
      processes?: ProcessHost;
      /** The credential store the agent's credential_get tool reads plugin credentials from. */
      storedCredentials?: StoredCredentials;
      /** Owned work may have settled: a turn or compaction ended, or the queued operations ran out (see idle()). */
      settled?: () => void;
      /** A session's turn, approval, title or status changed (SessionHost.onActivity). */
      activity?: () => void;
      liveActivity?: (owner: WorkbenchSnapshot, sessionId: string, event: LiveSessionActivity) => void;
      /** The app-wide Concurrent turns admission, one instance shared by every runtime (REQ-FUNC-52e97b95). */
      admission?: TurnAdmission;
    },
  ) {}
  /** One queued operation finished; the last one may leave the host idle. */
  private finished(): void {
    this.pending--;
    if (this.pending) return;
    try {
      this.options.settled?.();
    } catch {
      /* an observer never fails the operation that finished */
    }
  }
  /** No queued operation, active turn, undecided approval or compaction: the workbench may be released. */
  idle(): boolean {
    return !this.pending && (this.service?.isSettled() ?? true);
  }
  /** Work a safe update waits for: a queued operation, an active turn or an undecided approval. */
  busy(): boolean {
    return this.pending > 0 || !!this.service?.hasActiveWork();
  }
  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation);
    this.queue = next.then(
      () => {},
      () => {},
    );
    return next;
  }
  /** Capture before enqueue: a later workbench with the same IDs is still a different owner. */
  captureScope(workbenchId: string): SessionScope {
    const scope = { workbenchId, db: this.options.workbench.getDatabase() };
    this.assertScope(scope);
    return scope;
  }
  private assertScope(scope: SessionScope): void {
    try {
      if (
        this.options.workbench.getSnapshot().config.id !== scope.workbenchId ||
        this.options.workbench.getDatabase() !== scope.db
      )
        throw veraError("CONFLICT");
    } catch {
      throw veraError("CONFLICT");
    }
  }
  /**
   * Runs `operation` in this host's queue. Metadata is probe-free by default; only ordinary sends opt into
   * execution preparation. `guard` runs first in the queued slot and refuses the operation by throwing,
   * before any preparation: a routed request checks its workbench is still the one it named.
   */
  run<T>(
    operation: (service: SessionService) => T | Promise<T>,
    preparation: RunPreparation = {},
    guard?: () => void,
  ): Promise<T> {
    if (this.shutdown) return Promise.reject(veraError("BUSY"));
    const { purpose = "metadata", ordinarySessionId } = preparation;
    const requestedScope = preparation.scope ? { ...preparation.scope } : undefined;
    this.pending++;
    return this.serial(async () => {
      guard?.();
      if (requestedScope) this.assertScope(requestedScope);
      const snapshot = this.options.workbench.getSnapshot();
      const db = this.options.workbench.getDatabase();
      const scope = { workbenchId: snapshot.config.id, db };
      const assertCurrent = () => this.assertScope(scope);
      if (ordinarySessionId && this.db === db && this.service?.isPlanReviewActive(ordinarySessionId))
        throw veraError("BUSY");
      // getConfig() would also compute the editor's warnings, which load and hash every enabled plugin twice
      // (P1 of the 2026-12-18 review); a turn needs only the validated configuration.
      this.config = purpose === "metadata" ? snapshot.config : await this.options.workbench.readConfig();
      assertCurrent();
      if (purpose !== "metadata") {
        this.pinned = (await this.options.workbench.getPinned()).content;
        assertCurrent();
      }
      if (purpose === "ordinary") {
        this.skills = this.options.workbench.skillCatalog(snapshot.config.id);
        const skills = await this.skills.list();
        assertCurrent();
        this.skillMetadata = skills
          .filter((skill) => skill.enabled && !skill.error)
          .map(({ name, description }) => ({ name, description }));
        const programs = this.options.programs;
        this.programHost = programs && {
          ...programs,
          clock: this.options.clock,
          plugins: (signal, program) =>
            this.options.workbench.loadPlugins(snapshot.config.id, signal, program),
        };
        // Loading reads and hashes every enabled plugin, and its tool module again (D3): keep the loaded
        // plugins and their tools until a plugin changes (invalidatePrograms), the enabled list or the
        // workbench does. Runs still load and verify their plugin when they start.
        const pluginKey = JSON.stringify([
          snapshot.folder,
          snapshot.config.id,
          // Read after the configuration refresh above, as loadPlugins reads it.
          this.options.workbench.getSnapshot().config.plugins?.enabled ?? [],
          this.programGeneration,
        ]);
        if (pluginKey !== this.pluginKey) {
          const loaded =
            this.programHost || this.options.parts || this.options.toolModuleTrust
              ? await this.options.workbench.loadPlugins(snapshot.config.id)
              : [];
          assertCurrent();
          const modules = this.options.toolModuleTrust
            ? await loadPluginTools(loaded, this.options.toolModuleTrust, (error, plugin) =>
                this.options.log?.(`Plugin ${plugin.manifest.id} tool module: ${String(error)}`, {
                  workbenchId: snapshot.config.id,
                  folder: snapshot.folder,
                }),
              )
            : { tools: [], lifecycle: [], programs: new Map() };
          assertCurrent();
          this.loadedPlugins = loaded;
          this.partsPlugin = loaded.some(officialPartsPlugin);
          this.wiresharkPackage = loaded.find(officialCapturePlugin)?.record.sha256;
          this.dumpcapPackage = loaded.find(officialDumpcapPlugin)?.record.sha256;
          this.pluginTools = modules.tools;
          this.pluginLifecycle = modules.lifecycle;
          this.pluginPrograms = modules.programs;
          this.pluginKey = pluginKey;
        }
        const loaded = this.loadedPlugins;
        const key = JSON.stringify([
          snapshot.folder,
          snapshot.config.id,
          (this.programHost ? loaded : []).map((plugin) => [plugin.manifest.id, plugin.record.sha256]),
          this.programGeneration,
          skills
            .filter((skill) => skill.source === "plugin")
            .map((skill) => [skill.plugin, skill.name, skill.enabled, Boolean(skill.error)]),
        ]);
        if (key !== this.programKey) {
          this.programEntries = this.programHost ? await programPromptEntries(this.programHost, skills) : [];
          assertCurrent();
          this.programKey = key;
        }
      }
      if (!this.programHost && this.options.programs)
        this.programHost = {
          ...this.options.programs,
          clock: this.options.clock,
          plugins: (signal, program) =>
            this.options.workbench.loadPlugins(snapshot.config.id, signal, program),
        };
      if (this.db !== db) {
        await this.drain();
        assertCurrent();
        const options = this.options;
        this.programHost = options.programs && {
          ...options.programs,
          clock: options.clock,
          plugins: (signal, program) => options.workbench.loadPlugins(snapshot.config.id, signal, program),
        };
        const self = this;
        const partsProvider = options.parts;
        const browser = options.browser;
        const workbenchId = snapshot.config.id;
        const owner: DiagnosticOwner = { folder: snapshot.folder, workbenchId };
        const diagnostics = options.diagnostics;
        await this.refreshShell();
        const prompt = (
          mode: PermissionMode,
          review: boolean,
          draft: { roles?: readonly PromptRole[]; pinned?: string; machine?: MachineSnapshot } = {},
        ) => {
          void this.refreshShell();
          return buildSystemPrompt({
            workbench: this.config ?? snapshot.config,
            pinned: draft.pinned ?? this.pinned,
            ...(draft.roles && { roles: draft.roles }),
            ...(draft.machine && { machine: draft.machine }),
            skills: review ? [] : this.skillMetadata,
            programs: review ? [] : this.programEntries,
            commands:
              !review &&
              !!this.programHost?.shell &&
              !(this.config?.tools.disabled ?? []).includes("run_command"),
            help: !review && !!options.help && !(this.config?.tools.disabled ?? []).includes("help"),
            ...(review
              ? {}
              : {
                  memory: resolveMemoryEnabled(
                    options.settings.get().settings.memoryEnabled,
                    options.workbench.getSnapshot().config.memory,
                  )
                    ? ("on" as const)
                    : ("off" as const),
                }),
            env: {
              clock: options.clock,
              osFamily: process.platform === "win32" ? "windows" : "linux",
              shell: this.shellLabel,
              veraVersion: options.version,
              permissionMode: mode,
              indexedDocuments: (
                db.prepare("SELECT count(*) AS n FROM documents WHERE status='indexed'").get() as {
                  n: number;
                }
              ).n,
              gitBranch: gitHead(snapshot.folder),
            },
          });
        };
        this.service = new SessionService({
          compactToolOffers: true,
          memory: {
            canConfirm: () => options.canConfirmMemory?.() ?? options.target() !== undefined,
            enabled: () => {
              assertCurrent();
              return resolveMemoryEnabled(
                options.settings.get().settings.memoryEnabled,
                options.workbench.getSnapshot().config.memory,
              );
            },
            notes: () => {
              assertCurrent();
              return options.workbench.memoryNotes();
            },
          },
          db,
          root: snapshot.folder,
          ...(options.settled ? { onWorkSettled: options.settled } : {}),
          ...(options.activity ? { onActivity: options.activity } : {}),
          ...(diagnostics && {
            observeEvent: (id: string, event: SessionEvent) => diagnostics.sessionEvent(owner, id, event),
          }),
          ...(options.liveActivity && {
            onLiveActivity: (id, event) => options.liveActivity?.(snapshot, id, event),
          }),
          ...(options.admission ? { admission: options.admission } : {}),
          onDelegationsChanged: () =>
            options.emit({
              topic: "workbench",
              id: workbenchId,
              event: { type: "session.delegations.changed" },
            }),
          ...(options.terminals ? { terminals: options.terminals(workbenchId) } : {}),
          readOnly: snapshot.readOnly,
          documentIndexPhase: () => options.workbench.documentIndexPhase(workbenchId, db),
          additionalFolders: () => {
            assertCurrent();
            return options.workbench.getSnapshot().config.additional_folders;
          },
          questionTimeoutMinutes: () => {
            assertCurrent();
            return options.workbench.getSnapshot().config.agent.question_timeout_minutes ?? null;
          },
          ...(options.allowDelegatedFullAccess && {
            allowDelegatedFullAccess: options.allowDelegatedFullAccess,
          }),
          commandPrefixes: () => {
            assertCurrent();
            return options.workbench.getSnapshot().config.agent.allowed_commands;
          },
          saveCommandPrefix: async (prefix) => {
            await options.workbench.allowCommandPrefix(prefix, workbenchId);
          },
          get mode() {
            return self.config?.agent.permission_mode ?? "ask";
          },
          suggestNextSteps: () =>
            resolveNextSteps(
              options.settings.get().settings.suggestNextSteps,
              (self.config ?? snapshot.config).chat.suggest_next_steps,
            ),
          gateway: diagnostics ? diagnostics.gateway(owner, options.gateway().api) : options.gateway().api,
          ...(options.modelCalibrations ? { modelCalibrations: options.modelCalibrations } : {}),
          ...(options.web ? { web: options.web } : {}),
          ...(browser ? { browser: (sessionId: string) => browser(snapshot, sessionId) } : {}),
          ...(partsProvider
            ? {
                parts: {
                  search: (args: unknown, signal: AbortSignal) =>
                    partsProvider.search(args, signal, async () =>
                      (await options.workbench.loadPlugins(workbenchId)).some(officialPartsPlugin),
                    ),
                },
              }
            : {}),
          ...(options.downloads ? { downloads: options.downloads(snapshot.folder) } : {}),
          ...(options.help
            ? {
                help: {
                  ...options.help,
                  // Only the workbench's enabled plugins, whose packages loaded without issues (REQ-SEC-3cb78ea6).
                  plugins: async (signal) =>
                    (await options.workbench.loadPlugins(workbenchId, signal)).map((plugin) => ({
                      id: plugin.manifest.id,
                      folder: plugin.folder,
                    })),
                },
              }
            : {}),
          ...(options.storedCredentials ? { storedCredentials: options.storedCredentials } : {}),
          get wiresharkPackage() {
            return self.wiresharkPackage;
          },
          get dumpcapPackage() {
            return self.dumpcapPackage;
          },
          get pluginLifecycle() {
            return self.pluginLifecycle;
          },
          get pluginPrograms() {
            return self.pluginPrograms;
          },
          get pluginTools() {
            return self.pluginTools;
          },
          ...(options.pluginBuilder ? { pluginBuilder: options.pluginBuilder } : {}),
          ...(options.managedRoots ? { managedRoots: options.managedRoots } : {}),
          clock: options.clock,
          workers: options.workers,
          get skills() {
            return self.skills;
          },
          get embeddings() {
            return options.embeddings?.((self.config ?? snapshot.config).embeddings.model);
          },
          get retrieval() {
            return self.config?.retrieval;
          },
          writeQueue: options.workbench.getWriteQueue(),
          ...(options.permissions ? { permissions: options.permissions } : {}),
          ...(this.programHost ? { programs: this.programHost } : {}),
          // Read at each turn, so saved Advanced values apply from the next turn (REQ-FUNC-902313e0).
          advanced: {
            app: () => options.settings.get().settings.advanced,
            workbench: () => options.workbench.getSnapshot().config.advanced,
          },
          get disabledTools() {
            return self.disabledTools();
          },
          model: (ref) => options.gateway().modelReference(ref, this.config?.agent.model),
          prompt: (mode, draft) => prompt(mode, false, draft),
          promptRoles: () => resolvePromptRoles(this.config ?? snapshot.config),
          environment: {
            enabled: () => resolveEnvironmentContext(this.config ?? snapshot.config),
            collect: async () => {
              const config = this.config ?? snapshot.config;
              const processes = options.processes;
              // Without a process port only the immediate parts can be read.
              return processes
                ? collectMachineSnapshot({
                    processes,
                    folder: snapshot.folder,
                    additionalFolders: config.additional_folders,
                  })
                : immediateMachineSnapshot(snapshot.folder, config.additional_folders);
            },
            immediate: () =>
              immediateMachineSnapshot(snapshot.folder, (this.config ?? snapshot.config).additional_folders),
          },
          reviewPrompt: (mode, draft) => prompt(mode, true, draft?.roles ? { roles: draft.roles } : {}).text,
          assertWritable: () => {
            assertCurrent();
            options.workbench.assertSessionWritable();
          },
          ...(options.log ? { log: (message: string) => options.log?.(message, owner) } : {}),
        });
        this.db = db;
      }
      if (!this.service) throw veraError("INTERNAL");
      await this.service.waitReady();
      assertCurrent();
      // A session's first request records the machine snapshot collected here (REQ-FUNC-4f6389c5).
      if (purpose === "ordinary" && ordinarySessionId) {
        await this.service.prepareEnvironment(ordinarySessionId);
        assertCurrent();
      }
      const result = await operation(this.service);
      assertCurrent();
      return result;
    }).finally(() => this.finished());
  }
  /** Resolve the session's model on the host queue. Catalog I/O may outlive this queue slot. */
  async imageCapability(
    workbenchId: string,
    sessionId: string,
    guard?: () => void,
    modelRef?: string | null,
  ) {
    const { completion } = await this.run(
      (service) => {
        if (this.options.workbench.getSnapshot().config.id !== workbenchId) throw veraError("CONFLICT");
        return { completion: service.imageCapability(sessionId, modelRef) };
      },
      { purpose: "metadata" },
      guard,
    );
    return completion;
  }
  /**
   * Polling only needs recovered current-DB summaries, never prompt/skill/program preparation. `guard`
   * refuses a routed request whose workbench changed, as in run().
   */
  async list(workbenchId?: string, guard?: () => void) {
    if (this.shutdown) throw veraError("BUSY");
    guard?.();
    const snapshot = this.options.workbench.getSnapshot(),
      db = this.options.workbench.getDatabase();
    if (workbenchId && snapshot.config.id !== workbenchId) throw veraError("CONFLICT");
    const service = this.service;
    let rows: ReturnType<SessionService["list"]>;
    if (service && this.db === db) {
      await service.waitReady();
      if (this.shutdown) throw veraError("BUSY");
      if (
        this.service !== service ||
        this.options.workbench.getDatabase() !== db ||
        this.options.workbench.getSnapshot().config.id !== snapshot.config.id
      )
        throw veraError("CONFLICT");
      guard?.();
      rows = service.list(true);
    } else {
      rows = await this.run(
        (current) => {
          if (
            this.options.workbench.getDatabase() !== db ||
            this.options.workbench.getSnapshot().config.id !== snapshot.config.id
          )
            throw veraError("CONFLICT");
          return current.list(true);
        },
        { purpose: "metadata" },
        guard,
      );
    }
    return rows;
  }
  /**
   * The running top-level sessions and the sessions owning pending requests. Before the service
   * exists, there can be no live turns or pending requests here.
   */
  async activity(): Promise<SessionSummary[]> {
    const service = this.service;
    const db = this.db;
    if (!service || !db?.open) return [];
    await service.waitReady();
    if (this.service !== service || this.db !== db || !db.open) return [];
    return service
      .list(true)
      .filter(
        (row) =>
          row.status === "awaiting_approval" ||
          row.pendingQuestionId ||
          (!row.delegation && row.status === "running"),
      );
  }
  /** Interrupt an existing service without waiting for queued turn preparation. */
  stop(scope: SessionScope, sessionId: string): boolean {
    this.assertScope(scope);
    if (this.shutdown) throw veraError("BUSY");
    return this.db === scope.db ? (this.service?.stop(sessionId) ?? false) : false;
  }
  /** A live question already has a service. Accept its reply without waiting for queued turn preparation. */
  answerQuestion(scope: SessionScope, sessionId: string, questionId: string, reply: QuestionReply): void {
    this.assertScope(scope);
    if (this.shutdown || !this.service || this.db !== scope.db) throw veraError("CONFLICT");
    this.service.answerQuestion(sessionId, questionId, reply);
  }
  memoryPending(scope: SessionScope, sessionId: string) {
    this.assertScope(scope);
    if (this.shutdown || this.db !== scope.db) return null;
    return this.service?.memoryPending(sessionId) ?? null;
  }
  decideMemory(scope: SessionScope, sessionId: string, proposalId: string, decision: MemoryDecision) {
    this.assertScope(scope);
    if (this.shutdown || !this.service || this.db !== scope.db) throw veraError("CONFLICT");
    return this.service.decideMemory(sessionId, proposalId, decision);
  }
  reconcileMemory(): void {
    this.service?.reconcileMemory();
  }
  /** Clear workbench memory without preparing a new session when none is active. */
  resetMemory(expectedCount: number): number {
    if (this.shutdown) throw veraError("BUSY");
    const workbench = this.options.workbench;
    if (this.service && this.db === workbench.getDatabase()) return this.service.resetMemory(expectedCount);
    return workbench.memoryNotes().reset(expectedCount);
  }
  /** Whether a subscription with this ID is open here. */
  holdsSubscription(subscriptionId: string): boolean {
    return this.subscriptions.has(subscriptionId);
  }
  /** Whether `event` comes from the window's current main frame. */
  authorized(event: InvokeSender): boolean {
    return authorizedSender(event, this.options.target());
  }
  /** Recomputes entries on the next ordinary preparation after a plugin change. */
  invalidatePrograms(): void {
    this.programGeneration++;
  }
  /**
   * Runs a workbench lifecycle change between queued session operations. `drain` first closes the
   * session service, ending its turns; a reopen in place passes false and keeps it, unless the reopen
   * replaced the database (a read-only snapshot is copied again), whose closed handle the service held.
   */
  async lifecycle<T>(operation: () => Promise<T>, drain = true): Promise<T> {
    if (this.shutdown) throw veraError("BUSY");
    this.pending++;
    return this.serial(async () => {
      if (drain) await this.drain();
      try {
        return await operation();
      } finally {
        if (this.db && !this.db.open) await this.drain();
      }
    }).finally(() => this.finished());
  }
  /** Synchronous check-and-lock: accepted queued sends cannot race a safe update quit. */
  beginShutdown(): boolean {
    if (this.busy()) return false;
    this.shutdown = true;
    return true;
  }
  private async drain(): Promise<void> {
    this.clearSubscriptions();
    await this.service?.close();
    this.service = undefined;
    this.db = undefined;
  }
  clearSubscriptions(): void {
    for (const off of this.subscriptions.values()) off();
    this.subscriptions.clear();
  }
  async close(): Promise<void> {
    await this.serial(() => this.drain());
  }
  /** Subscribe or unsubscribe; `guard` refuses a routed subscribe whose workbench changed, as in run(). */
  async subscription(event: InvokeSender, action: unknown, raw: unknown, guard?: () => void) {
    if (!authorizedSender(event, this.options.target())) return { ok: false, error: veraError("DENIED") };
    const parsed =
      action === "subscribe"
        ? sessionSubscriptionSchema.safeParse(raw)
        : action === "unsubscribe"
          ? sessionUnsubscriptionSchema.safeParse(raw)
          : undefined;
    if (!parsed?.success) return { ok: false, error: veraError("INVALID") };
    try {
      if (action === "unsubscribe")
        await this.serial(async () => {
          this.subscriptions.get(parsed.data.subscriptionId)?.();
          this.subscriptions.delete(parsed.data.subscriptionId);
        });
      else {
        const request = sessionSubscriptionSchema.parse(raw);
        await this.run(
          (service) => {
            if (!authorizedSender(event, this.options.target())) throw veraError("DENIED");
            if (this.subscriptions.has(request.subscriptionId)) throw veraError("CONFLICT");
            if (this.subscriptions.size >= 128) throw veraError("BUSY");
            const transport = createSessionTransport(request.sessionId, request.subscriptionId, (e) =>
              this.options.emit(e),
            );
            const off = service.subscribe(request.sessionId, request.sinceSeq, transport.on);
            this.subscriptions.set(request.subscriptionId, () => {
              off();
              transport.dispose();
            });
          },
          { purpose: "metadata" },
          guard,
        );
      }
      return { ok: true, value: {} };
    } catch (error) {
      const known = veraErrorSchema.safeParse(error);
      return { ok: false, error: known.success ? known.data : veraError("INTERNAL") };
    }
  }
}
