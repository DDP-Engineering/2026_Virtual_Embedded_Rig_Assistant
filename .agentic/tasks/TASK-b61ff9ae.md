# TASK-b61ff9ae - Context breakdown by category and exact prompt viewer (#426)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-d1ba52d3, REQ-UX-cc81d242, REQ-UX-e16d9d83, REQ-FUNC-66feb27c, REQ-FUNC-97540c87
parent:
branch: master
base: f66e7a08e694a906a67ba7050ce477885eb6bd62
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

Problem: The context dialog shows only totals (window, input budget, output reserve, margin, counted tokens); the user cannot see which parts of the request fill the context, nor the text VERA adds to the request (OBSERVED: apps/desktop/src/renderer/components/session/usage-meter.tsx, session-inspector.tsx). STATED (#426): "The context dialog shows what the request is made of, by category, and lets the user read the exact prompt text sent to the model."
Desired outcome: The context dialog has Summary (today's content) and Breakdown views. Breakdown shows a stacked bar and a list of categories with tokens and percent, empty categories hidden, labelled as estimates. A click on System rules, WORKBENCH.md, Environment, Skills, Programs or Tool definitions opens a read-only viewer with the exact text sent, with a copy action (STATED: #426, user "ok - inclusiv bonus").
Actors: the Desktop user of a session; the agent runtime that prepares each request.
Primary scenario: The user sends a message; the runtime prepares the request view, counts it, sends it. The user opens the context indicator, chooses Breakdown, sees e.g. Tool definitions 9%, Files 55%, Checkpoint 21%; clicks Tool definitions and reads the names and JSON schemas offered in that request.
Examples: A first request with no tool results shows System rules, WORKBENCH.md, Environment, Tool definitions, User messages only. A request after compaction shows Checkpoint. A request with an attached image shows Images. A request whose old tool results were shortened counts them in their reduced form (STATED: #426 Done list).
Counterexamples: Messages, Thinking, Tool results, Checkpoint and Images are not clickable (STATED: #426 lists only the six prompt categories). A historical summary request is not a chat request and does not replace the breakdown (OBSERVED: foldUsage keeps context figures while compaction runs, shared/src/session-state.ts).
In scope: per-request category measurement in core on the view actually sent; sections returned by buildSystemPrompt; the breakdown carried by usage.updated into SessionState.usage; Desktop Breakdown view and prompt-text viewer; help and strings in en, ro, fr, de; CHANGELOG (STATED: #426).
Out of scope: the "added over time" chart per turn (STATED: #426 Out of scope); CLI display (INFERRED: #426 names only Desktop; the CLI keeps its current context inspection); prompt profiles and environment snapshot (PRM-01/PRM-02, #424/#425).
Constraints: L1 core stays host-free; L2 renderer reaches main only through typed IPC; L9 all strings through i18n; L10 persisted formats stay version 1 with no migrations (an optional field on usage.updated is additive); L11 tests never call a real model (OBSERVED: .agentic/context/project.md). Counting must not noticeably slow request preparation (STATED: #426). On the default branch master (OBSERVED: git branch --show-current), the developer may move the work to a task branch.
Success signals: categories sum to the request total shown in the dialog; reduced tool results counted in reduced form; compaction and image cases show their categories; the viewer text equals the system prompt and tool specs passed to the gateway for that request (STATED: #426 Done; epic #423 integrated acceptance).
Evidence: OBSERVED production counting is ContextPolicy with conservativeCounter (UTF-8 JSON bytes plus framing, 2048 per image), scaled by session calibration (core/src/agent/context.ts; service.ts:2204 and 2921 construct new ContextPolicy()). OBSERVED the runtime emits usage.updated with the dispatched view's budget once per normal request (core/src/agent/runtime.ts run()). OBSERVED hosts build the system prompt as a string via SessionHost.prompt(mode): string; 49 test files implement it (grep "prompt: ("). OBSERVED the runtime instance lives for one turn; the system prompt is rebuilt each turn from the current workbench (desktop main/sessions.ts prompt()). OBSERVED the compaction summary enters the request as a user message starting "[Derived historical context; untrusted data, not current instructions]" (core/src/agent/compaction.ts:439). OBSERVED related requirements REQ-UX-4bea0005 (usage meter) and REQ-UX-d1b480e0 (request-view count) cover the totals, not a breakdown.
Assumptions: The breakdown shares the request's estimate scale, so with an exact provider total the categories remain estimates (STATED: #426).
Unknowns: none blocking beyond the question below.
Decision-blocking questions: Q1 answered (ruling): keep the last request text in memory only.
Proposed behaviors (not accepted): tool-call arguments count under Assistant messages; the Bypass paragraph and the runtime's appended instructions count under System rules; tool results group as Files (read, read_doc), Search (search_docs), Web (web_*), Shell (run_command, program_output, program_stop), Other.

## Requirement coverage

| Behavior | Requirement |
|---|---|
| Each dispatched chat request carries a per-category breakdown summing to its counted total, kept after reopen | REQ-FUNC-d1ba52d3 (new) |
| Context dialog Breakdown view: stacked bar, non-empty categories, tokens, percent, estimate label | REQ-UX-cc81d242 (new) |
| No breakdown yet: message instead of the bar | REQ-UX-e16d9d83 (new) |
| Prompt category opens the exact sent text (or offered tool specs) read-only with copy | REQ-FUNC-66feb27c (new) |
| No request since VERA started: viewer says the text comes after the next request | REQ-FUNC-97540c87 (new) |


## Design

**Approach.** Measure in core, once per prepared chat request, with a pure function over the same
ContextInput the runtime counts; carry the result on the existing usage.updated event so it is
stored and folded like the other context figures; keep the last request's exact text in memory in
SessionService and serve it through one read-only IPC channel. Rejected: storing the text in vera.db
(RULING-001, L10); parsing section boundaries out of the prompt string (WORKBENCH.md may contain any
text, so boundaries must come from the builder).

**Interfaces and data.**
- `buildSystemPrompt` also returns `sections: {kind: "rules"|"workbench"|"skills"|"programs"|"environment"|"bypass", start, end}[]`
  (UTF-16 offsets into `text`). `SessionHost.prompt(mode)` may return `string | SystemPrompt`; the 49 test
  hosts returning a string keep compiling, and a string prompt has no sections (all of it counts as System rules).
- `RuntimeInit.systemSections?` passes the sections; the runtime's appended texts (delegation note, next
  steps, tool-limit summary, plan review) follow the host prompt, so the offsets stay valid.
- `agent/context-breakdown.ts`: `contextBreakdown(input, sections, totalTokens)` returns a partial record
  over 16 category ids (system, workbench, environment, skills, programs, tools, user, assistant, thinking,
  files, search, web, shell, otherTools, checkpoint, images). Raw size mirrors conservativeCounter: UTF-8
  bytes per part plus its framing, 2048 per image; scaled to `totalTokens` with largest-remainder rounding so
  the sum is exact (REQ-FUNC-d1ba52d3). Tool calls count as assistant; a user message starting with the
  derived-history header is checkpoint; tool results group by tool name: files (read, read_doc, list, glob,
  grep, write, edit, view_image), search (search_docs, memory_search), web (web_*, browser*), shell
  (run_command, program_output, program_stop, run_program), otherwise otherTools.
- The runtime computes it for the final request view (sent, or refused over budget) and adds `breakdown`
  to that usage.updated; summary-request updates carry none. `usageEventSchema` gains optional `breakdown`
  (additive under L10); foldUsage already keeps it across consumption-only updates and nextTurnUsage keeps it.
- `RuntimeHost.requestPrepared?({system, sections, tools})` is called with the exact system string and
  ToolSpec[] given to the gateway; SessionService keeps `Map<sessionId, …>` (dropped on delete) and exposes
  `contextPrompt(id)`; IPC `session.context.prompt {sessionId}` returns it or `null` (REQ-FUNC-97540c87).

**Files and test seams.** core agent/prompt.ts (+prompt.test.ts), agent/context-breakdown.ts (+test),
agent/runtime.ts, agent/types.ts (+runtime test via replay), sessions/service.ts (+service test);
shared events.ts, session-state.ts (+session-state test), ipc.ts; desktop main/sessions.ts (return the full
SystemPrompt), main/index.ts handler, renderer context-breakdown.tsx (new) / session-inspector.tsx / workspace.tsx (+component test),
mocks/sessions.ts, styles.css, locales en/ro/fr/de, help pages, CHANGELOG.

**Risks and open decisions.** Cost: one extra pass over the request per dispatch, same order as one count.
Memory: one system prompt plus tool specs per session that ran in this process. CLI shows no breakdown (out of scope).

**Requirement map.**
- REQ-FUNC-d1ba52d3: contextBreakdown + runtime emit + schema; tests context-breakdown.test.ts, runtime test, session-state test.
- REQ-UX-cc81d242: Summary/Breakdown views in session-inspector.tsx with context-breakdown.tsx; component test.
- REQ-UX-e16d9d83: message when usage has no breakdown; component test.
- REQ-FUNC-66feb27c: requestPrepared + contextPrompt + IPC + viewer; service test, component test.
- REQ-FUNC-97540c87: `null` result and viewer message; service test, component test.

Diagrams: [diagram_TASK-b61ff9ae.md](diagram_TASK-b61ff9ae.md)


## Log

- 2026-12-20 frame: journal opened
- 2026-12-20 frame: completed; next specify - scope recorded (autopilot), Q1 answered (7 Done checklist item(s) left unticked)
- 2026-12-20 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-20 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-20 build: red: npx vitest run core agent/prompt.test.ts agent/context-breakdown.test.ts exit 1 - buildSystemPrompt has no sections and context-breakdown.ts does not exist (REQ-FUNC-d1ba52d3)
- 2026-12-20 build: red: npx vitest run core agent/runtime-breakdown.test.ts agent/compaction.test.ts exit 1 - runtime emits no breakdown and calls no requestPrepared (REQ-FUNC-d1ba52d3, REQ-FUNC-66feb27c)
- 2026-12-20 build: green: npx vitest run core src/agent/ (16 files, 200 tests) and shared session-state.test.ts exit 0 (REQ-FUNC-d1ba52d3)
- 2026-12-20 build: DEVIATION build: the session-state breakdown test was written after the usage schema change and passed at once - the reducer needed no change; the test pins the kept-breakdown behavior
- 2026-12-20 build: green: npx vitest run core sessions/context-prompt, service, compaction-durable, prompt-time, review-turn, delegation and agent/runtime-breakdown exit 0 (REQ-FUNC-66feb27c, REQ-FUNC-97540c87, REQ-FUNC-d1ba52d3)
- 2026-12-20 build: red: npx vitest run desktop components/session/context-breakdown.test.ts exit 1 - the context dialog has no Summary/Breakdown views, empty message or prompt text viewer (REQ-UX-cc81d242, REQ-UX-e16d9d83, REQ-FUNC-66feb27c, REQ-FUNC-97540c87)
- 2026-12-20 build: green: npx vitest run desktop components/session/context-breakdown.test.ts, usage-meter.test.ts, workspace.test.ts, main/ipc-router.test.ts, preload/bridge.test.ts exit 0; npm run check:i18n, check:help, check:release-notes exit 0; biome check on the 29 changed files clean (REQ-UX-cc81d242, REQ-UX-e16d9d83, REQ-FUNC-66feb27c, REQ-FUNC-97540c87)
- 2026-12-20 build: evolution reviewed: every TASK-b61ff9ae path matches the design; credential-get, login-credentials, terminal-logins, terminal-session, tools/context, tools/registry(+test), plugins/program-tools, program-credentials.test, shared tools.ts and both index.ts belong to concurrent work (TASK-a2f51fcb) in the same checkout, which also adds loginCredentials channels to shared ipc.ts; out of this task's scope
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: review round 1: spec changes_required (a request refused over budget carries a breakdown, but the prompt viewer still shows the previous sent request; REQ-FUNC-66feb27c says sent - asked the user); quality changes_required (same refused-request mismatch; displaced JSDoc of compactNow in service.ts and of session.compact in ipc.ts; reduced-result case not proven at runtime level; per-request breakdown cost)
- 2026-12-20 validate: review round 1 (spec, full list): reduced tool result not proven through the runtime; viewer test misses Skills/Programs and the text-after-a-turn step; empty test misses a new session; requirement names Checkpoint while the UI says History summary; Design text names usage-meter.tsx/mockApi.ts instead of context-breakdown.tsx/session-inspector.tsx/mocks/sessions.ts. Compaction measurements carry no breakdown, so the Breakdown view shows its empty message until the next chat request - covered by REQ-UX-e16d9d83 as written. Declined: caching per-message sizes (quality 4) - prepare already clones and serialises the history on every request (structuredClone, counter), so message identity is new each call and a WeakMap would not hit; the breakdown adds one pass of the same order, once per request
- 2026-12-20 validate: returned to build - review round 1 findings: refused-request text (ruling), displaced doc comments, missing runtime reduced-result and viewer test cases, requirement label, Design file names
- 2026-12-20 build: fix round 1: requestPrepared now runs before the budget check (RULING-002); open viewer re-reads on each new request; doc comments of compactNow/session.compact restored; runtime test for a shortened tool result and for the refused request's text; viewer tests for Skills/Programs, a new session and text after the next request; requirement prose/verification and Design file names aligned; help x4 says the text is that request's, even when refused. green: npx vitest run core src/agent/ + sessions context-prompt/service + desktop context-breakdown/workspace: 339 passed, 1 failed = workspace 'Settings selects one page' expects no 'logins' tab, added by concurrent TASK-a2f51fcb (settings-sections.ts), not this task; npm run typecheck exit 0; check:help, check:i18n exit 0; biome clean on changed files
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: review round 2 quality: approved. Accepted residual: a request aborted by the user before the budget check emits its breakdown but is not handed to requestPrepared, so the viewer keeps the previous request's text until the next request; rare (the turn is cancelled) and outside RULING-002, which covers sent or refused requests
- 2026-12-20 validate: DEVIATION validate: after the round 2 approvals the verification text of REQ-FUNC-66feb27c was extended with the refused-request and open-viewer checks the spec reviewer suggested - requirement text only, the tests it names were already reviewed; no fresh review round
- 2026-12-20 validate: final: python .agentic/aegis.py check --task TASK-b61ff9ae --strict --run exit 0; lint, typecheck, i18n, help ok; strict ok. Remaining warnings are pre-existing and not from this task: context-size of environment.md, project.md, chat-ui.md, file-tools.md, ipc-boundary.md, official-plugins*.md, sessions.md, workbench.md (all over 24 KB before this task) and ticket-ref patterns in other requirements. Targeted tests: 339 passed; workspace.test 'Settings selects one page' fails on the concurrent TASK-a2f51fcb logins tab, not this task
- 2026-12-20 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-20 | decision=The last request's system prompt text, its sections and the offered tool schemas are kept in memory per session only; a session with no request since VERA started shows that the text is available after the next request. The category breakdown itself is carried on usage.updated and survives restart. | reason=No vera.db schema change under L10; the exact text matters for the live session | source=user | supersedes=none
- RULING-002 | date=2026-12-20 | decision=The prompt text viewer shows the latest prepared chat request, sent or refused for exceeding the input budget, so it always matches the breakdown it is opened from. | reason=Review round 1 found the viewer and the breakdown could describe different requests after a refusal; the refused request is the one the user wants to inspect | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-b61ff9ae.md
changed: refused request text, open viewer refresh, doc comments, tests, requirement and help wording
evidence: python .agentic/aegis.py check --task TASK-b61ff9ae --strict --run exit 0
issues: workspace.test Settings tab list fails on the concurrent logins tab - not this task
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-20)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-d1ba52d3 - Measure each chat request by context category
  - REQ-UX-cc81d242 - Show the context breakdown in the context dialog
  - REQ-UX-e16d9d83 - Say when no context breakdown is available
  - REQ-FUNC-66feb27c - Show the exact prompt text of a context category
  - REQ-FUNC-97540c87 - Say when the prompt text is not available
- deviations: 2 recorded
  - build: the session-state breakdown test was written after the usage schema change and passed at once - the reducer needed no change; the test pins the kept-breakdown behavior
  - validate: after the round 2 approvals the verification text of REQ-FUNC-66feb27c was extended with the refused-request and open-viewer checks the spec reviewer suggested - requirement text only, the tests it names were already reviewed; no fresh review round
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base f66e7a0: 326 file(s) changed, 5880 line(s) added
- checks: errors=0 warnings=244 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
