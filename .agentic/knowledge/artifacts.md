# Session artifacts

## Routing

Select for artifact_save, artifact refs, art_ULID rows, artifact.saved, Artifacts tab and list/open/reveal/export. Start at05_Software/src/libraries/core/src/artifacts/store.ts and tools/artifact-save.ts; real filesystem/SQLite proof is sessions/artifacts.test.ts. [Sessions](sessions.md) owns turns/citations/lifetime; [file tools](file-tools.md) owns workbench content and .vera denial; [IPC](ipc-boundary.md) owns authorization.

## Purpose and boundaries

Core ArtifactStore owns bounded UTF8 files in the application-managed .vera/artifacts/session namespace and the existing artifacts repository. SessionService binds session/ownership/queue/clock/events and validates citations. Main owns native dialogs, reveal and atomic export; React renders shared IPC content through the established inert Markdown renderer.

## Public interface

- artifact_save(name,content,description?,overwrite?) is session class and sequential, returns {ref:"artifact:<name>",bytes} plus savedAs when the stored name differs from the one asked for; asks no approval, including read-only session permission mode. Disabled names and explicitly injected host policies remain effective; read-only workbench mutation is denied.
- Names: `portableArtifactName` (shared/refs.ts) turns the name asked for into a valid one (NFKD without marks, a few letters such as ß mapped, other characters and separators to `-`, cut to 100 keeping the extension) and returns nothing for an empty name, a traversal, a drive, a device name or one with no letter or digit left; only that is refused, because a refused save makes the model send the whole content again. `ArtifactsRepository.aliased` finds the artifact whose name differs only in letter case, and the save then uses the existing name. A description over 1,024 characters is shortened to 1,023 plus an ellipsis. Saving the stored content and description again succeeds without overwrite and rewrites nothing; other content needs overwrite:true and the refusal names the artifact.
- `replaceFile` renames over the stored file and retries EPERM/EBUSY/EACCES twice (100 ms, 200 ms): on Windows a program holding the artifact open refuses the rename. A file that stays open is reported as such. The tool maps VeraError codes and remaining system errors to messages without paths.
- When `artifact_save` receives `exactLineRefs:true`, it keeps exact line citations and replaces
  covered subranges with the narrowest line window issued by a successful tool in the current turn.
  The save uses in-memory tool results. Uncovered references remain as written. Artifact hashes describe the saved text.
- The agent's read tool accepts an exact `artifact:<name>` from its current session. It resolves by
  session and name, verifies stored bytes, returns the SHA-256 and uses the configured text and line
  limits. Pagination reports a next offset and marks clipped lines. Ordinary workbench file access
  continues to refuse the managed storage path.
- `artifact_list {namePrefix?,offset?,limit?}` (read class, offered only with artifact storage) gives the agent a page (default 10, at most 20, within the Tool result size) of current-session names, description previews (256 characters), timestamps and references, newest first, with `nextOffset` when more remain. It can filter by part of a filename: `namePrefix` matches anywhere in the
  name without regard to letter case, and its `repair` runs the filter through `portableArtifactText`
  (shared/refs.ts), the rule saving applies to a name, so `Test Plan` finds `Test-Plan.md`; an empty
  filter lists everything. A filter that matches nothing returns `savedInSession`, the number of
  artifacts under other names. `read artifact:<name>` takes the name in another letter case or as it
  was asked to be saved and returns the stored name in `ref`. The list
  reads stored metadata. A verified `read` of the returned reference supplies citation evidence.
- ArtifactsRepository get/named/list/save uses schema1 session FK and unique(session_id,name); overwrite preserves art_ULID. List sorts UTC creation time/id ascending; rows retain MIME/bytes/SHA256/description/time.
- ArtifactStore saves through the shared WriteQueue and uses asynchronous file I/O with an exclusive same-directory temporary file and atomic rename. Reads of the same artifact wait for its metadata commit or rollback. Identical verified bytes and description reuse the reference and metadata. A failed commit restores the previous bytes while ownership is still held. Verified reads check stable file identity, UTF8 and the stored hash. Missing files return NOT_FOUND and changed bytes return CONFLICT.
- `ArtifactStore.copy(id, sessionId)` copies a verified file into another session's folder and returns its row with a new ID, which the caller saves; it runs inside the caller's WriteQueue slot. Only [branching a session](sessions.md) uses it. `artifact.saved` has a `turnId` only in a branch: the copied turn that saved the artifact (REQ-DATA-2212c81e).
- Shared formatArtifactRef/parseArtifactRef/validArtifactName and strict ArtifactSummary/Content schemas have no host imports. Portable1..100 ASCII name characters exclude dot/dotdot, trailing dot and device stems;5MiB means5*1024*1024 UTF8 bytes.
- SessionService listArtifacts/openArtifact/verifiedArtifact protect current row/service lifetime; deletion shares write admission and SQLite cascades metadata. Citation validity requires a successful issued tool ref and verified file in the citing session.
- Main exportDestination(root,path) resolves existing ancestors and rejects runtime .vera destinations for both artifact and [session exports](session-export.md).
- IPC artifacts.list {sessionId}->ArtifactSummary[]; open/reveal/export {artifactId}; open adds UTF8 content; reveal returns{}; export returns{exported:boolean}. the save dialog opens outside the SessionsHost queue; native export refreshes the source after selection in a new operation, answers CONFLICT when the shown workbench changed and refuses managed runtime destinations, including canonical aliases. Cancellation writes nothing. Content and descriptions are written as the session holds them; bytes and SHA256 describe the saved file.
- ArtifactsTab lists sizes/times, selects safe Markdown or wrapped plain text and exports/reveals with localized errors. Query keys include workbench/session/event revision/artifact; overwrite revision refreshes content, navigation discards obsolete results and action errors. Browser mock implements corresponding channels and artifact-save scenario.

## Invariants

- Ordinary canonical managed ancestors/files, single-link files, current owned lock, lifetime and AbortSignal are checked before saves; general file tools retain .vera confinement.
- Runtime sequences non-read classes; cross-session saves/deletion share one workbench queue. Session-mode read-only does not change application-managed artifact authority; workbench read-only does.
- Artifacts use the current schema (schema_version 1). Filesystem and SQLite have separate crash boundaries: interrupted mismatches are refused by open/citations; explicit overwrite repairs the stored artifact. An untracked file requires another name or user reconciliation; a name that differs only in letter case saves to the existing artifact.
- Core imports no Electron; renderer imports no host/core/Node. Sandboxing, exact vera://app origin, import rules and credential admission stay authoritative.

## Change map

| Change | Start | Focused proof |
|---|---|---|
| Save/overwrite/limits/rollback/ownership/deletion | ArtifactStore,artifactSaveTool,SessionService | core sessions/artifacts.test.ts |
| Copy into a branch | ArtifactStore.copy,sessions/branch.ts | core sessions/branch-files.test.ts |
| Refs/IPC/repository | shared refs/artifacts/ipc,ArtifactsRepository | shared artifacts-ipc.test.ts;core artifacts tests |
| Dialog/reveal/name refusal/export | main artifacts.ts/index.ts | main artifacts.test.ts;tests/e2e/artifacts.spec.ts |
| View/live/late results/errors | ArtifactsTab,mock sessions | artifacts-tab.test.ts;tests/e2e/artifacts.spec.ts |
| Headless composition | CLI shared SessionService | tests/integration/cli.test.ts artifact case |

## Key behaviors

The Artifacts tab ends with the workbench's Downloaded files (`DownloadsList`, [pdf-downloads](pdf-downloads.md)), loaded, emptied and retried independently of the artifact list (REQ-UX-b93197aa).

The save-artifact replay fixture matches save prompts about artifacts or summaries. Other replay/auto prompts retain their matching scenarios, including pathological and normal grep.

REQ-FUNC-bf809842 save/bounds;REQ-DATA-e3d4d5ba metadata/events;REQ-FUNC-997412a4 refs;REQ-FUNC-b3d37df6 reads;REQ-SEC-86010eb5 confinement/lifecycle;REQ-FUNC-5ece91b7 reveal;REQ-FUNC-8c00fdea export;REQ-UX-76d958ce viewer;REQ-REL-da260a86 refresh/isolation.

## Files

Under05_Software: core artifacts/store.ts,storage/repos/artifacts.ts,tools/artifact-save.ts,tools/context.ts/registry.ts,sessions/service.ts and agent/citations.ts; shared artifacts.ts/refs.ts/ipc.ts/index.ts; desktop main artifacts.ts/index.ts and renderer components/session/artifacts-tab.tsx,Shell/App,mocks/sessions.ts/mockApi.ts,styles/locales. Tests: core sessions/artifacts.test.ts,shared artifacts-ipc.test.ts,main artifacts.test.ts,renderer artifacts-tab.test.ts,tests/integration/cli.test.ts,tests/e2e/artifacts.spec.ts and tests/fixtures/llm-scripts/save-artifact.jsonl.
