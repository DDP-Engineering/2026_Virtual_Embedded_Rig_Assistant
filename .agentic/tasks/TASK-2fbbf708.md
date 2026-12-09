# TASK-2fbbf708 - Add Silverline Light and Silverline Dark themes

stage: validate
type: feature
interaction: autopilot
requirements: REQ-UX-ef376b79
parent:
branch: master
base: e205b9ee0f3b9fb19630c56f7ed806098e3b82f5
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

Problem: OBSERVED Silverline is an HTML preview only.
Desired outcome: STATED implement Light and Dark as separate built-in themes.
Actors: Desktop users.
Primary scenario: Select either in Appearance, preview, Save or Cancel.
Examples: Dark uses white on charcoal; Light uses black on light gray.
Counterexamples: No chromatic theme accents or CRT animation.
In scope: Grayscale theme chrome, app tokens, terminal, help and release notes.
Out of scope: Other pending work, including modern palettes; user content is not filtered.
Constraints: Shared master, format 1, offline, retain application layout.
Success signals: Preview, persistence, cancellation and corresponding native and terminal colors.
Evidence: OBSERVED 09_Others/vera-silverline-theme-preview.html and established theme plumbing.
Assumptions: None.
Unknowns: Native visual fit.
Decision-blocking questions: None.
Proposed behaviors: None.

## Requirement coverage

| Outcome | Requirement | Design | Proof |
|---|---|---|---|
| Two named monochrome themes | REQ-UX-ef376b79 | Existing built-in theme path | Browser/desktop tests |

## Design

### Approach
Use neutral RGB semantic tokens and restrained rounded screen accents. Distinguish errors through existing labels and weight, not hue.

### Interfaces and data
Extend the existing theme enum; preview remains local to the renderer; Save persists and updates native chrome. Set grayscale xterm ANSI colors.

### Files and test seams
Settings, window chrome, renderer tokens, terminal, help and release notes.

### Risks and open decisions
Preserve visible focus; do not filter user images or apply a screen-wide filter.

### Requirement map
REQ-UX-ef376b79 covers the two built-in choices.

## Log

- 2026-12-09 frame: journal opened
- 2026-12-09 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-09 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-09 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-09 build: Red: selected Silverline native chrome Vitest cases failed as expected before implementation
- 2026-12-09 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-09 validate: returned to build - Map extended ANSI indices to grayscale
- 2026-12-09 build: completed; next validate (6 Done checklist item(s) left unticked)

## Rulings


## State

status: waiting
reported: validate - paused
next: Run final strict proof on integrated themes
must_read: .agentic/tasks/TASK-2fbbf708.md, .agentic/steps/5_validate.md
changed:
evidence: Three Vitest, one Playwright, both reviews; Windows local launch confirmed
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2
