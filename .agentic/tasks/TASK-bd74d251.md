# TASK-bd74d251 - Move workbench Memory settings into Agent and chat and remove the workbench Data & privacy section

stage: done
type: change
interaction: autopilot
requirements: REQ-FUNC-91bd590f, REQ-UX-3d0691bc, REQ-UX-2ddcd667
parent:
branch: master
base: 7e5cb85b3487f034b8996de34070e16d2cb0bae3
opened: 2026-12-20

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

Problem: The workbench settings (Edit workbench, New Workbench) have a "Data & privacy" section that holds only the Memory group (Agent memory select and the saved-notes manager) (OBSERVED: `workbench-config-form.tsx` `configSections` key `"privacy"`, render block after the fieldset). The user wants it moved: "move the workbench settings - data and privacy to agent and chat (and remove the data and privacy" tab)" (STATED).
Desired outcome: The Memory group (same controls, ids, disabled/read-only behavior) appears at the end of the Agent and chat section, outside the fieldset; the workbench form has no "privacy" section or nav button; every place that names the old location (memory-off prompt rule, tests, help in en/ro/de/fr, knowledge pages, requirements) names Edit workbench > Agent and chat (STATED in the brief).
Actors: Engineer editing a workbench; the model, which reads the memory-off rule in the system prompt.
Primary scenario: Engineer opens Edit workbench > Agent and chat, scrolls to Memory, changes Agent memory, saves; saved notes are managed there, also on a read-only workbench.
Examples: Edit workbench nav lists general, interface, instructions, documents, embeddings, agent, skills, tools, plugins (and advanced when shown) - no privacy. Memory off: prompt rule says it can be turned on in Edit workbench > Agent and chat.
Counterexamples: App settings > Data & privacy is unchanged (Memory default, delegated Full Access, notifications, background operation) (STATED).
In scope: `workbench-config-form.tsx`; core `agent/prompt.ts` memory-off line and `prompt.test.ts` assertion; renderer `workspace.test.ts` section list; e2e `workbench-memory.spec.ts` selector; help `{en,ro,de,fr}/workbenches.md` and `chat-and-sessions.md` line 5; knowledge pages about the workbench editor and the prompt; REQ-FUNC-91bd590f, REQ-UX-3d0691bc and spec REQ-FUNC-9441c5d6; CHANGELOG `### Changed` line (STATED).
Out of scope: App-level Settings > Data & privacy page and its help/knowledge (STATED); stored data and config format (no migration, pre-release; STATED); styles.css (STATED constraint).
Constraints: Shared working tree on master with others' uncommitted work: no state-changing git; exact-string edits only in others' files (prompt.ts, prompt.test.ts, agent-runtime.md, chat-and-sessions.md, workspace.test.ts) (STATED). Targeted tests only; no e2e or full suite (STATED). On the default branch `master` (OBSERVED: `git branch --show-current`).
Success signals: prompt test passes with the new location; workspace test lists sections without privacy; typecheck passes; grep finds no "Edit workbench > Data & privacy" (or translations) left in product, help, knowledge or active requirements.
Evidence: OBSERVED `workbench-config-form.tsx` lines 33-46, 138, 165-168, 520-551; `prompt.ts:83`; `prompt.test.ts:333`; `workspace.test.ts:1049`; `workbench-memory.spec.ts:91`; help `*/workbenches.md:101`, `*/chat-and-sessions.md:5`; knowledge `workbench-editor.md:29,36`, `workbench.md:67`, `agent-runtime.md:68`, `help.md:14`; REQ-FUNC-91bd590f, REQ-UX-3d0691bc, spec REQ-FUNC-9441c5d6.
Assumptions: INFERRED - the Memory group needs `indexLease !== undefined` as today, so New Workbench (no lease) shows no Memory group in Agent and chat, matching today's hidden privacy tab there.
Unknowns: none blocking.
Decision-blocking questions: none.
Proposed behaviors: (accepted by the brief) render the Memory region after the fieldset when `section === "agent" && indexLease !== undefined`.

## Requirement coverage

| Behavior | Requirement | Action |
|---|---|---|
| Workbench editor sections: no Data & privacy; Memory group at the end of Agent and chat | REQ-UX-3d0691bc | revised |
| Memory-off prompt rule names Edit workbench > Agent and chat | REQ-FUNC-91bd590f (spec REQ-FUNC-9441c5d6) | revised |
| Memory preference draft/Save behavior unchanged, only relocated | REQ-UX-2ddcd667 | reused (location-agnostic) |

## Design

Skipped: the product change is one render block moved within `workbench-config-form.tsx` plus one prompt string in `prompt.ts`; no new interface, data format or dependency. The rest is tests, help and records.


## Log

- 2026-12-20 frame: journal opened
- 2026-12-20 frame: completed; next specify - scope recorded (autopilot) (7 Done checklist item(s) left unticked)
- 2026-12-20 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-20 design: skipped; next build - one-file UI move plus one prompt string; no new interface, data format or dependency
- 2026-12-20 build: red: npmw exec -- vitest run prompt.test.ts workspace.test.ts -t 'where to turn it on|creation page's sections' exit 1 - off rule still names Data & privacy; editor still lists the privacy section (REQ-FUNC-91bd590f, REQ-UX-3d0691bc)
- 2026-12-20 build: green: npmw exec -- vitest run prompt.test.ts workspace.test.ts -t 'where to turn it on|creation page's sections' exit 0 (REQ-FUNC-91bd590f, REQ-UX-3d0691bc); npmw run typecheck exit 0
- 2026-12-20 build: discovery: full run of prompt, workspace and workbench-{chat,activity,advanced,interface,plugins,tools} tests exit 1 - 168 passed, 1 failed: workspace.test.ts 'Settings tabs' expects no 'logins' section, which HEAD 231d5791 added; pre-existing and unrelated to this task, left untouched
- 2026-12-20 build: check: errors=0; remaining warnings are repository-wide (help/ outside layout globs, others' uncommitted files uncovered, context sizes, legacy journals) and none limits this candidate
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: review round 1: spec and quality changes_required - CHANGELOG Unreleased lines 51 and 114 still named the workbench Data & privacy location; nit: fr/ro chat-and-sessions line 5 used non-UI labels for Edit workbench
- 2026-12-20 validate: returned to build - review round 1 findings: CHANGELOG contradictions, fr/ro Edit workbench labels
- 2026-12-20 build: green: round 1 fixes applied (CHANGELOG lines, fr/ro labels); npmw run check:help exit 0
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: final: aegis check --task TASK-bd74d251 --strict --run exit 0; lint, typecheck, i18n, help ok; strict ok; 84 repository-wide warnings (help/ outside layout globs, others' uncommitted files uncovered, page sizes, legacy journals, REQ-UX-a5037b51 stale path) not from this task; e2e workbench-memory.spec.ts not run by instruction; pre-existing workspace.test.ts 'Settings tabs' logins failure out of scope
- 2026-12-20 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-bd74d251.md
changed: workbench-config-form.tsx (Memory group moved to agent, privacy section removed), prompt.ts off rule, tests, help x8, knowledge x4, CHANGELOG
evidence: aegis check --task TASK-bd74d251 --strict --run exit 0
issues: pre-existing workspace.test.ts 'Settings tabs' failure (logins section from HEAD 231d5791); e2e not run by instruction
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-20)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-FUNC-91bd590f - Tell the model where to turn memory on when it is off
  - REQ-UX-3d0691bc - Edit an open workbench with the creation page's sections
  - REQ-UX-2ddcd667 - Configure Desktop memory with app and workbench preferences
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 7e5cb85: 72 file(s) changed, 2364 line(s) added
- checks: errors=0 warnings=84 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
