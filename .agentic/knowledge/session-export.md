# Session export and search

## Routing

Select for SessionService.search/exportSession, schemaVersion1 archives, buildSessionMarkdown, sidebar search and native session export. [Sessions](sessions.md) owns durability/reducer/lifecycle; [Chat UI](chat-ui.md) owns presentation; [IPC](ipc-boundary.md) owns authorization; [Artifacts](artifacts.md) shares native destination guard.

## Purpose and boundaries

Core searches existing persisted message events and builds deterministic Markdown over full event-backed transcript. Shared owns strict search/format/archive contracts. Main projects structured metadata/events/changes using the independent live exports choice and holds the workbench lifecycle while a native save picker selects the atomic destination. React presents scoped search and export controls.

## Public interface

Terminal /import accepts a local JSON export up to 8 MiB and 20,000 events. The profile owner
validates a regular file outside the profile and .vera. A single-use review token binds the
path, session and content digest. Confirmation reads and validates the file again before creating
a separate session. Only delivered user and assistant text is retained. The next prompt can send
the restored history to the selected provider.

For a profile terminal, `terminal-export.ts` reuses `exportSession` with the bound session, an absolute local path and the live export masking setting. It refuses stale masking choices, the active workbench runtime, profile contents and existing targets. A private temporary file and an exclusive hard link publish the complete archive on a supporting filesystem. The destination directory must already exist.

Format-1 JSON archives include `message.bookmarked` events unchanged. Folding them reconstructs `bookmarkedMessageIds`; Markdown appends `(bookmarked)` to user headings with an active bookmark, including pending users. Set/clear history stays in JSON, while Markdown reflects current membership. core sessions/bookmarks.test.ts verifies database restart, archive replay and Markdown annotations.

Format-1 JSON retains optional image paths on `message.user` and `message.queued`. The Markdown user message includes a literal fenced path list. Both outputs scrub path text with the current exports choice, including for pending messages. `sessions/session-images.test.ts` and `main/session-export.test.ts` cover these projections.

SessionService.search(query) trims1..1000 characters and matches titles projected using the live agent choice or user/queued/assistant text with Unicode lowercase literal includes, retaining existing list order. exportSession(id) validates current session and returns schemaVersion1, session metadata and increasing seq/createdAt/event records. Live-only deltas remain transient. buildSessionMarkdown(data,changes) renders English archival sections, literal fenced text, pending markers, tool summaries, persisted citation validity and applied stored diffs; an assistant item with no text and no citations (a step that only called tools) is skipped.

session.search {query}->SessionSummary[] and session.export {sessionId,format:md|json}->{exported:boolean} use existing authorization/serial host. Export snapshots after picker confirmation, supports read-only reads, denies managed runtime destinations, cancellation writes nothing. JSON redaction runs on typed fields before serialization when exports resolves on; off preserves retained literal content. Provider errors remain protected independently. Markdown applies exports masking to diffs before formatting. The choice is resolved after the native picker; saved redaction is irreversible. Default filename uses safe session ID.

App maintains ordinary list for active selection and separate workbench/query search cache. Search filters never change active transcript. SessionWorkspace export actions expose completion/cancel/errors; mock mirrors durable message matching and exported result through strict channels. en/ro/de/fr label all controls.

## Invariants

Full history and queued/delivered identities survive export independently of context compaction. Search excludes tool arguments/derived summaries and other-workbench events. Native paths come only from chosen save dialog; existing canonical .vera guard and atomic file port apply. Core remains Electron-independent and renderer imports shared only. Pins and the SQLite schema remain stable. Fences are longer than content backtick runs; title/tool names escape Markdown, citations use literal code refs.

## Change map

| Change | Start | Verification seam |
|---|---|---|
| Terminal import | main/terminal-import, main/profile-terminal, CLI terminal-experience | profile-terminal.test.ts, terminal-controls.test.ts |
| Format/archive | core sessions/export, shared session-export | export.test.ts frozen fixture/JSON reducer roundtrip; shared strict schema |
| Search | service, EventsRepository.messageTexts | service.test.ts; tests/e2e/session-search.spec.ts |
| Native disclosure | main session-export/artifacts/events | session-export.test.ts; existing ipc-router authorization |
| Presentation | App/session-list/workspace/mock/locales | native session-search spec; existing browser presentation |

## Key behaviors

REQ-FUNC-70479d66 complete archives; REQ-FUNC-1b882a4b title/message search; REQ-SEC-17075aa1 authorized confined scrubbed native export.

## Files

Under05_Software: shared session-export.ts/test.ts,ipc/index; core sessions/export.ts/test.ts,service.ts/test.ts,storage/repos/events.ts,index; desktop main session-export.ts/test.ts,artifacts/events/index; renderer App,session-list/workspace,mocks/sessions,locales; tests/e2e/session-search.spec.ts.
