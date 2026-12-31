# Background document ingest

## Routing

Select for document discovery, watcher/hash/size states, index events, reindex
and source invalidation. Start at core knowledge/ingest.ts and
storage/repos/documents.ts under05_Software. Focused proof is ingest.test.ts,
shared documents-ipc.test.ts and native tests/e2e/ingest.spec.ts. Workbench lifecycle
and locks route to [Workbench](workbench.md), the database schema to
[Storage](workbench-storage.md), transport to [IPC](ipc-boundary.md).

## Purpose and boundaries

WorkbenchService owns one Ingester while storage is writable. Ingester observes
the filesystem, reconciles configured selection and persists document metadata;
DocumentsRepository invalidates derived rows. Desktop and CLI share the core
composition. Desktop/CLI composition supplies the [document processor](document-extraction.md)
for extraction, cache and chunks; bare core composition can supply its own processor.

## Public interface

createPdfExtractor accepts optional Node worker resourceLimits; existing ingest callers retain their current defaults. Downloaded PDFs use a separately capped worker and stay in .vera/downloads, outside the ingest/RAG boundary; see [PDF downloads](pdf-downloads.md).


- WorkbenchService.documentIndexPhase(id, db?) exposes the scoped live phase for retrieval.
  Ingester starts in scanning, switches to indexing after accepted selection, and settles
  after the batch drains. Known document exceptions settle separately. Guarded, failed or
  unfinished selections can be blocked. A queued pass keeps coverage unsettled. Read-only
  workbenches have no live Ingester.
- WorkbenchService.reindexDocuments serializes an owned rebuild or a failed-document retry.
  The docs.reindex IPC accepts an optional failedOnly flag. Retry uses the same ingest queue,
  preserving unchanged successful rows and resetting the retry budget for failed work.
- Ingester.request coalesces changes with a trailing debounce of `IngestOptions.pauseMs()` (the application Indexing pause, default 1000 ms, read at each request; REQ-FUNC-2fba7b9c), capped so a run of changes that never pauses starts a pass at most 10 s (or the pause, if longer) after its first change; reindex selects
  first and clears only inside reconcile, after the count guard let the selection through, in
  the same queue (a failed or guarded selection leaves the index intact, TASK-f09609fd,
  REQ-FUNC-9a05625c); close stops/aborts/drains before disposal.
- Count guard (knowledge/guard.ts, TASK-4321c06b): after each selection reconcile emits
  index.volume, then index.guard {guard: {files, limit, folders}|null}. The limit is
  fileLimit(docs.maxFiles, approved) = max(maxFiles, floor(1.2 x approved)); above it no row is
  created, changed or removed (REQ-FUNC-9a05625c), at or below it indexing runs
  (REQ-FUNC-37067755). folders are topFolders(paths): up to ten folders by selected documents
  including subfolders, ties by path, no root, a folder left out when its parent holds the same
  count (REQ-FUNC-065c8ad1). Ingester.approve(files) stores meta index_approved_files and requests
  a reconciliation; WorkbenchService.approveDocuments(id, files) checks CONFLICT, ownership
  (DENIED) and NOT_FOUND like reindexDocuments (REQ-DATA-b12d0ef7, REQ-FUNC-09c7b5d0).
  Ingester.guard() / WorkbenchService.documentGuard() return the last guard.
- DocumentProcessor receives root/path/kind/hash/AbortSignal/ownership callback and returns
  indexed/failed/unsupported/needs_ocr with optional pages/stable reason and ordered chunks. The
  processor must settle on abort; publication checks file identity and ownership,
  then atomically persists status and validated chunks before emitting events.
- WorkbenchService.documentIndexStatus requires the active workbench id and activation
  lease. Its ordered snapshot and index.status updates share one status calculation.
  Selection is indeterminate until measured. Processed paths include terminal failures
  and skips, while searchable documents are indexed rows with passages. One background
  seed reads published ids, with incremental updates after commits. Progress notifications
  coalesce over 250 ms. Requests during a pass keep its successor unsettled. Stopped,
  read-only, rebuild, count guard, other blocking, exceptions, ready and empty states
  have explicit representations (REQ-FUNC-310efe8f, REQ-FUNC-de6ba478).
  Watcher errors mark monitoring blocked for that watcher generation. Reindex retries
  the registration. A healthy replacement and successful pass can settle. Rebuild preserves the current marker until every retained
  chunk has a replacement embedding.
- index.document carries path and a typed record, null for removal;
  index.progress carries pending/done/failed counters for the reconciliation
  batch, including skipped paths. Main passes paths and protocol fields through.
- DocumentProcessor may carry `select` and `inspect` ports; without them the Ingester uses the
  in-process `selectDocuments` (knowledge/selection.ts) and `inspectSource` (knowledge/inspect.ts).
  The desktop app supplies them from the [indexer process](indexer-process.md). An error with
  `retry: true` (indexer interrupted) keeps a document pending and requests reconciliation
  instead of storing PROCESSING/IO, except that two errors marked `crashed` on the same content
  store it as failed (PROCESSING) and skip it while the workbench stays open (RULING-006); `WorkbenchService.refreshDocuments()` requests one after the
  indexer restarts (TASK-f09609fd). Shared helpers (limits, documentKind, documentSelection,
  documentPatternOptions) live in knowledge/kinds.ts and are re-exported from ingest.ts.
- A recorded file whose size or modification time changed while its SHA-256 and type did not is not
  processed again: `keepUnchanged` saves the row with the file's size and time and emits one
  index.document, keeping status, chunks and embeddings (REQ-DATA-e47a3e19). Search drops the hits of
  a row that differs from the file, so the row must follow it. The same save runs before an indexed
  file is processed again only for missing embeddings, because that path keeps the row.
- Text documents decode as UTF-16 with a byte order mark, else UTF-8, else windows-1252 (`text-source.ts`). A file whose name VERA cannot
  store is recorded unsupported with `NAME_UNSUPPORTED`. The status snapshot has `semanticUnavailable` while the embedding
  model cannot run.
- Path patterns (docs.include and docs.exclude in selection, watcher and document scan, and the
  search path filter) take `documentPatternOptions`: no letter case on Windows, exact case elsewhere
  (REQ-PLAT-98a35a0e). On Windows `selectDocuments` first spells each pattern's fixed leading folders
  as the disk does (`diskSpelling`): tinyglobby would report them in the pattern's spelling, and row
  paths are compared exactly.
- index.volume {files, bytes} follows every selection and counts only the selected (not
  skipped) documents; Ingester.volume() and
  WorkbenchService.documentVolume() return the last one (null before the first) and
  docs.volume exposes it with the guard and the resolved Document volume warning (`documentVolumeLimitFor`, workbench over application; Advanced `docVolumeFiles` default 2000 files and `docVolumeMB` default 2048 MiB). Above the warning indexing continues. The Documents section preview warns above the
  shared limit and when its bounded scan stops early, as "at least N files" (RULING-004).
  The status snapshot carries the measured volume alongside selection progress and the guard.
- DocumentsRepository list/get/save/remove/clearDerived/replaceChunks uses the current schema (schema_version 1).
  Invalidation clears associated embeddings and chunks before source deletion
  or replacement. Schema chunk triggers atomically maintain chunks_fts/chunks_tri;
  [keyword search](keyword-search.md) reads persisted candidates and locators.

Policy reads .vera/.veraignore with ordinary-parent checks and, while docs.gitignore is on,
the root and nested .gitignore files (ordinary files only; links and unreadable files add no
rules) through readIgnorePolicy(root, gitignore) (REQ-FUNC-eade110e). The watcher admits events
for .vera/workbench.yaml and .vera/.veraignore (Windows case aliases included) and, with the
switch on, for .gitignore files: the root one and those above each include target are watch
targets, an edit refreshes the policy and re-registers the watcher,
while .vera content stays permanently excluded from indexed documents.

## Invariants

- Chokidar6.0.1 and picomatch4.0.7 are exactly pinned. File-event admission uses
  picomatch include/exclude and ignore rules; unrelated writes do not reset debounce.
  Shared normalization expands directory selectors and folds negative includes
  into exclusions before both admission and discovery.
  Tinyglobby resolves include minus exclude;
  PathGuard/shared ignore policies and ordinary ancestor checks confine input.
  Permanent .vera/.git/node_modules segments and symlink/junction aliases are
  excluded. Root .vera/.veraignore edits and saved configuration trigger reconciliation.
- REQ-REL-2512a455: watcher registrations use positive-include literal prefixes and
  the two policy files, rather than recursively monitoring unrelated workbench trees.
  Root-wide globs intentionally watch the root. Missing source roots remain targets;
  explicit nested targets stop at existing symlink ancestors. Invalid globs keep only
  policy monitoring and are rejected by reconciliation. Changed roots close the old
  watcher and create a replacement through a serialized queue; readiness reconciles
  any registration gap. The generation key includes each target's lstat kind/existence; queued background work refreshes and awaits that generation before scanning, so roots appearing during registration or after ready are watched before their first result is published. Ordinary mtime/ctime changes do not change this key. Cancelled readiness settles before a watcher closes; waitIdle
  follows the current watcher generation. Close cancels replacements and releases
  the current watcher.
- documentKind maps .pdf, Markdown, HTML, .txt/.csv/.tsv text and the modern office
  formats (.docx/.odt document, .pptx/.odp presentation, .xlsx/.ods spreadsheet);
  code, logs, data files, legacy .doc/.ppt/.xls and RTF are other. Only non-other
  paths are selected: other files are never opened, hashed or recorded, and stored
  rows of such paths leave on the next reconciliation (TASK-e5310cdb). Discovery
  passes tinyglobby an fs adapter whose readdir drops folders rejected by
  .veraignore, the permanent rules or docs.exclude and files of other kinds, so
  excluded trees are never listed; the chokidar ignored callback applies the same
  rules to directories and files, and a .veraignore or pattern change re-registers
  the watcher. Folders are matched only in their "dir/" form, so an allowlist
  .veraignore ("*", "!*/", "!*.pdf") keeps them; when chokidar has no stats yet a
  path is skipped only if ignored in both forms. Bounded asynchronous SHA-256 reads, the viewer, read_doc and citation checks cap
  input at the largest allowed sizes, 500 MiB for binary kinds (PDF, office) and 64 MiB for text
  (`sourceLimit`, REQ-FUNC-486d6a86); binary kinds skip the text check. Exact limits are allowed. kinds.ts
  sizeLimit(kind, docs) uses floor(docs.maxFileMB x 1 MiB) for binary kinds (100 MiB when unset, at most 500) and
  docs.maxTextMB for text, which `selectionDocs(config)` fills from the resolved workbench textFileMB (default 20)
  for the ingest select and size check; the preview adds the open workbench's saved value (REQ-FUNC-133f57ee);
  selectDocuments returns documents above it in Selection.skipped (reason too-large), the
  Ingester keeps their rows and records them unsupported/SIZE_LIMIT from lstat without
  reading them. Binary text and oversized files
  carry BINARY/SIZE_LIMIT (TYPE_UNSUPPORTED stays a valid stored reason). Raw errors become
  IO/PROCESSING codes; an office archive over its entry/size limits is SIZE_LIMIT.
- Same hash skips indexed, needs_ocr and unsupported content; pending content is processed when a processor is supplied, and failed content is tried once per opened workbench and on the retry of failed documents.
  Supported input starts pending, and indexedAt is set only for a successful
  supplied processor. A changed source during processing schedules reconciliation.
- A file that changed in two attempts in a row, while it was hashed, extracted or embedded, waits
  while its own timer in `changing` runs, until 30 s have passed since its last seen change; one change is
  retried at once (REQ-REL-f5bf9b57). Its row is pending without chunks, a watched change only restarts the
  wait, and the pass and a model rebuild finish without it (REQ-REL-29342d68). Reindex ends the wait; the
  retry of failed documents does not. A processing error counts as such a change when the file differs from
  its state at the start. Keys ignore letter case on Windows, where the watcher reports the pattern's spelling.
- Ownership is checked before synchronous SQLite mutations. Read-only workbenches
  keep private snapshots and run no watcher. Close/switch aborts and drains ingest
  before lock release/storage close; failed release restores observation.
- A confirmed workbench embedding model change deletes vectors in the owned database and persists a rebuild marker with the new indexing fingerprint. Startup and reconciliation recover the fingerprint and invalidate old vectors before background selection. A publication queue holds indexed document and vector writes across the count check and model save while worker inference continues. The count guard governs selected background work.
- A saved chunk size or overlap that differs from the stored `indexing_config` makes the next pass that
  the count guard lets through clear and rebuild every row, as Reindex does (REQ-FUNC-deb7eac8).
- An unchanged keyword-only document whose embedding failed is not processed again for 10 minutes for the same content and model (`embeddingFailures` in `ingest.ts`, in memory); an explicit rebuild, a content change or a restart tries again.
- An unchanged indexed source retains its record, extraction and searchable chunks while the processor generates new vectors. The queue publishes completed vectors and any changed chunk boundaries together. An embedding failure during the rebuild leaves the indexed record and text searchable, keeps the rebuild marker, is logged and counts as done in progress; inspection failures and a second indexer crash count as failed. The worker crash budget tracks the source hash and attempted embedding settings. Reconciliation clears the marker when persisted chunks have full vector coverage, even if another document failed without producing chunks. See [document search](document-search.md) for ranking during the rebuild.
- Manual reindex admits work on the lifecycle queue and waits for completion
  outside that queue so close/switch can abort active processing.

## Change map

| Change | Start | Focused verification |
|---|---|---|
| Selection/hash/limits/status/processing | Ingester | ingest.test.ts |
| Count guard, approval margin, top folders | knowledge/guard.ts, Ingester.reconcile | guard.test.ts; ingest-guard.test.ts (generated 12,000-file workbench, ~2 min) |
| Invalidation/publication/indexes | DocumentsRepository | real schema FTS/synthetic embedding cases and processor/watcher/search integration |
| File that changes while it is processed | Ingester.changing | ingest-changing.test.ts |
| Embedding rebuild, restart and failure | Ingester, repos/embedding-rebuild.ts | embedding-ingest.test.ts; tests/e2e/embedding-models.spec.ts |
| Lifecycle | WorkbenchService | ingest and workbench service tests |
| IPC/event shape | shared contracts, main/events | documents-ipc and main events tests; native ingest |

## Key behaviors

- REQ-FUNC-a93d863d — background selection/hash/status/events with owned lifecycle.
- REQ-DATA-05172f94 — atomic invalidation on delete/change/reindex/deselection.

## Files

- src/libraries/core/src/knowledge/{ingest.ts,ingest.test.ts} — queue and integration.
- src/libraries/core/src/knowledge/{guard.ts,guard.test.ts,ingest-guard.test.ts} — count guard.
- src/libraries/core/src/storage/repos/documents.ts — metadata and derived cleanup.
- src/libraries/core/src/workbench/service.ts — ownership/lifecycle/reindex.
- src/libraries/shared/src/{documents.ts,documents-ipc.test.ts,events.ts,ipc.ts} — contracts.
- src/apps/desktop/src/main/{index.ts,events.ts,events.test.ts} — IPC and renderer events.
- src/apps/desktop/src/renderer/mocks/{mockApi.ts,mockApi.test.ts} — mock reindex.
- tests/e2e/ingest.spec.ts — native sandboxed host acceptance.
