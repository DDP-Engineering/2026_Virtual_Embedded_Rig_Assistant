# TASK-fd8caf5b - Configure the prompt instruction limit per workbench

stage: done
type: change
interaction: autopilot
requirements: REQ-DATA-446edf2a, REQ-DATA-96ef3dd6, REQ-UX-9ea9184f
parent:
branch: ddp/help-tab
base: 01ec6dfaac9c5c12edbb898b079c34460df2d6d5
opened: 2026-12-08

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

Problem: OBSERVED The prompt builder, workbench service and edit warning assume a fixed 16 KiB UTF-8 prefix for WORKBENCH.md.
Desired outcome: STATED Expose that limit in Edit workbench Advanced, retaining 16 KiB as the default and allowing increases per workbench.
Actors: Workbench owner, Advanced settings, prompt builder and workbench instruction read/save routes.
Primary scenario: Save a 32 KiB override on a workbench with 20 KiB of instructions; the next prompt includes all 20 KiB and the draft warning clears.
Examples: Reset restores 16 KiB; another workbench retains its own limit; a multibyte scalar straddling a limit is omitted whole.
Counterexamples: A larger prompt limit does not truncate storage or raise the model's total context budget.
In scope: A workbench-only integer KiB override, localized field and warning, consistent prompt prefix, existing Save/Cancel/Reset behavior, and focused proof.
Out of scope: INFERRED The requested feature does not change model windows, history compaction, transcript format, or the full saved instruction text.
Constraints: STATED 16 KiB default. OBSERVED Existing Advanced validation/routing and format 1; ddp/help-tab contains unrelated approved local work.
Success signals: Larger override persists per workbench, prompt and warning honor it, Reset restores 16, exact and multibyte boundaries hold, and no content is lost.
Evidence: shared Advanced registry, Desktop/CLI buildSystemPrompt calls, WorkbenchService get/updatePinned, WorkbenchEditor and existing bounds tests.
Assumptions: INFERRED Use the established bounded Advanced field pattern with a positive 1–128 KiB range to support both compact and larger prompts. Existing model context validation still applies.
Unknowns: The best value depends on the workbench instructions and selected model.
Decision-blocking questions: None.
Proposed behaviors: None.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
| --- | --- | --- | --- |
| Resolve one workbench-specific UTF-8 instruction limit with default 16 KiB. | REQ-DATA-446edf2a | Shared resolved limit drives prompt, service and draft warning. | Verify default, larger exact and multibyte cutoffs and full saved text. |
| Save or clear a valid override at workbench scope. | REQ-DATA-96ef3dd6 | Register integer KiB through the existing settings schema. | Scope/range tests and reload after save/reset. |
| Present an editable control and show the draft threshold. | REQ-UX-9ea9184f | Use the existing localized Advanced field and warning. | Browser verifies default, invalid input, increase, Save and Reset. |


## Design

The shared Advanced setting pinnedContextKiB is workbench-only and uses integer 1–128 KiB, default 16, applying to the next operation. Resolve it once per consumer from the stored or draft workbench Advanced values, yielding the display value and corresponding UTF-8 byte threshold. The Desktop and CLI already pass the workbench config to the prompt builder. Core keeps whole Unicode scalars and writes the actual limit in the marker. WorkbenchService uses the same limit for both pinned responses, retaining the entire file. The editor uses the draft value during edits and the mock API uses the saved value. Save, Cancel, Reset, persistence, invalid values and total request budgeting use their existing paths. No new IPC or format version.


## Log

- 2026-12-08 frame: journal opened
- 2026-12-08 frame: completed; next specify
- 2026-12-08 specify: completed; next design
- 2026-12-08 design: completed; next build
- 2026-12-08 build: red: focused Vitest exit 1. The setting is absent, the generated prompt still clips at 16 KiB, and WorkbenchService rejects the override. The failed service fixture also needs unconditional cleanup to close SQLite.
- 2026-12-08 build: green: focused Vitest run across Advanced, prompt, WorkbenchService and workbench Advanced UI exited 0 (124 passed, 2 skipped). Playwright instructions limit scenario exited 0; checked default and dynamic warning, out-of-range save protection, 32 KiB save and reset, full text retention. Release-note check passed and advisory check found zero errors.
- 2026-12-08 build: completed; next validate
- 2026-12-08 validate: returned to build - Reconcile the fixed 16 KiB statement in project context with the verified configurable limit.
- 2026-12-08 build: Reconciled the project context instruction limit with the verified behavior. The candidate code and tests did not change; reused the 124-test and browser proof.
- 2026-12-08 build: completed; next validate
- 2026-12-08 validate: final: python .agentic/aegis.py check --task TASK-fd8caf5b --strict --run exit 0. Lint, TypeScript, four-language strings and help passed. No errors or promoted warnings. Advisory findings concern repository metadata, path classification and the pre-existing local layout changes. Focused Vitest and Playwright evidence remains green.
- 2026-12-08 validate: completed; next done
- 2026-12-08 done: The user authorized one local VERA 0.8.0 commit containing the prompt, interface and workbench instruction-limit changes on ddp/help-tab. Push is withheld.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-fd8caf5b.md
changed: Made the WORKBENCH.md byte limit a saved workbench Advanced setting
evidence: Strict validation passed. 124 focused tests passed, with 2 skipped, and the browser Save and Reset regression passed.
issues: Advisory repository metadata and path warnings.
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-08)

- stage: validate; type: change; branch: ddp/help-tab
- requirements:
  - REQ-DATA-446edf2a - Bound pinned prompt context at a UTF8 boundary
  - REQ-DATA-96ef3dd6 - Store Advanced settings per application, workbench and session
  - REQ-UX-9ea9184f - Edit an Advanced setting with inherit, reset and apply timing
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 01ec6df: 34 file(s) changed, 523 line(s) added
- checks: errors=0 warnings=711 notes=44
- checklist: 9/9 done
