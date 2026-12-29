# TASK-a274ace4 - Start an LM Studio model that is not loaded at a safe context and explain a context too small for VERA

stage: done
type: fix
interaction: autopilot
requirements: REQ-FUNC-44736978, REQ-UX-abfff2b5, REQ-UX-618b7c92
parent:
branch: master
base: 00b5bf48786858e78bfe6e148f6f17695a466b2f
opened: 2026-12-29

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

Problem: Two findings of `00_Planning/2026-12-28_VERA_Review.md`. (1) U-1: OBSERVED live and in
`renderer/components/lmstudio-editor.tsx:12` and `apps/cli/src/terminal-provider-editor.ts:30`: a
discovered LM Studio model with no loaded instance is proposed its `max_context_length` as context
window (1,048,576 for one model), while LM Studio loads it with the context set there, usually far
less. OBSERVED in `main/provider-gateway.ts` and `llm/providers.ts:946`: VERA reads the loaded
context again after every reply of an LM Studio model and lowers the window for the next request,
so the wrong value governs the requests before the first reply and a session resumed after a
restart. (2) U-2: OBSERVED live: with a context window of 8,192 tokens the first message "hello" of
a new session is refused at 104 % of the input budget; the transcript says "Reduce the input or
adjust the custom model context window" and offers Compact now, although the load is VERA's own
instructions and tools and the session holds nothing to summarise.
Desired outcome: STATED (user, 2026-12-29: "Correct U1 (using your recommendation), correct U-2"):
a model that is not loaded starts at 32,768 tokens instead of its maximum; the refusal says how
much context the request needs and offers no Compact now where nothing can be summarised.
Actors: a user who adds an LM Studio connection in Desktop or in the terminal; a user who sends a
first message to a model with a small context window.
Primary scenario: the user discovers the models of an LM Studio endpoint while none is loaded and
saves the connection without touching the numbers; the saved context window is 32,768.
Examples: not loaded, maximum 1,048,576 -> 32,768. Not loaded, maximum 8,192 -> 8,192. Loaded with
65,536 -> 65,536 as today. First message "hello", window 8,192 -> the refusal names the tokens
needed, the share of VERA's instructions and tools, the input budget and the window, and tells the
user to set a larger context window; no Compact now.
Counterexamples: a model with saved settings keeps its saved window on a new discovery. A refusal in
a session with an assistant reply or a tool call keeps today's advice and Compact now.
In scope: the proposed context of a not-loaded model in both editors, the figures of
VERA's own budget refusal, the refusal advice and the Compact now button in the Desktop transcript, tests,
requirements, knowledge pages, CHANGELOG and release notes.
Out of scope: the cold count at half the conservative estimate (REQ-NFR-4721c12f records it; the
review's remark that it is about twice the real count is a question for the user, not a defect);
reading the loaded context before the first request; raising a window when LM Studio loads more;
U-13 (model settings refusing a small context); saved connections, which keep their values
(pre-release policy: no migration).
Constraints: branch `master` is the repository's default branch; the user works on master and
pushes nothing (STATED 2026-12-28). User-visible text in en, ro, de and fr.
Success signals: the new tests fail before and pass after each change; the editor, transcript and
shared provider test files pass; typecheck, lint and the i18n check pass.
Evidence: review document rows U-1 and U-2; REQ-FUNC-5a8cc184 (lists models "with their loaded
context length"; says nothing for a model that is not loaded); REQ-NFR-4721c12f;
`providerTokenDefaults.contextWindow` is 32768 and is today's value when LM Studio reports no
maximum; `usage.updated` of a refused request carries contextTokens, inputBudgetTokens,
contextWindow and the breakdown by category.
Assumptions: INFERRED: 32,768 is the value the user accepted ("using your recommendation", which
named it). INFERRED: "nothing to summarise" is a session without an assistant message and without
a tool call.
Unknowns: whether the user wants the cold count changed; asked at handover, it blocks nothing here.
Decision-blocking questions: none.
Proposed behaviors: accepted by the user's instruction: the 32,768 start value and the corrected
refusal. A note beside the context field of a model that is not loaded was built and removed after
review round 1: Code_Style allows no explanatory text under controls, and nobody asked for it; the help
page carries the explanation.

## Requirement coverage

| Behavior | Requirement | Verified by |
|---|---|---|
| A not-loaded LM Studio model without saved settings is proposed min(maximum, 32,768) in both editors | REQ-FUNC-44736978 (new) | shared providers test, Desktop editor test, terminal editor test |
| A new Test proposes again while the user has not changed the limits | REQ-FUNC-44736978 (new) | Desktop editor test |
| A refusal by VERA's budget carries its figures; Desktop shows them with the fitting remedy | REQ-UX-abfff2b5 (new) | runtime tests, transcript test |
| No Compact now on a context-limit error where nothing can be summarized | REQ-UX-618b7c92 (new) | transcript test |


## Design

**Approach**: One shared function, `proposedContextWindow`, gives the context of a discovered model:
the loaded context, else the model maximum capped at `providerTokenDefaults.contextWindow`
(REQ-FUNC-44736978). Both editors call it, so they cannot drift apart again. The Desktop editor keeps
a set of the models whose limits are still its proposal and proposes them again on the next Test;
changing the context or output field takes the model out of the set, and temperature and
reasoning are kept either way. The set lives while the editor is open; a saved connection keeps its
limits. The runtime attaches the
figures of its own budget refusal to the error event (`params`), and the transcript's error row
shows them (REQ-UX-abfff2b5). `compactSession` reaches the error row only when the session holds an
assistant message or a tool call (REQ-UX-618b7c92).

Changed after review round 1. The first design read the figures from `state.usage`; that showed
figures of a request that fitted when the model server refused it, and lost them with the next
message. The figures now belong to the error, so each refusal keeps its own and a server refusal has
none. The not-loaded note in the editor was removed.

**Interfaces and data**: `proposedContextWindow(model)` in `shared/src/providers.ts`.
`fixedTokens(breakdown)` in `core/src/agent/context-breakdown.ts`: the sum of the categories system,
workbench, environment, skills, programs and tools, which is the system prompt and the tool
definitions. Error event of code `CONTEXT_LIMIT` from the budget: `params { neededTokens,
fixedTokens, inputBudgetTokens, contextWindow, earlierMessages }`, where `earlierMessages` counts the
messages the refused request holds before the new one. The fixed part at or above the budget gets the
larger-window advice. The session gateway's second check at dispatch (`sessions/service.ts`) emits
the error without figures, like a server refusal. The event schema already allows numeric
params; no stored format changes. A negative input budget is shown as 0. Figures are formatted with
`Intl.NumberFormat` of the interface language, like the usage meter.

**Files and test seams**: `shared/src/providers.ts` (+ its test), `renderer/components/
lmstudio-editor.tsx` (+ its test), `apps/cli/src/terminal-provider-editor.ts` (+ its test),
`core/src/agent/runtime.ts`, `context-breakdown.ts` (+ `runtime-matrix.test-support.ts`,
`context-breakdown.test.ts`), the knowledge pages chat-ui, providers and agent-runtime,
`renderer/components/session/transcript.tsx` (+ `transcript-detail.test.ts`), the four locale files,
the help pages `providers.md` and `chat-and-sessions.md` in four languages.

**Risks and open decisions**: The terminal editor caps a saved window at the discovered limit; that
stays, and its edit flow has no test (older gap, not widened here). Open for the user: whether the
cold count (half the conservative estimate, REQ-NFR-4721c12f) should change; not part of this task.

**Requirement map**: REQ-FUNC-44736978 shared function used by both editors, proposal set in the
Desktop editor. REQ-UX-abfff2b5 params on the runtime's refusal, advice in `ErrorRow`.
REQ-UX-618b7c92 `compactSession` condition in the transcript.

## Log

- 2026-12-29 frame: journal opened
- 2026-12-29 frame: completed; next specify - scope recorded (autopilot); user instruction 2026-12-29 (7 Done checklist item(s) left unticked)
- 2026-12-29 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-29 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-29 build: DEVIATION design: no diagrams drawn - four local changes with no new flow or state
- 2026-12-29 build: red: vitest run shared/providers.test.ts renderer/components/lmstudio-editor.test.ts cli/terminal-controls.test.ts exit 1 - proposedContextWindow missing, both editors propose the model maximum 1,048,576 (REQ-FUNC-44736978, REQ-UX-fd8fcdbe)
- 2026-12-29 build: green: vitest run shared/providers.test.ts renderer/components/lmstudio-editor.test.ts cli/terminal-controls.test.ts exit 0, 34 passed (REQ-FUNC-44736978, REQ-UX-fd8fcdbe)
- 2026-12-29 build: red: vitest run renderer/components/session/transcript-detail.test.ts exit 1 - a refused first request shows the general advice 'Reduce the input' (REQ-UX-abfff2b5, REQ-UX-618b7c92)
- 2026-12-29 build: green: vitest run transcript-detail.test.ts workspace.test.ts providers.test.ts lmstudio-editor.test.ts shared/src cli/terminal-controls.test.ts exit 0, 55 files 646 tests; mutation: without the summarisable condition the new test fails (REQ-UX-abfff2b5, REQ-UX-618b7c92)
- 2026-12-29 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-29 validate: review round 1: spec - contextTooSmall omits the request's tokens (blocking); requirement lacks 'latest' and 'figures reported'; tool-only session unasserted; numbers not in interface language; 'instructions and tools' includes workbench context; 'custom model' qualifier dropped; affected_paths uneven. quality - advice shown with stale figures when the server, not VERA's budget, refuses (blocking); host-locale numbers; re-test in the editor keeps the untouched proposal; not-loaded note breaks Code_Style 'no explanatory text under controls' and is unrequested; assertions missing (terminal prior, negative budget, tool-only); advice lasts until the next message; 'this message' may cover several; British spelling
- 2026-12-29 validate: returned to build - review round 1 findings: carry the refusal figures on the error itself, drop the not-loaded note, add assertions
- 2026-12-29 build: red: vitest run core/src/agent -t 'irreducible input dispatches no model call' exit 1 - the budget refusal carries no figures (REQ-UX-abfff2b5, review round 1)
- 2026-12-29 build: green: vitest run on transcript-detail, workspace, lmstudio-editor, renderer providers, libraries/shared, cli terminal-controls, core/src/agent exit 0 - 71 files, 865 passed; typecheck exit 0; check:i18n, check:help, check:release-notes ok. Mutations seen failing: tool-only session, Compact now on every row, history ignored, untouched proposal kept, typed value not remembered (REQ-FUNC-44736978, REQ-UX-abfff2b5, REQ-UX-618b7c92)
- 2026-12-29 build: review round 1 answers: figures moved from state.usage onto the runtime's error params (fixes both blocking findings and the 'until the next message' note); numbers use Intl.NumberFormat of the interface language; advice names the fixed part as system rules, WORKBENCH.md and tool definitions and keeps 'custom model'; not-loaded note and REQ-UX-fd8fcdbe removed; editor proposes again on a new Test; summarizable spelling; affected_paths completed. Not changed: the terminal editor's edit flow stays untested (older gap)
- 2026-12-29 build: completed; next validate - review findings of round 1 repaired; focused tests and static checks pass (6 Done checklist item(s) left unticked)
- 2026-12-29 validate: review round 2: both - a new Test drops the temperature and reasoning of a model whose limits are still the proposal (blocking, regression). spec - requirement says figures are shown with the general advice (blocking wording), second budget check in sessions/service.ts carries no figures, re-proposal holds only before saving, historyMessages and fixedTokens weakly asserted, affected_paths, agent-runtime knowledge page, journal leftovers, advice names fewer parts than it counts. quality - fixed part equal to the budget gets the shorten advice, earlier unanswered user messages count as first message, Compact now hidden with two unanswered turns (edge, kept), failed Test then good Test drops saved limits (older defect, also on base)
- 2026-12-29 validate: returned to build - review round 2: keep preferences on a new proposal, boundary and wording
- 2026-12-29 build: green after round 2 fixes: focused vitest run (71 files, 866 passed), typecheck exit 0, check:i18n and check:help ok; mutations seen failing: preferences dropped, earlierMessages constant, fixed categories reduced, boundary >. Changes: new proposal keeps temperature and reasoning; fixed part at or above the budget; earlierMessages counts every message before the new one; requirement narrowed to the runtime check before dispatch and to an unsaved connection; help says 'before you save'; advice names the system prompt, WORKBENCH.md and tool definitions. Kept: Compact now rule for two unanswered turns (edge, advanced panel has the button). Not in scope: a failed Test followed by a good one drops a saved connection's limits (also on base)
- 2026-12-29 build: completed; next validate - round 2 findings repaired (6 Done checklist item(s) left unticked)
- 2026-12-29 validate: review round 3: both approved. Notes kept: at fixed part exactly equal to the budget the text says 'more than'; a queued message in a new session's first request gives the general advice; terminal edit flow untested; Compact now hidden with two unanswered turns
- 2026-12-29 validate: final: check --task TASK-a274ace4 --strict --run exit 0, strict ok, errors=0; warnings are layout and uncovered-test notes on help, release notes and test files, as for earlier tasks. Focused proof before it: 71 test files, 866 tests, typecheck, check:i18n, check:help, check:release-notes. Not run: full suite and e2e (verification policy: milestone gate), the app itself with LM Studio
- 2026-12-29 validate: completed; next done - validated: three review rounds, both approved; final strict check ok (9 Done checklist item(s) left unticked)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-a274ace4.md
changed: 4 created, 0 revised
evidence: vitest run (55 files, 646 tests) exit 0; typecheck exit 0; check:i18n, check:help, check:release-notes ok
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-29)

- stage: validate; type: fix; branch: master
- requirements:
  - REQ-FUNC-44736978 - Propose a capped context for an LM Studio model that is not loaded
  - REQ-UX-abfff2b5 - Name what a request refused by the context budget needs
  - REQ-UX-618b7c92 - Offer Compact now only where a session has something to summarize
- deviations: 1 recorded
  - design: no diagrams drawn - four local changes with no new flow or state
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base 00b5bf4: 39 file(s) changed, 931 line(s) added
- checks: errors=0 warnings=57 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
