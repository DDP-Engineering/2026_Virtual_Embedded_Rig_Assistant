# TASK-d1976d8d - Show the alternate Files tab opening action

stage: done
type: change
interaction: autopilot
requirements: REQ-UX-ffb867a3
parent:
branch: master
base: 872a248464ce0e6448fca72839b2a257c5a2f609
opened: 2026-12-15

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

Problem: OBSERVED `docs-tree.tsx` always adds Open in separate tab, even when Open already uses separate tabs.
Desired outcome: STATED Keep Open and offer exactly one alternate opening action for Files.
Actors: STATED Desktop users opening workbench files.
Primary scenario: STATED Open the context menu on a file and pick Open or the alternate action.
Examples: STATED Separate tabs offers Open as preview. Preview tab offers Open in separate tab.
Counterexamples: OBSERVED Folder Open expands the folder. File-opening modes are not folder actions.
In scope: STATED Files context menu actions resolved from the workbench preference or inherited app preference.
Out of scope: STATED The request concerns Files. INFERRED The viewer lifecycle, settings and other entry points use their existing contracts.
Constraints: STATED Use local master and AEGIS. OBSERVED Base `872a2484` and `origin/master` use master. The checkout already contains a separate Bypass dialog change. Preserve it and distinguish its hunks from this task's hunks. Local commit authorization in AGENTS.md applies per ticket. This request is an ad hoc task with no ticket or separate commit request.
Success signals: STATED Both effective modes expose exactly the alternate menu action and Open follows the effective mode. The alternate action opens into the selected kind of tab.
Evidence: OBSERVED `App.tsx` resolves the preference with `resolveFileOpenMode`. `docs-tree.tsx` passes it through `activate`. The Files tree requirements govern menu navigation and file activation. This task adds the alternate-mode policy.
Assumptions: None.
Unknowns: None material to this scope.
Decision-blocking questions: None.
Proposed behaviors: None beyond the accepted request.

## Requirement coverage

| Behavior | Requirement | Design |
| --- | --- | --- |
| File context menu uses the effective tab mode for Open and offers one action for the other mode | REQ-UX-ffb867a3 | Choose between the two alternate actions in `docs-tree.tsx` using its resolved `fileOpenMode` prop. Both use `activate`. |

## Design

OBSERVED The behavior is implemented in one source file, `docs-tree.tsx`. Localization adds a
label in the existing catalogs. No interface, data format or dependency changes are needed.
For REQ-UX-ffb867a3, select one alternate action using the supplied effective mode and pass its
mode to `activate`. The existing browser test covers the inherited mode and override, and the
tree tests cover the menu shape and keyboard navigation. There are no open design decisions.

## Log

- 2026-12-15 frame: journal opened
- 2026-12-15 frame: completed; next specify
- 2026-12-15 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-15 design: skipped; next build - Single Files menu behavior uses existing mode, activation and preview contracts
- 2026-12-15 build: red: npmw.py npx vitest run docs-tree.test.ts -t keyboard-accessible exit 1. In Separate tabs mode the menu returned open-separate where the test expected open-preview (REQ-UX-ffb867a3).
- 2026-12-15 build: green: npmw.py npx vitest run src/apps/desktop/src/renderer/components/documents/docs-tree.test.ts exit 0 (27 tests); npmw.py npm run test:e2e -- --browser-only viewer-modes.spec.ts --grep "Files previews reuse" --workers 1 --timeout 90000 exit 0 (1 test; REQ-UX-ffb867a3).
- 2026-12-15 build: Build check: no errors. Repository-wide advisory warnings predate this change. Reviewed evolution and the three test diffs, which the anchor already contained.
- 2026-12-15 build: completed; next validate
- 2026-12-15 validate: Native Windows proof: npmw.py npm run test:e2e -- --serial-only docs-tree.spec.ts exit 0 (1 test, including the default Files menu label, native file opening and keyboard navigation).
- 2026-12-15 validate: Round 1 quality review confirmed that t() must receive a literal. The coordinator identified and corrected the same issue during review, and check:i18n passed on the correction.
- 2026-12-15 validate: returned to build - Validate the literal translation calls requested by the quality reviewer
- 2026-12-15 build: Round 1 correction proof: npmw.py npm run check:i18n exit 0. npmw.py npm run test:e2e -- --browser-only viewer-modes.spec.ts --grep "Files previews reuse" --workers 1 --timeout 90000 exit 0, checking both translated action keys in the active menu.
- 2026-12-15 build: completed; next validate
- 2026-12-15 validate: Release notes check: npmw.py npm run check:release-notes exit 0. No project or environment context claims changed.
- 2026-12-15 validate: final: python .agentic/aegis.py check --task TASK-d1976d8d --strict --run --full exit 0, strict ok. Lint, typecheck, i18n and help passed. Advisory warnings come from the existing repository records and layout rules, pre-existing Bypass changes, and classification of docs-tree.test.ts as source even though the requirement links it as a tested file. Help, changelog and release notes are in their designated repository paths.
- 2026-12-15 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-d1976d8d.md
changed: Files shows Open and the alternate action for the effective workbench mode
evidence: 27 unit tests, 2 focused E2E scenarios, and strict checks passed
issues: Advisory repository layout and traceability warnings remain
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-15)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-UX-ffb867a3 - Offer the alternate tab opening mode in Files
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 872a248: 21 file(s) changed, 214 line(s) added
- checks: errors=0 warnings=704 notes=44
- checklist: 5/9 done; open: explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
