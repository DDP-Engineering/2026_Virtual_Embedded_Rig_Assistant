# TASK-47f9b36a - Add Ivory and Sage themes with a compact picker

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-d5490bc0, REQ-UX-af249d7e
parent:
branch: master
base: 006a219ad9000f56e33f61b5618ffcb537015324
opened: 2026-12-09

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [ ] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [ ] knowledge pages of changed components current with the reviewed code
- [ ] project and environment context reconciled with the candidate
- [ ] requirements re-read: status, prose, verification, paths and links true
- [ ] manual or inspection verification recorded where applicable
- [ ] explicit review approved, when enabled
- [ ] final `check --strict --run` result logged truthfully after the last edit
- [ ] remaining warnings and pre-existing failures explained
- [ ] `report` appended

## Frame

Problem: OBSERVED: Each additional theme currently adds another tile.
Desired outcome: STATED: Implement Ivory and Sage and offer a scalable theme selector.
Actors: Desktop users.
Primary scenario: Select a palette, preview it, then Save or Cancel.
Examples: Ivory on warm cream; Sage on pale green-gray.
Counterexamples: Existing System behavior and Soft CRT are unchanged.
In scope: Both built-in light palettes, matching native chrome and terminal, compact selector.
Out of scope: Custom import and separate terminal preference; the requested choices are interface themes.
Constraints: master, format 1, offline, four locales, preserve draft workflow.
Success signals: Keyboard-operable selector, matching palettes, persisted selection.
Evidence: Reviewed Retro Light prototype and user request for both variants.
Assumptions: The two light options use the matching light terminal shown by default in the prototype.
Unknowns: Native visual appearance outside this host.
Decision-blocking questions: None.
Proposed behaviors: None beyond scope.

## Requirement coverage

| Behavior | Requirement | Design | Proof |
|---|---|---|---|
| Choose a theme | REQ-UX-d5490bc0 | Native select and existing draft | Playwright and settings tests |
| Apply Retro Light colors | REQ-UX-af249d7e | Token palettes and explicit chrome and terminal mappings | Playwright and component tests |

## Design

**Approach:** REQ-UX-d5490bc0 replaces the tile grid with a labeled native select. REQ-UX-af249d7e adds Ivory and Sage theme tokens and maps both to native light mode. Xterm changes palette only when its effective theme changes.

**Interfaces and data:** Existing theme field gains two format-1 enum members; default, System resolution and Save/Cancel semantics are unchanged.

**Files and test seams:** Appearance, shared settings, theme CSS, native chrome, terminal and locales. Browser tests cover choice and colors; component tests cover native and terminal mapping.

**Risks and open decisions:** Preserve all existing choices and non-theme terminal colors. No new dependencies.

**Requirement map:** REQ-UX-d5490bc0 selector; REQ-UX-af249d7e shared setting and palette integrations.

Diagrams: [diagram_TASK-47f9b36a.md](diagram_TASK-47f9b36a.md).

## Log

- 2026-12-09 frame: journal opened
- 2026-12-09 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-09 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-09 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-09 build: red: retro-light.spec.ts exit 1, missing native selector and its options
- 2026-12-09 build: green: 90 focused Vitest and 3 Playwright tests passed; check:release-notes exit 0
- 2026-12-09 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-09 validate: returned to build - Add the specified Ivory cancellation case.
- 2026-12-09 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-09 validate: Final strict --run exit 0. Repository warnings concern inherited paths, scoped test paths, doc layout and unrelated untracked diagnostics. Native visual review not run. Local commit authorized by the master work-package policy.
- 2026-12-09 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-47f9b36a.md
changed: Ivory and Sage themes, compact native picker, matching chrome and terminal
evidence: Strict check exit 0; 90 focused Vitest and 3 Playwright tests passed
issues: No native visual review; advisory repository warnings remain
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-09)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-d5490bc0 - Select built-in themes through a compact picker
  - REQ-UX-af249d7e - Render both light retro palettes
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 006a219: 38 file(s) changed, 701 line(s) added; 1 file(s) not content-scanned
- checks: errors=0 warnings=706 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
