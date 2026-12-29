# TASK-f13d23cd - Stop reprocessing a document that keeps changing

stage: done
type: fix
interaction: autopilot
requirements: REQ-REL-f5bf9b57, REQ-REL-29342d68, REQ-FUNC-a93d863d
parent:
branch: master
base: 44290dd94b1c15ec844807bc53002c7d3e83a023
opened: 2026-12-29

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

Problem: OBSERVED - a document that changes during every processing attempt is read, chunked and embedded again without limit and is never searchable (finding C-10 of 00_Planning/2026-12-28_VERA_Review.md; a probe counted 22 attempts in 4 s with a 50 ms pause).
Desired outcome: STATED ("Repair both", after the proposal "leave it alone until it has been quiet for a while, for example 30 seconds. Other files continue as usual").
Actors: a user or tool that writes into an indexed folder; the ingest service.
Primary scenario: a capture tool appends to docs/capture.csv every few seconds.
Examples: attempts 1 and 2 both see a change, the file then waits; the tool stops, and 30 s after the last change the file is indexed.
Counterexamples: a file saved once more while it is processed is retried at once.
In scope: the retry after a change during reading or processing; the state of the pass while a file waits.
Out of scope: searching a file that is still growing (search drops hits of a row that differs from the file, by design); reprocessing a file whose changes fall between attempts.
Constraints: branch is master, as AGENTS.md prescribes; pre-release, no migration; the wait is in memory.
Success signals: bounded attempts; the other documents stay fully indexed and semantically searchable.
Evidence: OBSERVED - ingest.ts requests a new pass in three places without a limit, and a processor that throws "Source changed." stores a failure that the next change restarts.
Assumptions: INFERRED - one immediate retry, so that an ordinary second save does not wait 30 s; implementation detail told to the user in the handover.
Unknowns: none that changes the outcome.
Decision-blocking questions: none
Proposed behaviors: accepted by the user's "Repair both".

## Requirement coverage

| Behavior | Requirement | Design | Test |
|---|---|---|---|
| Wait 30 s after the last change once two attempts in a row saw one | REQ-REL-f5bf9b57 | `changing` map with one timer per file | ingest-changing.test.ts |
| A waiting document does not keep the pass or a model rebuild unfinished | REQ-REL-29342d68 | `incomplete` leaves waiting files out | ingest-changing.test.ts |
| A change to a waiting file starts no pass within the 10 s limit | REQ-FUNC-a93d863d (revised) | `restartWait` in the watcher | ingest-changing.test.ts |

## Design

Skipped: the change stays in ingest.ts, with no new interface, data format or dependency.

## Log

- 2026-12-29 frame: journal opened
- 2026-12-29 frame: Local commit authorized by the user in AGENTS.md; no push.
- 2026-12-29 frame: completed; next specify - scope accepted by the user: Repair both
- 2026-12-29 specify: completed; next design
- 2026-12-29 design: skipped; next build - one file, no new interface
- 2026-12-29 build: red: vitest run ingest-changing.test.ts exit 1 - 4 of 6 fail: attempts not bounded, failure stored for a changed source, pass and model rebuild unfinished (REQ-REL-f5bf9b57, REQ-REL-29342d68)
- 2026-12-29 build: green: vitest run core knowledge and workbench exit 0 (367 passed); ingest-changing.test.ts 7 of 7, and each of five switched-off parts fails a test (REQ-REL-f5bf9b57, REQ-REL-29342d68)
- 2026-12-29 build: note: embedding-ingest 'keeps extraction and keyword results during a model switch' failed once while all core suites ran together; 24 of 24 under load with and without this change, a known intermittent test
- 2026-12-29 build: completed; next validate
- 2026-12-29 validate: review round 1: spec - Windows letter case of the watched path, delete+recreate and a change after the wait do not restart it, conflict with REQ-FUNC-a93d863d, immediate retry not proven, Retry failed ends the wait; quality - one waiting file can drop another's due wake-up, letter case, closed not re-checked after the lstat in the catch, clock set back
- 2026-12-29 validate: returned to build - review round 1 findings
- 2026-12-29 build: green: vitest run core knowledge and workbench exit 0 (371 passed) after the round 1 fixes, typecheck exit 0; ingest-changing.test.ts 11 of 11, six switched-off parts each fail a test (REQ-REL-f5bf9b57, REQ-REL-29342d68, REQ-FUNC-a93d863d)
- 2026-12-29 build: completed; next validate
- 2026-12-29 validate: review round 2: approved by both; both name one optional defect - a late change event discards the index a third attempt just stored, for 30 s. Fixed now, with a round 3 to confirm.
- 2026-12-29 validate: final: aegis check --strict --run exit 0, lint, typecheck and release-notes check exit 0; core knowledge and workbench 372 passed; e2e ingest, index-status and indexer 3 passed. Not run: Linux, a real 30 s wait. The 40 remaining warnings are older journals and the changelog/release-note paths.
- 2026-12-29 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-f13d23cd.md
changed: 2 created
evidence: aegis check --strict --run exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-29)

- stage: validate; type: fix; branch: master
- requirements:
  - REQ-REL-f5bf9b57 - Wait for a quiet period before reprocessing a document that keeps changing
  - REQ-REL-29342d68 - Finish indexing without a document that keeps changing
  - REQ-FUNC-a93d863d - Background document synchronization
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base 44290dd: 11 file(s) changed, 569 line(s) added
- checks: errors=0 warnings=40 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
