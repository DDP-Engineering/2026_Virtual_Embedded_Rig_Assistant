import {
  type AppEvent,
  type AppInfo,
  acceptsImages,
  appEventSchema,
  type BrowserRuntimeView,
  type CatalogEntry,
  type CatalogPack,
  type Channel,
  type ChatgptStatus,
  cadModelExtensions,
  channels,
  compareVersions,
  configWarnings,
  type DiagnosticCaptureStatus,
  type DictationModelId,
  type DictationSnapshot,
  type DocumentIndexStatus,
  defaultSettings,
  dictationDefaults,
  documentPatternFolder,
  type EventEnvelope,
  eventEnvelopeSchema,
  hasExtension,
  irreversibleRules,
  isChannel,
  isMiniMaxPlan,
  mergeSettings,
  mergeWorkbench,
  modelReferenceSchema,
  moveRecentWorkbench,
  moveSession,
  opensExternally,
  orderSessions,
  type PartsSupplierId,
  type PluginInstalled,
  type PluginManifest,
  type PluginReview,
  type ProgramRunInfo,
  type ProviderCatalog,
  partsSearchDefaults,
  partsSupplierIds,
  pinnedContextLimit,
  providerSlug,
  type Request,
  type Response,
  rasterSignature,
  resolveAdvanced,
  resolvePromptRoles,
  type SessionSummary,
  settingsPatchSchema,
  skillTemplate,
  type TerminalSnapshot,
  type UpdateSnapshot,
  veraError,
  type WebProviderId,
  type WorkbenchSnapshot,
  webProviderIds,
  webProviders,
  workbenchSchema,
  workbenchTemplate,
} from "@vera/shared";
import type { VeraApi } from "../api/client.js";
import { createSubscriptions } from "../api/subscriptions.js";
import { mockImageThumbnail } from "./composer-images.js";
import { mockDocument, mockDocuments } from "./documents.js";
import { mockAppInfo } from "./fixtures.js";
import { mockHelpList, mockHelpRead, mockPluginHelpLanguages, mockPluginHelpRead } from "./help.js";
import { MockSchedule } from "./schedule.js";
import { MockSessions } from "./sessions.js";
import { mockTextBytes, mockTextPaths } from "./text-files.js";

const openAiFixture: ProviderCatalog["models"][number] = {
  id: "mock-openai",
  name: "Mock OpenAI model",
  reference: "openai/mock-openai",
  input: ["text", "image"],
  contextWindow: 32768,
  maxOutputTokens: 4096,
  safetyMargin: 1639,
  inputBudget: 27033,
};

export function createMockApi(
  info: AppInfo = mockAppInfo,
  scenario: "empty" | "missing" | "read-only" | "warnings" | "chat" = "empty",
): {
  api: VeraApi;
  emitAppEvent: (event: AppEvent) => void;
} {
  const subscribers = new Set<{ topic: string; id: string | undefined; on: (event: unknown) => void }>();
  let chatgpt: ChatgptStatus = { connected: false, state: "idle" };
  let authSequence = 0;
  let indexerState: "running" | "stopped" = "running";
  const uploads = new Map<string, { data: string; thumbnail: string }>();
  const scopeImagePath = "manuals/chat-scope.png";
  const scopeImage =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFqkAAAAASUVORK5CYII=";
  const imageKey = (workbenchId: string, path: string) => `${workbenchId}/${path}`;
  const storedImage = (workbenchId: string, path: string) =>
    uploads.get(imageKey(workbenchId, path)) ??
    (path === scopeImagePath && treeFiles().includes(path)
      ? { data: scopeImage, thumbnail: scopeImage }
      : undefined);
  const treeFiles = () =>
    scenario === "empty"
      ? []
      : [
          ...mockDocuments.map((doc) => doc.path),
          ...mockTextPaths,
          "firmware/main.c",
          "firmware/drivers/i2c.c",
          "manuals/rm0440-reference.txt",
          "manuals/scope-capture.png",
          scopeImagePath,
          ".git/config",
          ".vera/workbench.yaml",
          "node_modules/pkg/index.js",
          "node_modules/pkg/README.md",
        ];
  const treeIgnored = (path: string) =>
    path.split("/").some((part) => [".git", ".vera", "node_modules"].includes(part.toLowerCase()));
  const treeCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  let updateState: UpdateSnapshot = {
    configured: true,
    distribution: info.portable ? "portable" : "installed",
    phase: "idle",
    offer: null,
    progress: null,
    errorCode: null,
  };
  const installedDictationModels = new Set<DictationModelId>();
  let dictationDownload: { id: DictationModelId; start: number } | undefined;
  let browserRuntime: BrowserRuntimeView = { phase: "missing" };
  const browserGrants = new Map<string, string[]>();
  let settings = defaultSettings("1b9dc50c-d87d-484b-88e6-04cb5f7c5a19");
  let delegatedFullAccess = false;
  let startAtSignIn = false;
  const folderSelections = new Map<string, string>();
  const benches = new Map<string, { snapshot: WorkbenchSnapshot; pinned: string }>();
  let active: string | undefined;
  const skillFiles = new Map<string, string>();
  const officialSkill =
    "---\nname: create-plugin\ndescription: Research a CLI and draft a reviewed trial plugin.\n---\n";
  const boardDocs = [
    { path: "datasheets/stm32g474.pdf", bytes: 3_000_000, kind: "pdf" },
    { path: "datasheets/drv8305.pdf", bytes: 1_200_000, kind: "pdf" },
    { path: "notes/bringup.md", bytes: 4_000, kind: "markdown" },
    { path: "notes/review.docx", bytes: 60_000, kind: "office" },
    { path: "notes/old-spec.doc", bytes: 90_000, kind: "office" },
    { path: "src/main.c", bytes: 2_000 },
    { path: "Manuals (RM0440)/rm0440.pdf", bytes: 9_000_000, kind: "pdf" },
  ];
  const docFiles = new Map<string, { path: string; bytes: number; kind?: string }[]>([
    ["/mock/docs-board", boardDocs],
    ["/mock/docs-editor", boardDocs],
    [
      "/mock/new-board",
      [
        { path: "datasheets/stm32g474.pdf", bytes: 3_000_000, kind: "pdf" },
        { path: "datasheets/drv8305.pdf", bytes: 1_200_000, kind: "pdf" },
        { path: "notes/bringup.md", bytes: 4_000, kind: "markdown" },
        { path: "notes/review.docx", bytes: 60_000, kind: "office" },
        { path: "src/main.c", bytes: 2_000 },
      ],
    ],
  ]);
  const folderNotes = new Map([["/mock/with-notes", "Existing bench notes\n"]]);
  const installedPlugins = new Map<string, PluginInstalled>();
  const pluginPrograms = new Map<string, { name: string; kind: "pip" | "script" | "download" | "find" }[]>();
  const catalogEntry = (id: string, name: string, more: Partial<CatalogEntry> = {}): CatalogEntry => ({
    id,
    version: "1.0.0",
    tier: "official",
    ecosystem: "esp32",
    platforms: ["windows-x64", "linux-x64"],
    name,
    summary: `${name} from the mock catalog.`,
    description: `${name}: a plugin of the mock catalog.`,
    risk: "device-write",
    requires: [],
    dependencies: [],
    activities: [],
    keywords: [id],
    url: `${id}-1.0.0.zip`,
    sha256: packageHash(`/mock/catalog/${id}.zip`),
    bytes: 4096,
    ...more,
  });
  const catalogEntries: CatalogEntry[] = [
    catalogEntry("esp32-efuse", "ESP32 eFuse", {
      requires: ["esp32-esptool"],
      activities: ["security"],
      risk: "irreversible",
    }),
    catalogEntry("esp32-esptool", "ESP32 esptool", { requires: ["serial-monitor"], activities: ["flash"] }),
    catalogEntry("can-logger", "CAN logger", {
      tier: "community",
      ecosystem: "can",
      activities: ["communication"],
    }),
    catalogEntry("serial-monitor", "Serial monitor", {
      ecosystem: "general",
      activities: ["communication", "debug"],
      keywords: ["UART", "console"],
    }),
  ];
  const catalogPacks: CatalogPack[] = [
    {
      id: "esp32",
      name: "ESP32 (Espressif)",
      groups: [
        { name: "Core", plugins: ["serial-monitor", "esp32-esptool"], default: true },
        { name: "Security (irreversible)", plugins: ["esp32-efuse"], default: false },
      ],
    },
  ];
  const provisionedPlugins = new Set<string>();
  const runs = new Map<string, { run: ProgramRunInfo; log: string }[]>();
  const terminals = new Map<string, { owner: string; snapshot: TerminalSnapshot }>();
  let terminalOutputRevision = 0;
  const userTerminal = (owner: string, id: string) => {
    if (owner !== current().snapshot.config.id) throw veraError("CONFLICT");
    const entry = terminals.get(id);
    if (!entry || entry.owner !== owner) throw veraError("NOT_FOUND");
    return entry.snapshot;
  };
  const diagnosticCaptures = new Map<string, DiagnosticCaptureStatus>();
  function workbenchRuns(workbenchId: string) {
    if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
    let list = runs.get(workbenchId);
    if (!list) {
      const run = (id: string, rest: Partial<ProgramRunInfo>): ProgramRunInfo => ({
        id,
        sessionId: "mock-session",
        plugin: "echo-tools",
        program: "echo",
        args: [],
        background: false,
        startedAt: new Date().toISOString(),
        state: "running",
        log: `.vera/runs/${id}.log`,
        ...rest,
      });
      list = [
        {
          run: run("01JC00000000000000000000R2", { args: ["serve"], background: true }),
          log: "boot\nREADY\n",
        },
        {
          run: run("01JC00000000000000000000R1", {
            args: ["version"],
            state: "exited",
            end: "exited",
            exitCode: 0,
            durationMs: 41,
          }),
          log: '{"command":"version","args":[]}\n',
        },
      ];
      runs.set(workbenchId, list);
    }
    return list;
  }
  function workbenchRun(workbenchId: string, id: string) {
    const entry = workbenchRuns(workbenchId).find((item) => item.run.id === id);
    if (!entry) throw veraError("NOT_FOUND");
    return entry;
  }
  function packageHash(path: string) {
    let hash = 2166136261;
    for (const char of path) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    return hash.toString(16).padStart(8, "0").repeat(8);
  }
  function installPackage(path: string, sha256: string, entry?: CatalogEntry): PluginInstalled {
    const { manifest, issues, sha256: current } = mockPackage(path);
    if (sha256 !== current) throw veraError("CONFLICT");
    const first = issues[0];
    if (first || !manifest)
      throw {
        ...veraError("INVALID"),
        params: { issue: first?.code ?? "manifest", path: first?.path ?? "id" },
      };
    const id = manifest.id;
    const plugin: PluginInstalled = {
      id,
      issues: [],
      version: manifest.version,
      name: manifest.name,
      description: manifest.description,
      ecosystem: manifest.ecosystem,
      platforms: manifest.platforms,
      irreversible: irreversibleMatches[id] ?? [],
      ...(mockPluginHelpLanguages(id).length
        ? { composition: { skills: [], files: [], help: mockPluginHelpLanguages(id) } }
        : {}),
      tier: entry?.tier ?? "local",
      source: entry ? "catalog" : /\.zip$/i.test(path) ? "zip" : "folder",
      sha256,
      installedAt: new Date().toISOString(),
    };
    installedPlugins.set(id, plugin);
    pluginPrograms.set(
      id,
      Object.entries(manifest.programs).map(([name, program]) => ({
        name,
        kind:
          "pip" in program.install
            ? "pip"
            : "script" in program.install
              ? "script"
              : "download" in program.install
                ? "download"
                : "find",
      })),
    );
    return plugin;
  }
  function mockPackage(path: string): PluginReview {
    const id = (path.split(/[\\/]/).pop() ?? "").replace(/\.zip$/i, "");
    const review = {
      path,
      kind: /\.zip$/i.test(path) ? ("zip" as const) : ("folder" as const),
      sha256: packageHash(path),
    };
    if (!/^[a-z0-9-]{1,64}$/.test(id)) return { ...review, issues: [{ code: "id", path: "id" }] };
    const manifest: PluginManifest =
      id === "echo-tools"
        ? {
            format: 1,
            id,
            version: "1.0.0",
            name: "Echo tools",
            summary: "Echo arguments and print test output.",
            description: "Echo arguments and print test output. Use to exercise plugin program runs.",
            ecosystem: "general",
            platforms: ["windows-x64", "linux-x64"],
            requires: [],
            programs: {
              echo: {
                install: {
                  find: { windows: ["%VERA_TEST_NODE%"], linux: ["$VERA_TEST_NODE"] },
                  hint: "Install Node.js.",
                },
                version: { args: ["--version"], match: "v(\\d+\\.\\d+\\.\\d+)" },
                timeout: 60,
              },
            },
            rules: [
              { match: "echo version", risk: "safe" },
              { match: "echo serve *", risk: "safe" },
              { match: "echo write *", risk: "device-write", note: "Writes the device." },
              { match: "echo burn *", risk: "irreversible", note: "Burns a fuse." },
              { match: "echo monitor *", risk: "blocked" },
            ],
            docs: [],
          }
        : {
            format: 1,
            id,
            version: "1.0.0",
            name: id,
            summary: `Mock plugin ${id}.`,
            description: `Mock plugin installed from ${path}.`,
            ecosystem: "general",
            platforms: ["windows-x64", "linux-x64"],
            requires: [],
            programs: {
              [id]: { install: { pip: `${id}>=1` }, version: { args: ["--version"], match: "(\\S+)" } },
            },
            rules: [
              { match: `${id} --help`, risk: "safe" },
              ...(irreversibleMatches[id] ?? []).map((rule) => ({ ...rule, risk: "irreversible" as const })),
            ],
            docs: [],
          };
    const installed = installedPlugins.get(id);
    return {
      ...review,
      issues: [],
      manifest,
      ...(installed ? { installed: installed.version ? { version: installed.version } : {} } : {}),
    };
  }
  const irreversibleMatches: Record<string, PluginInstalled["irreversible"]> = {
    "esp32-efuse": [{ match: "espefuse * burn-key *", note: "Burns a key into eFuse permanently." }],
  };
  function skillSummaries(prefixes: string[], disabled: readonly string[]) {
    const names = new Map<string, { content: string; source: "user" | "workbench" | "official" }>([
      [
        "create-plugin",
        {
          source: "official",
          content: officialSkill,
        },
      ],
    ]);
    for (const prefix of prefixes)
      for (const [key, content] of skillFiles)
        if (key.startsWith(`${prefix}:`))
          names.set(key.slice(prefix.length + 1), {
            content,
            source: prefix === "user" ? "user" : "workbench",
          });
    return [...names]
      .map(([name, { content, source }]) => {
        const match = /^---\nname: ([^\n]+)\ndescription: ([^\n]+)\n---/.exec(content);
        const error = !match
          ? "frontmatter"
          : match[1] !== name || !/^[a-z0-9-]{1,64}$/.test(name)
            ? "name"
            : !match[2]?.trim() || match[2].length > 1024
              ? "description"
              : undefined;
        return {
          name,
          source,
          description: error ? "" : (match?.[2] ?? ""),
          enabled: !disabled.includes(name),
          ...(error ? { error } : {}),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  async function skillHash(content: string) {
    return Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content))),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
  }
  function skillKey(source: string, name: string) {
    return `${source === "user" ? "user" : current().snapshot.config.id}:${name}`;
  }
  let sequence = 0;
  let indexLease = 0;
  let indexRevision = 0;
  let reindexingLease: number | undefined;
  const webKeyConfigured: Record<WebProviderId, boolean> = { exa: false, tavily: false, brave: false };
  const mqttCredentialRefs = new Set<string>();
  const wokwiCredentialRefs = new Set<string>();
  const codesysCredentialRefs = new Set<string>();
  const partsKeyConfigured: Record<PartsSupplierId, boolean> = {
    mouser: false,
    digikey: false,
    tme: false,
    farnell: false,
    rutronik: false,
  };
  const providerHints = new Map<string, string | null>();
  if (scenario !== "empty") {
    const config = workbenchSchema.parse({
      format: 1,
      id: "wb_01JB8Z6Q4M7N2K5R9T3V8X1Y0C",
      name: "VERA-DEMO-01",
      vendor: { extension: true },
    });
    const snapshot: WorkbenchSnapshot = {
      folder: "/mock/demo-board",
      indexLease: ++indexLease,
      config,
      readOnly: scenario === "read-only",
      warnings:
        scenario === "warnings" ? [...configWarnings(config), { code: "NETWORK_SHARE_UNSUPPORTED" }] : [],
    };
    if (scenario !== "missing") benches.set(snapshot.folder, { snapshot, pinned: "ă".repeat(9000) });
    settings = mergeSettings(settings, {
      recentWorkbenches: [
        { folder: snapshot.folder, id: config.id, name: config.name, lastOpened: "2026-10-11T00:00:00Z" },
      ],
    });
  }
  function emit(envelope: EventEnvelope) {
    const parsed = eventEnvelopeSchema.parse(envelope);
    for (const subscriber of subscribers)
      if (subscriber.topic === parsed.topic && (parsed.topic === "app" || subscriber.id === parsed.id)) {
        try {
          subscriber.on(structuredClone(parsed.event));
        } catch {}
      }
  }
  function emitAppEvent(event: AppEvent) {
    emit({ topic: "app", id: "app", event: appEventSchema.parse(event) });
  }
  function current() {
    const value = active ? benches.get(active) : undefined;
    if (!value) throw veraError("NOT_FOUND");
    return value;
  }
  const sessions = new MockSessions(
    () => {
      const snapshot = current().snapshot;
      return {
        id: snapshot.config.id,
        readOnly: snapshot.readOnly,
        model: snapshot.config.agent.model ?? settings.defaultModel,
        mode: snapshot.config.agent.permission_mode,
      };
    },
    (reference) => {
      const connection = settings.providers.custom.find((p) => reference.startsWith(`custom:${p.slug}/`));
      const id = connection && reference.slice(`custom:${connection.slug}/`.length);
      return connection?.protocol === "lmstudio"
        ? (connection.models?.find((m) => m.id === id)?.reasoningOptions ?? [])
        : [];
    },
    {
      limit: () => resolveAdvanced("concurrentTurns", { app: settings.advanced }).value,
      changed: () => emitAppEvent({ type: "session.capacity", ...sessions.capacity() }),
      activity: () => emitAppEvent({ type: "session.activity" }),
    },
  );
  const schedule = new MockSchedule({
    workbench: settings.recentWorkbenches[0],
    createSession: (workbenchId) =>
      active && current().snapshot.config.id === workbenchId
        ? (sessions.invoke("session.create", {}) as SessionSummary).id
        : null,
    changed: () => emitAppEvent({ type: "schedule.changed" }),
  });
  function indexStatus(wb: WorkbenchSnapshot): DocumentIndexStatus {
    const documents = scenario === "empty" ? [] : mockDocuments;
    const searchable = documents.filter(({ status }) => status === "indexed").length;
    const exceptions = documents.filter(
      ({ status }) => status === "failed" || status === "needs_ocr" || status === "unsupported",
    ).length;
    const state = wb.readOnly
      ? "read-only"
      : indexerState === "stopped"
        ? "stopped"
        : reindexingLease === wb.indexLease
          ? "indexing"
          : exceptions
            ? "exceptions"
            : searchable
              ? "ready"
              : "empty";
    return {
      workbenchId: wb.config.id,
      indexLease: wb.indexLease,
      revision: ++indexRevision,
      state,
      searchable: wb.readOnly ? null : searchable,
      progress:
        state === "read-only" || state === "stopped"
          ? null
          : {
              total: documents.length,
              processed:
                state === "indexing" ? 0 : documents.filter(({ status }) => status !== "pending").length,
              exceptions: state === "indexing" ? 0 : exceptions,
            },
      volume: { files: documents.length, bytes: documents.reduce((sum, doc) => sum + doc.bytes, 0) },
      guard: null,
    };
  }
  function emitIndexStatus(wb: WorkbenchSnapshot) {
    if (active !== wb.folder || current().snapshot.indexLease !== wb.indexLease) return;
    emit({ topic: "workbench", id: wb.config.id, event: { type: "index.status", status: indexStatus(wb) } });
  }
  function pinned(content: string) {
    const { bytes } = pinnedContextLimit(current().snapshot.config.advanced);
    return { content, oversized: new TextEncoder().encode(content).byteLength > bytes };
  }
  function remember(snapshot: WorkbenchSnapshot) {
    const recent = settings.recentWorkbenches;
    const index = recent.findIndex((entry) => entry.folder === snapshot.folder);
    const entry = {
      ...recent[index],
      folder: snapshot.folder,
      name: snapshot.config.name,
      id: snapshot.config.id,
      lastOpened: new Date().toISOString(),
    };
    settings = mergeSettings(settings, {
      recentWorkbenches: index < 0 ? [entry, ...recent] : recent.map((e, at) => (at === index ? entry : e)),
    });
    emitAppEvent({ type: "settings.changed" });
  }
  function dictationSnapshot(): DictationSnapshot {
    const download = dictationDownload;
    const elapsed = download ? Date.now() - download.start : 0;
    if (download && elapsed >= 1600) {
      installedDictationModels.add(download.id);
      dictationDownload = undefined;
    }
    return {
      ...(settings.dictation ?? dictationDefaults),
      models: (
        [
          { id: "whisper-base", bytes: 79_677_901 },
          { id: "whisper-small", bytes: 251_875_316 },
        ] as const
      ).map(({ id, bytes }) =>
        dictationDownload?.id === id
          ? { id, bytes, status: "downloading", receivedBytes: Math.floor((bytes * elapsed) / 1600) }
          : { id, bytes, status: installedDictationModels.has(id) ? "installed" : "missing" },
      ),
    };
  }

  async function invoke<C extends Channel>(channel: C, request: Request<C>): Promise<Response<C>> {
    if (!isChannel(channel)) throw veraError("NOT_FOUND");
    const input = channels[channel].request.safeParse(request);
    if (!input.success) throw veraError("INVALID");
    let value: unknown;
    if (
      (channel === "session.list" ||
        channel === "session.sizes" ||
        channel === "session.search" ||
        channel === "session.create") &&
      "workbenchId" in input.data &&
      input.data.workbenchId &&
      current().snapshot.config.id !== input.data.workbenchId
    )
      throw veraError("CONFLICT");
    const opensStarter =
      channel === "session.create" && "reuseEmpty" in input.data && input.data.reuseEmpty === true;
    if (scenario === "chat" && (channel === "session.list" || opensStarter)) sessions.seedFixtures();
    if (channel === "session.notification.open")
      return channels["session.notification.open"].response.parse(null) as Response<C>;
    if (channel === "session.move") {
      const { workbenchId, sessionId, offset } = channels["session.move"].request.parse(input.data);
      if (current().snapshot.config.id !== workbenchId) throw veraError("CONFLICT");
      const list = sessions.invoke("session.list", {}) as SessionSummary[];
      if (scenario === "read-only") throw veraError("DENIED");
      const order = moveSession(list, settings.sessionOrder?.[workbenchId], sessionId, offset);
      settings = mergeSettings(settings, {
        sessionOrder: { ...settings.sessionOrder, [workbenchId]: order },
      });
      emitAppEvent({ type: "settings.changed" });
      return channels[channel].response.parse({}) as Response<C>;
    }
    if (channel === "session.list") {
      const list = sessions.invoke(channel, input.data) as SessionSummary[];
      const order = settings.sessionOrder?.[current().snapshot.config.id];
      return channels[channel].response.parse(orderSessions(list, order)) as Response<C>;
    }
    if (channel === "providers.image.capability") {
      const { modelRef } = channels["providers.image.capability"].request.parse(input.data);
      const reference = modelRef ?? settings.defaultModel;
      const result = { acceptsImages: false };
      if (reference) {
        const provider = channels["providers.models"].request.shape.id.parse(reference.split("/")[0]);
        const list = await invoke("providers.models", { id: provider });
        const model = list.models.find((entry) => entry.reference === reference);
        result.acceptsImages = model !== undefined && acceptsImages(model);
      }
      return channels[channel].response.parse(result) as Response<C>;
    }
    if (channel === "session.image.attach" || channel === "session.image.capability") {
      const upload =
        channel === "session.image.attach"
          ? channels["session.image.attach"].request.parse(input.data)
          : undefined;
      const args = upload ?? channels["session.image.capability"].request.parse(input.data);
      const snapshot = current().snapshot;
      if (snapshot.config.id !== args.workbenchId) throw veraError("CONFLICT");
      const rows = sessions.invoke("session.list", {}) as SessionSummary[];
      const session = rows.find((row) => row.id === args.sessionId);
      if (!session) throw veraError("NOT_FOUND");
      if (upload) {
        if (snapshot.readOnly || session.archived) throw veraError("DENIED");
        if (session.status === "awaiting_approval") throw veraError("BUSY");
        const { source } = upload;
        if ("path" in source) {
          const image = storedImage(args.workbenchId, source.path);
          if (!image) throw veraError(treeIgnored(source.path) ? "DENIED" : "NOT_FOUND");
          value = {
            path: source.path,
            name: source.path.slice(source.path.lastIndexOf("/") + 1),
            thumbnail: image.thumbnail,
          };
        } else {
          const name = source.name || "image";
          const path = `.vera/attachments/${args.sessionId}/${crypto.randomUUID()}-${name}`;
          const maxMB = resolveAdvanced("imageFileMB", { app: settings.advanced }).value;
          const thumbnail = await mockImageThumbnail(name, source.data, maxMB);
          uploads.set(imageKey(args.workbenchId, path), { data: source.data, thumbnail });
          value = { name, path, thumbnail };
        }
      } else {
        const draftModel = "modelRef" in args ? args.modelRef : undefined;
        const modelRef =
          (draftModel === undefined ? session.modelRef : draftModel) ??
          snapshot.config.agent.model ??
          settings.defaultModel;
        if (!modelRef) throw veraError("INVALID");
        const provider = channels["providers.models"].request.shape.id.parse(modelRef.split("/")[0]);
        const list = await invoke("providers.models", { id: provider });
        const model = list.models.find((entry) => entry.reference === modelRef);
        value = { acceptsImages: model !== undefined && acceptsImages(model) };
      }
      return channels[channel].response.parse(value) as Response<C>;
    }
    if (channel === "session.capacity")
      return channels[channel].response.parse(sessions.capacity()) as Response<C>;
    if (channel === "session.view.set") return channels[channel].response.parse({}) as Response<C>;
    if (channel === "session.activity.unread") return channels[channel].response.parse([]) as Response<C>;
    if (channel === "session.activity.readAll") return channels[channel].response.parse({}) as Response<C>;
    if (channel === "session.activity.open") {
      const { folder, workbenchId, sessionId } = channels["session.activity.open"].request.parse(input.data);
      const owner = benches.get(folder);
      if (!owner || owner.snapshot.config.id !== workbenchId || !sessions.holds(workbenchId, sessionId))
        return channels[channel].response.parse(null) as Response<C>;
      const workbench = active === folder ? owner.snapshot : await invoke("workbench.open", { folder });
      return channels[channel].response.parse({ workbench, sessionId }) as Response<C>;
    }
    if (channel === "session.activity") {
      const shown = active ? benches.get(active) : undefined;
      const rows = shown ? (sessions.invoke("session.list", {}) as SessionSummary[]) : [];
      value = shown
        ? [
            {
              workbenchId: shown.snapshot.config.id,
              name: shown.snapshot.config.name,
              folder: shown.snapshot.folder,
              foreground: true,
              sessions: rows
                .filter(
                  (row) =>
                    row.status === "awaiting_approval" ||
                    row.pendingQuestionId ||
                    (!row.delegation && row.status === "running"),
                )
                .map(({ id, title, status, pendingQuestionId, pendingPlanDecision }) => ({
                  id,
                  title,
                  status,
                  pendingQuestionId,
                  pendingPlanDecision,
                })),
            },
          ]
        : [];
      return channels[channel].response.parse(value) as Response<C>;
    }
    if (channel.startsWith("session.") || channel.startsWith("changes.") || channel.startsWith("artifacts."))
      return channels[channel].response.parse(sessions.invoke(channel, input.data)) as Response<C>;
    switch (channel) {
      case "app.clipboard.write": {
        const { text } = channels["app.clipboard.write"].request.parse(input.data);
        await navigator.clipboard.writeText(text);
        value = {};
        break;
      }
      case "terminal.list": {
        const { workbenchId } = channels["terminal.list"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        value = [...terminals.values()]
          .filter((entry) => entry.owner === workbenchId)
          .map(
            ({ snapshot: { output: _output, start: _start, revision: _revision, ...summary } }) => summary,
          );
        break;
      }
      case "terminal.create": {
        const { workbenchId, shell } = channels["terminal.create"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        if (terminals.size >= resolveAdvanced("terminals", { app: settings.advanced }).value)
          throw veraError("BUSY");
        const snapshot: TerminalSnapshot = {
          id: crypto.randomUUID(),
          number: terminals.size + 1,
          shell: shell ?? "bash",
          dispatchEligible: true,
          shared: false,
          running: true,
          output: "$ ",
          start: 0,
          revision: { output: ++terminalOutputRevision },
        };
        terminals.set(snapshot.id, { owner: workbenchId, snapshot });
        const { output: _output, start: _start, revision: _revision, ...summary } = snapshot;
        value = summary;
        break;
      }
      case "terminal.output": {
        const { workbenchId, id, revision } = channels["terminal.output"].request.parse(input.data);
        const terminal = userTerminal(workbenchId, id);
        value =
          revision?.output === terminal.revision.output
            ? { ...terminal, unchanged: true, output: "" }
            : terminal;
        break;
      }
      case "terminal.input": {
        const { workbenchId, id, data } = channels["terminal.input"].request.parse(input.data);
        const terminal = userTerminal(workbenchId, id);
        terminal.dispatchEligible = data === "\u0003" || /[\r\n]$/.test(data);
        const output = terminal.output + data.replaceAll("\r", "\r\n$ ");
        terminal.start += Math.max(0, output.length - 262144);
        terminal.output = output.slice(-262144);
        terminal.revision = { ...terminal.revision, output: ++terminalOutputRevision };
        value = {};
        break;
      }
      case "terminal.execute": {
        const { workbenchId, id, shell, text } = channels["terminal.execute"].request.parse(input.data);
        const terminal = userTerminal(workbenchId, id);
        if (!terminal.running || terminal.shell !== shell) throw veraError("CONFLICT");
        if (!terminal.dispatchEligible)
          throw { ...veraError("CONFLICT"), messageKey: "chatActions.promptNotReady" };
        terminal.output = `${terminal.output}${text}\r\n$ `.slice(-262144);
        terminal.revision = { ...terminal.revision, output: ++terminalOutputRevision };
        value = {};
        break;
      }
      case "terminal.resize": {
        const { workbenchId, id } = channels["terminal.resize"].request.parse(input.data);
        userTerminal(workbenchId, id);
        value = {};
        break;
      }
      case "terminal.consent": {
        const { workbenchId, id, shared } = channels["terminal.consent"].request.parse(input.data);
        const terminal = userTerminal(workbenchId, id);
        terminal.shared = shared;
        const { output: _output, start: _start, revision: _revision, ...summary } = terminal;
        value = summary;
        break;
      }
      case "terminal.close": {
        const { workbenchId, id } = channels["terminal.close"].request.parse(input.data);
        userTerminal(workbenchId, id);
        terminals.delete(id);
        value = {};
        break;
      }
      case "update.get":
        value = updateState;
        break;
      case "update.check":
        updateState = {
          ...updateState,
          phase: "available",
          errorCode: null,
          offer: {
            version: "0.0.1",
            notes: "Update release notes",
            link: "https://updates.example.test/VERA.exe",
          },
        };
        emitAppEvent({
          type: "update.available",
          version: updateState.offer?.version ?? "",
          notes: updateState.offer?.notes ?? "",
        });
        emitAppEvent({ type: "update.changed", snapshot: updateState });
        value = updateState;
        break;
      case "update.download":
        if (updateState.distribution !== "installed") throw veraError("DENIED");
        if (updateState.phase !== "available") throw veraError("CONFLICT");
        updateState = { ...updateState, phase: "ready", progress: 100 };
        emitAppEvent({ type: "update.changed", snapshot: updateState });
        value = updateState;
        break;
      case "update.restart":
        if (updateState.distribution !== "installed") throw veraError("DENIED");
        if (updateState.phase !== "ready") throw veraError("CONFLICT");
        value = updateState;
        break;
      case "update.quitWithoutInstalling":
        if (updateState.phase !== "deferred") throw veraError("CONFLICT");
        value = updateState;
        break;
      case "update.openRelease":
        if (
          updateState.distribution === "installed" ||
          !updateState.offer ||
          channels["update.openRelease"].request.parse(input.data).version !== updateState.offer.version
        )
          throw veraError("DENIED");
        value = updateState;
        break;
      case "skills.list": {
        const { workbenchId } = channels["skills.list"].request.parse(input.data);
        const wb = current().snapshot;
        if (workbenchId !== wb.config.id) throw veraError("CONFLICT");
        value = skillSummaries(["user", wb.config.id], wb.config.skills.disabled);
        break;
      }
      case "workbench.scanDocs": {
        const { folder } = channels["workbench.scanDocs"].request.parse(input.data);
        if (folder === "/mock/locked-board") throw veraError("DENIED");
        const folders = new Map<string, { bytes: number; kinds: Record<string, number> }>();
        for (const file of docFiles.get(folder) ?? []) {
          const [name] = file.path.split("/");
          if (!name || !file.kind) continue;
          const entry = folders.get(name) ?? { bytes: 0, kinds: {} };
          entry.bytes += file.bytes;
          entry.kinds[file.kind] = (entry.kinds[file.kind] ?? 0) + 1;
          folders.set(name, entry);
        }
        value = {
          folders: [...folders]
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([path, entry]) => ({ path, ...entry })),
          truncated: false,
        };
        break;
      }
      case "workbench.previewDocs": {
        const { folder, include, exclude, maxFiles } = channels["workbench.previewDocs"].request.parse(
          input.data,
        );
        const prefix = (pattern: string) =>
          documentPatternFolder(pattern) ?? pattern.replace(/\/?\*\*$/, "").replace(/\/$/, "");
        const matches = (patterns: string[], path: string) =>
          patterns.some((p) => p.trim() && (!prefix(p) || path.startsWith(`${prefix(p)}/`)));
        const result = { files: 0, bytes: 0, officePending: 0, truncated: false };
        const folders = new Map<string, number>();
        for (const file of docFiles.get(folder) ?? [])
          if (matches(include, file.path) && !matches(exclude, file.path)) {
            if (file.kind === "office" && /\.(doc|ppt|xls|rtf)$/.test(file.path)) result.officePending++;
            else {
              result.files++;
              result.bytes += file.bytes;
              const top = file.path.split("/")[0] as string;
              folders.set(top, (folders.get(top) ?? 0) + 1);
            }
          }
        const guard =
          result.files > maxFiles
            ? {
                files: result.files,
                limit: maxFiles,
                folders: [...folders]
                  .map(([path, files]) => ({ path, files }))
                  .sort((a, b) => b.files - a.files)
                  .slice(0, 10),
              }
            : null;
        value = { ...result, guard };
        break;
      }
      case "workbench.relativeFolder": {
        const { root, folder } = channels["workbench.relativeFolder"].request.parse(input.data);
        if (!folder.startsWith(`${root}/`)) throw veraError("DENIED");
        value = { path: folder.slice(root.length + 1) };
        break;
      }
      case "workbench.inspect": {
        const { folder } = channels["workbench.inspect"].request.parse(input.data);
        value = {
          folder,
          name: folder.split(/[\\/]/).filter(Boolean).at(-1) ?? "",
          existing: benches.has(folder),
          instructions: benches.get(folder)?.pinned ?? folderNotes.get(folder) ?? null,
          agentInstructions: null,
          skills: skillSummaries(["user"], []),
        };
        break;
      }
      case "skills.open":
      case "skills.create":
      case "skills.save": {
        const request = channels["skills.open"].request.parse({
          workbenchId: (input.data as Request<"skills.open">).workbenchId,
          name: (input.data as Request<"skills.open">).name,
          source: (input.data as Request<"skills.open">).source,
        });
        if (request.workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        if (channel !== "skills.open" && current().snapshot.readOnly) throw veraError("DENIED");
        const key = skillKey(request.source, request.name);
        let content =
          request.source === "official"
            ? request.name === "create-plugin"
              ? officialSkill
              : undefined
            : request.source === "plugin"
              ? undefined
              : skillFiles.get(key);
        if (channel === "skills.create") {
          channels["skills.create"].request.parse(input.data);
          if (content !== undefined) throw veraError("CONFLICT");
          content = skillTemplate(request.name);
          skillFiles.set(key, content);
        }
        if (content === undefined) throw veraError("NOT_FOUND");
        if (channel === "skills.save") {
          const edit = channels["skills.save"].request.parse(input.data);
          if (edit.sha256 !== (await skillHash(content))) throw veraError("CONFLICT");
          content = edit.content;
          skillFiles.set(key, content);
        }
        value = { content, sha256: await skillHash(content) };
        break;
      }
      case "skills.toggle": {
        const request = channels["skills.toggle"].request.parse(input.data);
        const wb = current().snapshot;
        if (request.workbenchId !== wb.config.id) throw veraError("CONFLICT");
        if (wb.readOnly) throw veraError("DENIED");
        const disabled = wb.config.skills.disabled.filter((name) => name !== request.name);
        if (!request.enabled) disabled.push(request.name);
        wb.config = mergeWorkbench(wb.config, { skills: { disabled } });
        emit({
          topic: "workbench",
          id: wb.config.id,
          event: { type: "config.changed", config: wb.config, warnings: wb.warnings },
        });
        value = {};
        break;
      }
      case "plugins.list": {
        const { workbenchId } = channels["plugins.list"].request.parse(input.data);
        const enabled = workbenchId ? current().snapshot.config.plugins.enabled : [];
        if (workbenchId && workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        value = [...installedPlugins.values()].map((plugin) => ({
          ...plugin,
          enabled: enabled.includes(plugin.id),
        }));
        break;
      }
      case "schedule.list":
      case "schedule.save":
      case "schedule.delete":
      case "schedule.run":
        value = schedule.invoke(channel, input.data);
        break;
      case "schedule.reasoning":
        channels["schedule.reasoning"].request.parse(input.data);
        value = ["low", "medium", "high"];
        break;
      case "schedule.workbench": {
        const { folder, workbenchId } = channels["schedule.workbench"].request.parse(input.data);
        const config = benches.get(folder)?.snapshot.config;
        if (config?.id !== workbenchId) throw { ...veraError("NOT_FOUND"), messageKey: "workbench.missing" };
        value = {
          role: resolvePromptRoles(config, settings.customRoles)[0] ?? null,
          modelRef: config.agent.model ?? settings.defaultModel ?? null,
          mode: config.agent.permission_mode,
          irreversible: irreversibleRules([...installedPlugins.values()], config.plugins.enabled),
        };
        break;
      }
      case "plugins.choose": {
        const { kind } = channels["plugins.choose"].request.parse(input.data);
        value = { path: kind === "zip" ? "/mock/plugins/echo-tools.zip" : "/mock/plugins/echo-tools" };
        break;
      }
      case "plugins.scopedReview":
        channels["plugins.scopedReview"].request.parse(input.data);
        throw veraError("NOT_FOUND");
      case "plugins.scopedTrust":
        channels["plugins.scopedTrust"].request.parse(input.data);
        throw veraError("NOT_FOUND");
      case "plugins.review": {
        const { path } = channels["plugins.review"].request.parse(input.data);
        value = mockPackage(path);
        break;
      }
      case "plugins.install": {
        const { path, sha256 } = channels["plugins.install"].request.parse(input.data);
        value = installPackage(path, sha256);
        break;
      }
      case "plugins.catalog": {
        channels["plugins.catalog"].request.parse(input.data);
        value = {
          source: "remote",
          url: "https://catalog.mock/vera/",
          checkedAt: new Date().toISOString(),
          plugins: catalogEntries.map((entry) => {
            const installed = installedPlugins.get(entry.id);
            return {
              ...entry,
              ...(installed
                ? {
                    installed: {
                      ...(installed.version ? { version: installed.version } : {}),
                      ...(installed.tier ? { tier: installed.tier } : {}),
                    },
                  }
                : {}),
              update:
                installed?.version !== undefined && compareVersions(entry.version, installed.version) > 0,
            };
          }),
          packs: catalogPacks,
        };
        break;
      }
      case "plugins.catalogReview": {
        const { id } = channels["plugins.catalogReview"].request.parse(input.data);
        const entry = catalogEntries.find((item) => item.id === id);
        if (!entry) throw veraError("NOT_FOUND");
        const review = mockPackage(`/mock/catalog/${id}.zip`);
        value = {
          review,
          id,
          version: entry.version,
          tier: entry.tier,
          source: `/mock/bundled-plugins/${entry.url}`,
          required: !installedPlugins.has(id),
        };
        break;
      }
      case "plugins.catalogPreview": {
        const { id } = channels["plugins.catalogPreview"].request.parse(input.data);
        if (!catalogEntries.some((item) => item.id === id)) throw veraError("NOT_FOUND");
        const review = mockPackage(`/mock/catalog/${id}.zip`);
        value = {
          ...review,
          help: {
            en: `# ${review.manifest?.name ?? id}

What this plugin does.
`,
          },
        };
        break;
      }
      case "plugins.catalogInstall": {
        const { id, sha256 } = channels["plugins.catalogInstall"].request.parse(input.data);
        const entry = catalogEntries.find((item) => item.id === id);
        if (!entry) throw veraError("NOT_FOUND");
        value = installPackage(`/mock/catalog/${id}.zip`, sha256, entry);
        break;
      }
      case "plugins.programs":
      case "plugins.check":
      case "plugins.provision":
      case "plugins.reinstall": {
        const { id } = channels["plugins.programs"].request.parse(input.data);
        if (!installedPlugins.has(id)) throw veraError("NOT_FOUND");
        if (channel !== "plugins.check" && channel !== "plugins.programs") provisionedPlugins.add(id);
        value = (pluginPrograms.get(id) ?? []).map((program) =>
          program.kind === "find" || provisionedPlugins.has(id)
            ? { ...program, state: "ready", version: "1.0.0" }
            : { ...program, state: "missing" },
        );
        break;
      }
      case "plugins.cancelProvision":
        value = {};
        break;
      case "plugins.configuration": {
        const request = channels["plugins.configuration"].request.parse(input.data);
        const refs = (scope: string) =>
          scope === "mqtt"
            ? [...mqttCredentialRefs].sort()
            : scope === "wokwi"
              ? [...wokwiCredentialRefs].sort()
              : scope === "codesys"
                ? [...codesysCredentialRefs].sort()
                : partsSupplierIds.filter((id) => partsKeyConfigured[id]);
        value = {
          plugins: request.plugins.map(({ key, settings }) => ({
            key,
            settings: Object.entries(settings).map(([name, setting]) => {
              if (setting.kind === "value") return { name, kind: "value", state: "value" };
              if (setting.kind === "workbench-file")
                return { name, kind: "workbench-file", state: request.workbenchId ? "present" : "unchecked" };
              const stored = refs(setting.scope);
              return stored.length
                ? { name, kind: "secret", state: "stored", refs: stored }
                : { name, kind: "secret", state: "missing" };
            }),
          })),
        };
        break;
      }
      case "plugins.installArchive": {
        channels["plugins.installArchive"].request.parse(input.data);
        value = null;
        break;
      }
      case "diagnostics.capture.active": {
        channels["diagnostics.capture.active"].request.parse(input.data);
        value = {
          captures: [...diagnosticCaptures.entries()]
            .filter(([, capture]) => capture.active)
            .map(([workbenchId, capture]) => ({
              workbenchId,
              folder: current().snapshot.folder,
              deadline: capture.deadline,
            })),
        };
        break;
      }
      case "diagnostics.capture.status": {
        const { workbenchId } = channels["diagnostics.capture.status"].request.parse(input.data);
        workbenchRuns(workbenchId);
        value = { capture: diagnosticCaptures.get(workbenchId) ?? null };
        break;
      }
      case "diagnostics.capture.start": {
        const { workbenchId, minutes } = channels["diagnostics.capture.start"].request.parse(input.data);
        workbenchRuns(workbenchId);
        if (diagnosticCaptures.get(workbenchId)?.active) throw veraError("CONFLICT");
        const startedAt = new Date();
        const capture: DiagnosticCaptureStatus = {
          id: "01JDCAPTRE0000000000000000",
          workbenchId,
          veraVersion: mockAppInfo.version,
          minutes,
          startedAt: startedAt.toISOString(),
          deadline: new Date(startedAt.getTime() + minutes * 60_000).toISOString(),
          incomplete: false,
          counts: { events: 0, global: 0, lost: 0, bytes: 0, writeErrors: 0 },
          active: true,
        };
        diagnosticCaptures.set(workbenchId, capture);
        emitAppEvent({ type: "diagnostics.capture", workbenchId });
        value = { capture };
        break;
      }
      case "diagnostics.capture.stop": {
        const { workbenchId } = channels["diagnostics.capture.stop"].request.parse(input.data);
        workbenchRuns(workbenchId);
        const current = diagnosticCaptures.get(workbenchId);
        if (current?.active) {
          diagnosticCaptures.set(workbenchId, {
            ...current,
            active: false,
            stoppedAt: new Date().toISOString(),
            stopReason: "user",
          });
          emitAppEvent({ type: "diagnostics.capture", workbenchId });
        }
        value = { capture: diagnosticCaptures.get(workbenchId) ?? null };
        break;
      }
      case "diagnostics.capture.runs": {
        const { workbenchId } = channels["diagnostics.capture.runs"].request.parse(input.data);
        value = {
          runs: workbenchRuns(workbenchId).map(({ run }) => ({
            id: run.id,
            label: `${run.plugin ?? "?"}/${run.program ?? "?"}`,
            startedAt: run.startedAt,
            end: run.state === "running" ? "running" : (run.end ?? "exited"),
            exitCode: run.exitCode ?? null,
          })),
        };
        break;
      }
      case "diagnostics.capture.preview": {
        const { workbenchId, runId } = channels["diagnostics.capture.preview"].request.parse(input.data);
        value = { text: workbenchRun(workbenchId, runId).log.slice(-4000), truncated: false, masked: false };
        break;
      }
      case "diagnostics.capture.export": {
        const { workbenchId } = channels["diagnostics.capture.export"].request.parse(input.data);
        workbenchRuns(workbenchId);
        value = { exported: true };
        break;
      }
      case "runs.list": {
        const { workbenchId } = channels["runs.list"].request.parse(input.data);
        value = { runs: workbenchRuns(workbenchId).map((entry) => entry.run) };
        break;
      }
      case "runs.log": {
        const { workbenchId, id } = channels["runs.log"].request.parse(input.data);
        const entry = workbenchRun(workbenchId, id);
        value = { id, text: entry.log, truncated: false, running: entry.run.state === "running" };
        break;
      }
      case "runs.stop": {
        const { workbenchId, id } = channels["runs.stop"].request.parse(input.data);
        const entry = workbenchRun(workbenchId, id);
        if (entry.run.state !== "running") throw veraError("NOT_FOUND");
        entry.run = { ...entry.run, state: "stopped", end: "stopped", exitCode: null, durationMs: 1500 };
        value = {};
        break;
      }
      case "plugins.promote": {
        const { id, sha256 } = channels["plugins.promote"].request.parse(input.data);
        const plugin = installedPlugins.get(id);
        if (!plugin) throw veraError("NOT_FOUND");
        if (plugin.sha256 !== sha256 || plugin.issues.length) throw veraError("CONFLICT");
        if (plugin.tier !== "trial") throw veraError("DENIED");
        value = { ...plugin, tier: "local" };
        installedPlugins.set(id, value as PluginInstalled);
        break;
      }
      case "plugins.export": {
        const { id, sha256 } = channels["plugins.export"].request.parse(input.data);
        const plugin = installedPlugins.get(id);
        if (!plugin) throw veraError("NOT_FOUND");
        if (plugin.sha256 !== sha256 || plugin.issues.length) throw veraError("CONFLICT");
        value = { path: `/exports/${id}.zip` };
        break;
      }
      case "plugins.uninstall": {
        const { id } = channels["plugins.uninstall"].request.parse(input.data);
        if (!installedPlugins.delete(id)) throw veraError("NOT_FOUND");
        provisionedPlugins.delete(id);
        value = {};
        break;
      }
      case "plugins.toggle": {
        const request = channels["plugins.toggle"].request.parse(input.data);
        const wb = current().snapshot;
        if (request.workbenchId !== wb.config.id) throw veraError("CONFLICT");
        if (wb.readOnly) throw veraError("DENIED");
        const kept = wb.config.plugins.enabled.filter((id) => id !== request.id);
        wb.config = mergeWorkbench(wb.config, {
          plugins: { enabled: request.enabled ? [...kept, request.id] : kept },
        });
        emit({
          topic: "workbench",
          id: wb.config.id,
          event: { type: "config.changed", config: wb.config, warnings: wb.warnings },
        });
        value = {};
        break;
      }
      case "docs.reindex": {
        if (current().snapshot.readOnly) throw veraError("DENIED");
        const { workbenchId } = channels["docs.reindex"].request.parse(input.data);
        if (workbenchId && workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        const wb = current().snapshot;
        reindexingLease = wb.indexLease;
        emitIndexStatus(wb);
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (reindexingLease === wb.indexLease) reindexingLease = undefined;
        emitIndexStatus(wb);
        value = {};
        break;
      }
      case "docs.list": {
        const { workbenchId } = channels["docs.list"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        value = { workbenchId, documents: scenario === "empty" ? [] : mockDocuments };
        break;
      }
      case "indexer.status":
        value = { state: indexerState };
        break;
      case "indexer.restart":
        indexerState = "running";
        emitAppEvent({ type: "indexer.status", state: indexerState });
        if (active) emitIndexStatus(current().snapshot);
        value = {};
        break;
      case "docs.tree": {
        const { workbenchId, path } = channels["docs.tree"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        const prefix = path ? `${path}/` : "";
        if (path && !treeFiles().some((file) => file.startsWith(prefix))) throw veraError("NOT_FOUND");
        const folders = new Set<string>(),
          files = new Set<string>();
        for (const file of treeFiles()) {
          if (!file.startsWith(prefix)) continue;
          const [first, ...rest] = file.slice(prefix.length).split("/");
          if (first) (rest.length ? folders : files).add(first);
        }
        const sorted = (names: Set<string>) => [...names].sort(treeCollator.compare);
        value = {
          workbenchId,
          path,
          entries: [
            ...sorted(folders).map((name) => ({
              name,
              path: prefix + name,
              type: "folder",
              ignored: treeIgnored(prefix + name),
            })),
            ...sorted(files).map((name) => ({
              name,
              path: prefix + name,
              type: "file",
              ignored: treeIgnored(prefix + name),
            })),
          ],
          truncated: false,
        };
        break;
      }
      case "docs.find": {
        const { workbenchId, query } = channels["docs.find"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        const needle = query.trim().toLowerCase();
        const paths = treeFiles()
          .filter((file) => !treeIgnored(file) && file.toLowerCase().includes(needle))
          .sort(treeCollator.compare);
        value = { workbenchId, paths: paths.slice(0, 200), truncated: paths.length > 200 };
        break;
      }
      case "docs.read": {
        const { workbenchId, path } = channels["docs.read"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        if (!treeFiles().includes(path)) throw veraError("NOT_FOUND");
        if (/\.(pdf|docx|pptx|xlsx|odt|odp|ods)$/i.test(path))
          throw { code: "INVALID", messageKey: "documents.textBinary" };
        const lines = path === "firmware/main.c" ? ["int main(void) {", "  return 0;", "}"] : [`// ${path}`];
        value = {
          workbenchId,
          content: { kind: "text", path, ref: null, snippet: "", lines, start: 1, end: lines.length },
        };
        break;
      }
      case "docs.imageThumbnail": {
        const { workbenchId, path } = channels["docs.imageThumbnail"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        const image = storedImage(workbenchId, path);
        const format =
          image && rasterSignature(Uint8Array.from(atob(image.data), (char) => char.charCodeAt(0)));
        value = {
          workbenchId,
          path,
          displayPath: path,
          ...(image && format && { preview: { format, thumbnail: image.thumbnail } }),
        };
        break;
      }
      case "docs.readBytes": {
        const { workbenchId, path, offset, length } = channels["docs.readBytes"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        const image = storedImage(workbenchId, path);
        if (!image && !treeFiles().includes(path)) throw veraError("NOT_FOUND");
        const bytes = image
          ? Uint8Array.from(atob(image.data), (char) => char.charCodeAt(0))
          : mockTextBytes(path);
        const part = bytes.slice(offset, offset + length);
        let binary = "";
        for (const byte of part) binary += String.fromCharCode(byte);
        value = { workbenchId, path, offset, size: bytes.length, data: btoa(binary) };
        break;
      }
      case "docs.stat": {
        const { workbenchId, path } = channels["docs.stat"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        const modified = "2026-10-13T00:00:00.000Z";
        const image = storedImage(workbenchId, path);
        if (image || treeFiles().includes(path)) {
          const size = image ? atob(image.data).length : mockTextBytes(path).length;
          const extension = /\.[^/.]+$/.exec(path)?.[0].toLowerCase() ?? "";
          const doc = mockDocuments.find((doc) => doc.path === path);
          const rendered =
            !!doc &&
            doc.kind !== "text" &&
            doc.kind !== "other" &&
            (doc.status === "indexed" || doc.status === "needs_ocr");
          value = { workbenchId, properties: { path, extension, rendered, type: "file", size, modified } };
        } else if (treeFiles().some((file) => file.startsWith(`${path}/`))) {
          value = { workbenchId, properties: { path, type: "folder", size: null, modified } };
        } else throw veraError("NOT_FOUND");
        break;
      }
      case "docs.openers":
        channels["docs.openers"].request.parse(input.data);
        value = { apps: ["vscode", "notepadpp", "terminal"] };
        break;
      case "docs.freecad":
      case "docs.openInFreecad": {
        const request =
          channel === "docs.freecad"
            ? channels["docs.freecad"].request.parse(input.data)
            : channels["docs.openInFreecad"].request.parse(input.data);
        if (request.workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        const path = "path" in request ? request.path : undefined;
        if (typeof path === "string" && !hasExtension(path, cadModelExtensions)) throw veraError("INVALID");
        value = channel === "docs.freecad" ? { found: true } : {};
        break;
      }
      case "docs.systemApps":
      case "docs.openSystemApp": {
        const request =
          channel === "docs.systemApps"
            ? channels["docs.systemApps"].request.parse(input.data)
            : channels["docs.openSystemApp"].request.parse(input.data);
        if (request.workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        if (!treeFiles().includes(request.path))
          throw veraError(
            treeFiles().some((f) => f.startsWith(`${request.path}/`)) ? "INVALID" : "NOT_FOUND",
          );
        const apps = request.path.endsWith(".png")
          ? [
              { id: "org.gnome.eog.desktop", name: "Image Viewer" },
              { id: "gimp.desktop", name: "GNU Image Manipulation Program" },
            ]
          : [];
        if ("app" in request && !apps.some((app) => app.id === request.app)) throw veraError("INVALID");
        value = channel === "docs.systemApps" ? { apps } : {};
        break;
      }
      case "docs.openWith":
      case "docs.reveal":
      case "docs.copyPath": {
        const { workbenchId, path } =
          channel === "docs.openWith"
            ? channels["docs.openWith"].request.parse(input.data)
            : channel === "docs.reveal"
              ? channels["docs.reveal"].request.parse(input.data)
              : channels["docs.copyPath"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        if (!treeFiles().some((file) => file === path || file.startsWith(`${path}/`)))
          throw veraError("NOT_FOUND");
        value = {};
        break;
      }
      case "git.diff": {
        const request = channels["git.diff"].request.parse(input.data);
        const wb = current().snapshot;
        if (request.workbenchId !== wb.config.id || request.indexLease !== wb.indexLease)
          throw veraError("CONFLICT");
        if (!wb.config.interface.git_status) throw veraError("DENIED");
        value = {
          ...request,
          displayPath: request.path,
          result: { state: "unavailable", base: request.comparison === "staged" ? "unknown" : "index" },
        };
        break;
      }
      case "git.branchTips":
      case "git.branchChanges":
      case "git.commitTips":
      case "git.commitChanges":
      case "git.branchPatch": {
        const wb = current().snapshot;
        if (
          !("workbenchId" in input.data) ||
          input.data.workbenchId !== wb.config.id ||
          !("indexLease" in input.data) ||
          input.data.indexLease !== wb.indexLease
        )
          throw veraError("CONFLICT");
        if (!wb.config.interface.git_status) throw veraError("DENIED");
        if (channel !== "git.branchTips" && channel !== "git.commitTips") throw veraError("NOT_FOUND");
        value = { state: "unavailable" };
        break;
      }
      case "git.history":
      case "git.historyEligibility": {
        const request = channels["git.history"].request.parse(input.data);
        const wb = current().snapshot;
        if (request.workbenchId !== wb.config.id || request.indexLease !== wb.indexLease)
          throw veraError("CONFLICT");
        if (!wb.config.interface.git_status) throw veraError("DENIED");
        value =
          channel === "git.history"
            ? { ...request, displayPath: request.path, result: { state: "unavailable" } }
            : { ...request, eligibility: "unavailable" };
        break;
      }
      case "git.status": {
        const { action, ...owner } = channels["git.status"].request.parse(input.data);
        const wb = current().snapshot;
        if (owner.workbenchId !== wb.config.id || owner.indexLease !== wb.indexLease)
          throw veraError("CONFLICT");
        if (action !== "close") {
          if (!wb.config.interface.git_status) throw veraError("DENIED");
          emit({
            topic: "workbench",
            id: owner.workbenchId,
            event: {
              type: "git.status",
              update: { ...owner, status: { state: "no-repository" }, watchLimited: false },
            },
          });
        }
        value = {};
        break;
      }
      case "docs.status": {
        const request = channels["docs.status"].request.parse(input.data);
        const wb = current().snapshot;
        if (request.workbenchId !== wb.config.id || request.indexLease !== wb.indexLease)
          throw veraError("CONFLICT");
        value = indexStatus(wb);
        break;
      }
      case "docs.volume": {
        const { workbenchId } = channels["docs.volume"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        const documents = scenario === "empty" ? [] : mockDocuments;
        value = {
          workbenchId,
          volume: { files: documents.length, bytes: documents.reduce((sum, doc) => sum + doc.bytes, 0) },
          guard: null,
        };
        break;
      }
      case "docs.approve": {
        if (current().snapshot.readOnly) throw veraError("DENIED");
        const { workbenchId } = channels["docs.approve"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        emit({ topic: "workbench", id: workbenchId, event: { type: "index.guard", guard: null } });
        value = {};
        break;
      }
      case "downloads.list": {
        const { workbenchId } = channels["downloads.list"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        value = { workbenchId, downloads: [] };
        break;
      }
      case "downloads.open": {
        const { workbenchId } = channels["downloads.open"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        throw veraError("NOT_FOUND");
      }
      case "downloads.reveal":
        channels["downloads.reveal"].request.parse(input.data);
        throw veraError("NOT_FOUND");
      case "docs.search": {
        const { workbenchId, query } = channels["docs.search"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        value = {
          workbenchId,
          coverage: "complete",
          usage: { mode: "keyword" },
          results: /power|3\.3|reset/i.test(query)
            ? [{ path: "docs/a.md", ref: "docs/a.md#h=power", snippet: "3.3 V supply", score: 1 }]
            : [],
        };
        break;
      }
      case "wireshark.openFrame":
        throw { ...veraError("NOT_FOUND"), messageKey: "wireshark.desktopUnavailable" };
      case "docs.open": {
        const request = channels["docs.open"].request.parse(input.data);
        if (request.workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        if ("sessionId" in request) {
          const snapshot = channels["session.get"].response.parse(
            sessions.invoke("session.get", request),
          ).snapshot;
          if (
            !snapshot.items.some(
              (i) =>
                i.kind === "assistant" &&
                i.id === request.messageId &&
                !i.streaming &&
                i.citations.some((c) => c.ref === request.ref && c.valid),
            )
          )
            throw veraError("NOT_FOUND");
        }
        value = {
          workbenchId: request.workbenchId,
          content: mockDocument("path" in request ? request.path : request.ref, "path" in request),
        };
        break;
      }
      case "app.openExternal":
      case "app.renderError":
        value = {};
        break;
      case "browser.settings.get": {
        const bench = active ? benches.get(active)?.snapshot : undefined;
        value = {
          runtime: browserRuntime,
          appEnabled: settings.interactiveBrowser === true,
          workbench: bench
            ? {
                id: bench.config.id,
                enabled: bench.config.interactive_browser === true,
                readOnly: bench.readOnly,
              }
            : null,
        };
        break;
      }
      case "browser.runtime.install":
      case "browser.runtime.installFile":
        browserRuntime = { phase: "ready", version: "159.0.8154.112" };
        value = browserRuntime;
        break;
      case "browser.runtime.cancel":
        browserRuntime = { phase: "cancelled" };
        value = browserRuntime;
        break;
      case "browser.runtime.remove":
        browserGrants.clear();
        browserRuntime = { phase: "missing" };
        value = browserRuntime;
        break;
      case "browser.session.get":
      case "browser.session.grant":
      case "browser.session.show":
      case "browser.session.close": {
        const request =
          channel === "browser.session.grant"
            ? channels["browser.session.grant"].request.parse(input.data)
            : channels["browser.session.get"].request.parse(input.data);
        const bench = current().snapshot;
        if (bench.config.id !== request.workbenchId) throw veraError("CONFLICT");
        const row = (sessions.invoke("session.list", {}) as SessionSummary[]).find(
          ({ id }) => id === request.sessionId,
        );
        if (!row) throw veraError("NOT_FOUND");
        const enabled = settings.interactiveBrowser === true && bench.config.interactive_browser === true;
        const canGrant = enabled && !bench.readOnly && !row.archived;
        const key = JSON.stringify([request.workbenchId, request.sessionId]);
        if (channel === "browser.session.get") {
          value = {
            enabled,
            canGrant,
            origins: canGrant ? (browserGrants.get(key) ?? []) : [],
            busy: false,
            open: false,
            currentUrl: null,
            failure: null,
          };
          break;
        }
        if (channel === "browser.session.show") throw veraError("NOT_FOUND");
        if (
          channel === "browser.session.grant" &&
          "origin" in request &&
          typeof request.origin === "string"
        ) {
          if (!canGrant) throw veraError("DENIED");
          const url = URL.parse(request.origin);
          if (
            !url ||
            !["http:", "https:"].includes(url.protocol) ||
            url.username ||
            url.password ||
            url.pathname !== "/" ||
            url.search ||
            url.hash
          ) {
            throw { code: "DENIED", messageKey: "browser.failure.destination-denied" };
          }
          const origins = [...new Set([...(browserGrants.get(key) ?? []), url.origin])];
          if (origins.length > 32) throw { code: "DENIED", messageKey: "browser.failure.resource-limit" };
          browserGrants.set(key, origins);
        } else browserGrants.delete(key);
        value = {};
        break;
      }
      case "web.access.get":
        value = {
          preferences: settings.webAccess,
          keys: Object.fromEntries(
            webProviderIds.map((id) => [
              id,
              { keyConfigured: webKeyConfigured[id], storage: webKeyConfigured[id] ? "encrypted" : null },
            ]),
          ),
          secureStorage: true,
        };
        break;
      case "web.access.save": {
        if (scenario === "read-only") throw veraError("DENIED");
        const request = channels["web.access.save"].request.parse(input.data);
        if (
          request.enabled &&
          request.authentication === "api-key" &&
          !request.apiKey &&
          !webKeyConfigured[request.provider]
        )
          throw veraError("INVALID");
        webKeyConfigured[request.provider] ||= !!request.apiKey;
        settings = mergeSettings(settings, {
          webAccess: {
            enabled: request.enabled,
            provider: request.provider,
            authentication: request.authentication,
          },
        });
        emitAppEvent({ type: "settings.changed" });
        value = { status: "saved" };
        break;
      }
      case "web.access.removeKey": {
        if (scenario === "read-only") throw veraError("DENIED");
        const { provider } = channels["web.access.removeKey"].request.parse(input.data);
        webKeyConfigured[provider] = false;
        if (settings.webAccess.provider === provider)
          settings = mergeSettings(settings, {
            webAccess: {
              ...settings.webAccess,
              authentication: webProviders[provider].anonymous ? "anonymous" : "api-key",
              enabled: webProviders[provider].anonymous && settings.webAccess.enabled,
            },
          });
        emitAppEvent({ type: "settings.changed" });
        value = {};
        break;
      }
      case "web.access.test": {
        const request = channels["web.access.test"].request.parse(input.data);
        value = {
          testId: request.testId,
          provider: request.provider,
          authentication: request.authentication,
          checkedAt: "2026-10-30T12:00:00Z",
          durationMs: 15,
          status: !settings.webAccess.enabled
            ? "disabled"
            : request.authentication === "api-key" && !request.apiKey && !webKeyConfigured[request.provider]
              ? "key-required"
              : "pass",
        };
        break;
      }
      case "web.access.cancel":
        value = {};
        break;
      case "parts.access.get":
        value = {
          preferences: settings.partsSearch ?? partsSearchDefaults,
          keys: Object.fromEntries(
            partsSupplierIds.map((id) => [
              id,
              { keyConfigured: partsKeyConfigured[id], storage: partsKeyConfigured[id] ? "encrypted" : null },
            ]),
          ),
          secureStorage: true,
        };
        break;
      case "parts.access.save": {
        if (scenario === "read-only") throw veraError("DENIED");
        const request = channels["parts.access.save"].request.parse(input.data);
        if (request.supplier) partsKeyConfigured[request.supplier] = true;
        settings = mergeSettings(settings, { partsSearch: request.preferences });
        emitAppEvent({ type: "settings.changed" });
        value = { status: "saved" };
        break;
      }
      case "parts.access.removeKey": {
        if (scenario === "read-only") throw veraError("DENIED");
        const { supplier } = channels["parts.access.removeKey"].request.parse(input.data);
        partsKeyConfigured[supplier] = false;
        emitAppEvent({ type: "settings.changed" });
        value = {};
        break;
      }
      case "parts.access.test": {
        const request = channels["parts.access.test"].request.parse(input.data);
        value = {
          testId: request.testId,
          supplier: request.supplier,
          checkedAt: "2026-11-13T12:00:00Z",
          durationMs: 15,
          status: !settings.webAccess.enabled
            ? "disabled"
            : partsKeyConfigured[request.supplier]
              ? "ok"
              : "key-required",
        };
        break;
      }
      case "parts.access.cancel":
        value = {};
        break;
      case "pluginCredentials.list": {
        const { scope } = channels["pluginCredentials.list"].request.parse(input.data);
        const refs = { mqtt: mqttCredentialRefs, wokwi: wokwiCredentialRefs, codesys: codesysCredentialRefs };
        value = {
          credentials: [...refs[scope]].sort().map((ref) => ({ ref, storage: "encrypted" })),
          secureStorage: true,
        };
        break;
      }
      case "pluginCredentials.save": {
        if (scenario === "read-only") throw veraError("DENIED");
        const { scope, ref } = channels["pluginCredentials.save"].request.parse(input.data);
        const refs = { mqtt: mqttCredentialRefs, wokwi: wokwiCredentialRefs, codesys: codesysCredentialRefs };
        refs[scope].add(ref);
        value = { status: "saved" };
        break;
      }
      case "pluginCredentials.remove": {
        if (scenario === "read-only") throw veraError("DENIED");
        const { scope, ref } = channels["pluginCredentials.remove"].request.parse(input.data);
        const refs = { mqtt: mqttCredentialRefs, wokwi: wokwiCredentialRefs, codesys: codesysCredentialRefs };
        refs[scope].delete(ref);
        value = {};
        break;
      }
      case "providers.chatgpt.status":
        value = chatgpt;
        break;
      case "providers.chatgpt.login": {
        const request = channels["providers.chatgpt.login"].request.parse(input.data);
        if ("manualCode" in request) {
          if (chatgpt.state !== "manual" || chatgpt.promptId !== request.promptId)
            throw veraError("CONFLICT");
          chatgpt = { connected: true, state: "idle", expiresAt: "2033-05-18T03:33:20.000Z" };
          if (settings.defaultModel === null)
            settings = mergeSettings(settings, { defaultModel: "chatgpt/mock-subscription" });
          emitAppEvent({ type: "settings.changed" });
        } else {
          if (chatgpt.state === "manual") throw veraError("BUSY");
          chatgpt = { ...chatgpt, state: "manual", promptId: String(++authSequence) };
        }
        value = chatgpt;
        break;
      }
      case "providers.chatgpt.cancel":
        chatgpt = { ...chatgpt, state: "idle", promptId: undefined };
        value = {};
        break;
      case "providers.chatgpt.logout": {
        chatgpt = { connected: false, state: "idle" };
        if (settings.defaultModel?.startsWith("chatgpt/"))
          settings = mergeSettings(settings, { defaultModel: null });
        emitAppEvent({ type: "settings.changed" });
        value = {};
        break;
      }

      case "app.openPath": {
        current();
        const { path } = channels["app.openPath"].request.parse(input.data);
        if (!opensExternally(path) || treeIgnored(path) || path.split("/").includes(".."))
          throw veraError("DENIED");
        value = {};
        break;
      }
      case "session.localFile.open": {
        const request = channels["session.localFile.open"].request.parse(input.data);
        const snapshot = current().snapshot;
        if (snapshot.config.id !== request.workbenchId) throw veraError("CONFLICT");
        sessions.invoke("session.get", { sessionId: request.sessionId });
        const path = request.path;
        if (/^(?:[a-z]:)?\//i.test(path)) {
          const roots = [snapshot.folder, ...snapshot.config.additional_folders];
          if (!roots.some((root) => path.startsWith(`${root.replaceAll("\\", "/").replace(/\/$/, "")}/`)))
            throw veraError("DENIED");
        } else if (treeIgnored(path)) throw veraError("DENIED");
        value = {};
        break;
      }
      case "app.revealPath": {
        current();
        const { path } = input.data as Request<"app.revealPath">;
        if (
          path.startsWith("/") ||
          /[\\:\0]/.test(path) ||
          path.split("/").includes("..") ||
          path.startsWith(".vera/")
        )
          throw veraError("DENIED");
        value = sessions.reveal(path);
        break;
      }
      case "providers.discover": {
        const request = channels["providers.discover"].request.parse(input.data);
        value = {
          baseUrl: `${new URL(request.endpoint).origin}/v1`,
          models: [
            {
              id: "mock-local",
              name: "Mock local",
              maxContextWindow: 262144,
              loadedContextWindow: 65536,
              supportsTools: true,
              reasoningOptions: ["off", "on", "low", "medium", "high"],
              reasoningDefault: "on",
            },
            { id: "mock-small", name: "Mock small", maxContextWindow: 32768, reasoningOptions: [] },
          ],
        };
        break;
      }
      case "providers.presets.discover":
        value = { status: "failed", error: veraError("NOT_FOUND") };
        break;
      case "providers.models": {
        const { id } = input.data as Request<"providers.models">;
        if (id === "chatgpt") {
          if (!chatgpt.connected) throw veraError("PROVIDER");
          value = {
            reachability: "skipped",
            models: [
              {
                ...openAiFixture,
                id: "mock-subscription",
                name: "Mock subscription model",
                reference: "chatgpt/mock-subscription",
              },
            ],
          };
        } else if (id === "openai") {
          value = { reachability: "skipped", models: [openAiFixture] };
        } else {
          const config = settings.providers.custom.find((c) => `custom:${c.slug}` === id);
          if (!config) throw veraError("NOT_FOUND");
          value = {
            reachability: "pass",
            models: (
              config.models ?? [
                {
                  id: config.model,
                  name: config.model,
                  contextWindow: config.contextWindow,
                  maxOutputTokens: config.maxOutputTokens,
                  supportsTools: config.supportsTools,
                },
              ]
            ).map((profile) => {
              const safetyMargin = Math.max(1024, Math.ceil(profile.contextWindow * 0.05));
              return {
                id: profile.id,
                name: profile.name,
                reference: `${id}/${profile.id}`,
                input: config.imageModels?.includes(profile.id) ? ["text", "image"] : ["text"],
                contextWindow: profile.contextWindow,
                maxOutputTokens: profile.maxOutputTokens,
                safetyMargin,
                inputBudget: profile.contextWindow - profile.maxOutputTokens - safetyMargin,
                ...(profile.supportsTools === undefined ? {} : { supportsTools: profile.supportsTools }),
              };
            }),
          };
        }
        break;
      }
      case "providers.test": {
        const { id, model, testId } = channels["providers.test"].request.parse(input.data);
        const custom = settings.providers.custom.find((c) => `custom:${c.slug}` === id);
        if (id !== "openai" && id !== "chatgpt" && !custom) throw veraError("NOT_FOUND");
        const selected =
          model ??
          (id === "openai"
            ? settings.providers.openai.model
            : id === "chatgpt"
              ? "mock-subscription"
              : custom?.model);
        const valid = modelReferenceSchema.safeParse(`${id}/${selected ?? ""}`).success;
        const supported = id !== "openai" || selected === openAiFixture.id;
        const hasAuth = id === "openai" ? providerHints.has(id) : id !== "chatgpt" || chatgpt.connected;
        const authenticated = valid && supported && hasAuth;
        const authError = {
          ...veraError("PROVIDER"),
          messageKey: "provider.auth",
          params: { reason: "auth" },
        };
        const error = !valid ? veraError("INVALID") : !supported ? veraError("NOT_FOUND") : authError;
        const tools = custom?.supportsTools !== false;
        const result: Response<"providers.test"> = {
          steps: [
            {
              step: "reachability",
              status: hasAuth ? "pass" : "fail",
              ...(hasAuth ? {} : { error: authError }),
            },
            {
              step: "authentication",
              status: authenticated ? "pass" : "fail",
              ...(authenticated ? {} : { error }),
            },
            {
              step: "tools",
              status: authenticated ? (tools ? "pass" : "fail") : "skipped",
              ...(authenticated && !tools ? { error: veraError("PROVIDER") } : {}),
            },
            { step: "streaming", status: authenticated ? "pass" : "skipped" },
          ],
        };
        if (testId) {
          for (const { step, status } of result.steps) {
            await new Promise((resolve) => setTimeout(resolve, 80));
            emitAppEvent({ type: "provider.test.step", testId, step, status });
          }
        }
        value = result;
        if (custom && authenticated && (!model || model === custom.model)) {
          custom.supportsTools = tools;
          emitAppEvent({ type: "settings.changed" });
        }
        break;
      }
      case "providers.list": {
        const meta = (id: string, keyless = false) => ({
          configured: keyless || providerHints.has(id),
          hint: providerHints.get(id) ?? null,
          storage: providerHints.has(id) ? "encrypted" : null,
        });
        value = {
          openai: { id: "openai", ...settings.providers.openai, ...meta("openai") },
          chatgpt: { id: "chatgpt", ...settings.providers.chatgpt },
          custom: settings.providers.custom.map((c) => ({
            ...c,
            id: `custom:${c.slug}`,
            ...meta(`custom:${c.slug}`, true),
          })),
          secureStorage: true,
        };
        break;
      }
      case "providers.openaiRateLimits": {
        value = null;
        break;
      }
      case "providers.minimaxQuota": {
        value = { status: "failed" };
        break;
      }
      case "providers.save": {
        const request = channels["providers.save"].request.parse(input.data);
        let id = "openai";
        const providers = structuredClone(settings.providers);
        if (request.provider === "openai") {
          if (request.model === "") delete providers.openai.model;
          else if (request.model !== undefined)
            providers.openai = {
              ...providers.openai,
              model: request.model,
              enabledModels: mockTickChosen(
                providers.openai.enabledModels,
                request.model,
                providers.openai.model === undefined,
                providers.openai.model !== request.model,
              ),
            };
        } else {
          const found = request.id
            ? providers.custom.findIndex((c) => `custom:${c.slug}` === request.id)
            : -1;
          if (request.id && found < 0) throw veraError("NOT_FOUND");
          const slug =
            found >= 0
              ? providers.custom[found]?.slug
              : request.config.preset
                ? `preset-${crypto.randomUUID()}`
                : providerSlug(request.config.name);
          if (!slug) throw veraError("INVALID");
          if (
            providers.custom.some(
              (c, i) =>
                i !== found &&
                (c.name.toLowerCase() === request.config.name.toLowerCase() || c.slug === slug),
            )
          )
            throw veraError("CONFLICT");
          id = `custom:${slug}`;
          const previous = found >= 0 ? providers.custom[found] : undefined;
          const config = { ...previous, ...request.config, slug };
          config.enabledModels = mockTickChosen(
            request.config.enabledModels ?? previous?.enabledModels,
            request.config.model,
            !previous && !request.config.enabledModels,
            !!previous && previous.model !== request.config.model,
          );
          if (found >= 0) providers.custom[found] = config;
          else providers.custom.push(config);
        }
        settings = mergeSettings(settings, { providers });
        if (request.apiKey !== undefined) {
          if (request.apiKey) {
            const characters = [...request.apiKey];
            const hint =
              characters.length <= 7
                ? null
                : `${characters.slice(0, 3).join("")}…${characters.slice(-4).join("")}`;
            providerHints.set(id, hint === request.apiKey ? null : hint);
          } else providerHints.delete(id);
          if (request.provider === "openai") emitAppEvent({ type: "provider.openaiRateLimits.changed" });
          else if (request.id && isMiniMaxPlan(request.config.preset))
            emitAppEvent({ type: "provider.quota.changed", id: request.id });
        }
        emitAppEvent({ type: "settings.changed" });
        value = { status: "saved" };
        break;
      }
      case "providers.models.enable": {
        const request = channels["providers.models.enable"].request.parse(input.data);
        const providers = structuredClone(settings.providers);
        for (const { id, models } of request.providers) {
          if (id === "chatgpt" && !providers.chatgpt) providers.chatgpt = {};
          const target =
            id === "openai"
              ? providers.openai
              : id === "chatgpt"
                ? providers.chatgpt
                : providers.custom.find((c) => `custom:${c.slug}` === id);
          if (!target) throw veraError("NOT_FOUND");
          if (models === null) delete target.enabledModels;
          else target.enabledModels = models;
        }
        const currentDefault = settings.defaultModel;
        const disabledDefault = request.providers.some(
          ({ id, models }) =>
            currentDefault?.startsWith(`${id}/`) &&
            models &&
            !models.includes(currentDefault.slice(id.length + 1)),
        );
        const defaultModel =
          request.defaultModel === undefined ? (disabledDefault ? null : undefined) : request.defaultModel;
        settings = mergeSettings(settings, {
          providers,
          ...(defaultModel === undefined ? {} : { defaultModel }),
        });
        emitAppEvent({ type: "settings.changed" });
        value = {};
        break;
      }
      case "providers.remove": {
        const { id } = channels["providers.remove"].request.parse(input.data);
        const providers = structuredClone(settings.providers);
        if (id !== "openai") {
          if (!providers.custom.some((c) => `custom:${c.slug}` === id)) throw veraError("NOT_FOUND");
          providers.custom = providers.custom.filter((c) => `custom:${c.slug}` !== id);
        }
        settings = mergeSettings(settings, {
          providers,
          ...(settings.defaultModel?.startsWith(`${id}/`) ? { defaultModel: null } : {}),
        });
        providerHints.delete(id);
        if (id === "openai") emitAppEvent({ type: "provider.openaiRateLimits.changed" });
        else emitAppEvent({ type: "provider.quota.changed", id });
        emitAppEvent({ type: "settings.changed" });
        value = {};
        break;
      }
      case "app.info":
        value = info;
        break;
      case "help.list": {
        const { language } = channels["help.list"].request.parse(input.data);
        value = [
          ...mockHelpList(language),
          ...[...installedPlugins.values()]
            .filter((plugin) => plugin.composition?.help?.length)
            .map((plugin) => {
              const { content: _, ...summary } = mockPluginHelpRead(plugin.id, language);
              return summary;
            })
            .sort((a, b) => a.title.localeCompare(b.title)),
        ];
        break;
      }
      case "help.read": {
        const request = channels["help.read"].request.parse(input.data);
        if ("plugin" in request) {
          if (!installedPlugins.has(request.plugin)) throw veraError("NOT_FOUND");
          value = mockPluginHelpRead(request.plugin, request.language);
        } else value = mockHelpRead(request.page, request.language);
        break;
      }
      case "window.menu":
        value = {};
        break;
      case "commands.shells":
        value = [
          {
            id: "pwsh",
            executable: info.platform === "win32" ? "C:\\Program Files\\PowerShell\\7\\pwsh.exe" : null,
          },
          {
            id: "powershell",
            executable:
              info.platform === "win32"
                ? "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
                : null,
          },
          { id: "cmd", executable: info.platform === "win32" ? "C:\\Windows\\System32\\cmd.exe" : null },
          {
            id: "bash",
            executable: info.platform === "win32" ? "C:\\Program Files\\Git\\bin\\bash.exe" : "/bin/bash",
          },
        ];
        break;
      case "dictation.begin":
        value = { status: "permission-denied" };
        break;
      case "dictation.recording":
      case "dictation.finish":
        value = { status: "cancelled" };
        break;
      case "dictation.cancel":
        value = {};
        break;
      case "dictation.get":
        value = dictationSnapshot();
        break;
      case "dictation.installFile": {
        const { id } = channels["dictation.installFile"].request.parse(input.data);
        if (dictationDownload) throw veraError("BUSY");
        installedDictationModels.add(id);
        value = dictationSnapshot();
        break;
      }
      case "dictation.change": {
        const choice = channels["dictation.change"].request.parse(input.data);
        dictationSnapshot();
        const before = settings;
        if (choice.action === "language") {
          settings = mergeSettings(settings, { dictation: { language: choice.language } });
        } else if (choice.action === "cancel") {
          if (dictationDownload?.id === choice.id) dictationDownload = undefined;
        } else {
          if (dictationDownload) throw veraError("BUSY");
          if (choice.action === "download" && !installedDictationModels.has(choice.id)) {
            dictationDownload = { id: choice.id, start: Date.now() };
          } else if (choice.action === "select") {
            if (!installedDictationModels.has(choice.id)) throw veraError("NOT_FOUND");
            settings = mergeSettings(settings, { dictation: { selectedModel: choice.id } });
          } else if (choice.action === "remove") {
            installedDictationModels.delete(choice.id);
            if (settings.dictation?.selectedModel === choice.id) {
              settings = mergeSettings(settings, { dictation: { selectedModel: null } });
            }
          }
        }
        if (before !== settings) emitAppEvent({ type: "settings.changed" });
        value = dictationSnapshot();
        break;
      }
      case "app.settings.get":
        value = { settings };
        break;
      case "notificationSounds.list":
        value = [];
        break;
      case "notificationSounds.import":
      case "notificationSounds.read":
        value = null;
        break;
      case "chatImport.list":
        value = {
          sources: [
            { source: "claude", availability: "missing", limited: false },
            { source: "codex", availability: "missing", limited: false },
          ],
          destinations: [],
          chats: [],
        };
        break;
      case "chatImport.chooseSource":
        value = null;
        break;
      case "chatImport.import":
        value = channels["chatImport.import"].request
          .parse(input.data)
          .ids.map((id) => ({ id, status: "failed" }));
        break;
      case "app.settings.delegatedFullAccess.get":
        value = { enabled: delegatedFullAccess };
        break;
      case "app.settings.delegatedFullAccess.set": {
        const { enabled } = channels["app.settings.delegatedFullAccess.set"].request.parse(input.data);
        delegatedFullAccess = enabled;
        value = { enabled };
        break;
      }
      case "app.settings.startAtSignIn.get":
        value = { available: true, enabled: startAtSignIn };
        break;
      case "app.settings.startAtSignIn.set":
        startAtSignIn = channels["app.settings.startAtSignIn.set"].request.parse(input.data).enabled;
        value = { available: true, enabled: startAtSignIn };
        break;
      case "app.settings.update": {
        const patch = settingsPatchSchema.parse(input.data);
        if (patch.minimizeToTrayOnClose === false) startAtSignIn = false;
        if (patch.interactiveBrowser === false) browserGrants.clear();
        const next = mergeSettings(settings, patch);
        if (JSON.stringify(next) !== JSON.stringify(settings)) {
          settings = next;
          emitAppEvent({ type: "settings.changed" });
        }
        value = { settings };
        break;
      }
      case "app.chooseFolder":
        value = { folder: "/mock/new-board" };
        break;
      case "workbench.create": {
        const {
          folder,
          name,
          config: initial,
          instructions,
        } = channels["workbench.create"].request.parse(input.data);
        if (benches.has(folder)) throw veraError("CONFLICT");
        sequence++;
        const config = mergeWorkbench(
          workbenchSchema.parse({
            format: 1,
            id: `wb_01JB8Z6Q4M7N2K5R9T3V8X${String(sequence).padStart(4, "0")}`,
            name,
          }),
          initial ?? {},
        );
        const snapshot = { folder, config, readOnly: false, warnings: [], indexLease: ++indexLease };
        benches.set(folder, {
          snapshot,
          pinned: folderNotes.get(folder) ?? instructions ?? workbenchTemplate(name),
        });
        await sessions.close();
        active = folder;
        remember(snapshot);
        emit({ topic: "workbench", id: config.id, event: { type: "opened", workbench: snapshot } });
        value = snapshot;
        break;
      }
      case "workbench.open": {
        const { folder } = channels["workbench.open"].request.parse(input.data);
        const bench = benches.get(folder);
        if (!bench) throw veraError("NOT_FOUND");
        await sessions.close();
        active = folder;
        bench.snapshot = { ...bench.snapshot, indexLease: ++indexLease };
        remember(bench.snapshot);
        value = bench.snapshot;
        emit({
          topic: "workbench",
          id: bench.snapshot.config.id,
          event: { type: "opened", workbench: bench.snapshot },
        });
        break;
      }
      case "workbench.close": {
        terminals.clear();
        if (active) {
          const config = current().snapshot.config;
          await sessions.close();
          active = undefined;
          emit({ topic: "workbench", id: config.id, event: { type: "closed" } });
        }
        value = {};
        break;
      }
      case "workbench.recent": {
        const { remove, pin, move, reveal } = channels["workbench.recent"].request.parse(input.data);
        if (move) {
          if (scenario === "read-only") throw veraError("DENIED");
          settings = mergeSettings(settings, {
            recentWorkbenches: moveRecentWorkbench(settings.recentWorkbenches, move.folder, move.offset),
          });
          emitAppEvent({ type: "settings.changed" });
        }
        if (pin) {
          if (scenario === "read-only") throw veraError("DENIED");
          if (!settings.recentWorkbenches.some((e) => e.folder === pin.folder)) throw veraError("NOT_FOUND");
          settings = mergeSettings(settings, {
            recentWorkbenches: settings.recentWorkbenches.map((e) =>
              e.folder === pin.folder ? { ...e, pinned: pin.value } : e,
            ),
          });
          emitAppEvent({ type: "settings.changed" });
        }
        if (reveal && !benches.has(reveal)) throw veraError("NOT_FOUND");
        if (remove) {
          settings = mergeSettings(settings, {
            recentWorkbenches: settings.recentWorkbenches.filter((e) => e.folder !== remove),
          });
          emitAppEvent({ type: "settings.changed" });
        }
        value = settings.recentWorkbenches.map((e) => ({ ...e, missing: !benches.has(e.folder) }));
        break;
      }
      case "workbench.storage": {
        const { workbenchId } = channels["workbench.storage"].request.parse(input.data);
        if (workbenchId !== current().snapshot.config.id) throw veraError("CONFLICT");
        value = { workbenchId, bytes: 148 * 1024 * 1024 };
        break;
      }
      case "workbench.config.get":
        value = current().snapshot;
        break;
      case "workbench.memory.list":
      case "workbench.memory.get":
      case "workbench.memory.update":
      case "workbench.memory.delete":
      case "workbench.memory.reset":
      case "workbench.memory.source": {
        const request = channels["workbench.memory.get"].request
          .pick({ workbenchId: true, indexLease: true })
          .strip()
          .parse(input.data);
        const { config, indexLease } = current().snapshot;
        if (request.workbenchId !== config.id || request.indexLease !== indexLease)
          throw veraError("CONFLICT");
        if (channel === "workbench.memory.reset") throw veraError("CONFLICT");
        if (channel !== "workbench.memory.list") throw veraError("NOT_FOUND");
        value = { items: [], total: 0, totalNotes: 0 };
        break;
      }
      case "session.memory.pending":
        value = null;
        break;
      case "session.memory.decide":
        throw veraError("CONFLICT");
      case "workbench.prompt.preview": {
        const { roles, pinned, environment, customRoles } = channels[
          "workbench.prompt.preview"
        ].request.parse(input.data);
        const custom = (customRoles ?? settings.customRoles ?? []).find((role) => role.id === roles[0]);
        const instructions = custom?.instructions.map((line) => `\n- ${line}`).join("") ?? "";
        const machine = environment
          ? "\n\nMachine (recorded when this session started; not refreshed):\n- OS: Windows 11 Pro, version 10.0.26100, build 26100, x64\n- Serial ports:\n  - COM5: USB Serial Device; Microsoft; USB 2341:0043"
          : "";
        value = {
          system: `You are VERA, ${custom?.identity ?? "an engineering assistant"} (roles: ${roles.join(", ") || "none"}).${instructions}\n\n<workbench>\n${pinned ?? "# Bench notes"}\n</workbench>${machine}`,
        };
        break;
      }
      case "workbench.config.update": {
        const {
          patch,
          workbenchId,
          embeddingSwitch,
          removeCommandPrefixes = [],
          addAdditionalFolders = [],
          removeAdditionalFolders = [],
        } = channels["workbench.config.update"].request.parse(input.data);
        const bench = current();
        if (bench.snapshot.readOnly) throw veraError("DENIED");
        if (workbenchId && bench.snapshot.config.id !== workbenchId) throw veraError("CONFLICT");
        const currentModel = bench.snapshot.config.embeddings.model;
        if (patch.interactive_browser === false) browserGrants.clear();
        const changingModel = patch.embeddings !== undefined && patch.embeddings.model !== currentModel;
        if (changingModel || embeddingSwitch) {
          const indexed =
            scenario === "empty" ? 0 : mockDocuments.filter(({ status }) => status === "indexed").length;
          if (
            !changingModel ||
            !workbenchId ||
            embeddingSwitch?.from !== currentModel ||
            embeddingSwitch.count !== indexed
          )
            throw veraError("CONFLICT");
        }
        const grants = await Promise.all(
          bench.snapshot.config.agent.allowed_commands.map(async (prefix) => ({
            prefix,
            id: await skillHash(prefix),
          })),
        );
        if (removeCommandPrefixes.some((id) => !grants.some((grant) => grant.id === id)))
          throw veraError("CONFLICT");
        if (removeCommandPrefixes.length && patch.agent?.allowed_commands !== undefined)
          throw veraError("INVALID");
        const folderEntries = await Promise.all(
          bench.snapshot.config.additional_folders.map(async (path) => ({
            path,
            id: await skillHash(`folder\0${path}`),
          })),
        );
        if (removeAdditionalFolders.some((id) => !folderEntries.some((entry) => entry.id === id)))
          throw veraError("CONFLICT");
        const selected = addAdditionalFolders.map((id) => folderSelections.get(`${workbenchId}:${id}`));
        if (selected.some((path) => path === undefined)) throw veraError("CONFLICT");
        const folderPatch =
          addAdditionalFolders.length || removeAdditionalFolders.length
            ? {
                additional_folders: [
                  ...new Set([
                    ...folderEntries
                      .filter(({ id }) => !removeAdditionalFolders.includes(id))
                      .map(({ path }) => path),
                    ...(selected as string[]),
                  ]),
                ],
              }
            : {};
        const config = mergeWorkbench(
          { ...bench.snapshot.config, ...folderPatch },
          removeCommandPrefixes.length
            ? {
                ...patch,
                agent: {
                  ...patch.agent,
                  allowed_commands: grants
                    .filter(({ id }) => !removeCommandPrefixes.includes(id))
                    .map(({ prefix }) => prefix),
                },
              }
            : patch,
        );
        const warnings = configWarnings(config);
        if (JSON.stringify(config) !== JSON.stringify(bench.snapshot.config)) {
          bench.snapshot = { ...bench.snapshot, config, warnings };
          remember(bench.snapshot);
          emit({ topic: "workbench", id: config.id, event: { type: "config.changed", config, warnings } });
        }
        value = { config, warnings };
        break;
      }
      case "workbench.additionalFolders.list": {
        const { workbenchId } = channels["workbench.additionalFolders.list"].request.parse(input.data);
        if (current().snapshot.config.id !== workbenchId) throw veraError("CONFLICT");
        value = await Promise.all(
          current().snapshot.config.additional_folders.map(async (path) => ({
            id: await skillHash(`folder\0${path}`),
            label: path,
          })),
        );
        break;
      }
      case "workbench.additionalFolders.choose": {
        const { workbenchId } = channels["workbench.additionalFolders.choose"].request.parse(input.data);
        if (current().snapshot.config.id !== workbenchId) throw veraError("CONFLICT");
        if (current().snapshot.readOnly) throw veraError("DENIED");
        const path = "/mock/additional-repo";
        const id = await skillHash(`folder\0${path}`);
        folderSelections.set(`${workbenchId}:${id}`, path);
        value = { id, label: path };
        break;
      }
      case "workbench.commandPrefixes.list": {
        const { workbenchId } = channels["workbench.commandPrefixes.list"].request.parse(input.data);
        if (current().snapshot.config.id !== workbenchId) throw veraError("CONFLICT");
        value = await Promise.all(
          current().snapshot.config.agent.allowed_commands.map(async (prefix) => ({
            id: await skillHash(prefix),
            label: prefix,
          })),
        );
        break;
      }
      case "workbench.pinned.get":
        value = pinned(current().pinned);
        break;
      case "workbench.pinned.update": {
        if (current().snapshot.readOnly) throw veraError("DENIED");
        const { content, workbenchId } = channels["workbench.pinned.update"].request.parse(input.data);
        if (workbenchId && current().snapshot.config.id !== workbenchId) throw veraError("CONFLICT");
        current().pinned = content;
        value = pinned(content);
        break;
      }
      case "workbench.files": {
        current();
        const { query } = channels["workbench.files"].request.parse(input.data);
        value = {
          paths: [".vera/WORKBENCH.md", "docs/pinout.csv", ".vera/workbench.yaml"].filter((p) =>
            p.toLowerCase().includes(query.toLowerCase()),
          ),
          truncated: false,
        };
        break;
      }
    }
    const parsed = channels[channel].response.safeParse(value);
    if (!parsed.success) throw veraError("INTERNAL");
    return structuredClone(parsed.data) as Response<C>;
  }
  return {
    api: {
      invoke,
      getAppInfo: () => invoke("app.info", {}),
      getSettings: () => invoke("app.settings.get", {}),
      updateSettings: (patch) => invoke("app.settings.update", patch),
      subscribe: createSubscriptions(
        (topic, id, on) => {
          const subscriber = { topic, id, on };
          subscribers.add(subscriber);
          return () => {
            subscribers.delete(subscriber);
          };
        },
        (id, sinceSeq, on) => sessions.subscribe(id, sinceSeq, on),
      ),
    },
    emitAppEvent,
  };
}
export const mockApi = createMockApi(
  undefined,
  typeof location !== "undefined" && new URLSearchParams(location.search).get("mock") === "chat"
    ? "chat"
    : "empty",
).api;

function mockTickChosen(
  list: string[] | undefined,
  model: string,
  first: boolean,
  changed: boolean,
): string[] | undefined {
  if (/\s/.test(model)) return list;
  if (!list) return first ? [model] : undefined;
  return changed && !list.includes(model) ? [...list, model] : list;
}
