# IPC boundary

## Routing

Select for defineChannel, VeraError, app.info, window.vera, vera:invoke, vera:event,
settings.changed, subscriptions, 50ms coalescing and renderer API/mock behavior.
Start with shared src/ipc.ts and desktop src/main/ipc-router.ts under 05_Software.
Focused tests are ipc-router.test.ts, preload/bridge.test.ts and main/events.test.ts.
Native window/security/state belongs to [desktop-shell](desktop-shell.md);
compiler and acceptance commands belong to [software-tooling](software-tooling.md).

[Verification fixtures](demo-onboarding.md) routes the fictional board corpus and PDF sources under tests/fixtures, used by isolated tests and evaluation/smoke harnesses.

## Purpose and boundaries

Shared owns schemas and inferred request/response/event types. Main authorizes and dispatches
calls, reads native app metadata and emits application events. Preload validates the transport
and exposes invoke/subscribe; renderer api selects ipcApi or in-memory mockApi.
React reads metadata and settings through TanStack Query, applies confirmed preference snapshots, invalidates settings on app events and translates catalog labels and structured errors through i18next.

createDeltaCoalescer is a separately tested utility whose callers supply merge policy and flush ordering.

## Transport

- Three Electron channels carry the contract: `vera:invoke` (every call), `vera:subscription` (session subscribe and unsubscribe) and `vera:event` (main to renderer).
- Channels are named `namespace.method`. Namespaces: `app`, `window`, `workbench`, `session`, `chatImport`, `docs`, `git`, `indexer`, `downloads`, `skills`, `plugins`, `pluginCredentials`, `runs`, `schedule`, `terminal`, `commands`, `providers`, `web`, `browser`, `parts`, `wireshark`, `dictation`, `notificationSounds`, `artifacts`, `changes`, `diagnostics`, `help`, `update`.
- Channels documented on their owner pages: `session.question.answer`, `session.compact`, `session.context.prompt`, `session.revision`, `session.sizes`, `session.advanced.set` ([sessions](sessions.md)); `session.plan.*` ([plan](plan.md)); `plugins.*` catalog/review/provision ([plugin catalog](plugins-catalog.md), [plugins UI](plugins-ui.md)); `runs.*` ([plugin runner](plugins-runner.md)); `pluginCredentials.*` ([plugin configuration](plugins-configuration.md)); `parts.access.*` ([parts search](parts-search.md)); `help.*` ([help](help.md)); `terminal.*` ([terminals](terminals.md)).
- A `VeraError` carries a `code`, an i18n `messageKey` (`errors.<code>` by default) and optional string or number `params` (`shared/src/errors.ts`).
- Events travel as `{ topic, id, seq?, subscriptionId?, event }`, validated by `eventEnvelopeSchema` on both sides. A session subscriber first receives the persisted events after `sinceSeq`, then live ones. App and workbench events are broadcast on `vera:event` and filtered in the preload.

## Plugin authoring controls

Shared channels include strict `plugins.promote {id,sha256}` and `plugins.export {id,sha256}`.
They are available only through the authorized renderer bridge; they are not agent tools. Promotion
returns the installed summary; export returns the native save path or null on cancellation.
Session approval event/state variants include `plugin_install`, with its full manifest review in
`diff`, the draft path and exact request digest. It never receives a mode-only decision or mode-switch
shortcut. Existing persisted event format remains 1.

## Public interface

- `git.diff` accepts the active workbench ID and index lease, a Files Display identity, and a staged or unstaged comparison. Main validates ownership and scope before projecting a bounded patch or content-free notice. See [Files Git status](files-git-status.md).

- `docs.status` validates a workbench id and process-local activation lease. Snapshot and
  `index.status` events carry the same scope, ordered revision and measured counts.
  Count-guard folder paths are verbatim on both delivery routes.

- `providers.presets.discover` accepts registry IDs and optional draft or matching saved connection
  identity. Its strict result carries IDs, a manual-entry reason or a structured provider error.
  Provider writes enter through the dedicated save and remove channels. `providers.minimaxQuota` takes
  a saved custom ID plus a transient observation UUID and returns only typed windows or a generic failure. `provider.quota.changed` carries
  the invalidated custom ID without credential metadata (see [Providers](providers.md)).
- `providers.openaiRateLimits` accepts only a native OpenAI model reference and returns a strict
  nullable normalized snapshot with no wire headers or credential metadata. The corresponding app
  event `provider.openaiRateLimits.changed` carries only the model reference for a snapshot
  refresh, or no model when a credential change invalidates every observation.
- `dictation.get` and `dictation.change` return verified installation summaries, progress and
  effective selection. `dictation.installFile` and `browser.runtime.installFile` carry no path: Desktop
  main opens the file picker, and instrumented builds read `VERA_TEST_COMPONENT_FILE` instead. Requests carry a catalog model id or spoken-language code. The trust
  boundary and mock operate on schemas in shared/src/dictation.ts. The capture channels admit,
  acknowledge, submit and cancel a UUID-scoped job. The preload checks the opening gesture and
  validates packed PCM before dispatch. [Dictation](dictation.md)
  owns model paths and storage.

- Browser settings and runtime IPC expose typed availability, installation progress, cancellation and removal. Session browser channels take a strict workbench/session pair. Main rechecks the current owner and opt-ins and accepts origin grants only through trusted renderer IPC. Snapshots and errors are structured browser state and codes. [Desktop browser runtime](browser-runtime.md) owns the policy.

- `session.image.attach` accepts a workbench/session pair and either bounded base64 file bytes or an existing workbench path. It returns a durable relative path, a display name and a bounded PNG thumbnail. `session.image.capability` resolves image support for the same effective model as dispatch, with catalog I/O outside the session queue.

Strict `terminal.*` user channels bind UUID terminal IDs to the current workbench, fix creation cwd
in main and bound input/dimensions/output. Core receives only a read/publish port, never user IPC
methods. [User terminals](terminals.md) owns consent, lifecycle and focused terminal IPC tests.

- session.approval.decide accepts optional commandPrefix only for an approved decision without switchToAutoEdit. Shared eligibility validation precedes core exact pending-request and prefix-boundary validation; only the host persists it. No run_command model argument accepts grants. Execution reads the authoritative host snapshot. workbench.commandPrefixes.list returns every grant as a SHA256 identity with its prefix as the label, bound to the requested workbenchId. Config update accepts optional removeCommandPrefixes IDs with the expected workbenchId; it rejects simultaneous grant replacement/removal and stale IDs. The editor removes grants by ID, never by label text.

- `session.bookmarks.remove` accepts exactly `{ sessionId, messageIds }` (1-10000 IDs of 1-200 characters) or `{ sessionId, all: true }` and returns {}; main routes it to SessionService.removeBookmarks without program preparation.
- `session.bookmark` requires a valid sessionId, 1-200-character messageId and explicit boolean bookmarked, rejects extra/missing fields and returns {}. Main uses SessionsHost.run without program preparation; core checks session/user ownership, archive and writable state. Preload derives permission from the shared channel map and mock sessions mirrors the mutation. Existing generic localized INVALID/DENIED errors cover refusals.
- `session.branch` accepts exactly `{ sessionId, beforeTurnId, takeMessage }` (a turn ID of 1-200 characters or `null` for the end) and returns the new session's summary and `draft` (`{ text, images }` or `null`). Main runs it with `router.inSession` and the purpose `metadata`, so no program is prepared; core checks the session, the turn and the writable state (REQ-FUNC-9e01448a).

downloads.list/open are strict workbench-scoped channels; open takes only a UUID identifier, never an arbitrary path or external-launch option. Download approval events require source/budget and reject invented text diffs/byte counts. See [PDF downloads](pdf-downloads.md).


- session.create accepts optional boolean reuseEmpty for the New session command. Response remains SessionSummary; main validates current workbenchId before forwarding the opt-in flag. Core owns transactional reuse and mock mirrors it. Existing callers omitting the flag retain explicit creation.

- session.item.detail takes sessionId, itemId (1-200 chars) and field preview/args/diff and returns `{ text }`: the full text of one field that session.get and live session events carry as an excerpt (`truncated` sizes). Main returns the text as stored; core reads only that item's stored event and answers NOT_FOUND for an unknown item, a field the item lacks, or a session outside the open workbench.

- `wireshark.openFrame` accepts a session ID, completed message ID, opaque capture citation and optional bounded display filter. Main routes through the owning session and checks the active workbench again before launching. The renderer receives `{ filterAdjusted }` or a localized diagnostic.

- session.reasoning.get takes sessionId and accepts an optional draft model override, as does session.image.capability. session.reasoning.set takes sessionId/modelRef/reasoning (nullable for Default). Reasoning calls return strict modelRef/options/selected metadata. session.send accepts optional model/reasoning configuration for a fresh turn. Main delegates to the owned session. Preload derives channel authorization from shared contracts; mocks mirror provider profiles and session events.
- session.localFile.open takes the workbench, session and a normalized ordinary local path. Main checks exact ownership, live additional-folder grants and protected paths. PathGuard refuses ignored paths and filesystem redirects. HTML requires native confirmation of the canonical target and revalidation before the shell handoff. CAD models open in the FreeCAD that the enabled plugin found; other allowlisted documents, and models without FreeCAD, open through their default application; other file types are revealed.

- session.archive.set requires an exact sessionId and boolean archived, rejects
  extra/missing fields and returns a sanitized SessionSummary. Main delegates to
  the owned SessionService lifecycle with idle/writable guards; preload derives
  the allowlist from channels and the mock mirrors the metadata mutation.

- session.move takes {workbenchId, sessionId, offset: -1 | 1} and returns {}; main requires an
  open workbench (CONFLICT) and a listed non-archived session (NOT_FOUND). workbench.recent accepts move {folder, offset}. The mock mirrors both orders.


- window.menu is a strict fixed-role request with menu=file/edit/view/help and bounded
  integer x/y popup coordinates. The exact main-frame authorization protects native dispatch;
  main constructs role templates and clamps coordinates. No supplied templates, URLs or
  commands are accepted. Browser mock acknowledges this native-only operation.


Strict update.get/check/download/restart/quitWithoutInstalling/openRelease channels and update.available/update.changed
AppEvents use shared updates.ts; [updates](updates.md) owns their lifecycle/capability gates.

- plugins.list/install/uninstall/toggle use strict optional workbenchId, absolute install path and plugin id
  contracts; see [plugin store](plugins-store.md).
- skills.list/open/create/save/toggle use strict workbenchId/source/name contracts;
  save requires original content SHA256. Main authorizes the existing exact frame
  before WorkbenchService lifecycle/ownership checks. [Skills](skills.md) owns content.

- `docs.readBytes` adds a strict workbench-owned opaque path, nonnegative safe offset and1..1048576
  length with safe end arithmetic. Its strict reply supplies original offset/physical size and bounded
  base64 bytes with Display-safe path metadata. Shared schemas reject extra fields and malformed or
  oversized data; preload derives the allowlist from channels. [Document viewer](document-viewer.md)
  owns opaque identities/confinement. Ordinary text and large-file navigation consume it. Verified large-text sources add an optional sealed
  revision; strict replies echo it with bounded, increasing original lineEnds. The host compares exact
  verified revision before publication. docs.open compacts verified
  text above5MiB to empty lines plus byteSource metadata while preserving ref/snippet/range; its schema
  validates bounds against original source line count. Exact contract: specs/REQ-FUNC-ed0b45c5.md.

- docs.reindex accepts an optional workbenchId and failedOnly and returns an empty response with workbench ownership checks. docs.list/search/open require exact workbenchId and return scoped typed records/results/content. Open accepts an indexed path, document ref, or session/message citation; host provenance and current guarded source checks precede disclosure. [Document viewer](document-viewer.md) owns these reads.
  Workbench index.progress/index.document transport batch counters and typed
  records/removals; main projects paths through Display identities while retaining enums/hashes/counts.
  docs.tree/find/read/stat (exact workbenchId; folder entries, name matches, a text view and
  entry properties of the Files tree; tree entries carry `ignored`) are confined by core
  workbench/tree.ts; docs.openers {} -> {apps}, docs.openWith {workbenchId,path,app},
  docs.reveal {workbenchId,path}, docs.copyPath {workbenchId,path,form}, docs.systemApps
  {workbenchId,path} -> {apps:[{id,name}]} and docs.openSystemApp {workbenchId,path,app} -> {}
  reach the OS only after core `locateEntry` (TASK-eae3a69e, TASK-c49f03d5, main/openers.ts).
  index.volume and docs.volume ({workbenchId} -> {workbenchId, volume|null, guard|null}) carry
  counters; the guard's folder paths (index.guard and docs.volume) pass through main
  publicGuard. docs.approve {workbenchId, files: positive integer} -> {} records "Index anyway"
  (TASK-4321c06b). App event indexer.status {state} and the strict empty
  channels indexer.status -> {state} and indexer.restart -> {} belong to the
  [indexer process](indexer-process.md).
  [Knowledge ingest](knowledge-ingest.md) owns their lifecycle and persistence.

- Shared defineChannel, channels, Channel, Request, Response, VeraError and VeraBridge.
- `git.status` and its workbench event carry the Files view ID and active lease. Desktop main owns the typed operations and [Display presentation](files-git-status.md).
- `git.commitTips` takes the active Files scope; `git.commitChanges` adds two issued UUIDs for the base and target. The shared `git.branchPatch` request uses only the review UUID and row, never caller-provided revisions or paths.
- providers.list/save/remove/models/test use strict public projections and key-bearing write requests; [Providers](providers.md) owns main-only values, consent, configuration and bounded hints.
- providers.models returns text and image input modalities as part of each model's capabilities. Custom providers.list/save carry the optional imageModels list of enabled IDs per connection. `providers.image.capability` resolves a validated workbench draft model reference (or the application default) and returns its image capability through the main gateway.
- providers.chatgpt.login/cancel/status/logout use strict metadata and guarded manualCode/promptId requests. app.openExternal requires confirmed:true and HTTP(S); main further confines OAuth to the pinned auth page. [Providers](providers.md) owns secret isolation and lifecycle.
- app.info accepts a strict empty object and returns name/version/platform/arch/portable/locale/systemLocale,
  compiled testBuild, signing (signed/unsigned/not-applicable) and optional runtime (electron/chrome/node/v8 versions). [Native packaging](native-packaging.md)
  owns the immutable identity and signature acceptance; transport/preload/mock retain the strict schema.
- vera:invoke returns a validated success/error envelope; window.vera.invoke resolves the value
  or rejects a plain VeraError. Plain error objects retain fields across contextBridge.
- `session.capacity {}` returns `{active, limit}`: turns running across every open workbench and the Concurrent turns limit (`active` may exceed a lowered limit). AppEvent `session.capacity {active, limit}` follows every admission, release and changed limit. A send refused at the limit fails with VeraError `TURN_LIMIT` (`params.limit`); the browser mock mirrors the count, the refusal and the event, ignoring its seeded streaming fixture.
- subscribe('app', on) receives AppEvent settings.changed and returns idempotent unsubscribe. AppEvent `session.activity` (no payload) tells the renderer to read `session.activity {}`, which returns every open workbench runtime `{workbenchId,name,folder,foreground,sessions:[{id,title,status running|awaiting_approval,pendingQuestionId?,pendingPlanDecision?}]}`, the shown one first, titles verbatim ([Sessions](sessions.md) owns routing and activity). The browser mock lists only the shown workbench and emits the event when a turn starts or ends, an approval is requested or decided, or a title or status changes.
- subscribe('workbench', wbId, on) filters every validated workbench event by id: opened, closed, config.changed, index.*, git.status, git.status.checked, terminal.output.changed and session.delegations.changed.
- app.chooseFolder and workbench.create/open/close/recent/config.get/config.update/pinned.get/
  pinned.update/files have strict requests/responses; configuration objects retain extensions.
  config.get includes optional folder/readOnly metadata for renderer reload. [Workbench](workbench.md) owns lifecycle semantics.
- emitAppEvent sends validated app/workbench/session envelopes on vera:event to the current live window. rendererEvent gives session message images their identities, session events are bounded like the snapshot, and other envelopes pass as validated. Provider rate-limit errors in live events and loaded transcripts can carry a bounded HTTP Retry-After value.
- artifacts.list/open/reveal/export use strict shared metadata/content schemas and current SessionsHost lifetime; [Artifacts](artifacts.md) owns verified files, native save cancellation and reveal/export.
- changes.list/get use strict summary/detail schemas and current SessionsHost recovery/lifetime. Main passes path/diff, IDs, dates and counts through as stored. app.revealPath accepts a workbench-relative path, validates canonical confinement/ordinary existence and calls native shell; [Changes](changes.md) owns behavior and proof.
- app.openPath({path}) opens a workbench document with the OS default application: main refuses any extension outside shared `externalDocumentExtensions` (DENIED) before the filesystem is touched, then applies the same PathGuard/ordinary-file/identity checks as reveal (DENIED, NOT_FOUND) and checks the allowlist again on the resolved file, since a link or short name may resolve to a script; an OS failure is INTERNAL with `documents.noProgram` (REQ-FUNC-d37a2092, REQ-SEC-33b98d33, REQ-REL-85ae1f66).
- docs.freecad({workbenchId}) says whether the enabled FreeCAD plugin of the open workbench found FreeCAD. docs.openInFreecad({workbenchId, path}) starts its window program detached with `--single-instance` and the checked path; another type is INVALID before the lookup, a missing FreeCAD NOT_FOUND with `documents.freecadMissing` (REQ-FUNC-b93a399c).
- todo.updated and session snapshot todos use shared bounded list validation; core persists optional todo IDs and text as given; Plan consumes the existing snapshot/subscription channels. [Plan](plan.md) owns whole replacement and icons.
- Desktop `session.list` includes optional child parent ID, latest turn ID and status. The workbench-scoped `session.delegations.changed` refreshes after commit and the heartbeat recovers missed notifications. Trusted `session.mode.set` requires acknowledgement on a switch to Bypass. `app.settings.delegatedFullAccess.set` requires acknowledgement to enable delegated Full Access and writes the profile policy through SettingsService. Model tool schemas have no access to either setter.
- Trusted `session.view.set` records a shown session only if its folder, workbench ID and owning session match the verified foreground workbench. Main uses that signal to determine away eligibility for tagged plan questions. Notification activation still carries the exact pending question identity.
- `session.notification.clicked` sends an opaque UUID to the current trusted renderer.
  `session.notification.open` redeems that UUID once in the same process and returns a verified
  workbench and session, with the exact question ID when it still needs an answer. A stale token
  returns null. The request accepts only the UUID.
- `session.activity` projects live operational groups used by the sidebar and Activity. `session.activity.unread`
  supplies up to 100 main-process markers. `session.activity.open` verifies canonical folder, workbench
  ID and session membership before promoting the owner, returns null for an unavailable target, and
  acknowledges the selected marker after a successful open. `session.activity.readAll` clears the
  marker store. The app activity event refreshes both queries.
- `schedule.*` serves the [Scheduled tasks page](scheduled-tasks.md); the app event `schedule.changed` refreshes it.
- session.list/create/get/rename/delete/send/stop/model.set/mode.set/approval.decide use strict shared contracts. subscribe('session',id,sinceSeq,on) registers its listener before vera:subscription control; control authorizes the same current main frame, validates requests and caps active subscriptions at 128 per workbench runtime (BUSY above). Replay/live envelopes bind subscriptionId; unsubscribe and navigation/window/lifecycle cleanup release core listener and transport timers. [Sessions](sessions.md) owns persistence/recovery.
- `session.send` accepts an optional `images` path array of up to 32 entries, within the Images per message limit (default 8), and requires text or at least one image. `message.user`, `message.queued` and user snapshot items carry the optional array. Main gives those image paths their Display identities and passes text, IDs, pending state and timestamps through. The service returns localized `IMAGE_FORMAT` and `IMAGE_TOO_LARGE` errors for invalid types and oversized sources.
- session.approval.decide validates ses_/apv_ ULIDs, lowercase SHA256, approved/denied and approved-only switchToAutoEdit; main forwards to the live SessionService. session.mode.set stays available during active turns and read-only aborts waits. shared/approval-ipc.test.ts and tests/e2e/approvals.spec.ts cover strict values and real exact decisions.
- Session list/get and mutation summaries carry titles and user fields verbatim. Mock sessions bind delayed responses to their originating workbench and drain aborted turns before switches/close.
- session.search validates trimmed1..1000 character query; session.export validates session ID and md/json enum, returns exported boolean. Both dispatch through existing exact-frame authorization and serial SessionsHost; renderer supplies no filesystem path. Main exports the stored events as recorded through the existing native export destination guard.
- `chatImport.list` exposes metadata and opaque selection handles. `chatImport.chooseSource` takes a provider and uses the native folder picker. `chatImport.import` accepts a known workbench key and a bounded list of conversation handles. Main rechecks destination ownership and the source file identity before reading chosen transcripts; the renderer supplies no source file paths.
- createDeltaCoalescer takes key/merge/emit functions, batches for 50ms, flushes explicitly before
  terminal events and cancels pending values on dispose.
- VeraApi adds getAppInfo/getSettings/updateSettings to VeraBridge; VITE_API=mock selects mockApi during compilation.
- app.settings.get({}) and app.settings.update(patch) return {settings}.
  [Application data](app-data.md) owns schema defaults, validation and persistence semantics.

`docs.imageThumbnail` returns a Display-safe label and public path for the current workbench, plus an optional bounded PNG and detected raster format. Main reads confined byte windows at one file revision, caps the source at 20 MiB, and applies the active Display byte policy before decoding. A persisted lexical alias keeps its spelling in the label and uses the normalized workbench path for reading and viewer activation. Desktop snapshots and live events project image paths as workbench-scoped Display identities. A desktop resend resolves those identities back to the underlying paths used by durable rows, exports and provider projections.

- `session.memory.pending` and `session.memory.decide` take workbench and session identity and route to the exact live service without waiting for turn preparation. Pending returns the canonical displayed draft and the previous version. Decide matches a single-use proposal UUID, revalidates the draft and revision, and can return an already committed matching receipt. Durable `memory.proposed` and `memory.settled` events carry identity and outcome metadata.
- `workbench.memory.*` management requests identify the foreground workbench and its index lease. Lists use bounded server-side pages and report the full note count alongside the match count. Detail returns note content verbatim. Updates and deletes check the note revision. Reset requires the workbench lock and the confirmed count of all notes. Source navigation resolves the current note's session from the same database.

## Invariants

- Only the current live own WebContents main frame at the configured exact renderer URL dispatches.
  Foreign, missing or detached frames return DENIED.
- Unknown/prototype channel names return NOT_FOUND; invalid requests return INVALID before dispatch.
- Authorized, valid invokes and session subscriptions wait for the settled credential load (`ready`) before
  dispatch, so every response sees the loaded credentials (REQ-SEC-613bf976). Unauthorized invokes are denied
  without waiting; a subscription call is authorized after the wait.
- Invalid responses and unknown handler failures return logged INTERNAL, a handler failure to reach a network service logged OFFLINE; logs carry channel/category.
- Shared's sole runtime dependency is zod; Vite resolves the source entrypoint and sandbox preload bundles the shared schemas as CommonJS.
- Events validate topic/id/seq/payload and callbacks receive only event data.
- Each subscription owns its listener; unsubscribe removes it once.
- Coalescing preserves first-key insertion order; caller merge policies own text/update semantics.
- App metadata portable reports the effective executable-adjacent regular vera.portable marker decision.
- Changed settings saves emit settings.changed after persistence; the event carries no fields. Settings are never read-only.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Channel/schema/type contract | shared src/ipc.ts | bridge.test.ts type assertions and router tests |
| Authorization/errors/dispatch | main/ipc-router.ts | ipc-router.test.ts; foreign renderer acceptance |
| Event lifecycle/batching | shared events.ts; main/events.ts; preload/bridge.ts | events.test.ts; bridge.test.ts; subscription acceptance |
| Metadata and mock parity | main/app-info.ts; renderer api/ and mocks/ | Electron shell and browser mock acceptance |
| UI query/error translations | renderer hooks/use-preferences.ts, components/error-message.tsx, i18n.ts, locales/ | mock.spec.ts |

## Key behaviors

- REQ-FUNC-17dfdd16 — schema-derived channel contracts.
- REQ-SEC-744eb0a2 — own live main-frame authorization.
- REQ-FUNC-f3dfc04e — strict request validation before dispatch.
- REQ-REL-477c1921 — structured and sanitized failures.
- REQ-FUNC-c43658e9 — validated application event lifecycle.
- REQ-NFR-b8df2592 — keyed 50ms delta coalescing and cleanup.
- REQ-UX-6340c035 — metadata home through Query and translation.
- REQ-TEST-799c278d — browser mock boundary parity.

## Files

Paths relative to 05_Software.

- src/libraries/shared/src/{index,ipc,errors,events,settings,workbench,providers}.ts — shared public exports, invoke/error schemas and app events.
- src/apps/desktop/src/main/{ipc-router,events,app-info}.ts — dispatch, event utilities, native metadata.
- src/apps/desktop/src/main/{sessions,session-router,session-events}.ts and their tests — session host, owner routing of session requests and authorized subscription control, delta transport.
- src/apps/desktop/src/main/{ipc-router,events}.test.ts — request/error/frame/batching regression seams.
- src/apps/desktop/src/main/index.ts — installs the one router and exposes the current-window emitter.
- src/apps/desktop/src/preload/{index,bridge}.ts and bridge.test.ts — sandbox bridge and transport tests.
- src/apps/desktop/src/renderer/api/{client,index,ipc,subscriptions}.ts and ipc.test.ts — one boundary and validation.
- src/apps/desktop/src/renderer/mocks/{fixtures,mockApi}.ts and mockApi.test.ts — in-memory metadata/event fixture.
- src/apps/desktop/src/renderer/mocks/sessions.ts and sessions.test.ts — session contract and lifecycle fixtures.
- src/apps/desktop/src/renderer/{vera.d.ts,i18n.ts,locales/en.json,App.tsx,main.tsx} — browser types, translation and foundation Query view. [Renderer foundation](renderer-foundation.md) routes the complete UI file set.
- tests/e2e/{shell,mock,workbench}.spec.ts — real Electron and standalone browser acceptance.
- 02_Tools/environment/dev-renderer.mjs — renderer-only Vite entrypoint, configured by desktop electron.vite.config.ts.

Dedicated strict web.access.get/save/removeKey/test/cancel channels expose safe preferences and an exhaustive keys map of provider-specific key-presence/storage metadata. Only save accepts a credential write; test accepts an optional ephemeral draft and returns stable status/timing, never raw errors or a secret. Test/remove require provider id and results identify the tested provider. Cancel matches the caller UUID. Router/preload and mock implement the same surface. See [web access](web-search.md).

Workbench configuration events carry the chat.detail protocol enum and chat extensions as validated by the shared schema.

Program approval schema carries optional directories [{arg,path}] separately from file SHA-256 bindings. Desktop events and snapshots carry directory paths as recorded. Strict shared program-approval-schema.test.ts covers validation; format versions remain 1.

Optional `tool.done.program` carries structured canonical metadata for outside program calls, including safe commands with no approval record; it is carried as recorded, independently of summary bounds.
