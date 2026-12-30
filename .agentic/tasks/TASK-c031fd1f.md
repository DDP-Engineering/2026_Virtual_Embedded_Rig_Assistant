# TASK-c031fd1f - Open models in FreeCAD from VERA (#468)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-b93a399c, REQ-FUNC-d37a2092, REQ-UX-f5d6e9e4
parent:
branch: master
base: 7ca66fa90342a160339782d7b50d7cfb9678e068
opened: 2026-12-30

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

Problem: OBSERVED: no CAD format can be opened from VERA, and the FreeCAD that VERA unpacks registers no file types.
Desired outcome: STATED (#468): the user opens a model in FreeCAD with one click.
Actors: the user, in Files and on a file link in the chat.
Primary scenario: the agent names `mechanical-results/x/case.FCStd`; a click opens it in the FreeCAD that the plugin found.
Examples: FreeCAD is already open: the running window gets the file. No FreeCAD: the system's default program opens it.
Counterexamples: a file outside the workbench or of another type is refused before any program starts.
In scope: `.FCStd .step .stp .brep .brp .stl`, Files menu, chat links, reasons for a failure, the skill's file link.
Out of scope: reading the open document (#473), changing it (#474).
Constraints: STATED by the user on 2026-12-30: autopilot on the same branch, one commit per ticket, targeted tests only.
Local commits on `master` are authorized.
Success signals: the focused tests pass; on Windows a model opens in the found FreeCAD, also when one is already running.
Evidence: OBSERVED in the spike (#465): `freecad.exe --single-instance FILE` hands the file to a running window in both versions.
Assumptions: none.
Unknowns: Ubuntu, with the unpacked AppImage; belongs to #475.
Decision-blocking questions: none.
Proposed behaviors: recorded as requirements.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| FreeCAD from Files and chat links | REQ-FUNC-b93a399c (new) | `main/freecad-window.ts`, `docs.freecad`, `docs.openInFreecad` |
| CAD formats in the default program, reason without one | REQ-FUNC-d37a2092 (extended) | `externalDocumentExtensions`, `reveal-path.ts` |
| Order in Open in | REQ-UX-f5d6e9e4 (extended) | `file-actions.tsx` |

## Design

**Approach**: main finds `freecadcmd` with the provisioner and starts the window program beside it with an argument list,
detached, so that it outlives VERA. The renderer asks only whether it was found; it never names a program.
**Interfaces and data**: `docs.freecad` {workbenchId} -> {found}; `docs.openInFreecad` {workbenchId, path} -> {}.
Nothing is stored.
**Files and test seams**: `freecadWindow`, `openInFreecad` and `openDocument` take the launcher and the lookup as arguments.
**Risks and open decisions**: the place of the window program in an unpacked AppImage is covered by a test with a stand-in only.
**Requirement map**: see the table.

## Log

- 2026-12-30 frame: journal opened
- 2026-12-30 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-30 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-30 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-30 build: red: 5 failed, 94 passed (freecad-window, open-in-freecad, markdown, reveal-path, documents-ipc) before the code; green after: 103 passed, 1 skipped; tsc exit 0
- 2026-12-30 build: by hand on Windows 11 with the new code outside Electron: a model whose name has a space, an apostrophe and a non-ASCII letter opened in 1.1.4 and in 26.3.0 (unpacked archives, as VERA installs them); a STEP file then opened in the same window; FreeCAD kept running after the starting process ended. Both versions share one --single-instance channel, so a running window of the other version gets the file
- 2026-12-30 build: DEVIATION validate: not run on Ubuntu, no FreeCAD there - open condition of #475
- 2026-12-30 build: review round 1: spec and quality both required changes; fixed: ErrorMessage shows documents.noProgram and documents.freecadMissing (red: 'It was not found...', then green), check:i18n passes, a streaming reply's link opens and names FreeCAD like a finished one, REQ-UX-f5d6e9e4 links its order test; 223 passed, 1 skipped; tsc, biome, check:i18n exit 0
- 2026-12-30 build: correction to review round 1: the change to transcript.tsx had no effect and is reverted; file links in a reply that is still being written are inert by REQ-UX-b97e0d0c. The label of a link now follows the same condition as its click
- 2026-12-31 build: plugin part: skill names the candidate as a file link, help in four languages, freecad 0.6.0; nine focused test files 103 passed, 1 skipped; freecad.test.ts without FreeCAD 10 passed; tsc, biome, check:help, check:i18n, check:release-notes exit 0
- 2026-12-31 build: DEVIATION validate: the skill and help text of the plugin part was written after both reviews approved the app part - it only describes the reviewed behavior; the reviewers of #469 read the same files again
- 2026-12-31 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-31 validate: python .agentic/aegis.py check --task TASK-c031fd1f --strict --run: errors=0, strict ok; the warnings are files that no requirement lists or that lie outside the layout
- 2026-12-31 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-c031fd1f.md
changed:
evidence:
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-31)

- stage: done; type: feature; branch: master
- requirements:
  - REQ-FUNC-b93a399c - Open CAD models in FreeCAD from Files and chat links
  - REQ-FUNC-d37a2092 - Open an allowlisted workbench document in the default application
  - REQ-UX-f5d6e9e4 - Offer Open in default app in document tab and Files menus
- deviations: 2 recorded
  - validate: not run on Ubuntu, no FreeCAD there - open condition of #475
  - validate: the skill and help text of the plugin part was written after both reviews approved the app part - it only describes the reviewed behavior; the reviewers of #469 read the same files again
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 7ca66fa: 141 file(s) changed, 11651 line(s) added
- checks: errors=0 warnings=115 notes=40
- checklist: 9/9 done
