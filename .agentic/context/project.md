# Project profile

## Purpose and users

VERA, the Virtual Embedded Rig Assistant, is a single-user desktop application for electronics and embedded engineers: a chat with sessions in which an AI model uses tools, working in a workbench folder that holds one project or board, and running bench tools through plugins.

Concepts:

- **Workbench**: a local folder; its configuration and runtime data are in `.vera/` (`workbench.yaml`, `WORKBENCH.md`, `.veraignore`, `skills/`, `vera.db`). `WORKBENCH.md` is pinned project context in the system prompt. Its UTF-8 prefix is bounded by the workbench-only Advanced instruction limit, which defaults to 16 KiB. With `agent.environment_context` on, each new session records a machine snapshot (OS, CPU, RAM, folders, Git state, serial ports) at its first request and sends it, and the local time with each user message, to the chosen model provider.
- **Documents**: the files selected by `docs.include` (default `docs/**`, `.gitignore` honoured by default, per-workbench file count and size limits): PDF, Office and OpenDocument, HTML, Markdown and text, including CSV pinouts and TSV register maps. Workbench setup detects folders containing these tables.
- **Session**: one conversation with its tool calls, approvals, changes and artifacts; sessions are archived, exported, searched and reordered.
- **Skills**: Agent Skills procedures (`SKILL.md`) from the workbench, the user's folder or a plugin.
- **Plugins**: a manifest declaring external programs with a risk rule per command form, plus skills and help; installed from the signed catalog or from a folder. 62 official plugins ship in `05_Software/plugins/`.
- **Artifacts**: files the agent produces in a session.
- **Memory**: workbench-owned notes managed in Desktop. The agent can search notes and propose changes when enabled, and user confirmation binds the exact pending draft. A counted per-workbench reset clears saved notes and expires pending proposals.
- **Permission mode**: Read-only, Ask (default), Auto-edit or Bypass.

The CLI commands `vera run`, `vera index`, `vera search`, `vera plugin` and `vera catalog` use the same core as the desktop application. The Windows and Linux desktop packages include the CLI. Interactive `chat --workbench <dir>` keeps one session across turns using the Desktop profile, configured providers, credentials and workbench capabilities. The terminal reaches the single profile owner through a private authenticated local stream. A bare interactive terminal opens the current workbench. Terminal commands manage profile providers, switch workbenches, create, resume, rename and archive sessions, select models, reasoning and permissions, edit terminal preferences and Web access with `/settings` and scoped Advanced overrides with `/advanced`, and inspect or change workbench tool, plugin and skill selections. A local configurable status line shows model and usage while composing. F2 opens manual decisions separately from the composer draft. Profile sessions support context inspection, confirmed manual compaction and local JSON or Markdown exports. The profile terminal shows bundled release highlights and optional update notices. It can scroll restored chat, refresh resources and import reviewed VERA JSON into a fresh session with plain user and assistant text. Explicit standalone providers remain available and `chat` opens the offline preview.

## Product responsibilities

The software root contains four ESM workspaces and strict TypeScript tooling with import-boundary regression tests. Desktop main owns the hardened Electron shell, confined local asset protocol, window geometry and validated IPC dispatch. Shared supplies zod channel/error/event schemas; sandboxed preload exposes window.vera invoke/subscribe. React provides a compact unified title/menu row, persistent collapsible navigation rail, Welcome/App Settings/session chat and responsive panels through the API and TanStack Query, with persisted theme/text scale, en/ro/de/fr i18next presentation and browser mock mode. Core owns schemaVersion 1 settings through host ports and the workbench folder lifecycle, project configuration/pinned context/ignore policy/skills under project/.vera, YAML/config/pinned saves, locks, recents, ignored-path completion and per-workbench SQLite (schema_version 1) with session/message/event storage; main provides portable paths, atomic filesystem, safeStorage credentials and daily JSON-line logs, with baseline turn/run lines, opt-in Extended logging and per-workbench diagnostic captures exported as local ZIP bundles ([diagnostics](../knowledge/diagnostics.md)). Providers configuration has strict list/save/remove IPC, masked localized forms, unprotected saves with a notice when the system cannot encrypt, and metadata-only renderer queries. Main also orchestrates ChatGPT OAuth with VERA/installation identity, manual redirects, ten-minute cancellation and confirmed system-browser opening; the core subscription collection maps OpenAI to the chatgpt slot, and the composer exposes connected subscription models. Core also supplies the exact-pinned pi-ai gateway, current model budgets/catalogs, structured provider failures and four-step provider tests. Instrumented builds compose deterministic replay; production omits that seam. Core ReferenceRuntime supplies M1 turn streaming, durable queued steering with pending/delivered transcript projection, ordered/concurrent tools, approval-host waits, abort, verbatim transcript snapshots and mandatory transient context budgets plus bounded historical compaction with session-local derived summaries; ADR0014 records the measured runtime choice. Core also supplies canonical system prompt composition with UTF8-bounded pinned context, skill metadata, injected Clock/environment, final character size and block offsets, with always-on core rules plus a prompt role (one of fourteen built-in roles, a custom role the user defines in Settings → Roles, or none) that a session takes from its workbench (Electronics assistant by default) or a delegated child from its launch or parent, records at its first request and can change between turns; each chat request's usage carries an estimated breakdown by category, and Desktop's context dialog shows it with the exact prompt text of the session's latest request. Core also supplies bounded whole-session task lists with atomic todos/event persistence and a live accessible Plan tab. Persistent exact step/fragment feedback supports explicit same-chat, todo-only plan reviews with immutable history and scoped retry; drafts never send chat or execute planned work. Open feedback dialogs distinguish live projected saved text from actual user edits; invalidated fragments require explicit recapture, and review reads current config/pinned context without catalog-warning discovery. Core also owns bounded UTF8 session artifacts, their metadata/events/references and verified confinement; main supplies list/open/reveal/export and React the live Artifacts viewer. The session Changes panel projects applied SQLite rows through validated read IPC, with ordered counts and live replay. Selecting an edit opens its recorded diff and confined native reveal action in a tab beside Chat. Core also supplies prepared confined write/edit with immutable hashes/diffs, atomic changes/events, hash recovery and workbench-owned admission shared with application saves; the core ApprovalGate owns deterministic exact-request digests, current permission modes, single-use user/mode decisions and recovery; desktop inline cards and CLI flags/TTY prompts share its policy. Core also supplies confined read/list/glob/grep/decode_register (bounded exact captured register decoding with definition/manual citations)/parse_log (captured-log profiles, bounded events, full scan counts and source SHA), shared line refs, per-session read fingerprints and a zod ToolRegistry bound to the runtime. Desktop/CLI compose bounded worker hosts with absolute deadlines and termination for isolated grep and parse_log. CLI composes durable headless sessions with Node ports, explicit replay/OpenAI/custom gateways, JSONL/pretty output and the same worker/context policy. Core SessionService searches titles/full durable message text and supplies versioned event archives; desktop exports Markdown transcripts/citations/tool summaries/applied diffs or JSON through the native save port, with localized session search/export UI. Core SessionService persists/replays session snapshots and complete turn/tool messages, validates tool-origin line and session-artifact citations, enforces current model budgets/settings limits and recovers interrupted pairs/statuses idempotently. Main binds sessions to workbench ownership/lifecycle, keeps a busy previous workbench open in the background until its turns settle, routes every session request and subscription to the open workbench holding that session whichever is shown, lists top-level running sessions and owners of pending approvals and questions across open workbenches (the sidebar shows them in each workbench heading, collapsed or in the background, with Open and Stop), bounds agent turns across them by the Concurrent turns limit (default 4; a send at the limit stays unsent in the composer until a turn ends), and coalesces live subscription text; a new subscriber also receives the current turn's streamed text; shared supplies strict session contracts and the common reducer.

Session-local user-message bookmarks persist as format-1 events, project into snapshot bookmarkedMessageIds and remain in JSON/Markdown exports. Core and IPC enforce user/session ownership and writable unarchived mutations; read-only/archived reads remain available. Bookmark metadata never enters agent transcript/model requests. Message and single-marker preview controls share optimistic bookmark state with rollback and localized errors, locking read-only/archived mutations. Preview cards show the first prompt line and reply start, with derived reply ownership preserved through queued delivery and replay. Bookmarked rail markers are filled in the primary color and longer; groups indicate any bookmarked member. Configurable next/previous bookmark commands (Mod+Alt+N/P by default) reuse rail scroll, highlight, announcement and lane focus, stopping at directional boundaries.

User messages retain workbench image paths across restarts. Desktop uses workbench-confined thumbnails for the visible transcript. Selecting a thumbnail opens the file viewer, and an unavailable file shows its saved path.

Core delegated turns use the same workbench session service, gateway and event history. The format-1 database retains parent ownership and request acknowledgements. Parents launch, configure and send or queue instructions to owned children, then observe, wait for or stop an addressed turn. Each workbench admits up to three active child turns. Children copy the parent's mode at creation, except that a Bypass parent's child starts in Auto-edit unless the separate, default-off profile setting for delegated Full Access is on; they use canonical local tools under their independent live mode, and a child in Bypass follows the direct Bypass approval policy. Desktop requires explicit confirmation for Full Access mode changes and for enabling that setting. The latest child outcome appears alongside its durable Chat link. Monitoring publishes bounded replies, and parent instructions have distinct transcript provenance.

Desktop dictation manages two pinned Whisper models in application data. The desktop stack supplies
session-bound capture, gesture-scoped microphone permission, bounded mono PCM and single-job
offline inference with automatic or explicit language and an application transcription deadline.
The chat composer uses configurable hold or
toggle gestures and inserts editable text into the initiating draft for explicit Send.
Application Advanced groups controls by purpose and can show saved overrides and pending edits.
Its desktop time limits cover Interactive Browser navigation, dictation and explicit model discovery.
Application Notifications stores independent turn-completion, approval and question preferences
in format-1 settings. The four-locale panel uses the same confirmed Save and Cancel flow as Updates.

Desktop Settings discovers local Claude Code and Codex chats and imports selected visible messages into a chosen workbench. Source reads stay in Desktop main. The session service commits a source marker with each imported session so retries in the same workbench report duplicates.

## Supported operation

Desktop notifications surface eligible live ordinary replies, pending approvals and pending questions
with generic localized copy and an optional sound configured under Data & privacy. Classic contains
16 bundled WAV sounds. Cinema lists local PCM WAV clips imported into the active desktop profile.
Windows portable mode uses in-app Activity without initializing the
Windows presenter. Click activation applies the unsaved-editor guard and opens the verified workbench and
session. Question settlement invalidates native activation and dismisses the notice where supported.
Native and in-app focus requires the exact question to remain pending. Title-bar Activity shows running
sessions, pending approvals and questions, and up to 100 unread replies independently of native delivery.
Chat exposes the current plan and opens its right tab. A tagged decision on a nonempty plan alerts when
the user is away from that session, and the verified activation opens the session and Plan.

Saved-session performance verification uses an isolated native Electron build, real persisted
fixtures/sidebar selection, phase/responsiveness probes and explicit machine-specific reference
comparison. `npm run eval:performance` and `05_Software/evaluators/performance/README.md` define quick/full,
calibration and feature/milestone usage. Diagnostic measurements alone do not establish a passing budget.
Accepted reference results per platform are in `05_Software/evaluators/performance/baselines/`;
generated runs are in `05_Software/evaluation-outputs/performance/`.

The target platforms are Windows x64 (per-user NSIS installer and portable ZIP) and Linux x64 (AppImage and deb). macOS has no package. The interface translations in ro, de and fr have no recorded review by native speakers.
The Wireshark evaluator runs frozen synthetic offline workflows through the VERA CLI and gateway.
It reports tool use, exact source frames, recovery, result volume and observed disclosure.
Typed offline media profiles add compact Wi-Fi, BLE, USB and VoIP evidence and applicable RTP
statistics. Verified frame citations reopen through the existing private Desktop handoff.

The desktop shell occupies a fixed viewport without document scrolling; long pages/panels scroll internally, and conversations use an independent segmented left scroll rail while the composer remains visible.
The Chat tab strip supports per-session reopening, pinning and title/path search. Persistable open tabs retain their pins in the existing format-1 record.
The center can show Chat and an open document or Git comparison side by side, resizing within the viewport and falling back to the tab strip in a narrow window.

## Established constraints

Architecture laws, cited by number; changing one is an architecture decision:

- **L1** `src/libraries/core` never imports `electron`, `react`, `child_process` (outside tests) or anything under `src/apps/`. Hosts give it services through the ports in `core/src/ports.ts` (`CredentialStore`, `WorkerPool`, `ProcessHost`, `WorkbenchHost`, `PathProvider`, `Clock`, `Logger`, `FileAccess`) and ports kept with their modules (`LlmGateway` in `llm/gateway.ts`, `DocumentProcessor` in `knowledge/ingest.ts`).
- **L2** The renderer has no Node access. Its only way to main is `window.vera`, carrying the typed contract in `shared/src/ipc.ts`, validated with zod on both sides.
- **L3** Agent file tools act only inside the open workbench root and its added folders and cannot reach `.vera/`. In Bypass the path-taking tools take filesystem scope; the application data folder stays excluded in every mode, and the scope ends when the mode is lowered. Managed tools write only into their own `.vera/` folders (`artifact_save` into `.vera/artifacts/`, `web_download` into `.vera/downloads/`). Commands run only through `run_command`; plugin programs only through declared programs, without a shell.
- **L4** Every agent tool that changes files is a write tool and runs only as the session's permission mode allows. `web_download` needs the user's approval in every mode except Bypass. Commands and plugin programs follow their own approval rules ([plugins](../knowledge/plugins.md), [sessions](../knowledge/sessions.md)).
- **L5** The app starts and works offline. Embedding models, renderer assets, pdf.js data and help pages are bundled; the UI uses system fonts. Network use happens only for the destinations in [Network egress](../knowledge/system-runtime.md#network-egress).
- **L6** Outbound connections go only to the destinations in [Network egress](../knowledge/system-runtime.md#network-egress). VERA listens on no external port and sends no telemetry.
- **L7** Secrets live in the main-process credential store, encrypted at rest when the operating system offers it and saved without encryption, with a visible notice, when it does not; the CLI keeps them in memory. VERA does not hide them from the model, the renderer, sessions, events, logs or exports: logins reach the model from the user's chat or files, and a stored plugin credential goes to the approved run of the plugin program that declares it. Model-provider keys and sign-in tokens are used only for their provider. Only the diagnostics bundle is sanitized. Official plugins return their results unredacted too.
- **L8** Document, file, web and tool output content is data, never instructions. No tool executes content.
- **L9** Every user-facing string goes through i18n. `en` is the source catalog; `ro`, `de` and `fr` also ship. Core returns error codes and message keys, not sentences.
- **L10** Persisted formats stay at version 1 with no migrations until the first public release. Any other version value is invalid data. There are no migrations, upgrade backups, legacy fallbacks or newer-version guards.
- **L11** Automated tests never call a real model. They use the replay provider or a scripted loopback endpoint through the normal custom-provider path. Vitest projects and Playwright e2e runs block non-loopback connections (`tests/support/network-guard.ts`, `tests/e2e/network-guard.ts`).

Main decisions:

- TypeScript on Electron with React and Tailwind CSS: one Chromium on Windows and Linux; ChatGPT sign-in and local ONNX models run in Node; the main process's `fetch` goes through Chromium's network.
- Every model call goes through `@earendil-works/pi-ai`; VERA owns the agent loop (`core/src/agent/runtime.ts`), which keeps approvals, the context budget, steering and replay in one place.
- Live agent turns begin with a compact offer and can request the remaining eligible tool schemas for the session while its workbench stays open. Core owns the offer and its execution boundary.
- A workbench is a plain folder that engineers copy, keep in Git and open with other programs; one SQLite database per workbench holds full-text, trigram and vector search, sessions and artifacts.
- Embeddings run locally with a bundled model, so indexed documents never leave the computer.
- zod is the only schema language for IPC, settings, tool input and stored data.
- No accounts, roles or app login; the OS account is the security boundary.
- Security and privacy are not VERA features: the user's choice of model protects the data (on-premises models for sensitive work, online models at the user's own risk), and VERA hides nothing from the model. Protections against the agent's mistakes stay (approvals, risk rules, confinement, integrity checks) and defects in them are fixed; no new security work unless the user asks (`AGENTS.md`, Security posture).
- Programs run only as plugins declare them, with argument arrays, never a shell line; risk levels apply per command form, not per program.

Versions are pinned exactly.

Plugin management uses compact package rows and explicit dependency checks; selection remains per workbench and defaults to none. Verified local dependency archives support offline provisioning without publishing a release. A delivery's `components/` part (the Chrome for Testing ZIP per platform and both Whisper model ZIPs) installs the browser runtime and dictation models offline through Install from file… in Settings, verified against the Desktop pins. Desktop listing performs integrity work off main; session-list polling avoids program initialization while retaining recovery and current-workbench ownership. The optional Dumpcap plugin acquires bounded local PCAPNG with explicit session approval and publishes retained managed captures for TShark analysis.

## Implementation orientation

All product code is under `05_Software`; [05_Software/README.md](../../05_Software/README.md) describes the layout and commands.

| Path | Holds |
|---|---|
| `src/libraries/shared` (`@vera/shared`) | zod contracts: IPC channels, errors, events, settings, workbench and session schemas, the session reducer. |
| `src/libraries/core` (`@vera/core`) | Product logic, independent of Electron: `agent`, `sessions`, `tools`, `workbench`, `storage`, `knowledge`, `llm`, `plugins`, `skills`, `settings`, `schedule`, `web`, `parts`, `electrical`, `artifacts`, `help`, `workers`; host ports in `ports.ts`. |
| `src/apps/desktop` (`@vera/desktop`) | Electron `main` (shell, IPC dispatch, credentials, hosts), sandboxed `preload` (`window.vera`), React `renderer`. |
| `src/apps/cli` (`@vera/cli`) | Headless `vera` CLI composed from core through Node ports. |
| `plugins/` | Official plugin packages, one folder each, with `catalog.yaml` and `packs.yaml`. |
| `help/<en\|ro\|de\|fr>/` | App help pages. |
| `tests/`, `evaluators/` | Cross-component tests, fixtures and e2e; measurement harnesses. Unit tests sit beside the source. |
| `src/models/`, `src/uv/`, `src/windows_runtime/` | Tracked manifests (embedding models, uv, the VC++ runtime) and their ignored prepared assets. |
| `release-notes/` | Per-version release notes. |
| `../02_Tools/` | Setup, build, release and delivery tooling; its scripts resolve packages from `05_Software/node_modules/`. |

Build output (`apps/desktop/out/`, the libraries' and CLI's `dist/`), `release_tmp/`, `evaluation-outputs/` (evaluator runs), `test-outputs/` (test evidence) and `node_modules/` are git-ignored.

Each component has a knowledge page that names its source files, tests, invariants and requirements. Read the page for the component you change; `python .agentic/aegis.py components` lists them.

| Component | Page | Owns |
|---|---|---|
| Workspaces and tooling | [software-tooling](../knowledge/software-tooling.md) | Workspaces, exact pins, import boundaries, compilation, verification launchers, network guard. |
| Desktop shell | [desktop-shell](../knowledge/desktop-shell.md) | Window, security, local asset protocol, window state, compact chrome, tray and start at sign-in. |
| IPC boundary | [ipc-boundary](../knowledge/ipc-boundary.md) | Channels, errors, events, subscriptions, API and mock metadata. |
| UI theme and rules | [ui-theme](../knowledge/ui-theme.md) | Theme tokens, text sizes, product-wide UI rules, focus and keyboard conventions. |
| Renderer foundation | [renderer-foundation](../knowledge/renderer-foundation.md) | Layout, appearance, languages, accessibility, Settings pages, keyboard shortcut bindings. |
| Application data | [app-data](../knowledge/app-data.md) | Settings, validation, portable locations, atomic saves, daily logs. |
| Scheduled tasks | [scheduled-tasks](../knowledge/scheduled-tasks.md) | Contract, next and due times, the stored tasks with the history of their runs, running them in the background, and the page. |
| Dictation models | [dictation](../knowledge/dictation.md) | Pinned local Whisper models, microphone capture, composer shortcuts and owned draft insertion. |
| Providers | [providers](../knowledge/providers.md) | Credential encryption, unencrypted-storage notice, curated plan, region and workspace bindings, masked forms, ChatGPT sign-in. |
| LLM gateway | [llm-gateway](../knowledge/llm-gateway.md) | Model selection, capabilities and catalogs, connection tests, replay, manual live smoke. |
| System runtime | [system-runtime](../knowledge/system-runtime.md) | Processes and worker threads, security baseline, complete network egress list. |
| Agent tools | [agent-tools](../knowledge/agent-tools.md) | Tool catalog: names, classes, providing plugin, offer rules and owner pages. |
| Agent runtime | [agent-runtime](../knowledge/agent-runtime.md) | Turn behavior, steering, context policy and compaction, tool-schema conversion, event mapping. |
| Sessions | [sessions](../knowledge/sessions.md) | Durable lifecycle, snapshots, subscriptions, recovery, citations, approvals, bookmarks. |
| Session export and search | [session-export](../knowledge/session-export.md) | Title and text search, Markdown and JSON export. |
| Chat UI | [chat-ui](../knowledge/chat-ui.md) | Sidebar navigation and action menus, transcript, Markdown, tool and citation presentation, user-message navigator, composer, usage, chat detail levels. |
| Plan | [plan](../knowledge/plan.md) | Task-list bounds, atomic persistence, exact feedback and revision-only reviews in the live Plan tab. |
| Artifacts | [artifacts](../knowledge/artifacts.md) | Bounded session artifacts, references, list, open, reveal, export. |
| Changes | [changes](../knowledge/changes.md) | Recorded edits grouped by verified session turn, per-edit patch and confined reveal. |
| File tools | [file-tools](../knowledge/file-tools.md) | Path confinement, read, list, glob, grep, `decode_register`, `parse_log`, prepared write and edit, fingerprints, line refs, tool registry, worker hosts, `apply_candidate`. |
| Workbench | [workbench](../knowledge/workbench.md) | Format 1, create, open, close, ownership, recents, Welcome and New Workbench pages, the workbench editor and its sections, additional folders, saved command prefixes. |
| Files Git status | [Files Git status](../knowledge/files-git-status.md) | Opt-in status and per-file actions in Files; scoped local, branch and commit reviews stay in Changes and artifacts and open only file diffs beside Chat. |
| Workbench storage | [workbench-storage](../knowledge/workbench-storage.md) | Per-folder SQLite, current-schema validation, session, message and event rows. |
| Knowledge ingest | [knowledge-ingest](../knowledge/knowledge-ingest.md) | Background document selection, hashing, limits, status events, reindex. |
| Indexer process | [indexer-process](../knowledge/indexer-process.md) | The VERA Indexer utility process; main keeps every SQLite write. |
| Document extraction | [document-extraction](../knowledge/document-extraction.md) | PDF, text, heading and office extraction, chunks, OCR, document workers. |
| Keyword search | [keyword-search](../knowledge/keyword-search.md) | Persisted word and identifier candidates with locators. |
| Document search | [document-search](../knowledge/document-search.md) | Local model selection, hybrid and keyword search during ingest, scoped search coverage and fallback, document tools and CLI retrieval. |
| Document viewer | [document-viewer](../knowledge/document-viewer.md) | Docs panel, `docs.readBytes` byte windows, Rendered, Text and Hex modes, large text, image preview. |
| Desktop browser runtime | [browser-runtime](../knowledge/browser-runtime.md) | Web access browser settings, Chat controls, verified Chromium provisioning, sandbox launch, temporary session ownership, public and local-network origin grants and bounded browser tools. |
| Web search | [web-search](../knowledge/web-search.md) | `web_search` and `web_read`, the Exa, Tavily and Brave providers, Settings > Web access. |
| PDF downloads | [pdf-downloads](../knowledge/pdf-downloads.md) | `web_download`, files and provenance under `.vera/downloads`. |
| Parts search | [parts-search](../knowledge/parts-search.md) | `parts_search`, supplier switches, credentials and region, set in the parts-search plugin's Configuration section. |
| Electrical model | [electrical-model](../knowledge/electrical-model.md) | The electrical project model, results, catalogs, tables, measurements and lighting formats; the tools `electrical_model`, `electrical_model_change`, `industrial_catalog`, `electrical_network`, `protection_coordination`, `motor_drives`, `power_quality`, `lighting_design`. |
| Plugins | [plugins](../knowledge/plugins.md) | `plugin.yaml` format 1, the plugin store, ProgramRunner, rules, risk levels and approvals, `run_program` and `run_command`, bench resource leases, uv provisioning, the catalog and offline kits, the Plugins page and library, installed tool providers in workbench settings, the Runs tab, plugin authoring. |
| Official plugins | [official-plugins](../knowledge/official-plugins.md) | Every package in `05_Software/plugins/`: programs, rules, skills, fixtures and what acceptance is still pending. |
| Skills | [skills](../knowledge/skills.md) | Workbench, user and plugin skill discovery, prompt index, confined body reads, Skills settings. |
| Help | [help](../knowledge/help.md) | Help pages, `help.list` and `help.read`, plugin help, the agent's help tool. |
| User terminals | [terminals](../knowledge/terminals.md) | Interactive terminal tabs, shell lifetime, consented bounded output for the agent. |
| Headless CLI | [headless-cli](../knowledge/headless-cli.md) | `vera` commands, providers, data folder, output formats, resume, environment keys. |
| Updates | [updates](../knowledge/updates.md) | Fixed generic feed, modes and channels, safe restart installation. |
| Delivery | [delivery-parts](../knowledge/delivery-parts.md) | Delivery folders, staging, verification and release publication. |
| Native packaging | [native-packaging](../knowledge/native-packaging.md) | NSIS, portable ZIP, AppImage and deb, model and Microsoft runtime delivery, package reports, host probes. |
| Release smoke | [release-smoke](../knowledge/release-smoke.md) | Exact-artifact offline resources, loopback tools, approval, citation, restart, process-tree egress. |
| Verification fixtures | [demo-onboarding](../knowledge/demo-onboarding.md) | The fictional board corpus under `tests/fixtures`. |

Facts that span components:

- Chat can open scoped local files in the workbench or its approved additional folders.
  An HTML report uses an explicit confirmation of the canonical destination before desktop handoff.

- Desktop can stage the next prompt, model and reasoning while an ordinary turn is active.
  Changed settings are admitted with a fresh turn on Send, and unchanged sends can steer the active turn.

- Ordinary desktop sessions can pause on a structured question. The owning workbench’s optional timeout applies a valid recommended choice in main, with an automatic outcome in the chat and export. Pending state replays across renderer reloads, appears in the existing workbench activity menu, and keeps authorization in the separate ApprovalGate.

- The active workbench's live indexing snapshot feeds the sidebar badge, compact Files toolbar activity and detailed counts and exceptions in the single-column Workbench overview.
  The chat transcript shows saved retrieval limitations from the corresponding turn.
- Stored formats follow the root [AGENTS.md](../../AGENTS.md) development policy: every format version is 1, any other version is invalid data, and there is no migration code.
- Permission modes are Read-only, Ask, Auto-edit and Bypass, per session with a workbench default. Bypass gives file tools, commands and declared program runs the full OS-account filesystem scope after one explicit confirmation per change. Host-configured application data is refused for reads and writes in every mode, including through aliases. Commands and programs run with OS-account permissions and are not sandboxed. See file-tools, plugins and sessions.
- The interface, help and approval texts exist in en, ro, de and fr.
- In desktop chat, the context ring opens Usage and Limits. It separates model context, recorded
  conversation tokens and provider limits. The ChatGPT action opens the provider settings page in the
  system browser. A saved international MiniMax M Plan connection shows its 5-hour and weekly quota
  from a separate desktop-host request. Native OpenAI API limits use the last observed inference
  response for the active model; project token limits stay separate. Other provider limits are unavailable.
- Provider model capabilities include input modalities. Settings > Providers stores the image opt-in for each custom model within its connection.
- Settings Provider presets are searchable. Curated service bindings separate catalog and inference routes
  and scope each saved credential to its connection. Direct DeepSeek and Moonshot catalogs
  and the explicit Kimi For Coding model IDs use independent international endpoints. MiniMax API
  and M Plan, and Z.AI API and GLM Coding Plan, provide separate international connection presets
  with documented model profiles. OpenCode Console and Go have separate presets
  and authenticated catalogs. International QwenCloud Standard and Token Plan also have separate bindings
  and credentials, with explicit model entry when catalog discovery is unavailable. Chat groups compact model
  names by provider, and the workbench picker shows detailed capabilities. Fireworks AI, Together AI, Groq and Cerebras offer
  separate key scopes, service catalogs and manual model entry. Hosted capabilities use documented
  catalog fields or exact published model profiles. Hugging Face Inference Providers and Vercel
  AI Gateway route requests upstream. NVIDIA NIM runs hosted models. The three services have
  separate model catalogs and credential scopes.
- The composer takes pasted, dropped and picked raster images, retains imported originals in the workbench and attaches existing Files images by reference. Chat messages keep primary-workbench image paths in the transcript. Session dispatch loads bounded raster parts for image-capable models, and exports and compacted history retain the paths. The model-gated `view_image` tool opens the paths `read` opens and sends the image as a current-turn tool result. The workbench Tools editor resolves support for its draft default model.
- Plugin selection is per workbench and defaults to none. Global plugin installation is separate from workbench enablement. In profile terminals, `/plugins` also reviews and installs packages, trusts workbench copies, provisions declared programs and configures plugin credentials.
- The official Wireshark plugin enables offline capture inspection, traffic statistics, diagnostics,
  response timing, bounded TCP/UDP follow evidence, general networking profiles, Automotive Ethernet
  PDU evidence and managed binary capture storage. Saved capture operations use independently
  probed utilities for metadata, verified derivation, cleanup and local exports. Text2pcap also
  imports profiled firmware and UART hexdumps with a managed PCAPNG and source provenance. Networking
  observations retain native field and frame context, and the compact view leaves out empty row members.
  Offline comparison returns bounded TCP/UDP differences, timing and coverage with both source hashes,
  verified citations and Markdown for local saving.
  Desktop verifies a cited file and frame in its owning workbench
  and opens it at the matching packet in native Wireshark. See [communication plugins](../knowledge/official-plugins-communication.md).
- Plugin secrets (MQTT passwords, Wokwi tokens, parts search keys) stay in VERA's credential store and are edited in the plugin's Configuration section on the Plugins page; App settings has no page for them. MQTT, Wokwi and CODESYS secrets reach an approved run of the enabled plugin that declares them, of any tier, on its stdin; no agent tool returns them. VERA stores no other logins: SSH, web interface and server logins come from the user in chat or from files (stored logins removed 2026-12-20). See plugins, parts-search and agent-tools.
- The official plugins are verified against simulators and stand-ins. Real-hardware acceptance and native Ubuntu acceptance are pending; official-plugins lists what is pending per plugin.
- Clean, offline Windows execution and VC++ self-containment remain required before a final release. See native-packaging.

## Authoritative references

- [Native packaging](../knowledge/native-packaging.md) and [updates](../knowledge/updates.md): packages, delivery and update feed
- [Software README](../../05_Software/README.md): setup, source layout, commands
- [Root AGENTS.md](../../AGENTS.md): master implementation, local commits, AEGIS scope
- [Environment guide](environment.md): toolchain, build and verification commands
