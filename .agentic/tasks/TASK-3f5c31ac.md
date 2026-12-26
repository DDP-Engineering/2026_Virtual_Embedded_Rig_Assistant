# TASK-3f5c31ac - Offer load_skill from the first request

stage: done
type: fix
interaction: autopilot
requirements: REQ-FUNC-3058a78d
parent:
branch: develop
base: d653d3e976e71e7509569d9173156e2a1415f8a5
opened: 2026-12-26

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

Problem: OBSERVED The system prompt tells the model to load a skill with load_skill before doing work it covers, but a session's first requests do not offer load_skill (`tool-offers.ts`). In 10 of 88 routing runs of 2026-12-26 the models first ran a useless command through run_command, such as `echo "loading skill"`; each one asked for an approval.
Desired outcome: STATED The user accepted the proposed repair: offer load_skill among the first tools and run the routing evaluator again.
Actors: VERA users and the model of a live session.
Primary scenario: A session starts in a workbench with enabled skills. The model reads their names in the prompt and calls load_skill in its first step.
Examples: OBSERVED Qwen3.8-27B and Ternary Bonsai 2.5 27B, reasoning low, evaluators/routing.
Counterexamples: A workbench that turns load_skill off does not get it, as for every other tool. Specialist tools still wait for discover_tools.
In scope: load_skill and, by RULING-002, run_program in the starter set, its requirement, tests, knowledge page and change notes; the routing evaluator before and after.
Out of scope: The prompt rules, discover_tools, the other tools that the prompt names (help, memory_save).
Constraints: STATED Work on `develop`, targeted tests only, one local commit by the coordinating chat (the user authorized local commits). No push.
Success signals: load_skill in the first request of a live turn; fewer useless commands in routing, with no lower share of runs that load the right skill first.
Evidence: OBSERVED `05_Software/evaluation-outputs/routing/2026-12-26_*`, `core/src/agent/tool-offers.ts`, `core/src/agent/prompt.ts`.
Assumptions: INFERRED The missing schema causes the useless commands; the repeated evaluation tests this.
Unknowns: The size of the effect on other models.
Decision-blocking questions: None.
Proposed behaviors: None beyond the accepted repair.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
|---|---|---|---|
| load_skill in the first request of a live session | REQ-FUNC-3058a78d (changed) | One more name in the starter set | Runtime edge test, native skills spec, routing evaluator with two models |
| run_program in the first request when the prompt lists plugin programs | REQ-FUNC-3058a78d (changed) | The runtime reads the prompt's programs section | Runtime edge test, live CLI test, routing evaluator with two models |


## Design

Skipped: load_skill joins the starter set in `tool-offers.ts`; run_program joins it when the prompt
has a programs section, which the runtime already receives with the prompt. No data format or dependency
changes. Eligibility, approval and the workbench's disabled tools apply as before.


## Log

- 2026-12-26 frame: journal opened
- 2026-12-26 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-26 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-26 design: skipped; next build - one name added in one file, no interface or format change
- 2026-12-26 build: red: npx vitest run runtime-edge.test.ts -t 'offers compact schemas' exit 1 - the first request does not offer load_skill (REQ-FUNC-3058a78d)
- 2026-12-26 build: green: npx vitest run core/src/agent and the session suites service, skills, programs, prompt-profile, branch-turn exit 0, 326 tests (REQ-FUNC-3058a78d)
- 2026-12-26 build: green: npm run test:e2e -- skills.spec.ts plugin-builder.spec.ts exit 0, 3 tests; vitest integration cli.test.ts and plugin-builder.test.ts exit 0, 42 tests; typecheck and lint exit 0
- 2026-12-26 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-26 validate: review round 1: both approved; the quality review asks to compare run_program and run_command use in routing, because a model can now load a skill without discover_tools
- 2026-12-26 validate: routing with load_skill only (Qwen3.8-27B, 32 cases): right skill first 31 of 32 (22 before), no useless command (5 before), but runs with run_command after a skill rose from 1 to 7 and runs with run_program fell from 10 to 5: without discover_tools the model does not see run_program. The Bonsai run was stopped for the next candidate
- 2026-12-26 validate: returned to build - run_program joins the first tools when the prompt lists plugin programs (RULING-002)
- 2026-12-26 build: red: npx vitest run runtime-edge.test.ts -t 'offers run_program from the start' exit 1 - run_program is not in the first request although the prompt lists programs (REQ-FUNC-3058a78d)
- 2026-12-26 build: green: vitest core/src/agent and the session suites exit 0, 327 tests; integration cli.test.ts and plugin-builder.test.ts exit 0, 42 tests; npm run test:e2e -- skills.spec.ts plugin-builder.spec.ts, 3 tests passed; typecheck, lint and release notes exit 0 (REQ-FUNC-3058a78d)
- 2026-12-26 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-26 validate: review round 2: both reviewers require a change - the CLI passed only the prompt text, so run_program was never offered there and the routing run, which uses the CLI, could not measure it; that run was stopped
- 2026-12-26 validate: red: npx vitest run --project integration cli.test.ts -t 'offers load_skill at once' exit 1 - the CLI's first request has no run_program with an enabled plugin program (REQ-FUNC-3058a78d)
- 2026-12-26 validate: returned to build - the CLI passes the prompt without its sections
- 2026-12-26 build: green: integration cli.test.ts and plugin-builder.test.ts exit 0, 43 tests; src/apps/cli and runtime-edge exit 0, 150 tests; typecheck and lint exit 0 (REQ-FUNC-3058a78d)
- 2026-12-26 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-26 validate: final check --strict --run exit 0 after the last edit
- 2026-12-26 validate: routing with the final candidate, 32 cases per model, before -> now: Qwen3.8-27B right skill first 22 -> 30, useless commands 5 -> 0, approvals 10 -> 5, runs with run_command after a skill 1 -> 2; Ternary Bonsai 2.5 27B right skill first 24 -> 32, passed 24 -> 30, useless commands 3 -> 0, approvals 15 -> 11, runs with run_command after a skill 10 -> 7. Runs with run_program fell 10 -> 6 and 7 -> 5: every lost first call had been refused, nine because the program is not installed here and one because two plugins declare it
- 2026-12-26 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-26 | decision=Offer load_skill in the first request of a session | reason=The user accepted the proposed repair after the routing evaluation; the prompt already requires load_skill | source=user | supersedes=none
- RULING-002 | date=2026-12-26 | decision=Offer run_program in the first request too | reason=The user accepted it after the routing result: the prompt asks for run_program when the workbench has plugin programs, but the tool was not offered | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-3f5c31ac.md
changed: load_skill and, with plugin programs, run_program are offered from the first request
evidence: strict check exit 0; routing with two models
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-26)

- stage: validate; type: fix; branch: develop
- requirements:
  - REQ-FUNC-3058a78d - Offer the compact tool set at turn start
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base d653d3e: 33 file(s) changed, 2694 line(s) added
- checks: errors=0 warnings=39 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
