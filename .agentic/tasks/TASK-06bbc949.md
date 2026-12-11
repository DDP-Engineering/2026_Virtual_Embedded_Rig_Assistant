# TASK-06bbc949 - Resolve the seven December 11 core review findings

stage: done
type: fix
interaction: autopilot
requirements: REQ-UX-4bea0003, REQ-FUNC-deb7eac8, REQ-FUNC-4ee03ca8, REQ-FUNC-bfd14725, REQ-UX-d455531b, REQ-FUNC-51165496
parent:
branch: master
base: b0f53f60ee2ece623ea63add3531f247883e65a5
opened: 2026-12-11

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

STATED: Implement all seven findings of the December 11 desktop/core report, starting with P2. Each correction needs its original scenario.
OBSERVED: 06_SoftwareDocu/2026-12-11-vera-core-review.html records a missing CSV/TSV folder, 5,005 clones per 1,000 tree entries, nine file scans per typed mention, a stale build log filter, generic overlap validation, a compatibility wrapper and duplicate byte transport decoding.
STATED: Use master and make the authorized local commit after validation. The existing report and inventory edit predate this package.
Success: auto-select all three documents, bound clones independent of entry count, coalesce rapid typing, refresh a filter without editing it, reject equal chunk/overlap and recover, validate existing PDF bounds and preserve both byte viewers.
Scope: core Windows desktop scenarios, existing local checks and the cited cleanup. No plugin or stored-format changes. No blocking questions.

## Requirement coverage

| Finding | Current contract and verification |
|---|---|
| 1 | REQ-FUNC-4ee03ca8: detect supported text documents during scan and creation. |
| 2 | File display ownership and live masking are unchanged. Compare actual IPC clone counts at 10 and 1,000 entries. |
| 3 | REQ-UX-4bea0003 and REQ-FUNC-bfd14725: rapid typing coalesces, the final selectable result uses the current token. |
| 4 | REQ-UX-d455531b: explicitly refresh the active Files name filter. |
| 5 | REQ-FUNC-deb7eac8: validate the existing indexing limits when creating a workbench. |
| 6 | REQ-FUNC-51165496: preserve PDF source and page bounds using the production validator. |
| 7 | Both viewers validate their shared byte transport. Preserve file revisions, cancellation and cache contracts. |


## Design

Approach: follow the corrections specified per finding in the report. Reuse documentKind; bind the tree label and identity projections once after the guarded asynchronous read; delay composer completion until typing pauses. Offer an explicit filename refresh beside the active filter. Validate creation with the shared schemas and associate the overlap error with its input. Remove the unused PDF compatibility method and share the byte response decoder.
Interfaces and data: use existing IPC requests, current snapshot ownership checks and current schemas. No new dependency or stored format. Each viewer keeps cancellation, bounds, revision checks and caching.
Files and test seams: scanner and native creation; DisplayDocuments and real docs.tree; Composer and native workbench.files; Files and build output; create/edit Indexing; document search tests; native Hex and large-text citations.
Risks: preserve opaque path generation even with Display disabled; check identity before projecting; reject late autocomplete results. Do not refresh the whole document index to refresh a filename search.
Requirement map: see coverage above. These are local changes within the existing component and IPC boundaries.


## Log

- 2026-12-11 frame: journal opened
- 2026-12-11 frame: completed; next specify - User requested the seven report fixes as one scoped package (7 Done checklist item(s) left unticked)
- 2026-12-11 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-11 design: completed; next build - Implement the local corrections specified in the reviewed report (6 Done checklist item(s) left unticked)
- 2026-12-11 build: Before: the two scanner and large-folder regressions failed, and the original review recorded manual or static evidence for all seven findings. After: Windows Electron saw all three files, indexed both tables, and found pins.csv#L2-L2. Each interleaved 10/1000 listing used 5 clones (1000-entry handler 15.6 to 24.1 ms). Rapid @register at 12 ms across 100 directories made one register lookup and selected the TSV. A single explicit refresh found the externally created build log after 11.5 s with the filter unchanged. 400/400 showed a linked error and disabled Create; 400/80 created the workbench. Source search and PDF tests confirm the obsolete method is gone, changed sources and page 2 are rejected and page 1 accepted. Hex and verified large-text native scenarios passed. Probe logs in 05_Software/test-outputs/core-review-fixes.
- 2026-12-11 build: Focused Vitest run: 210/211 passed across the nine touched and boundary suites; the keyboard-only session list test hit its 5 s timeout during the concurrent desktop build, then passed on its own. Native workbench, hex-viewer and large-text-citations specs: 6/6 passed. Typecheck and release notes passed. Advisory repository check reports existing context-length and historical traceability notes. Diff and evolution reviewed.
- 2026-12-11 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-11 validate: Round 1: the independent specification and implementation reviewers approved the same candidate. Existing project and environment contracts still apply. The corrected Files, viewer, workbench, document search and composer knowledge pages describe the affected interfaces.
- 2026-12-11 validate: final: python .agentic/aegis.py check --task TASK-06bbc949 --strict --run exit 0. Lint, typecheck, i18n and help passed. Strict OK with 0 errors, 705 advisory warnings and 44 notes. These include repository-wide historical records and context size, layout excludes localized help, notes and changelog, and traceability omits some test/display source paths directly exercised by the focused suite. The pre-existing untracked review HTML is outside this commit.
- 2026-12-11 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-06bbc949.md
changed: Seven core review findings fixed and verified on Windows.
evidence: Strict check exit 0. Six native tests, direct IPC scenarios, and nine focused test files including the isolated retry.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 1

## Delivery report (2026-12-11)

- stage: validate; type: fix; branch: master
- requirements:
  - REQ-UX-4bea0003 - Session composer
  - REQ-FUNC-deb7eac8 - Per-workbench embedding chunk policy
  - REQ-FUNC-4ee03ca8 - Scan a folder for documentation subfolders
  - REQ-FUNC-bfd14725 - Confined workbench path completion
  - REQ-UX-d455531b - Keep the Docs actions on the search row
  - REQ-FUNC-51165496 - Validate issued document citation bounds
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=1
- diff vs task base b0f53f6: 36 file(s) changed, 285 line(s) added; 1 file(s) not content-scanned
- checks: errors=0 warnings=705 notes=44
- checklist: 9/9 done
