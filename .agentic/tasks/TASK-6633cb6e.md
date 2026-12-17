# TASK-6633cb6e - Store workbench memory notes in the existing SQLite database (#420)

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-0aa5dea2, REQ-FUNC-21297f02, REQ-SEC-02c28c8f, REQ-FUNC-4735a7bc, REQ-DATA-20ef3720
parent:
branch: master
base: cd3a4510b887c1d0c288c55ffe65cda420bcfc77
opened: 2026-12-17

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

Problem: OBSERVED The current workbench store has session and search data and no durable memory notes contract.
Desired outcome: STATED Gitea #420 defines bounded, indexed notes in the owning SQLite database with persisted app and workbench preferences.
Actors: Workbench owners and the trusted hosts for #421 and #422.
Primary scenario: Save a validated note, reopen its workbench, search the note, edit it and delete it.
Examples: An accented title is searchable without accents, an explicit Off wins over an app default of On, and deleting the source session leaves the note readable.
Counterexamples: A stale edit or a source from another workbench is rejected before the note changes.
In scope: Current schema, owned storage repository, normalized contracts, shared effective-setting resolver, and scoped tests and documentation.
Out of scope: Agent tool and approval integration (#421) and settings and note UI (#422).
Constraints: STATED Implement on shared local master with targeted tests. Coordinator commits after review. Keep schema version 1 and existing pre-release rejection. Preserve the pre-existing working tree changes.
Success signals: Notes persist across opens, indexes follow writes, write authorization and revisions are checked, and preferences round-trip.
Evidence: OBSERVED Gitea #419/#420 and current core storage, workbench lock, FTS5 and shared settings/YAML contracts.
Assumptions: INFERRED The active workbench service can guard each operation with captured instance, database and folder identity.
Unknowns: No scope-blocking unknowns.
Decision-blocking questions: None.
Proposed behaviors: Implement the accepted #420 storage and settings contract.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Durable format-1 workbench notes | REQ-DATA-0aa5dea2 | Owned SQLite schema and source foreign key |
| Bounded literal search | REQ-FUNC-21297f02 | FTS5 and stable paging |
| Ownership and revision checks | REQ-SEC-02c28c8f | Captured handle guard and conditional writes |
| App and workbench preferences | REQ-FUNC-4735a7bc | Persist optional values and resolve centrally |
| Input and source validation | REQ-DATA-20ef3720 | Shared validators and scoped event checks |


## Design

Approach — Add a notes table with a stable UUID and an external-content FTS5 index in the current SQLite database. Synchronize index records with SQL triggers.

Interfaces and data — The workbench service captures the DB and supplies a guard for synchronous repository reads and writes. The repository takes an actor from the host, validates sources against owned session events, and conditionally updates or deletes by note ID and revision. Host transactions can combine a mutation with a confirmation receipt. The shared preference resolver uses the present app value when inherited.

Files and test seams — Storage schema and tests, memory repository and tests, WorkbenchService and workbench tests, and shared note, app settings and workbench contracts. Verify settings and copied or reopened workbench behavior through normal service entry points.

Risks and open decisions — Reject shrinking authority or stale revisions before commit. Bind search expressions to parameters and quote tokenizer terms. Format 1 remains authoritative and rejects prior workbench databases missing current objects. Session deletion clears provenance without deleting notes.

Requirement map — The coverage table names the seam for each requirement.

Diagrams — [diagram_TASK-6633cb6e.md](diagram_TASK-6633cb6e.md)


## Log

- 2026-12-17 frame: journal opened
- 2026-12-17 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-17 specify: The user authorized one local commit for #420 after targeted verification by the coordinating session. Shared checkout master at cd3a4510, no push.
- 2026-12-17 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-17 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-17 build: Red: targeted db and settings tests exited 1 because the current schema has no memory tables and the current app settings reject memoryEnabled.
- 2026-12-17 build: Green: five focused SQLite, notes repository, keyword schema, settings, and shared contract files passed 70 tests. Workbench lifecycle selector passed 2 tests. Both commands exited 0.
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: Independent reviews found that an ordinary turn records its initiating message before turn.started without messageId. The provenance validator and fixture must reflect that production sequence.
- 2026-12-17 validate: returned to build - Validate the ordinary-turn initiating message and delivered steering provenance
- 2026-12-17 build: Fixed both review findings with real ordinary-turn initiating event order, exact delivery attribution, and bounded CHANGELOG text. Memory repository and provenance tests exit 0, 5 passed; scoped Biome and git diff --check exit 0.
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: Independent specification and implementation quality reviews approved round 2.
- 2026-12-17 validate: Final proof round 2 found a shared-library typecheck error: DOM TextEncoder is unavailable under the shared package compiler settings. Lint, i18n and help passed. Fix using the existing platform-independent utf8Bytes helper.
- 2026-12-17 validate: returned to build - Reuse the shared Unicode UTF-8 count helper
- 2026-12-17 build: The shared artifacts size helper caused an indirect import cycle in the shared Vitest project. Reused bounded.ts cutUtf8 instead. Scoped Biome exited 0, and the final two focused files passed 14 tests.
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: Independent specification and implementation quality reviews approved the platform-neutral bound in round 3.
- 2026-12-17 validate: Final: check --strict --run exit 0. Lint, TypeScript, four locales and help passed. Strict errors 0. Advisory warnings concern the shared pending checkout, export/test trace links and unchanged historical records. The package wrapper reports stale dependency timestamps while the installed commands ran successfully. No broad test suite ran.
- 2026-12-17 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-6633cb6e.md
changed: Format-1 memory storage and search, owned CRUD and inheritance settings
evidence: 73 targeted tests, final UTF-8 rerun 14 passed, strict AEGIS exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-17)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-DATA-0aa5dea2 - Persist memory notes in the owning workbench database
  - REQ-FUNC-21297f02 - Search indexed workbench memory by literal keywords
  - REQ-SEC-02c28c8f - Enforce ownership and revision on workbench memory mutations
  - REQ-FUNC-4735a7bc - Resolve workbench memory enablement from saved choices
  - REQ-DATA-20ef3720 - Validate workbench memory note content and provenance
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base cd3a451: 99 file(s) changed, 3253 line(s) added
- checks: errors=0 warnings=741 notes=44
- checklist: 9/9 done
