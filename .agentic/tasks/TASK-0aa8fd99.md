# TASK-0aa8fd99 - Import local Claude Code and Codex chats

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-b429f75e, REQ-FUNC-d574903d, REQ-FUNC-f2e13325, REQ-DATA-9d9c02ca, REQ-REL-4565527c, REQ-SEC-52ab6119
parent:
branch: master
base: 96a6b126438e4b652620eb7ca8ea1c316499ed9c
opened: 2026-12-14

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [x] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [x] knowledge pages of changed components current with the reviewed code
- [x] project and environment context reconciled with the candidate
- [x] requirements re-read: status, prose, verification, paths and links true
- [x] manual or inspection verification recorded where applicable
- [x] explicit review approved, when enabled
- [x] final `check --strict --run` result logged truthfully after the last edit
- [x] remaining warnings and pre-existing failures explained
- [x] `report` appended

## Frame

Problem: OBSERVED — the existing terminal `/import` takes VERA JSON and Settings has no external chat import page.
Desired outcome: STATED — a dedicated Settings tab detects local Claude Code and Codex chats at opening and imports the selection into a chosen workbench without duplicates.
Actors: STATED — a VERA user with local chat history.
Primary scenario: STATED — open Import chats, select source conversations and a VERA workbench, then import them.
Examples: STATED — the reference shows project-grouped chat titles and selection; the accepted proposal uses local source files and visible user and assistant messages.
Counterexamples: STATED — opening the tab lists chats; only the selected chats are imported. The approved scope is local history.
In scope: STATED — Settings discovery, selection, destination, local transcript import and deduplication. INFERRED — destination-local uniqueness follows from independently stored workbenches.
Out of scope: STATED — external accounts or cloud history, tool execution, attachments and permissions are outside the accepted local visible-message import.
Constraints: STATED — local master, AEGIS, base `96a6b126438e4b652620eb7ca8ea1c316499ed9c`. OBSERVED — product laws L1, L2, L7–L11 apply. A local commit will follow the repository's authorization policy for this standalone task.
Success signals: STATED — the two sources appear when the tab opens, a confirmed selection creates VERA sessions only in the chosen workbench, and retries do not duplicate them. INFERRED — unavailable sources and failed imports are distinguishable from successes.
Evidence: OBSERVED — `core/src/sessions/service.ts` imports reviewed text into fresh sessions; `main/profile-terminal.ts` owns the VERA export reader; `main/workbench-runtimes.ts` can hold a background workbench. Claude Code documents `~/.claude/projects` transcripts and the Codex rollout code documents `sessions` and `archived_sessions` under `CODEX_HOME`.
Assumptions: INFERRED — local sources use the account running VERA, including application-provided home overrides; a deliberate folder choice can override detection.
Unknowns: UNKNOWN — native end-to-end availability outside the Windows development host; source formats can vary across external versions.
Decision-blocking questions: None. The user accepted the prior proposal and gave the feature scope.
Proposed behaviors: None pending. Details are derived from the accepted workflow and existing workbench contracts.

## Requirement coverage

| Behavior | Requirement | Design |
| --- | --- | --- |
| Select chats and workbench | REQ-UX-b429f75e | Settings page and shared pager |
| Discover both local sources | REQ-FUNC-d574903d | Bounded discovery of source JSONL metadata |
| Materialize confirmed selection | REQ-FUNC-f2e13325 | Workbench lease and shared transcript projection |
| Prevent duplicate sessions | REQ-DATA-9d9c02ca | Atomic source marker in the workbench event stream |
| Surface individual failures | REQ-REL-4565527c | Per-row result; no partial transcript transaction |
| Read only confined sources | REQ-SEC-52ab6119 | Main-owned handles and verified file identity |

## Design

### Approach

OBSERVED — `SessionService.importTranscript` already writes visible messages and model history in a transaction. Extract its common writer for external chats while retaining the terminal entry point (REQ-FUNC-f2e13325). Keep the selected workbench open with the existing background lease mechanism, guarded by its recent entry's canonical folder and ID.

### Interfaces and data

REQ-UX-b429f75e and REQ-FUNC-d574903d — a localized Settings section runs `chatImport.list` on mount; a typed native chooser may change either root. Listing returns source status, opaque conversation IDs, compact titles/project/date/size and eligible recent destinations. The panel pages and filters the list while retaining explicit selections.

REQ-SEC-52ab6119 — Desktop main owns canonical local roots and maps handles to discovered real files. Claude projects and Codex session and archive trees are read asynchronously and bounded. Read verified regular files with read-only handles; never expose path-taking import IPC. Normalize only user and assistant text. All metadata and persisted text use existing credential masking.

REQ-DATA-9d9c02ca — hash the provider and stable source ID. Check and write the source marker in the same workbench transaction as the new session, including for previously archived sessions. The format-1 tables stay the same.

REQ-REL-4565527c — unknown, malformed, missing and over-limit transcripts return a per-item failure, preserving other selected successes. Reject an unavailable or read-only destination before persisting. Release the workbench lease in `finally` and retain its foreground state.

REQ-FUNC-f2e13325 — supported Codex rollouts prefer completed display items per turn, apply rollback markers and use the thread UUID even for distinct reverted rollout files. Known Claude rewind branches are refused when their visible lineage cannot be safely projected.

### Files and test seams

`main/chat-import-source.ts` handles provider-specific records; `main/chat-import.ts` holds discovery, file handles and batch orchestration; `main/index.ts` and `workbench-runtimes.ts` bind the IPC and target lease. `shared/chat-import.ts`/`ipc.ts` carry contracts; `core/sessions/service.ts`, `storage/repos/events.ts`, and `shared/events.ts` persist the import. `renderer/components/import-chats.tsx` implements the page. Synthetic source files, service tests and a native Desktop scenario verify the normalized records, confinement, duplicate retries and the end-to-end destination flow.

### Risks and open decisions

OBSERVED — external JSONL shapes vary by release and logs can be large. Bound scans and selections, disregard unsupported event kinds, fail malformed chosen files, and exercise both real record shapes with synthetic fixtures. On subsequent sends the existing VERA provider may receive the imported visible text as conversation context.

### Requirement map

All six requirement IDs map to Decisions and test seams above and to their individual coverage rows.

## Log

- 2026-12-14 frame: journal opened
- 2026-12-14 frame: completed; next specify
- 2026-12-14 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-14 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-14 build: red: npm run test -- compaction-durable.test.ts -t external-chat exit 1 - external history creation and deduplication are missing (REQ-FUNC-f2e13325, REQ-DATA-9d9c02ca)
- 2026-12-14 build: red: Playwright import-chats.spec.ts against previous Desktop build exit 1 - Import chats tab is absent (REQ-UX-b429f75e, REQ-FUNC-d574903d, REQ-REL-4565527c, REQ-SEC-52ab6119)
- 2026-12-14 build: green: focused Vitest run across chat-import, workbench-runtimes, compaction-durable, session-state, IPC router and preload bridge exit 0 - 83 assertions passed
- 2026-12-14 build: green: npm run test:e2e -- --serial-only import-chats.spec.ts exit 0 - imports both sources into a background destination, reports a damaged transcript and rejects a repeat on Windows
- 2026-12-14 build: Repository-wide advisory check reported existing no-linked-tests, stale-paths and traceability findings; no format errors. Final scoped strict proof follows independent review.
- 2026-12-14 build: completed; next validate
- 2026-12-14 validate: returned to build - Review: honor completed Codex display items, rollbacks and stable thread ids, and refuse confirmed Claude rewinds without visible lineage reconstruction.
- 2026-12-14 build: red: focused chat-import.test.ts review regressions exit 1 - distinct Codex rollout ID used as thread identity and Claude rewind resurrects older branch text
- 2026-12-14 build: green: focused chat-import.test.ts and compaction-durable.test.ts exit 0 - 18 cases including current Codex items, rollback, stable identity and Claude rewind refusal
- 2026-12-14 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-14 validate: returned to build - Review: reject a new explicit-null Claude root after visible history and derive durable Codex titles from surviving messages.
- 2026-12-14 build: red: focused chat-import.test.ts root and title checks exit 1 - explicit-null Claude root admitted and a rolled-back Codex title persisted
- 2026-12-14 build: green: focused chat-import.test.ts and compaction-durable.test.ts exit 0 - 20 tests include root-level Claude rewinds and surviving Codex titles; native current-format UI scenario and 17 boundary assertions also passed
- 2026-12-14 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-14 validate: Both independent round 3 reviews approved after the current Codex rollout, rollback and identity regressions and Claude rewind checks.
- 2026-12-14 validate: final: python .agentic/aegis.py check --task TASK-0aa8fd99 --strict --run --json exit 0; lint, typecheck, i18n and help checks passed; 0 errors. Advisory registry warnings remain, including uncovered-source on chat-import.test.ts because it is a linked verification file under the source tree. No further source edits followed proof.
- 2026-12-14 validate: completed; next done
- 2026-12-14 done: User authorized the local master commit of the validated Import chats candidate.
- 2026-12-15 done: Milestone verification for 0.13.0, base ff49aded and tested tree ff68a00fcc6fdb6697a0da034f1ced477e11f8c2. Windows and Ubuntu 24.04 WSL2 passed static checks, standard Vitest after scoped Windows retries, all 95 official plugin files, 71 browser and 134 standard Electron cases per platform after focused retries. Each platform passed 6 further Electron cases and 21 opt-in integration and timing cases, including Chromium, offline components and Whisper. Native Ubuntu hardware and desktop acceptance, Windows Wireshark acceptance, and release delivery verification remain open. Local logs are under 05_Software/test-outputs/release-0.13.0.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-0aa8fd99.md
changed: Import chats implemented on local master
evidence: Strict AEGIS check exit 0; independent reviews approved; focused tests and native Windows import passed
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-14)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-b429f75e - List selectable local chats in Settings
  - REQ-FUNC-d574903d - Discover local Claude Code and Codex chats
  - REQ-FUNC-f2e13325 - Import selected chat messages into a workbench
  - REQ-DATA-9d9c02ca - Keep imported external chats unique per workbench
  - REQ-REL-4565527c - Report chats that could not be imported
  - REQ-SEC-52ab6119 - Confine local chat import reads
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base 96a6b12: 46 file(s) changed, 1687 line(s) added
- checks: errors=0 warnings=707 notes=44
- checklist: 8/9 done; open: `report` appended
