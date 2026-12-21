# TASK-3ceafc15 - Choose the prompt role per session in the composer and at delegation

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-396279ff, REQ-FUNC-a66961fa, REQ-FUNC-91701ed1, REQ-FUNC-89f32afb, REQ-FUNC-249048fe, REQ-FUNC-bce87a6d, REQ-FUNC-c482f487, REQ-FUNC-974f8672, REQ-UX-2428a0e0
parent:
branch: master
base: 10e8d9c5155737007c8bbef01ad2c92a6eadcebe
opened: 2026-12-21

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

Problem: The prompt role can only be chosen per workbench (STATED: "am putea sa adaugam selectie prompt per sesiune? nu per workbench?"). A session copies the workbench role at its first request and keeps it (OBSERVED: `promptChoices` in `core/src/sessions/service.ts`, REQ-FUNC-396279ff), but the user cannot see or change it in the session, and a delegated session takes the workbench's current role, not one suited to its task or its parent's (OBSERVED: `promptChoices` takes `host.promptRoles()`; only the machine snapshot comes from the parent).
Desired outcome: A session starts with the workbench role as default and the user can change it from the composer, beside the model and reasoning, without the control taking noticeable room (STATED: "aceasta va porni pe default - dar va avea posibilitatea sa modifice prompt-ul trimis", "selectia sa fie langa model sau langa reasoning", "fara sa ocupe loc"). When the model delegates, it may choose the delegated session's role from the task, for example Technical writer for documentation (STATED: "daca operatia delegata este pentru documentatie - sa selecteze rolul de technical writer").
Actors: the desktop user in the chat composer; the parent session's model launching a delegated session; the session service that records and applies roles.
Primary scenario: The user opens a session on a workbench set to Electronics assistant; the composer's role control shows Electronics assistant. The user picks Embedded developer, sends, and the request is built with that role. Later the model delegates "update the README" with role writer; the delegated session's requests use the Technical writer role and its composer shows it.
Examples: (1) Workbench Electronics, session switched to Tester before its first message: the first request uses Tester. (2) Session recorded Embedded; the user switches it to Reviewer between turns: the next request uses Reviewer, earlier turns are unchanged. (3) Delegation with role writer: the child uses Technical writer. (4) Delegation without a role from a parent recorded on Embedded while the workbench is on Electronics: the child uses Embedded.
Counterexamples: Changing the session's role does not change the workbench's role or other sessions (INFERRED from "per sesiune ... nu per workbench"). A role names prompt text only; it never changes the permission mode or approvals (OBSERVED: roles feed `buildSystemPrompt` only).
In scope: a session role control in the desktop composer beside the model and reasoning controls; recording a changed role on the session; staging a role change made while a reply runs, as model and reasoning changes are staged; an optional role on the delegation launch tool with parent-role fallback; the delegated session shows its role in its own composer; English, Romanian, German and French text; help and component knowledge.
Out of scope: changing the workbench-level role setting (stays as is); a role argument on delegated configure (the user asked about choosing at delegation, STATED); a role command in the terminal chat (no user request); the role in the parent's delegation status line or session list (it needs a wider `SessionSummary.delegation`; the child's composer already shows it, INFERRED sufficient); a transcript marker for a role change (model and reasoning changes show none, INFERRED consistency; not requested); more than one role per session (`promptRolesSchema` max 1, OBSERVED).
Constraints: pre-release policy - no migration, stored formats stay version 1 (AGENTS.md); the role list is the fixed `promptRoleIds` enum (OBSERVED); renderer reaches main only through validated IPC (L2); working on master with local commits only, no push, for a later release (STATED: "Work on the same master branch without pushing"); the journal branch is master, the default branch.
Success signals: core tests show a changed role is used from the next request on and survives reopening; delegation tests show an explicit role, the parent fallback and the workbench fallback; a renderer test shows the composer role control sets and stages the role; the composer row does not grow wider than today's model+reasoning+permission row at the default window size (manual check).
Evidence: `promptChoices`/`events.promptRoles` (latest `session.updated` wins, `ORDER BY seq DESC LIMIT 1`); `delegatedLaunchRequestSchema` has optional `modelRef` and `reasoning`; composer `session.model.set`/`session.reasoning.set` and `TurnConfiguration` staging; `.composer-controls` widths in `styles.css`; roles listed in `shared/src/session.ts`.
Assumptions: the existing role labels used by the workbench editor are the user-facing names (INFERRED from `workbench-prompt-profile.tsx`).
Unknowns: whether "No role" (the workbench's `none`) should be selectable per session - INFERRED yes, since the workbench offers it.
Decision-blocking questions: none; the user accepted the proposed placement, fallback order and delegation choice ("Yes, both").
Proposed behaviors (not yet accepted as requirements): the control shows the session's effective role (recorded, else the workbench's current) and recording a pick freezes it like the first request does; the delegation tool lists each role with a one-line purpose; an unknown role is refused like an unsupported reasoning level.

## Requirement coverage

| Behavior | Requirement | Kind |
|---|---|---|
| First request without a chosen role records the workbench's roles; latest recorded roles win | REQ-FUNC-396279ff | revised |
| User selects a role (or no role) for an idle, writable session | REQ-FUNC-91701ed1 | new |
| Role change while running (BUSY) or read-only/archived (DENIED) is refused | REQ-FUNC-89f32afb | new |
| A role staged while a reply runs is recorded with the next message | REQ-FUNC-249048fe | new |
| Environment choice still recorded at a first request after an earlier role pick | REQ-FUNC-bce87a6d | new |
| Delegated child role: launch role, else parent's, else workbench's | REQ-FUNC-c482f487 | new |
| Launch tool accepts and describes the roles | REQ-FUNC-974f8672 | new |
| Unknown role in a launch is rejected before a child exists | REQ-FUNC-a66961fa | revised |
| Composer role control: effective role, apply, stage, disabled | REQ-UX-2428a0e0 | new |

## Design

**Approach**: The session's prompt roles stay what they are today: the latest `session.updated.promptRoles` event of the session (`EventsRepository.promptRoles`, `ORDER BY seq DESC`). A user choice, a staged choice and a delegated launch each append that event; the first request records the workbench's roles only when none is recorded (REQ-FUNC-396279ff, REQ-FUNC-91701ed1). `promptChoices` is split so the environment choice is recorded at the first request whether or not roles are (REQ-FUNC-bce87a6d). Rejected: a separate `role` column on the session row - the event already persists, replays and survives reopening.

**Interfaces and data**:
- Core `SessionService.setRole(id, role: PromptRole | null)`: `idle(id)` (BUSY while running, DENIED read-only), DENIED when archived, then `update(id, {type: "session.updated", promptRoles: role ? [role] : []})`; returns the summary (REQ-FUNC-91701ed1, REQ-FUNC-89f32afb).
- IPC `session.role.set {sessionId, role: PromptRole | null} -> SessionSummary`, handled in `main/index.ts` like `session.model.set` (L2).
- `TurnConfiguration.role?: PromptRole | null`; `sendConfigured` records it in the same transaction before `startTurn` when defined (REQ-FUNC-249048fe).
- `delegatedLaunchRequestSchema.role?: PromptRole`; in the launch transaction the child gets `promptRoles` = launch role, else `promptChoices(parent).roles` (recorded, else the workbench's current), recorded with `recordUpdate` before `startTurn` (REQ-FUNC-c482f487). An unknown role fails schema parsing: INVALID before any child (REQ-FUNC-a66961fa). The tool parameter carries a `.describe` naming each role's purpose (REQ-FUNC-974f8672); the INVALID failure text names the role.
- Shared `sessionStateSchema.promptRoles?: PromptRole[]` projected from `session.updated` (`promptRoles`, else an older `promptProfile` mapped by `promptRolesOfProfile`), so the renderer knows the recorded role without a new query.
- Renderer: effective role = `state.promptRoles?.[0]` when recorded, else Electronics assistant when the session has user messages (REQ-FUNC-1d0e3cf1), else `resolvePromptRoles(workbench config)` (REQ-UX-2428a0e0).

**Files and test seams**: `shared/src/{session-state,ipc}.ts`; `core/src/sessions/{service,delegation}.ts`, `core/src/tools/delegated-sessions.ts`; `desktop/src/main/index.ts`; renderer `components/session/{composer,role-picker}.tsx`, `styles.css`, the four `locales`; help page for the composer. Tests: `core/src/sessions/prompt-profile.test.ts` (set, reject, staged, environment), `core/src/sessions/delegation.test.ts` (launch role, parent and workbench fallback, invalid role), `core/src/tools/delegated-sessions.test.ts` or the existing tool test (schema and description), `shared/src/session-state.test.ts` (projection), a renderer composer test, `main/ipc-router.test.ts` (channel table).

**Risks and open decisions**: Changing the role changes the system prompt, so a provider prompt cache is rebuilt once at the next request (accepted by the user's request to allow changes). Concurrency: `setRole` uses `idle` like `setModel`, and a staged role rides the send transaction, so no change lands inside a running turn. No stored format change beyond an optional state field; formats stay at version 1 (pre-release policy). The composer control is placed before the model select and gets its own class so the `label + label select` width rule keeps applying to the reasoning control.

**Requirement map**: REQ-FUNC-396279ff - recorded-or-workbench at first request, latest wins; REQ-FUNC-91701ed1 - `setRole` + IPC; REQ-FUNC-89f32afb - `idle` and archived checks; REQ-FUNC-249048fe - `TurnConfiguration.role` in `sendConfigured`; REQ-FUNC-bce87a6d - environment recorded independently in `promptChoices` and `prepareEnvironment`; REQ-FUNC-c482f487 - launch transaction records the child's roles; REQ-FUNC-974f8672 - tool param schema and description; REQ-FUNC-a66961fa - schema parse rejects unknown roles; REQ-UX-2428a0e0 - `RolePicker` in the composer.

## Log

- 2026-12-21 frame: journal opened
- 2026-12-21 frame: completed; next specify - scope from the user's request and accepted proposal; autopilot, no blocking question (7 Done checklist item(s) left unticked)
- 2026-12-21 specify: frame narrowed before specify: the delegated session's role shows in its own composer, not in the parent's delegation status line
- 2026-12-21 specify: completed; next design - 7 requirements created, 2 revised (7 Done checklist item(s) left unticked)
- 2026-12-21 design: completed; next build - design written; autopilot (6 Done checklist item(s) left unticked)
- 2026-12-21 build: red: vitest run sessions/prompt-profile.test.ts sessions/environment-context.test.ts exit 1 - setRole missing, staged role ignored (REQ-FUNC-91701ed1, REQ-FUNC-89f32afb, REQ-FUNC-249048fe, REQ-FUNC-bce87a6d, REQ-FUNC-396279ff)
- 2026-12-21 build: red: vitest run sessions/delegation.test.ts -t role exit 1 - child takes the workbench role, launch has no role (REQ-FUNC-c482f487); unknown role already INVALID through strictObject (REQ-FUNC-a66961fa)
- 2026-12-21 build: red: vitest run tools/delegated-sessions.test.ts exit 1 - launch schema has no role (REQ-FUNC-974f8672); forwarding case passes already, kept as a guard
- 2026-12-21 build: green: vitest run prompt-profile, environment-context, delegation, delegated-sessions, review-turn, service, turn-limit, session-state tests exit 0; typecheck exit 0 (REQ-FUNC-396279ff, REQ-FUNC-91701ed1, REQ-FUNC-89f32afb, REQ-FUNC-249048fe, REQ-FUNC-bce87a6d, REQ-FUNC-c482f487, REQ-FUNC-974f8672, REQ-FUNC-a66961fa)
- 2026-12-21 build: green: vitest run workspace.test.ts -t 'composer role control' exit 0 (REQ-UX-2428a0e0); desktop workspace, workbench-prompt-profile, ipc-router, bridge tests 122 passed; check:help and check:release-notes exit 0. Manual: mock renderer at 800x600, role control 133px on one row with model, mode and tools; idle selection of Technical writer persisted through session.role.set.
- 2026-12-21 build: DEVIATION build: session-state.test.ts projection test replaced without a recorded red run - the projection change was made with the IPC schema; its green run is recorded with the core tests.
- 2026-12-21 build: evolution reviewed: 33 files, 2 added (role-picker.tsx, prompt-role-labels.ts), all within the design. check: 0 errors, 46 warnings, all already present (context-size of large knowledge pages incl. sessions.md and chat-ui.md, which this task grows by one paragraph each; older journal headers and ticket refs; stale paths in REQ-UX-a5037b51); none limits this candidate.
- 2026-12-21 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-21 validate: knowledge pages sessions.md, chat-ui.md, workbench-editor.md updated in place; project.md core sentence no longer says a session freezes its role; environment.md has no role claim. Manual REQ-UX-2428a0e0: mock renderer (?mock=chat) at 800x600, composer row role 133px, model 115px, mode 165px, tools on one line; selecting Technical writer on an idle session kept it after the session.role.set round trip; tooltip shows the role description.
- 2026-12-21 validate: review round 1 findings: spec1 environment-context test does not prove the Tester role is used and kept; spec2 manual row check lacked the reasoning picker; quality1 composer falls back to Electronics on user messages while core uses recorded turns (imported transcripts show Electronics, run with workbench role); quality2 no test for failed session.role.set; quality3 no test for role staged with a model change; quality4 (uncertain) promptProfile projection branch; quality5 (uncertain) possible flicker after save.
- 2026-12-21 validate: returned to build - review round 1: spec1, spec2, quality1-3 (quality4-5 assessed and logged)
- 2026-12-21 build: build fixes round 1: quality1 composer falls back on hasTurns (state.turns) like core hasTurn; spec1 environment-context test now asserts the prompt got [tester] and EventsRepository.promptRoles is [tester]; quality2+3 new workspace test: fallback by turns, failed session.role.set shows errors.BUSY and keeps the recorded role, a role staged with a model change and a model revert is sent with modelRef null and role reviewer. quality5 checked, no change: session.updated is not a live event so use-session-events flushes it at once, and main publishes it before the invoke reply. quality4 kept: promptProfile is a field of the current event schema read by core under active REQ-FUNC-1d0e3cf1; the projection mirrors core so the control shows what the turn uses; dropping the field is a separate change.
- 2026-12-21 build: green: vitest 10 focused files (core prompt-profile, environment-context, delegation, delegated-sessions, review-turn; shared session-state; desktop workspace, workbench-prompt-profile, ipc-router, bridge) 208 passed exit 0; typecheck exit 0; biome clean (REQ-FUNC-bce87a6d, REQ-UX-2428a0e0)
- 2026-12-21 build: Manual REQ-UX-2428a0e0 (spec2): mock renderer ?mock=chat with a reasoning control of the ReasoningPicker markup (Maximum) inserted after Model. At the default 1280x800 window: role 133, model 115, reasoning 112, permission 165, tools 156 px on one line (row 789 px). At the 1024x640 minimum the tools wrap to a second line, as the existing rule that composer selectors wrap in narrow layouts allows.
- 2026-12-21 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-21 validate: final: python .agentic/aegis.py check --task TASK-3ceafc15 --strict --run exit 1; lint, typecheck, help ok; i18n FAIL 'unregistered dynamic translation call': check-i18n.mjs accepts t(list[...]) only where defineTranslationKeys is declared in the same file, and the role key lists moved to prompt-role-labels.ts.
- 2026-12-21 validate: returned to build - final proof: i18n check rejects role label lookups outside the file that declares the key lists
- 2026-12-21 build: build fix: prompt-role-labels.ts keeps the key lists private and exports roleName(t, role) and roleDescription(t, role|null); role-picker.tsx and workbench-prompt-profile.tsx call them; chat-ui.md notes why.
- 2026-12-21 build: green: check:i18n exit 0; typecheck exit 0; biome clean; vitest workspace.test.ts + workbench-prompt-profile.test.ts 90 passed exit 0 (REQ-UX-2428a0e0)
- 2026-12-21 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-21 validate: final: python .agentic/aegis.py check --task TASK-3ceafc15 --strict --run exit 0; ran lint, typecheck, check:i18n, check:help (tests not in [check] run; focused vitest 208 + 90 passed earlier on this candidate). 56 warnings: 46 already present (context-size, journal-header, outside-layout, stale-paths, ticket-ref) and 10 uncovered-source for 8 test files linked as linked_tests plus renderer mocks/sessions.ts and workbench-prompt-profile.tsx, changed only for the mock channel and the shared role labels; none limits the candidate.
- 2026-12-21 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-3ceafc15.md
changed:
evidence: python .agentic/aegis.py check --task TASK-3ceafc15 --strict --run exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-21)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-396279ff - Record the workbench's prompt roles at a first request without a chosen role and keep them
  - REQ-FUNC-a66961fa - Reject invalid delegated launch options
  - REQ-FUNC-91701ed1 - Record a prompt role the user selects for a session
  - REQ-FUNC-89f32afb - Reject a session role change while a turn runs or the session cannot be written
  - REQ-FUNC-249048fe - Record a role staged with a message before that turn's requests
  - REQ-FUNC-bce87a6d - Keep the environment choice of a first request after an earlier role choice
  - REQ-FUNC-c482f487 - Resolve a delegated session's prompt role from the launch, the parent or the workbench
  - REQ-FUNC-974f8672 - Describe each prompt role in the delegated launch tool
  - REQ-UX-2428a0e0 - Offer the session's prompt role beside the model selector
- deviations: 1 recorded
  - build: session-state.test.ts projection test replaced without a recorded red run - the projection change was made with the IPC schema; its green run is recorded with the core tests.
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base 10e8d9c: 49 file(s) changed, 923 line(s) added
- checks: errors=0 warnings=56 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
