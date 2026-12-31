# Workbench lifecycle

## Routing

Select for .vera/workbench.yaml, .vera/WORKBENCH.md, wb_ identity, create/open/close, runtime lock,
recent folders, config/pinned saves, ignore rules and path completion. Start with
05_Software/src/libraries/core/src/workbench/service.ts and src/libraries/shared/src/workbench.ts.
Focused tests: core workbench/service.test.ts and shared workbench.test.ts. Native/UI tests:
tests/e2e/workbench.spec.ts and mock.spec.ts. [Application data](app-data.md) owns settings persistence;
[IPC boundary](ipc-boundary.md) owns authorization/transport; [renderer foundation](renderer-foundation.md)
owns the shell, appearance, language and layout; [workbench editor](workbench-editor.md) owns the
creation page, the editor page and sidebar navigation.
Tool path confinement, read/list/glob/grep and worker deadlines route to [File tools](file-tools.md).
Desktop runtime retention (the foreground workbench, busy previous workbenches kept open in the background,
idle release, reopen in place) starts in src/apps/desktop/src/main/workbench-runtimes.ts.
The current database schema, initialization and row repositories route to [Workbench storage](workbench-storage.md).

[Verification fixtures](demo-onboarding.md) routes the fictional board corpus and PDF sources under tests/fixtures, used by isolated tests and evaluation/smoke harnesses.

## Purpose and boundaries

Core owns project metadata under .vera: workbench.yaml, WORKBENCH.md, optional .veraignore, skills and runtime state. The selected folder stays the root for user documents and sources. Opening requires .vera/workbench.yaml; root files are ordinary content and are never migrated.

Core owns the folder lifecycle, identity, YAML validation, runtime lock, pinned context and common
ignore/completion policy. Main supplies process liveness, version, clock, token, settings and atomic
file/event ports. Renderer displays New Workbench, the workbench editor and session workbench switching through validated IPC; config.get adds optional folder/readOnly metadata for reload. Mock
mode offers empty, missing, read-only and warning fixtures. The creation page, the editor page and the
sidebar are described in [workbench editor](workbench-editor.md).

## The `.vera/` folder and workbench.yaml keys

The format 1 YAML schema uses snake_case for VERA-owned keys, including `docs.max_files`,
`docs.max_file_mb`, `embeddings.chunk_size` and workbench-scoped `advanced` settings.
The YAML codec preserves unknown extension keys and translates to the runtime types used by the CLI and Desktop.
The optional top-level `memory` field uses `inherit`, `on` or `off`. The shared resolver uses the
live app `memoryEnabled` preference for an omitted or inherited choice, with Off as the default.

Settings, credentials, user skills and installed plugins stay in the application's user data folder;
a workbench keeps only these entries under `<root>/.vera/`:

| Entry | Content |
|---|---|
| `workbench.yaml` | Configuration; parsed with unique keys, saved atomically through the write queue with `yaml` stringify (comments and formatting are not kept) |
| `WORKBENCH.md` | Instructions; the system prompt carries them in `<workbench>` tags, up to the resolved `pinnedContextKiB` Advanced limit in UTF-8 bytes (default 16 KiB) (core `agent/prompt.ts`). Create writes the English template (headings Device under test, Bench setup, Conventions, Known issues) unless the file exists |
| `.veraignore` | Optional, gitignore syntax relative to the root |
| `.gitignore` | Written exclusively on create when missing: `*` with exceptions for `.gitignore`, `workbench.yaml`, `WORKBENCH.md`, `.veraignore` and `skills/` |
| `skills/<name>/` | Workbench [skills](skills.md) |
| `plugins/<id>/` | Workbench-scoped plugin packages ([plugin store](plugins-store.md)) |
| `lock` | `{pid, app, since, token}` of the owning process |
| `vera.db` (+ `-wal`, `-shm`) | [Workbench storage](workbench-storage.md) |
| `cache/extract/<sha256>.json` | Extraction cache, at most 128 MiB per entry (a larger extraction fails processing); entries whose hash no document uses are pruned after an ingest pass (core `knowledge/cache-prune.ts`) |
| `artifacts/<session-id>/` | Session [artifacts](artifacts.md) |
| `attachments/<session-id>/` | Images attached in the composer |
| `downloads/<id>/` | [PDF downloads](pdf-downloads.md) |
| `runs/<run-id>.log`, `.json` | Program run logs and records; the newest Run logs kept (200 by default) are kept ([plugin runner](plugins-runner.md)) |
| `captures/` | Managed Wireshark captures with lineage and provenance files (`05_Software/plugins/wireshark-tshark/src/storage.ts`, [agent tools](agent-tools.md)); PathGuard excludes it from agent file tools |

Workbench.yaml keys beyond those in Public interface: `skills.disabled` and `tools.disabled` (names
hidden from this workbench); `interface.right_panel_tabs`, an ordered unique list of `docs`,
`changes`, `plan`, `bookmarks`, `runs`, `terminal`, `context` (default `docs`, `changes`, `plan`, `terminal`);
`interface.git_status` ([Files Git status](files-git-status.md)); `agent.prompt_role` (one role ID or `none`; `resolvePromptRoles` returns [] or [role] and, while absent, reads the older `agent.prompt_profile`: `core` = no role, `policy` or absent = electronics; REQ-DATA-4e15c1c3, REQ-DATA-975621a4); `agent.environment_context` (boolean, absent = on; `resolveEnvironmentContext`; REQ-DATA-27aa1ed7); `agent.permission_mode` (default `ask`)
and `agent.model` (`null` or `"<providerId>/<modelId>"`); optional `interactive_browser` ([browser runtime](browser-runtime.md)); optional `advanced`, workbench overrides of the Advanced settings whose scopes include `workbench` (shared advanced-settings.ts, [application data](app-data.md)). Only `format`, `id` and `name` (1-80 characters
after trimming) are required; every block has its schema default.

## Public interface

- Edit workbench → Agent and chat → Memory inherits the saved Memory default from App settings → Data & privacy. Its note manager pages and searches the current lease independently of agent enablement. Note updates and deletes carry the rendered revision, and the write permission follows the workbench lock. The reset action is available when the writable workbench has saved notes, confirms the full unfiltered count and immediately clears the saved notes and pending proposals.

- A terminal workbench settings edit can supply a precondition to `updateConfig`. It checks the current on-disk configuration inside the serialized write, before merging the patch. A rejected precondition leaves that configuration untouched.

- A native notification target uses the captured canonical folder and workbench ID. Guarded opens
  require existing initialized storage and validate session membership against the staged database before
  updating recents or publishing the open.
  Already-open targets are checked against the existing database before foreground promotion.

- The live workbench snapshot includes a process-local `indexLease` for its activation. Status
  requests validate that identifier with the workbench id before reading the current Ingester.

- statEntry retains confined physical metadata and supplies a compact rendered capability for recognized document formats from a direct indexed-record lookup: current size/mtime, extraction presence (or needs-OCR PDF pages), status and ignore rules. It reads no complete file and the viewer still verifies source content when opening. [File viewing modes](document-viewer-file-modes.md) owns the mode defaults.
- Workbench configuration has no `privacy` setting. A `privacy` block left in workbench.yaml is kept as
  an unknown extension with no effect; `updateConfig({privacy})` fails INVALID.

- `additional_folders` is a bounded unique list of ordinary absolute paths in format1, default empty. General stages native chooser selections and removals until Save; Cancel discards them and read-only controls cannot mutate them. WorkbenchService retains selected canonical paths by opaque SHA256 identity and applies additions/removals atomically against the current host config, rejecting stale IDs and lists above64 with typed errors. Complete list identities carry their paths as labels and the descriptive renderer config lists every path, while unrelated saves never echo or replace grants. The overview lists complete saved identities. Host live config grants only ordinary read/list/glob/grep/write/edit and run_command cwd; indexing, storage, artifacts and generated outputs keep the main root. Tests: service/schema tests, core additional-folder tool tests, native `tests/e2e/additional-folders.spec.ts`.

- `agent.question_timeout_minutes` is optional or null when off. The config and patch accept whole minutes 1 through 1440. New and Edit Workbench use the same validation and Agent and chat control, and only new questions use a saved timeout change.
- `agent.allowed_commands` is a bounded unique list of conservative literal prefixes in format1. The same list grants plugin program commands in Auto-edit: a prefix such as `git commit` matches a `run_program` call by its program and leading arguments. User approval IPC routes explicit prefix actions to async SessionService.allowCommandApproval (ordinary decideApproval stays synchronous), validates the pending exact command, persists a chosen matching eligible prefix through WorkbenchService.allowCommandPrefix, then rechecks the pending decision. Failed disk writes retain the pending approval. Edit workbench > Agent loads complete authoritative grant identities with their prefixes as labels and removes selected IDs with normal Save/Cancel. Config update applies removal IDs atomically against current exact grants, rejecting stale/mismatched IDs. Unrelated Save preserves all grants rather than echoing event strings. Shared command-prefix schemas reject unsupported/destructive grants; agent tools cannot add them. ApprovalGate uses the live workbench snapshot at consumption. Tests: tests/e2e/command-prefixes.spec.ts, workbench/service.test.ts.

- WorkbenchService recognizes shared built-ins and runtime delegation tools by default when reporting unknown disabled names. Injected host catalogs retain their existing authority.

- plugins.enabled (default []) is the opt-in list of [plugins](plugins-store.md) for this workbench; togglePlugin writes it
  on the write queue like toggleSkill. Both accept a caller's selection guard after reading the current file
  inside that queue. enabledPlugins reads the current config, and ids that are installed neither under
  <userData>/plugins nor in this workbench's .vera/plugins are UNKNOWN_NAME warnings.

- skillCatalog/listSkills/openSkill/saveSkill/toggleSkill admit [skills](skills.md)
  operations against current workbench ID, folder, database lifetime and token. Source
  selects project/.vera or the host userData root. Reads serialize with lifecycle; writes
  use shared admission, exclusive creation and original SHA256 before publication.

- `readBytes(workbenchId,path,offset,length)` serializes a bounded physical byte read with lifecycle,
  using only the active owning folder even in Bypass with additional-folder grants. Its raw Buffer
  includes a fixed64KiB context per side and remains host-only; [File viewing modes](document-viewer-file-modes.md)
  owns the strict IPC, opaque path identities and exact byte protocol. Missing owners fail CONFLICT,
  closed workbenches NOT_FOUND; ignored/binary files are valid. Tests: read-bytes.test.ts and the
  focused service test.

- listFolder/findFiles/readText/statEntry(workbenchId, ...) run the Files tree reads of core
  workbench/tree.ts on the active workbench folder (CONFLICT otherwise). They need no storage,
  so read-only snapshots browse too; the [Files panel](document-viewer-docs-panel.md) owns their contract.

- WorkbenchService owns one writable background Ingester and reindexDocuments;
  close/replacement stops and drains ingest before lock/storage release. Read-only
  snapshots run no ingest. `documentIndexPhase(id, db?)` refuses a different
  workbench ID or supplied database lease. [Knowledge ingest](knowledge-ingest.md)
  owns selection, hashing, metadata/status events and derived invalidation.

- WorkbenchService.inspect(folder) returns the canonical folder, its final segment as suggested name,
  whether .vera/workbench.yaml exists, existing .vera/WORKBENCH.md text or null and the workbench/user
  skills for that folder, without writing. IPC `workbench.inspect`. Without a kept WORKBENCH.md,
  `agentInstructions` is `{ file, text }` of the first usable root file among AGENTS.md, CLAUDE.md,
  QWEN.md, GEMINI.md and .github/copilot-instructions.md (names compared without case, the conventional
  spelling preferred, `file` in its real spelling); a link, a non-file, a file over 128 KiB or one that is
  not UTF-8 is skipped; otherwise null. The text is a draft only: nothing is copied until Create.
- WorkbenchService.scanDocuments(folder), previewDocuments(folder, docs) and relativeFolder(root, picked)
  (core workbench/documents-scan.ts; IPC workbench.scanDocs/previewDocs/relativeFolder). The scan walks at most
  20000 entries and 8 levels without links or ignored paths and returns first-level folders holding PDF, office,
  Markdown, HTML or text documents (.txt, .csv, .tsv) with per-kind counts and bytes (names and counts only). The preview runs
  the indexer's selectDocuments() itself (ignore policy, kinds, ordinary files, maxFileMB), so its files/bytes equal
  the indexed volume; its only bound is PREVIEW_TIME_LIMIT_MS (5 s, `truncated` exactly when it stopped the count).
  It returns the count guard (documentGuard over docs.maxFiles; the active workbench's own folder applies its Index
  anyway approval). Modern office files count as documents and only matched legacy .doc/.ppt/.xls and RTF files count
  as not indexed (officePending, via selectDocuments' `unindexed` hook); `~$` Office owner files are neither.
  relativeFolder returns a forward-slash path inside the root (an alias above the root is accepted) and DENIED for the root, outside, ignored or linked folders, including links looping back to the root. Generated include patterns use documentFolderPattern() (bracket-escaped, leading '!' as @(!)); documentPatternFolder() reads literal ones back.
- WorkbenchService.locate(folder) returns the canonical folder open uses (INVALID relative, NOT_FOUND missing)
  without opening it; Desktop matches open requests to workbench runtimes by it.
- WorkbenchService.create(existingAbsoluteFolder,name,{config?,instructions?}), open(folder), close().
  create merges the optional patch (name excluded) over defaults and validates it before any write
  (INVALID leaves no workbench.yaml); WORKBENCH.md gets the given instructions or the template, and an
  existing WORKBENCH.md is kept. The CLI calls the two-argument form. Snapshots contain
  canonical folder/config/readOnly/warnings; invalid YAML reports line/column, invalid configuration
  reports path/line, and any format other than 1 reports CONFIG_INVALID at path format before runtime writes.
- Core-only getSnapshot supplies a detached current snapshot and assertSessionWritable immediately checks ordinary lock paths plus the owned pid/token before session database changes. Desktop main keeps one WorkbenchService instance per open workbench runtime (main/workbench-runtimes.ts): the foreground runtime is the workbench the window shows; a previous foreground with owned session work (queued operations, turns, undecided approvals, compaction) stays open in the background with its own lock, database, write queue, ingest and grants, and is released (sessions drained, program runs of its folder stopped, workbench closed) when that work settles, or at once when it is idle. Opening the current folder reopens it in place without draining its sessions, and opening a background folder brings its runtime back; a failed open or create changes no runtime; Close releases only the foreground; app exit closes the sessions of every runtime, then every workbench. A failed release is logged and the runtime stays retained for the exit drain. Session requests and subscriptions reach the runtime that holds their session whatever the foreground ([Sessions](sessions.md)); a foreground change clears no subscription, and the registry's `changed` option fires after each lifecycle change and settled release.
- Core-only getWriteQueue supplies the shared queue for application config/pinned saves and every session write. File saves validate ownership/current state inside their queue callback; close and replacement drain admitted writes before storage disposal.
- Core-only getDatabase supplies owned writable SQLite or a live-owner read-only snapshot. Open acquires
  the lock (or falls back to read-only), then openDb checks the schema before any database or recents
  write; an INVALID/CONFLICT database releases the newly taken lock. Failed replacement preparation closes its handle
  and releases the new token while retaining the previous workbench. Close/successful switches dispose handles.
  Closing an owned workbench rejects redirected runtime directories before draining the ingester.
  Owned release checkpoints under the token guard before unlink; failed unlink retains usable storage.
  Disposal after release or ownership loss preserves source bytes through writer-first/read-only-last close.
- Host-only readConfig queues one confined current disk read/parse, validates format/schema and unchanged identity, and refreshes snapshot config without recomputing catalog warnings. getConfig shares that refresh and retains ordinary skill/plugin warnings. Invalid data, changed identity, redirected paths and closed state retain INVALID/CONFLICT/DENIED/NOT_FOUND errors and leave the snapshot unchanged. Review uses readConfig before pinned context; metadata uses the snapshot. Tests: service.test.ts and desktop main/plan-review-boundary.test.ts (real service composition); only the file-symlink confinement probe is Linux-only on the documented unprivileged Windows host.
- Config get/update deep-merges known mutable fields with current disk data, retains unknown keys,
  and fixes id/format. Pinned get/update retains full UTF-8 text and reports when it exceeds that workbench's saved instruction limit.
- Registry retrieval/removal/pinning retains application settings entries until explicit removal; folder existence derives missing state.
  Reopen refreshes known metadata.
- files(query) returns up to50 slash-separated relative ordinary-file paths, case-insensitive substring
  matches. createIgnoreRules applies case-insensitive permanent .vera/.git/node_modules segments before project-relative rules from .vera/.veraignore;
  given createGitignoreRules (root and nested .gitignore, deepest decisive level first, read lazily), it decides each folder above an entry, then the entry:
  permanent, then .veraignore (ignored wins; a negation that re-includes a folder .gitignore drops re-includes its contents), then .gitignore
  (REQ-FUNC-2336bfd2). Shared docs.gitignore (default true, format 1) switches the .gitignore part for indexing, the documentation
  scan/preview (workbench.scanDocs/previewDocs carry `gitignore`) and the Files tab; the agent PathGuard, files(query) and
  relativeFolder keep .veraignore only (REQ-FUNC-eade110e, REQ-UX-adae0c2f).
- Shared docs.include defaults to `["docs/**"]` (shared/workbench.ts).
- Shared docs.maxFileMB (optional positive MB of at most 500, 1 MB = 1 MiB; the PDF/Office size limit, 100 MiB when unset) and docs.maxFiles (positive integer,
  default 10000) stay at format 1; a patch maxFileMB null removes it, and invalid values fail
  workbenchSchema/workbenchPatchSchema (REQ-DATA-9fd427f1, REQ-DATA-3bae7e69). maxFiles is the
  count guard limit that [knowledge ingest](knowledge-ingest.md) enforces (above it nothing is indexed
  until Index anyway). Text files have their own Advanced limit `textFileMB` (1-64, default 20 MiB). Documents & RAG shows "Maximum file size (MB)" and
  "Maximum indexed files" as text fields parsed in components/workbench-documents.tsx (empty size =
  unset; invalid text puts NaN in the draft, marks the field with an alert, and workbenchDocsSchema
  keeps editor Save and New Workbench Create disabled) (REQ-UX-b189ed46, REQ-UX-4c2257b2). The
  documentation preview applies the same size limits as the indexer selection.
- Shared workbenchSchema/configWarnings/mergeWorkbench/workbenchTemplate supply format1 defaults,
  passthrough extensions, unresolved disabled-name warnings and the specified English pinned template.
- Native app.chooseFolder uses Electron dialog; instrumented compilation accepts VERA_TEST_DIALOG_PATH.
  Release emission eliminates the override. All lifecycle/config/pinned/recent/files channels are strict.
- WorkbenchEvent opened/closed/config.changed envelopes filter by wb_ id and clean up independently.

- readDocuments/listDocuments/searchDocuments/openDocument serialize scoped reads against close/switch, check exact active identity and current writable ownership, and expose protected read-only snapshots. Docs keyword hits verify current source/extraction bounds once per path and reject changed index epochs. Optional reindexDocuments(workbenchId) rejects foreign identity before admitting ingest. [Document viewer](document-viewer.md) owns content resolution.
- Embeddings config validates its local model against the shared registry (BGE Small EN v1.5 by default, E5 Small also accepted) and stores character chunk size and overlap. An unknown model ID makes the configuration invalid. The retrieval section stores the agent's search_docs defaults: results (1-20, default 8) and mode (hybrid/keyword/semantic, default hybrid), edited under Indexing on the creation and editor pages (REQ-DATA-4992f40c, REQ-UX-d048dbdd). The ingest fingerprint rebuilds derived rows after configuration changes, including reopen; pending old-configuration results are discarded. See [document extraction](document-extraction.md).
- `chat.detail` (`verbose`, `normal`, `minimal`, default `normal`) stays at format 1: shared schema/patch/merge/warnings recognize chat, and main configuration events carry the protocol enum and extensions as validated. It controls renderer presentation only ([Chat UI](chat-ui.md)); full session history remains available. Tests: shared workbench tests, core service reopen tests.

## Invariants

- Core remains Electron-agnostic; renderer uses shared IPC only. Management paths and traversed
  directories reject symlinks/junction redirection. Completion skips links and permanently ignored roots.
- Create publishes configuration exclusively, retains existing user content and adds metadata only inside .vera.
- YAML format1 supports JSON-compatible extension values. Non-finite numbers/circular aliases are
  refused without rewriting source. An invalid format or changed identity blocks user saves.
- One service serializes operations and holds an exclusive local IPC guard throughout writable ownership.
  A held guard yields read-only without changing runtime files. An unowned lock file can be reclaimed
  when its PID has been reused. Windows named pipes and Linux abstract Unix sockets release on crash.
  Every reopen reassesses ownership; matching owned tokens survive.
- Locks hold pid/app/since and unique ownership token. Writes recheck ownership and recreate a missing
  lock with the same token while the guard is held and the metadata directory is unchanged. Close
  releases only its matching lock. A failed replacement/recent save retains the preceding workbench and cleans
  newly acquired ownership. Confirmed config saves publish events; observer errors cannot undo saves.
- A workbench folder that resolves to a UNC path, a mapped drive included, warns that network shares are
  unsupported. .vera/WORKBENCH.md text is user data.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Format/extensions/validation | shared workbench.ts, core parseConfig | shared/core workbench tests |
| Warning-free review config versus ordinary warnings | WorkbenchService.readConfig/getConfig; desktop SessionsHost.run | service.test.ts; main/plan-review{,-boundary}.test.ts |
| Lifecycle/ownership/failure | core WorkbenchService | service.test.ts, native live lock acceptance |
| Desktop runtime retention/release | main/workbench-runtimes.ts, main/sessions.ts | workbench-runtimes.test.ts, workbench-runtimes.replay.test.ts, tests/e2e/workbench-runtimes.spec.ts |
| Recents/order | WorkbenchService, SettingsService, shared ordering.ts, workbench-navigation.tsx | service/settings/ordering tests, workspace.test.ts, deleted-recent and sidebar-order E2E |
| Ignore/completion | createIgnoreRules, WorkbenchService.files | confined completion tests |
| Dialog instrumentation | main/index.ts | actual build-mode.test.ts, instrumented native picker |

## Key behaviors

- REQ-DATA-85139c56 — format 1 validation, JSON-compatible extensions and location errors.
- REQ-FUNC-adf92ecb — non-destructive creation and shared template.
- REQ-REL-bcb6fb23 — live/stale ownership and token-aware close.
- REQ-DATA-d7ced6a1 — confirmed atomic config/pinned saves and extension retention.
- REQ-FUNC-bfd14725 — confined bounded ignored-path completion.
- REQ-DATA-dfbfac7c — persisted recent lifecycle and derived missing state.
- REQ-FUNC-81ce68df — non-writing folder inspection.
- REQ-FUNC-edbecac8 / REQ-FUNC-fb33bffd — agent instructions file found by inspection, and the files it skips.
- REQ-FUNC-3815bacc / REQ-FUNC-38107da8 — create with initial configuration; invalid draft rejected before writes.
- REQ-FUNC-4ee03ca8 / REQ-FUNC-ad5868a2 / REQ-FUNC-817bbf83 / REQ-FUNC-03b73d56 — bounded documentation scan, selection preview with its count guard and in-workbench relative folders.
- REQ-TEST-6a6c266d — compiled instrumented picker and release exclusion.
- REQ-FUNC-db6bacf7 / REQ-FUNC-4747d310 — a busy previous workbench finishes its turns in the background while the shown one runs its own.
- REQ-FUNC-0dfa01fd / REQ-FUNC-0278c7ba / REQ-REL-b10ee7aa — idle and settled release, reopen in place, failed open changes nothing.
- REQ-FUNC-4af886f8 / REQ-REL-436f00da — Close releases only the foreground; exit closes every runtime.

## Files

All paths below are relative to05_Software.

- src/libraries/shared/src/workbench.ts and workbench.test.ts — format/warnings/template/merge.
- src/libraries/shared/src/{ipc,events,settings}.ts — channels/events/recent metadata.
- src/libraries/core/src/workbench/{service,ignore,guard}.ts and service.test.ts/guard.test.ts — lifecycle/ownership/saves/completion.
- src/libraries/core/src/workbench/tree.ts and tree.test.ts — confined Files tree listing, find, text read and properties.
- src/libraries/core/src/{ports,index}.ts — WorkbenchHost and public exports.
- src/libraries/core/package.json and package-lock.json — exact yaml/ulid/ignore pins.
- src/apps/desktop/src/main/index.ts — service wiring, native picker, handlers and shutdown.
- src/apps/desktop/src/main/workbench-runtimes.ts with workbench-runtimes.test.ts (scripted runtimes) and
  workbench-runtimes.replay.test.ts (real services, held replay turn) — foreground and background runtimes. Chat import and each run of a [scheduled task](scheduled-tasks.md) hold a lease guarded by `sameWorkbench` (folder, workbench ID, writable), use the normal session service of that runtime, and release it afterwards without promoting it. Opening a closed workbench this way still updates its entry in the recent workbenches.
- tests/e2e/workbench-runtimes.spec.ts — native A/B replay turns across navigation.
- src/apps/desktop/src/preload/bridge.ts and bridge.test.ts — scoped subscriptions.
- src/apps/desktop/src/renderer/api/{ipc,subscriptions}.ts — validated API subscriptions.
- src/apps/desktop/src/renderer/mocks/mockApi.ts and mockApi.test.ts — contract fixtures.
- tests/fixtures/workbenches/demo-board/ — fictional board, notes, pinout and boot capture.
- tests/e2e/workbench.spec.ts, tests/e2e/mock.spec.ts, tests/tooling/build-mode.test.ts — acceptance and release hook regression.
