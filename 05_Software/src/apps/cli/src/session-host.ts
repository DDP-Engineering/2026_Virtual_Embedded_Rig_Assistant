import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildSystemPrompt,
  ConfiguredWebProvider,
  configuredPartsProvider,
  createCommandShellHost,
  createDownloadPdfExtractor,
  createMaskingResolver,
  createPiAiGateway,
  delegatedFullAccessEnabled,
  gitHead,
  type LlmGateway,
  leaseRoot,
  loadPluginTools,
  ModelCalibrationStore,
  officialCapturePlugin,
  officialDumpcapPlugin,
  officialPartsPlugin,
  PluginStore,
  type ProgramHost,
  ProgramRunner,
  processStartTime,
  programPromptEntries,
  ResourceLeases,
  registerPluginRuntime,
  SessionService,
  SettingsService,
  unavailablePartsTools,
  unavailableWebTools,
  WebDownloads,
  WorkbenchService,
} from "@vera/core";
import { ReplayGateway } from "@vera/core/replay";
import {
  type AdvancedKey,
  customSettingsSchema,
  newConnectionOutputTokens,
  partsSearchDefaults,
  providerTokenDefaults,
  type QuestionReply,
  resolveAdvanced,
  resolveNextSteps,
  type SessionEvent,
  secretMinLength,
  type TerminalCall,
  veraError,
} from "@vera/shared";
import type { SessionOptions } from "./args.js";
import { createDocumentServices } from "./document-processor.js";
import {
  type ConsoleLogger,
  createNodeFiles,
  createPaths,
  MemoryCredentials,
  nodeClock,
} from "./host-ports.js";
import { cliPartsProvider, partsFromEnvironment } from "./parts-env.js";
import { cliProgramCredentials, pluginCredentialsFromEnvironment } from "./plugin-credentials-env.js";
import { createCliProcessHost } from "./process-host.js";
import { createCliProvisioner } from "./provisioning.js";
import { packagedResources } from "./resources.js";
import { sessionOutput } from "./session-output.js";
import { cliVersion } from "./version.js";
import { createCliWorkerPool } from "./worker-pool.js";

declare const __VERA_PLUGIN_CATALOG_KEY__: string;
declare const __VERA_BUNDLED_PLUGINS__: string;

type ApprovalRequest = Extract<SessionEvent, { type: "approval.requested" }>;
export interface CliSession {
  readonly id: string;
  readonly model: string;
  readonly history?: readonly { role: "user" | "assistant"; text: string }[];
  readonly workbench?: string;
  onBinding?(listener: () => void): () => void;
  answer?(id: string, reply: QuestionReply): void;
  control?(call: TerminalCall): Promise<unknown>;
  subscribe(
    listener: (seq: number | undefined, event: SessionEvent) => void,
    approval?: (request: ApprovalRequest) => void,
  ): () => void;
  send(prompt: string): void;
  waitIdle(): ReturnType<SessionService["waitIdle"]>;
  stop(): void;
  isPending(approvalId: string): boolean;
  decide(request: ApprovalRequest, decision: "approved" | "denied", confirmation?: string): void;
}

/** Keep one workbench lease and session service alive until the consumer exits. */
export async function withSessionHost<T>(
  options: SessionOptions & { prompt?: string },
  logger: ConsoleLogger,
  signal: AbortSignal,
  key: string | undefined,
  consume: (session: CliSession) => Promise<T>,
  interactive = false,
): Promise<T> {
  const resources: (() => Promise<unknown>)[] = [];
  let outcome: { value: T } | { error: unknown };
  let active = true;
  const assertActive = () => {
    if (!active) throw veraError("CONFLICT");
  };
  try {
    signal.throwIfAborted();
    const location = await createPaths(options.data);
    resources.push(location.close);
    resources.push(await registerPluginRuntime(location.paths.userData));
    const files = createNodeFiles(nodeClock);
    const settings = new SettingsService({
      files,
      paths: location.paths,
      uuid: randomUUID,
      changed: () => {},
    });
    resources.push(() => settings.close());
    await settings.load();
    signal.throwIfAborted();
    const store = new MemoryCredentials((secret) => logger.registerSecret(secret));
    resources.push(() => store.close());
    if (key) logger.registerSecret(key);
    // Reject known-secret user/configuration fields before they can reach durable storage.
    for (const value of [options.prompt, options.workbench, options.model, options.baseUrl, options.session])
      if (value && logger.scrub(value) !== value) throw veraError("INVALID");
    const provider = options.provider === "custom" ? "custom:cli" : options.provider;
    if (provider === "chatgpt") throw veraError("INVALID");
    if (key) await store.modify(provider, async () => ({ type: "api_key", key }));
    const config = structuredClone(settings.get().settings);
    for (const [provider, variable] of [
      ["exa", "EXA_API_KEY"],
      ["tavily", "TAVILY_API_KEY"],
      ["brave", "BRAVE_SEARCH_API_KEY"],
    ] as const) {
      const key = process.env[variable];
      if (key) {
        logger.registerSecret(key);
        await store.modify(`web:${provider}`, async () => ({ type: "api_key", key }));
      }
    }
    const web = new ConfiguredWebProvider({
      config: () => config.webAccess,
      getKey: async (provider, signal) => {
        const value = await store.read(`web:${provider}`, { signal });
        return value?.type === "api_key" ? value.key : undefined;
      },
      timeoutMs: () => resolveAdvanced("webTimeout", { app: config.advanced }).value * 1000,
    });
    resources.push(() => web.close());
    // Supplier credentials come only from the environment and stay in memory for this run.
    const partsSettings = await partsFromEnvironment(
      process.env,
      config.partsSearch ?? partsSearchDefaults,
      store,
      (secret) => logger.registerSecret(secret),
    );
    const bundled = packagedResources
      ? join(packagedResources, "plugins")
      : typeof __VERA_BUNDLED_PLUGINS__ === "string"
        ? __VERA_BUNDLED_PLUGINS__
        : undefined;
    const moduleTrust = {
      root: join(location.paths.userData, "plugins"),
      ...(typeof __VERA_PLUGIN_CATALOG_KEY__ === "string" && { publicKey: __VERA_PLUGIN_CATALOG_KEY__ }),
      ...(bundled && { bundled }),
    };
    const parts = configuredPartsProvider(
      new PluginStore({ root: moduleTrust.root }),
      moduleTrust,
      cliPartsProvider(store, partsSettings, () => config.webAccess.enabled),
    );
    // MQTT broker credentials and Wokwi tokens, also environment-only and in memory: approved runs of the official
    // mqtt-tools and wokwi plugins read them.
    await pluginCredentialsFromEnvironment(
      process.env,
      store,
      (secret) => logger.registerSecret(secret),
      // H6: say which credential masking leaves visible; the value itself is never printed.
      (id) =>
        process.stderr.write(
          `vera: ${id} is shorter than ${secretMinLength} characters and is not masked in output.\n`,
        ),
    );
    resources.push(() => parts.close());
    let gateway: LlmGateway, model: string;
    if (options.provider === "replay") {
      // Isolate only the explicitly chosen script; unrelated sibling fixtures have no effect.
      const replayLocation = await createPaths();
      resources.push(replayLocation.close);
      const dir = join(replayLocation.paths.userData, "scripts");
      await mkdir(dir);
      // SessionService projects model output after replay interpolation.
      const script = (await readFile(options.script ?? "", "utf8"))
        .split(/\r?\n/)
        .filter((line) => line.trim() && !line.trim().startsWith("//"))
        .map((line) => JSON.stringify(JSON.parse(line)))
        .join("\n");
      await writeFile(join(dir, "script.jsonl"), script, {
        mode: 0o600,
      });
      gateway = new ReplayGateway({ dir, now: () => nodeClock.now().getTime() });
      await gateway.models("replay", signal);
      model = "replay/script";
    } else {
      if (options.provider === "custom")
        config.providers.custom = [
          customSettingsSchema.parse({
            name: "CLI",
            slug: "cli",
            model: options.model,
            baseUrl: options.baseUrl,
            ...(options.contextWindow ? { contextWindow: options.contextWindow } : {}),
            // Without the flag, the output a new connection gets in the app (B8): the schema default of
            // 4,096 tokens cut a file write of a few hundred lines.
            maxOutputTokens:
              options.maxOutputTokens ??
              newConnectionOutputTokens(options.contextWindow ?? providerTokenDefaults.contextWindow),
          }),
        ];
      else if (options.provider === "openai") config.providers.openai.model = options.model;
      gateway = createPiAiGateway({
        settings: () => config,
        credentials: store,
        scrub: (text) => logger.scrub(text),
        knownSecrets: () => logger.knownSecrets(),
        now: () => nodeClock.now().getTime(),
        headerWaitMs: () => resolveAdvanced("headerWait", { app: config.advanced }).value * 1000,
      });
      model = `${provider}/${options.model}`;
    }
    gateway.capabilities(model);
    signal.throwIfAborted();
    const workers = createCliWorkerPool({
      deadlineMs: () => resolveAdvanced("workerDeadline", { app: config.advanced }).value * 1000,
    });
    resources.push(() => workers.dispose());
    const documents = createDocumentServices(() => ({
      extractionMs: resolveAdvanced("extractionTimeout", { app: config.advanced }).value * 1000,
      embeddingIdleMs: resolveAdvanced("embeddingIdle", { app: config.advanced }).value * 1000,
    }));
    resources.push(() => documents.dispose());
    const workbench = new WorkbenchService(
      {
        userData: location.paths.userData,
        files,
        settings,
        pid: process.pid,
        appVersion: cliVersion,
        now: () => nodeClock.now(),
        token: randomUUID,
        changed: () => {},
      },
      documents.processDocument,
    );
    resources.push(() => workbench.close());
    // Plugin program runs end with the CLI run: closing resources stops every run's process tree.
    // Bench resources are leased in the per-user folder the desktop app also uses (spec REQ-DATA-f2cbfc23 §5).
    const leases = new ResourceLeases({
      root: leaseRoot({
        platform: process.platform,
        env: process.env,
        tmpdir: tmpdir(),
        uid: process.getuid?.(),
      }),
      app: "cli",
      processStarted: (pid) => processStartTime(processHost, pid),
    });
    const processHost = createCliProcessHost();
    const app = <K extends AdvancedKey>(key: K) => resolveAdvanced(key, { app: config.advanced }).value;
    const programs = new ProgramRunner({
      host: processHost,
      clock: nodeClock,
      leases,
      limits: () => ({
        maxBackground: app("backgroundPrograms"),
        logsKept: app("runLogsKept"),
        logBytes: app("runLogMB") * 1024 * 1024,
      }),
    });
    resources.push(() => programs.stopAll());
    const snapshot = await workbench.open(options.workbench);
    signal.throwIfAborted();
    const db = workbench.getDatabase(),
      pinned = (await workbench.getPinned()).content;
    const skills = workbench.skillCatalog(snapshot.config.id);
    const skillList = await skills.list();
    const skillMetadata = skillList
      .filter((skill) => skill.enabled && !skill.error)
      .map(({ name, description }) => ({ name, description }));
    // Programs resolve through provisioning; a run never installs one (vera plugin install does).
    const programHost: ProgramHost = {
      runner: programs,
      shell: createCommandShellHost(processHost, () => settings.get().settings.shell),
      clock: nodeClock,
      resolver: createCliProvisioner(
        new PluginStore({ root: join(location.paths.userData, "plugins"), workbench: snapshot.folder }),
        location.paths.userData,
        () => config.plugins,
      ),
      plugins: (signal, program) => workbench.loadPlugins(snapshot.config.id, signal, program),
      credentials: cliProgramCredentials(store),
    };
    const programEntries = await programPromptEntries(programHost, skillList);
    const plugins = await workbench.loadPlugins(snapshot.config.id);
    const partsPlugin = plugins.some(officialPartsPlugin);
    const {
      tools: pluginTools,
      lifecycle: pluginLifecycle,
      programs: pluginPrograms,
    } = await loadPluginTools(plugins, moduleTrust, (error, plugin) =>
      logger.log("warn", `Plugin ${plugin.manifest.id} tool module: ${String(error)}`),
    );
    const service = new SessionService({
      compactToolOffers: true,
      pluginTools,
      pluginLifecycle,
      pluginPrograms,
      db,
      allowDelegatedFullAccess: () => delegatedFullAccessEnabled(location.paths.userData),
      root: snapshot.folder,
      readOnly: snapshot.readOnly,
      suggestNextSteps: () =>
        resolveNextSteps(
          settings.get().settings.suggestNextSteps,
          workbench.getSnapshot().config.chat.suggest_next_steps,
        ),
      gateway,
      ...(options.provider !== "replay" && {
        modelCalibrations: new ModelCalibrationStore(
          location.paths.userData,
          files,
          () => config.providers.custom,
        ),
      }),
      web,
      parts: {
        search: (args, signal) =>
          parts.search(args, signal, async () =>
            (await workbench.loadPlugins(snapshot.config.id)).some(officialPartsPlugin),
          ),
      },
      downloads: new WebDownloads(snapshot.folder, {
        access: web,
        pdf: createDownloadPdfExtractor(new URL("./pdf-worker.js", import.meta.url)),
      }),
      clock: nodeClock,
      workers,
      skills,
      ...(interactive && {
        questionTimeoutMinutes: () => workbench.getSnapshot().config.agent.question_timeout_minutes ?? null,
      }),
      programs: programHost,
      wiresharkPackage: plugins.find(officialCapturePlugin)?.record.sha256,
      dumpcapPackage: plugins.find(officialDumpcapPlugin)?.record.sha256,
      commandPrefixes: () => workbench.getSnapshot().config.agent.allowed_commands,
      pluginBuilder: new PluginStore({ root: join(location.paths.userData, "plugins") }),
      managedRoots: [location.paths.userData],
      additionalFolders: () => workbench.getSnapshot().config.additional_folders,
      get embeddings() {
        return documents.embeddings(snapshot.config.embeddings.model);
      },
      writeQueue: workbench.getWriteQueue(),
      mode: snapshot.config.agent.permission_mode,
      retrieval: snapshot.config.retrieval,
      documentIndexPhase: () => workbench.documentIndexPhase(snapshot.config.id, db),
      disabledTools: [
        ...snapshot.config.tools.disabled,
        ...unavailableWebTools(config.webAccess),
        ...unavailablePartsTools(config.webAccess.enabled, partsSettings, partsPlugin),
      ],
      // --advanced values apply to this run only and are not recorded in the session (REQ-FUNC-181db660).
      advanced: {
        app: () => config.advanced,
        workbench: () => workbench.getSnapshot().config.advanced,
        run: () => options.advanced,
      },
      model: () => model,
      assertWritable: () => workbench.assertSessionWritable(),
      scrub: (text) => logger.scrub(text),
      log: (message) => logger.log("error", message),
      knownSecrets: () => logger.knownSecrets(),
      masking: (area) =>
        createMaskingResolver(() => settings.get().settings)(workbench.getSnapshot().config, area),
      prompt: (mode) =>
        buildSystemPrompt({
          workbench: snapshot.config,
          pinned,
          skills: skillMetadata,
          programs: programEntries,
          commands: !(snapshot.config.tools.disabled ?? []).includes("run_command"),
          env: {
            clock: nodeClock,
            osFamily: process.platform === "win32" ? "windows" : "linux",
            veraVersion: cliVersion,
            permissionMode: mode,
            indexedDocuments: (
              db.prepare("SELECT count(*) AS n FROM documents WHERE status='indexed'").get() as { n: number }
            ).n,
            gitBranch: gitHead(snapshot.folder),
          },
        }).text,
    });
    let closing: Promise<void> | undefined;
    const closeService = () => {
      closing ??= service.close();
      return closing;
    };
    resources.push(closeService);
    await service.waitReady();
    signal.throwIfAborted();
    const id = options.session ?? service.create(model).id;
    const since = options.session ? service.get(id).seq : 0;
    if (options.session) service.setModel(id, model);
    const subscriptions = new Set<() => void>();
    resources.push(async () => {
      for (const off of subscriptions) off();
      subscriptions.clear();
    });
    const stop = () => {
      try {
        service.stop(id);
      } catch {
        // The workbench may have lost write ownership. Shutdown still aborts and drains its turns.
        void closeService().catch(() => {});
      }
    };
    signal.addEventListener("abort", stop, { once: true });
    resources.push(async () => signal.removeEventListener("abort", stop));
    outcome = {
      value: await consume({
        id,
        model,
        subscribe(listener, approval) {
          assertActive();
          const off = service.subscribe(id, since, (seq, event) => {
            listener(
              seq,
              sessionOutput(
                event,
                (text) => service.maskContent("agent", text),
                (text) => logger.scrub(text),
              ),
            );
            if (event.type === "approval.requested") approval?.(event);
          });
          subscriptions.add(off);
          return () => {
            if (subscriptions.delete(off)) off();
          };
        },
        workbench: snapshot.folder,
        answer(questionId, reply) {
          assertActive();
          if (reply.kind === "text" && logger.scrub(reply.text) !== reply.text) throw veraError("INVALID");
          service.answerQuestion(id, questionId, reply);
        },
        send(prompt) {
          assertActive();
          signal.throwIfAborted();
          if (logger.scrub(prompt) !== prompt) throw veraError("INVALID");
          service.send(id, prompt);
        },
        waitIdle() {
          assertActive();
          return service.waitIdle(id);
        },
        stop() {
          assertActive();
          stop();
        },
        isPending(approvalId) {
          assertActive();
          return (
            service.get(id).snapshot.approvals.find((a) => a.approvalId === approvalId)?.decision === null
          );
        },
        decide(request, decision, confirmation) {
          assertActive();
          service.decideApproval({
            sessionId: id,
            approvalId: request.approvalId,
            requestSha256: request.requestSha256,
            decision,
            ...(confirmation === undefined ? {} : { confirmation }),
          });
        },
      }),
    };
  } catch (error) {
    outcome = { error };
  }
  active = false;
  for (const close of resources.reverse()) {
    try {
      await close();
    } catch (error) {
      if ("value" in outcome) outcome = { error };
    }
  }
  if ("error" in outcome) throw outcome.error;
  return outcome.value;
}
