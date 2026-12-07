# TASK-a8054c2a - Capture context usage and compaction in diagnostics

stage: done
type: change
interaction: autopilot
requirements: REQ-DATA-aa230106, REQ-DATA-c4be21a4, REQ-SEC-e7d03547
parent:
branch: ddp/help-tab
base: 0ea3df2b5f42c27ecdbd815b33dd39b1601db823
opened: 2026-12-07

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

Problem: OBSERVED The 0.7.0 ZIP had no usable context samples; on ddp/help-tab DiagnosticProjector drops usage.updated and already projects context.compacted to covered.
Desired outcome: STATED Export timestamps and context values sufficient to investigate a Context used drop while excluding the transcript.
Actors: Session event publisher, DiagnosticsHub, the workbench capture recorder and the person analysing the ZIP.
Primary scenario: A turn reports usage, publishes an adopted compacted history and reports a lower request view during a diagnostic capture.
Examples: An observed 450,000-token request view out of 500,000 and a later 99,879-token request view have ordered timestamps around context.compacted.
Counterexamples: A totals-only sample does not invent context fields; a summary note and its source references never enter the diagnostic bundle.
In scope: Capture usage samples and keep the compacted-prefix count in the existing timeline with timestamps and session/turn identifiers.
Out of scope: STATED Transcript. INFERRED The historical ZIP, changes to percentage or compaction behavior, and uncaptured session events are outside the existing capture workflow.
Constraints: STATED ddp/help-tab and no push. OBSERVED Existing local, workbench-scoped metadata-only export and format 1 still apply.
Success signals: A production capture/export test reads the exact ordered samples and compaction marker from timeline.jsonl and verifies data minimization.
Evidence: DiagnosticProjector, DiagnosticsHub, usageEventSchema, contextOccupancy and foldUsage; user-provided 0.7.0 diagnostic archive.
Assumptions: INFERRED Original nullable or optional usage values are more useful than a derived percentage; while running the renderer retains its previous occupancy.
Unknowns: The cause of the historical decrease cannot be recovered from the original archive.
Decision-blocking questions: None.
Proposed behaviors: None.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
| --- | --- | --- | --- |
| Timestamp context usage and compaction metadata in the workbench bundle. | REQ-DATA-aa230106 | Use the diagnostic projection and format-1 timeline. | DiagnosticsHub test unpacks a real ZIP and checks ordered samples. |
| Preserve the bundle and its metadata-only boundary. | REQ-DATA-c4be21a4, REQ-SEC-e7d03547 | Use an explicit allowlist; keep the existing recorder timestamp and scope. | Check exact data and absence of transcript and compaction source content. |


## Design

The existing DiagnosticProjector receives both published session events. It emits usage.updated with explicit scalar counters, context limits, estimated, compactionStatus, and the optional calibration ratio. context.compacted already projects only covered. The recorder assigns UTC timestamp and sequence; the timeline retains the existing session and available turn IDs. Keep absent fields absent so a totals-only update can be distinguished from a new estimate. The client computes Math.round((requestViewTokens ?? contextTokens) / contextWindow * 100) and retains its prior occupancy while a summary is running, so the timeline records the original samples without duplicating projection state or calculating a new percentage. The existing ZIP and logging paths apply. No new interface, storage format, or dependency.


## Log

- 2026-12-07 frame: journal opened
- 2026-12-07 frame: completed; next specify
- 2026-12-07 specify: completed; next design
- 2026-12-07 design: skipped; next build - Reuse the existing scalar projection and capture format; one production file, no new interface or dependency.
- 2026-12-07 build: red: npmw.py npx vitest run src/apps/desktop/src/main/diagnostics.test.ts -t exports timestamped context usage, exit 1; the exported ZIP has the compaction row and lacks all four usage rows (REQ-DATA-aa230106).
- 2026-12-07 build: green: focused diagnostics, durable compaction and session-state Vitest suites exit 0, 67 tests. After adding a plaintext user message to the ZIP privacy fixture, desktop diagnostics reran with 12 tests passing. Biome and release-note checks passed; advisory check found zero errors, with repository metadata and release-path warnings.
- 2026-12-07 build: completed; next validate
- 2026-12-07 validate: final: python .agentic/aegis.py check --task TASK-a8054c2a --strict --run exit 0. Lint, typecheck, i18n and help passed. No errors or promoted warnings. Advisory findings concern existing repository metadata and release-note paths. The new scalar usage row also follows existing opt-in Extended logging.
- 2026-12-07 validate: completed; next done
- 2026-12-07 done: The user authorized one local commit for diagnostic export on ddp/help-tab and withheld push.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-a8054c2a.md
changed: Recorded timestamped context usage alongside existing covered-only compaction markers
evidence: Strict validation and 67 focused tests passed. The final ZIP test checks timestamps, before and after counts and transcript exclusion.
issues: Advisory warnings about repository metadata and release paths.
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-07)

- stage: validate; type: change; branch: ddp/help-tab
- requirements:
  - REQ-DATA-aa230106 - Export context usage and compaction metadata
  - REQ-DATA-c4be21a4 - Export a diagnostic bundle with coverage and correlated results
  - REQ-SEC-e7d03547 - Export only sanitized metadata unless excerpts are selected
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base 0ea3df2: 7 file(s) changed, 241 line(s) added
- checks: errors=0 warnings=701 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended

## Delivery report (2026-12-07)

- stage: done; type: change; branch: ddp/help-tab
- requirements:
  - REQ-DATA-aa230106 - Export context usage and compaction metadata
  - REQ-DATA-c4be21a4 - Export a diagnostic bundle with coverage and correlated results
  - REQ-SEC-e7d03547 - Export only sanitized metadata unless excerpts are selected
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base 0ea3df2: 7 file(s) changed, 256 line(s) added
- checks: errors=0 warnings=701 notes=44
- checklist: 9/9 done
