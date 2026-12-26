# WP2 - Split the composition root

**Goal:** `createEngine(host)` builds everything a workbench needs. `main/index.ts` keeps the window, dialogs,
settings, credentials and providers, and calls the engine. Nothing behaves differently.

**Needs:** WP1. **Ends with the first full-suite gate.**

## Contracts

In `libraries/engine/src/engine.ts`:

```ts
export interface EngineHost {
  paths: PathProvider;            // the engine's data folder
  resources: EngineResources;     // models, help, bundled plugins, uv
  settings: SettingsService;
  gateway(): EngineGateway;       // WP1
  web: WebProvider;
  parts: PartsProvider;
  programCredentials: ProgramCredentials;
  browser?: (owner: WorkbenchSnapshot, sessionId: string) => AgentBrowserPort;
  fetch: typeof fetch;            // net.fetch in the desktop
  spawnIndexer(): IndexerEndpoint;
  language(): HelpLanguage;
  emit(event: EventEnvelope): void;
  liveActivity(owner: WorkbenchSnapshot, sessionId: string, event: LiveSessionActivity): void;
  canConfirmMemory(): boolean;
  delegatedFullAccess(): boolean;
  log(level: LogLevel, message: string, data?: unknown): void;
}
export interface Engine {
  handlers: EngineHandlers;       // Pick<ChannelHandlers, EngineChannel>
  methods: EngineMethods;         // not reachable from the renderer
  subscription(action: unknown, payload: unknown): Promise<SubscriptionResult>;
  close(): Promise<void>;
}
```

Adjust members to what the code needs, but keep the direction: the engine knows no window, dialog, clipboard
or `shell` call.

## Channel owners

Add an owner per channel in `libraries/shared/src/engine-channels.ts`, typed so that a channel without an
owner, or with two, does not compile.

| Channels | Owner |
|---|---|
| `terminal.*`, `runs.*`, `git.*`, `changes.*`, `indexer.*`, `skills.*`, `commands.shells` | engine |
| `docs.*` except the openers, `docs.reveal` and `docs.copyPath` | engine |
| `docs.openers`, `docs.openWith`, `docs.systemApps`, `docs.openSystemApp`, `docs.reveal`, `docs.copyPath` | desktop |
| `session.*` except the rows below | engine |
| `session.localFile.open`, `session.view.set`, `session.notification.open`, `session.activity.*`, `session.export` | desktop |
| `session.list`, `session.move`, `session.activity` | desktop: engine rows plus the desktop's order and unread state |
| `workbench.*` except the rows below | engine |
| `workbench.create`, `workbench.open`, `workbench.close`, `workbench.recent`, `workbench.additionalFolders.choose` | desktop: window work around an engine call |
| `artifacts.list`, `artifacts.open`, `downloads.list`, `downloads.open` | engine |
| `artifacts.reveal`, `artifacts.export`, `downloads.reveal`, `app.openPath`, `app.revealPath`, `wireshark.openFrame` | desktop |
| `plugins.*` except `plugins.choose`, `plugins.export`, `plugins.installArchive`, which use a dialog | engine |
| `diagnostics.capture.*` except `diagnostics.capture.export` | engine |
| `help.list`, `help.read` | desktop for VERA's pages, engine for plugin pages |
| `app.*`, `window.*`, `update.*`, `providers.*`, `web.*`, `parts.*`, `pluginCredentials.*`, `browser.*`, `dictation.*`, `notificationSounds.*`, `chatImport.*`, `schedule.*` | desktop |

A desktop-owned channel that needs workbench data calls an engine **method**, for example
`file.locate(workbenchId, displayPath)`, `artifact.content(id)`, `session.exportContent(id, format)`,
`download.locate(id)`, `capture.locate(...)`. Methods live beside the owner table with zod schemas for the
request and the response, because WP3 sends them over the link.

Scheduled tasks need methods too, because they use these objects directly today:

- `scheduled-runs.ts` works on a lease of `WorkbenchRuntimes` and on `SessionService`: create, rename and send, wait
  for the end of the turn, read its error, archive old runs.
- `task-scheduler.ts` reads the state of the `TurnLimit` that the sessions use.
- `schedule.workbench` reads the configuration of a workbench that need not be open
  (`WorkbenchService.configuration`) and the irreversible rules of its plugins.

## Steps

1. Create the owner table and the methods. Prove it is complete by a type, plus a test that compares it with `ipc.ts`.
2. Move the construction of runtimes, router, indexer, Git services, terminals, programs, plugin store,
   catalog, provisioners, diagnostics hub, display documents and embedding warm-up into `createEngine`.
   Split it by area into files under 400 lines.
3. Move the engine handlers, one area at a time, into `libraries/engine/src/handlers/<area>.ts`.
4. Leave in the desktop: window, tray, theme, menu, dialogs, updates, dictation, sounds, credentials,
   providers, ChatGPT, web and parts access, browser host, notifications, unread list, chat import, scheduled
   tasks, start at sign-in (`sign-in-entry.ts`, `background-start.ts`), and the terminal interface's profile
   owner (`profile-terminal.ts`), which uses the local engine.
5. `workbenchTransition` and `replaceForeground` stay in the desktop, because they suspend the browser. The
   engine gets one call for its own part (display identities, terminals).
6. Keep the shutdown order exactly: write it down from today's code before moving anything, and test it. The
   scheduler stops first; the step that waits for its active runs comes after closing the sessions and workbenches.
7. Test hooks (`__VERA_TEST__`, `VERA_TEST_*`, `VERA_REPLAY_DIR`) keep working through the same variables.

## Watch out

- `ipc.internal` logging, `credentialsReady` and response validation stay in `createInvokeRouter`.
- Objects created at module load refer to each other through closures (`runtimes`, `display`, `workbench()`).
  Turn them into explicit construction order; do not add a service locator.
- `settings.changed` triggers work on both sides. Give the engine one `settingsChanged(previous, next)`.
- `sessionOptions.gateway` is a function because the gateway is replaced in replay mode. Keep it a function.

## Done

- `main/index.ts` contains no engine handler and is well under half its size.
- The owner table is exhaustive at compile time.
- The engine is constructed in a plain Node test, with no Electron: open a workbench, run one replay turn,
  receive its events, close.
- **Full gate:** `npm run verify:all` and `npm run test:e2e`, on Windows and on Ubuntu (WSL2 accepted).
- `npm run eval:performance` (quick) shows no regression against the accepted baseline.

**Requirements and docs:** `desktop-shell.md`, `ipc-boundary.md`, `system-runtime.md`; one CHANGELOG line.
