# Application data, settings and logging

## Routing

Select for settings.json, installationId, schemaVersion, app.settings.get/update, portable data,
PathProvider/Clock/FileAccess/Logger, atomic writes and secret redaction. Start with
05_Software/src/libraries/core/src/settings/service.ts and src/libraries/shared/src/settings.ts.
Focused tests sit beside the service and main adapters. Native lifecycle is
[desktop-shell](desktop-shell.md); validated transport is [ipc-boundary](ipc-boundary.md).

## Purpose and boundaries

Core owns versioned settings and serial updates through injected host ports. Desktop main supplies
paths, clock, atomic filesystem and JSON logs, loads settings before creating the renderer,
and drains accepted updates/log writes on quit. Shared owns persisted and patch schemas.

## Data locations

`<userData>` is `%APPDATA%\VERA` on Windows and `~/.config/VERA` on Linux (`VERA Test` in instrumented
builds, from `app.setName`); `--user-data-dir=<dir>` selects that folder; a portable `vera.portable`
marker selects `<app folder>/data/` for Desktop. Profile-backed terminal chat shares that choice, with explicit `--data <dir>` selecting an isolated profile even for portable installations. Headless runs default to an owned temporary folder removed on exit.

| `<userData>` path | Content (owner) |
|---|---|
| `settings.json` | Non-secret preferences (this page) |
| `credentials.json` | `safeStorage`-encrypted secrets ([providers](providers.md)) |
| `logs/vera-YYYY-MM-DD.log` | Redacted JSON-line logs (this page) |
| `skills/<name>/SKILL.md` | User skills ([skills](skills.md)) |
| `plugins/` | `installed/`, `staging/`, `workbenches/`, `runtime/` (uv's CPython and plugin programs), `catalog/` ([plugins](plugins.md)) |
| `window-state.json` | Window bounds ([desktop-shell](desktop-shell.md)) |
| `display-identities.json` | Display identity key (this page) |
| `delegated-full-access.json`, `model-calibration/` | Profile setting and calibration records (this page) |
| `browser-runtime/`, `dictation-models/` | Desktop browser runtime and Whisper models ([browser runtime](browser-runtime.md), [dictation](dictation.md)) |
| `wireshark-frames/` | Temporary frame snapshots for native Wireshark handoff ([communication plugins](official-plugins-communication.md)) |

Read-only `<resources>` in the package hold the embedding models (`models/<model-id>/`), the official
plugin catalog release (`plugins/`), `uv/` and help pages (`help/`). Workbench data stays in the
workbench folder and its `.vera/`. `safeStorage` secrets are bound to the OS user account, so a copied
portable folder carries settings and skills but its stored secrets do not decrypt on another machine.

## Public interface

- Optional strict `privacy.mask` holds app booleans for display/runs/agent/exports. First-run settings
  persist false/false/true/true; omitted app areas use these defaults. Partial patches merge per area.
  Core `createMaskingResolver(() => settings.get().settings)` returns `maskingFor(workbench, area)`:
  explicit workbench on/off wins; default/omission reads the live app settings. No globals or copied
  defaults. Display and Runs are consumed by their desktop presentation boundaries; Agent/exports consumers use their independent policies. Settings → Data & privacy stages app choices until Save; the workbench editor shows live inherited values. Runs uses the current workbench override or live app default, false when omitted. userData/display-identities.json stores the format-1 random host key
  for authenticated opaque document paths; original paths stay outside renderer identity storage.

Optional `settings.shell` is a trimmed executable name/absolute path; empty or absent selects the
platform default. Format remains 1. Shared persisted/update schemas reject controls and values over
4096 characters. Settings → Commands edits a local draft and saves/cancels explicitly, in en/ro/de/fr.
Desktop and CLI resolve the setting for each command preparation, so a change while an approval waits
invalidates its resolved-shell binding. Windows defaults to pwsh, then Windows PowerShell, then cmd, and also
accepts a native bash/sh; PowerShell runs with no profile, noninteractive, UTF-8 in Full Language (Constrained
Language keeps the console code page), cmd runs `/d /s /c` on one line; Linux uses bash -lc, else sh -c
(core plugins/shell.ts). The shell host inherits user variables
except VERA/Electron state, credential-bearing names and any value changed by the credential scrubber.
VERA's ONNX Runtime opt-out (ORT_DISABLE_TELEMETRY, and on Windows ORT_RUNNING_UNIT_TESTS) is inherited too
(REQ-SEC-b4170ade, accepted in TASK-8460f2c9 RULING-003).
Login profiles may modify the child's environment. Tests: core settings/service.test.ts,
plugins/shell.test.ts and renderer components/command-settings.test.ts.


- The shared permission picker confirms each Bypass change before applying it. Settings contains no warning-suppression preference. Desktop and CLI pass their selected userData root as host-owned managedRoots to SessionService; agent file guards exclude its lexical/canonical aliases in every mode. Settings, credentials and plugin loaders retain their internal storage authority.
- The format-1 `delegated-full-access.json` profile setting starts off. The dedicated acknowledged enable IPC writes it atomically through SettingsService. Desktop and CLI read the file during launch admission. General settings saves write a separate file.

- Profile TUI settings use the same guarded SettingsService.update path. The terminal preference projection in Desktop main limits edits to known scalar choices, previews web access without keys and requires separate confirmation to disable agent masking. Desktop handles its dedicated credential and delegated access flows. Coverage in profile-terminal.test.ts and terminal-preferences.test.ts.
- SettingsService.load/get/update/close; get/update return detached {settings}. Settings are
  never read-only.
- Update preferences accept off/notify/download and latest/beta; notify/latest
  are defaults. [Updates](updates.md) owns their scheduling and artifact behavior.
- Format-1 `notifications` requires `turnCompletion` (never/background/always),
  `approvalRequests` and `questionRequests` (booleans), and accepts optional `sound` (off, a bundled
  Classic ID or an imported `local:<sha256>` ID). Defaults are background, true, true and off. Main
  stores imported WAV copies in `notification-sounds/` under the profile’s `userData` directory.
  Typed patches merge against the latest saved preferences. Notification-only changes skip masking
  refresh (REQ-DATA-1ec20f7a, REQ-DATA-d46e6974, REQ-DATA-fadf40d6, REQ-DATA-f18a482b).
- Main-owned conditional updates may supply an internal predicate evaluated against the latest
  state inside the serialized queue. ChatGPT default selection and logout use it to retain
  concurrently selected models from another provider; IPC patches cannot supply predicates.
- schemaVersion 1 persists a stable installation UUID, language/theme/textScale and current non-secret
  model/provider/update/recent defaults. Optional sessionOrder (session ids per workbench
  id, TASK-c99ca08c) is main-owned: only the internal service patch writes it, the IPC settings
  patch rejects it. Exact contract: [data spec](../specs/REQ-DATA-4a030001.md).
- Optional `dictation` stores a selected installed-model id or null and a spoken-language code or
  `auto`. Writes enter the internal settings patch through dedicated dictation IPC.
  [Dictation](dictation.md) owns model verification and effective selection. The app settings patch
  saves optional `dictationRecordingMode` (`hold` or `toggle`) and the `dictate` shortcut overrides.
- app.settings.get({}) and app.settings.update(patch) use validated schemas.
- Advanced settings (ADV-01, `shared/src/advanced-settings.ts`):
  - **Storage:** `settings.json` holds an optional `advanced` map (application scope) and `showAdvanced` (default false). The stored map is unvalidated, so a hand-edited file always loads.
  - **Saving:** the patch accepts only registered keys in range, or null to clear (REQ-DATA-96ef3dd6).
  - **Registry:** it gives key, kind (`int` with a range, `switch`, or `choice` with fixed options such as
    `pageSize` 10/20/50), default, scopes and apply timing. A choice value outside its options is refused and ignored
    like an out-of-range one (REQ-DATA-96ef3dd6). Example: `toolCallsPerTurn` (10–500, default 200, live, app/workbench/session scopes).
  - **Renderer store:** `renderer/hooks/app-advanced.ts` holds the saved application values, set by usePreferences from
    the settings snapshot; lists, the transcript and the terminal tab read it (defaults before it is set).
  - **Application editor:** seven collapsible groups (agent, tools, images, documents, providers, dictation, interface) scroll below the page actions. The modified-values filter shows
    stored overrides and pending edits including resets. Filtering changes the view only (REQ-UX-6c38608e,
    REQ-UX-634d3ec2).
  - **Desktop deadlines:** model discovery, browser navigation and dictation transcription read app values for
    each new operation. The browser uses its built-in open and follow deadlines when the setting is inherited.
  - **Concurrent turns:** `concurrentTurns` (app scope only, 1-16, default 4, so a parent and the default three delegated turns fit) bounds agent turns across every open workbench; main reads it at each admission and announces a saved change through `session.capacity` (see [Sessions](sessions.md)).
  - **Resolver:** `resolveAdvanced` picks session > workbench > app > default and skips invalid values, reporting each ignored key by name (REQ-DATA-33a90ef2).
  VeraApi exposes getSettings/updateSettings; mockApi uses the same schemas and event behavior.
- PathProvider supplies userData/settings/logs; Clock supplies now/sleep; FileAccess supplies
  read/writeAtomic; Logger supplies log/registerSecret/flush.
- `userData/model-calibration/` holds optional, atomically replaced format-1 ratio records keyed
  by a hash of the provider/model reference and any custom connection address and protocol.
  Readers treat absent or invalid records as cold estimates. The records contain no request content.
- A regular executable-adjacent vera.portable selects adjacent data before readiness and the
  instance lock for Desktop. An explicitly selected terminal profile takes precedence. Without the marker an explicit user-data-dir precedes installed userData. Selected override
  directories are created recursively before Electron setPath, whose contract requires existence.
- Logs contain ISO UTC timestamp, debug/info/warn/error level, message and optional data in
  userData/logs/vera-YYYY-MM-DD.log. registerSecret returns idempotent unregistration. Entries wait in one
  queue that drains with one append per day and batch; at most `MAX_PENDING_DEBUG` (5000) debug entries
  wait, further ones are dropped and reported by one `log.debug.dropped` warning with their count; other
  levels are always kept. What the turn, run, Extended logging and failure lines contain is
  [diagnostics](diagnostics.md).

Renderer preferences consume this snapshot through Query and i18next; [renderer foundation](renderer-foundation.md) owns a separate versioned localStorage geometry record. Main applies nativeTheme after loading and confirmed updates.

## Invariants

- Selected directories preserve existing contents; creation errors propagate before setPath with
  the previous host path intact. Installed defaults are resolved without eager creation.
- installationId/schemaVersion are immutable through strict nested patches. The stored schema is
  strict: unknown keys are invalid. webAccess is required. Providers reject credentials. The optional
  `plugins {index?, proxy?, catalog?, channel?, kit?}` holds the uv package index and proxy (http(s) URLs
  without user name or password, passed to uv by plugin program installs), the plugin catalog location and
  release channel (`stable` when unset) and an absolute offline kit folder; renderer patches may set it.
- The only valid schemaVersion is 1; it is never incremented during development (root AGENTS.md
  development compatibility policy). There are no migrations, backups or read-only mode.
  [Providers](providers.md) owns strict provider writes, non-secret configurations and credential persistence.
- An unreadable or invalid file is repaired at load (`repairSettings`): unknown keys are dropped and a
  top-level setting with an invalid value takes its default; text that is not JSON gives the defaults.
  The file as found is kept as `settings.json.damaged` and the repaired settings replace it.
- Saves use exclusive temporary files, flush/close and same-directory rename. Windows transient
  rename errors receive bounded asynchronous retries; the previous target stays valid on failure.
- Updates serialize, merge against the latest state, and emit after successful changed saves.
  Failed saves preserve memory/events and allow later updates. No-op patches emit nothing.
- Close denies new updates and drains accepted work; logs drain after window close.
- Log content keys/values are scrubbed before serialization and at write time, preserving valid JSON.
  Rotation retains the newest daily logs up to the resolved Log retention (1-90, default 7) and unrelated files;
  it prunes with the first entry, on a day change and with the next entry after the value changes. The desktop
  builds the logger before its settings service; while the retention getter throws nothing is pruned, and the first
  entry after the settings load prunes with the resolved value (REQ-FUNC-4a030008).

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Settings schema/validation/update | shared settings.ts; core settings/service.ts | service.test.ts |
| Atomic filesystem/retry | main file-access.ts | file-access.test.ts |
| Portable locations | main data-locations.ts and index.ts | data-locations.test.ts |
| Levels/rotation/redaction | main logger.ts | logger.test.ts |
| Native persistence | main index.ts; IPC contracts | tests/e2e/shell.spec.ts |

## Key behaviors

- Profile `settings.json` stores optional `terminalStatus` layouts in version 1. Session ID overrides workbench ID, then profile and Compact. Only the authenticated terminal host writes the scoped layout through the internal settings service, checking for intervening edits. No workbench or Desktop layout file changes.

- REQ-DATA-1ec20f7a / REQ-DATA-d46e6974 / REQ-DATA-fadf40d6 — notification defaults, partial writes and strict validation.
- REQ-DATA-13eeeac5 / REQ-DATA-9b9ac01e — partial privacy persistence and invalid privacy rejection.
- REQ-FUNC-dd574280 — effective area choice with live app defaults.

- REQ-DATA-4a030001 — first-run schemaVersion 1 defaults and stable unique identity.
- REQ-DATA-dfbfac7c — typed recents kept until removed; [workbench](workbench.md) owns lifecycle and missing state.
- REQ-REL-4a030003 — interrupted saves preserve valid settings.
- REQ-FUNC-4a030005 — strict serial partial updates and post-save events.
- REQ-FUNC-4a030006 — validated settings bridge/API/mock.
- REQ-PLAT-4a030007 — portable data selected before readiness.
- REQ-FUNC-4a030008 — structured levels and UTC daily logs kept up to the resolved Log retention.
- REQ-SEC-4a030009 — registered-secret content redaction.

## Files

- src/libraries/shared/src/privacy.ts and privacy.test.ts — strict app/workbench privacy contracts.
- src/libraries/core/src/settings/masking.ts and masking.test.ts — live effective-choice resolution.

Paths below are relative to 05_Software.

- src/libraries/shared/src/settings.ts — persisted/patch/snapshot schemas, defaults and merge.
- src/libraries/core/src/{index,ports}.ts — exports and host contracts.
- src/libraries/core/src/settings/service.ts and service.test.ts — load/validate/serial state/lifecycle.
- src/libraries/core/vitest.config.ts — Node test project and shared source resolution.
- src/apps/desktop/src/main/{data-locations,file-access,host-ports,logger}.ts — host adapters.
- src/apps/desktop/src/main/{data-locations,file-access,logger}.test.ts — storage/log regression seams.
- src/apps/desktop/src/main/index.ts — handlers, initialization and shutdown drains.
- src/apps/desktop/src/main/app-info.ts — effective portable-mode metadata.
- src/apps/desktop/src/renderer/api/{client,ipc}.ts and mocks/mockApi.ts — settings API/mock parity.
- tests/e2e/shell.spec.ts — real update/restart persistence.

App settings also support optional keyboardShortcuts, a bounded validated map of
command IDs to aliases. An absent command uses shared defaults; [] disables it.
Updates replace the complete override map through existing atomic SettingsService
writes; {} restores every default. Conflicting, duplicate, reserved and unknown
bindings are rejected at the shared IPC/storage boundary.

Web access preferences are non-secret {enabled:true, provider:exa, authentication:anonymous} defaults in the current settings contract. The provider enum is exa/tavily/brave, with Brave requiring key mode. Dedicated web.access.save/removeKey own changes; generic renderer patches reject webAccess. Web credentials stay in CredentialFile under separate web:<provider> slots, never settings.json. See [web access](web-search.md).
