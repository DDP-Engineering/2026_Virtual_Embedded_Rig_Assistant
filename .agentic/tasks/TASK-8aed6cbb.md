# TASK-8aed6cbb - FreeCAD enclosure: lid cutouts take board x and y

stage: done
type: change
interaction: autopilot
requirements: REQ-DATA-10208140, REQ-FUNC-6bcfe1ea
parent:
branch: feature/147-mechanical-integration
base: 9fdc18871c5df19436e137efdf731b4adb87966d
opened: 2026-12-01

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

Problem: A lid cutout's centre is given as `position` (board x) and `elevation` (board y), the wall-cutout field names reused with a different meaning (OBSERVED: `templates.py` `_cutout_box`, spec REQ-DATA-10208140). In a real VERA session (ChatGPT gpt-6.2-sol, 2026-12-01) the model's first enclosure request gave the lid LED cutout `x`/`y` and was refused with exit 2, then corrected itself (OBSERVED: `D:/Temp/vera-mec-session/wb/.vera/vera.db`).
Desired outcome: A lid cutout takes its centre as board coordinates `x` and `y`, the same names mounting holes use; wall cutouts keep `position` (along the wall) and `elevation` (above the board top). The spreadsheet aliases follow: `<id>X`/`<id>Y` for lid cutouts (STATED: user "Yes, do both" to "make lid cutouts accept board x/y").
Actors: the VERA agent writing a generate request; a user editing the Parameters spreadsheet through modify.
Primary scenario: the agent asks for an LED hole in the lid at board (50, 30): `{"id": "led", "wall": "lid", "shape": "round", "x": 50, "y": 30, "diameter": 3}` -> generate passes with the opening centred at board (50, 30); modify targets `Parameters.ledX`.
Examples: the fixture `enclosure.json` led cutout (board 50, 30, diameter 3).
Counterexamples: a lid cutout with `position`/`elevation` is refused as unknown keys (`request`); a wall cutout with `x`/`y` is refused likewise.
In scope: request reading, rules, aliases, from_aliases, the builder's lid tools, fixtures, tests, README, skill, spec text.
Out of scope: wall cutout field names (the session used them correctly - OBSERVED); accepting both spellings (no backward compatibility before release - repository rule in memory `no-backward-compat`).
Constraints: pre-release, plugin version stays (no migration of older FCStd candidates: INFERRED none exist outside tests); LF files; branch feature/147-mechanical-integration, not pushed.
Success signals: generate with the x/y lid cutout passes and its cutout-led check is centred at board (50, 30) as before; position/elevation on a lid cutout is refused; a modify of `Parameters.ledX` keeps the lid rules working; focused freecad tests green.
Evidence: real-session tool calls in vera.db; `templates.py` lines 119-131, 192-199, 345, 379; `vera_build.py` 131-138.
Assumptions: none beyond the INFERRED one above.
Unknowns: none.
Decision-blocking questions: none.
Proposed behaviors: (accepted by the user) lid cutouts use `x`/`y`; aliases `<id>X`/`<id>Y`; rect lid cutout `width` along x and `height` along y (unchanged meaning, now documented).

## Requirement coverage


## Design


## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify - scope recorded (autopilot); user approved the x/y change (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design - REQ-DATA-10208140 spec: lid cutout fields x/y and aliases (7 Done checklist item(s) left unticked)
- 2026-12-01 design: skipped; next build - field rename inside templates.py and vera_build.py; no new interface or component
- 2026-12-01 build: observed: Windows 11, FreeCAD 1.1.4 - focused freecad.test.ts (malformed/template refusals incl. lid position/elevation and wall x/y, enclosure generate with cutout-led centred at [53.0, 33.0, 21.6], modify Parameters.ledX rule, drawing, fit placement and collisions) 8 passed; Biome clean
- 2026-12-01 build: observed: real VERA session 2026-12-01 (ChatGPT gpt-6.2-sol) in D:/Temp/vera-mec-session - model's first enclosure request gave the lid cutout x/y and was refused; enclosure, fit chain and bracket FEA then all passed; recorded in the plugin README Evidence
- 2026-12-01 build: completed; next validate - lid cutouts take x/y; tests, spec and docs updated (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 1 - spec: alias inventory (spec line 103) still named <id>Position/<id>Elevation for every cutout, fixed; quality approved (wall-less cutout gets extra key errors alongside the wall error: harmless, kept); the freecad.test.ts optional-chaining fix is an unrelated Biome error from MEC-02
- 2026-12-01 validate: completed; next done - two reviews approved (round 2); focused Windows tests green; real-session evidence recorded (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=Lid cutouts take x/y (board coordinates) only; position/elevation stay for wall cutouts; no second spelling | reason=the real-session model guessed x/y; holes already use x/y; pre-release, no compatibility code | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-8aed6cbb.md
changed: 0 created, 1 revised
evidence:
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2
