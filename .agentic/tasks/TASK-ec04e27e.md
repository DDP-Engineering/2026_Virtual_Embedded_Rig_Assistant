# TASK-ec04e27e - Accept session branches with a real model, a native test and measured copy times

stage: done
type: change
interaction: autopilot
requirements: REQ-NFR-496e9f63, REQ-FUNC-d4eb6db7, REQ-DATA-a8302e85, REQ-DATA-f80afabb, REQ-DATA-2212c81e, REQ-SEC-f8c9b2e3, REQ-UX-68afa2df, REQ-UX-a6ac9188, REQ-UX-93365eb2
parent:
branch: develop
base: 2496a200f2d188f7228c359f90db9394718b10b4
opened: 2026-12-25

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

Problem: STATED (#451): branching (#448 to #450) has only unit and component tests; nobody has checked it in the real application or with a real model, and the time that a large session blocks the application is not measured. OBSERVED (live, GPT-6.2 Sol, medium, ChatGPT subscription, 2026-12-25): the first request of a branch read 0 of about 18,200 tokens from the provider's cache in 4 of 5 branches, while every request of the original read all but the new part. That contradicts the epic's acceptance "the first request of a branch uses the provider's cache".
Desired outcome: STATED (#451): "Branching is checked in the real application and with a real model". STATED (task brief): a branch that misses the cache because of its new session ID gets the smallest correct fix, proved by a unit test and measured again.
Actors: The user of the desktop app; the provider that serves the model; the main process that copies a session.
Primary scenario: STATED (#451): three turns with a tool call and an image; branch from the second message, edit it and send it; branch after the first reply; delete the original; restart; both branches still work.
Examples: STATED (#451): a long session without pasted images; a file changed after the cut; a session with a saved summary; a Bypass session gives a branch in Ask. STATED (task brief): generated sessions of 5, 20, 50 and 200 MB.
Counterexamples: STATED (task brief): a provider whose cache is not guaranteed can also miss by chance, so one miss proves nothing. INFERRED: another model than the original's has its own cache, whatever the key.
In scope: STATED (task brief): the native spec on Windows and in WSL2, the three checks with the real model, the measurement in the main process, a small fix for a failed check, corrections of help and component descriptions, results in `BRN-04-results.md` and here.
Out of scope: STATED (task brief): the complete suites (the coordinating session runs them on the commit), the version, commits, writing to Gitea, the user's own profile, workbenches and largest session, LM Studio, and the known repeated summary of a history with a `view_image` result.
Constraints: STATED (#451): never write to the original; a branch depends on no other session; no change of the database schema, no migration; the core imports nothing from Electron. STATED (AGENTS.md): stored formats change in place at version 1. STATED (task brief): work on `develop`, base `2496a200`; the user authorized one local commit per ticket on `develop`, made by the coordinating session, so this task leaves its candidate uncommitted. `check` measures its diff against `master`; this change is the diff against `2496a200`.
Success signals: STATED (task brief): the native test passes on Windows and in WSL2; the results are written down with their numbers; every point of the integrated acceptance except the complete suites is checked or named as open.
Evidence: OBSERVED: `core/src/sessions/service.ts` sends `sessionId: id` with each request; `core/src/llm/providers.ts` hands it to pi-ai; `pi-ai/dist/api/openai-responses.js` sends it as `prompt_cache_key`, `session-id` and `x-client-request-id`; the measurements above.
Assumptions: INFERRED from the one hit of 17,920 tokens in five branches: the copied text is identical for the provider, and only the routing by key decides between a hit and a miss.
Unknowns: how other providers route requests; only the ChatGPT subscription can be measured here.
Decision-blocking questions: none
Proposed behaviors: accepted in autopilot, needed by the epic's acceptance: a branch sends the cache key of the conversation it was copied from, also when it is a branch of a branch or the original is deleted; its session ID stays its own.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| A branch, and a branch of a branch, asks for the provider's cache under the key of the first original | REQ-NFR-496e9f63 (new) | `cacheKey` in `session.branched`, `EventsRepository.cacheKey`, `contextGateway`, `LlmRequest.cacheKey` |
| Native: branch before a message, with text and image, and send it | REQ-FUNC-d4eb6db7, REQ-UX-68afa2df | `session-branch.spec.ts` |
| Native: branch after a reply, with an empty box | REQ-UX-a6ac9188 | `session-branch.spec.ts` |
| Native: both branches keep their image and artifact and answer after the original is deleted and VERA restarts | REQ-DATA-f80afabb, REQ-DATA-2212c81e, REQ-UX-93365eb2 | `session-branch.spec.ts` |
| A saved summary stays valid in the branch, now checked in one pass | REQ-DATA-a8302e85 | `prefixFingerprints`, `moveStoredImages` |
| Native: a Bypass session gives a branch in Ask | REQ-SEC-f8c9b2e3 | `session-branch.spec.ts` |

The measurement of large sessions has no requirement: the ticket asks for a number, and a change only above one second.


## Design

**Approach**

- `session.branched` stores `cacheKey`: the original's own key, or the original's session ID when that was not made by branching. So a branch of a branch keeps the first key, and no session needs its original later (REQ-NFR-496e9f63).
- `SessionService.compactor` reads the key once per session, and `contextGateway` adds it to each request of a turn or a manual compaction. Both paths already build their gateway there, so chat and summary requests need no change of their own.
- The provider layer gives `cacheKey ?? sessionId` to pi-ai as its session ID. In VERA's configuration pi-ai uses that only to name the conversation for the provider: `prompt_cache_key`, `session-id` and `x-client-request-id` for ChatGPT and OpenAI, `x-session-id` for OpenRouter. pi-ai can also key state in the process by it (Codex WebSocket connections, Anthropic threads, strict tool limits); VERA uses none of them, and a change that starts to use one must give it the branch's own ID. `sessionId` keeps its other uses in VERA (diagnostics, replay, reasoning).
  Rejected: the key derived from `branchedFrom.sessionId`, because a branch of a branch would name a key that its original never used. Rejected: replacing `sessionId` itself, because diagnostics would write the branch's requests to the original. Rejected: setting only `prompt_cache_key` in the payload, because the ChatGPT service also gets the ID in headers and nothing documents which one routes.

**Interfaces and data**

- Event `session.branched { sessionId, title, cacheKey }`, changed in place at version 1. No change of the database schema. The snapshot does not carry the key.
- `LlmRequest.cacheKey?: string`; absent for a session that was not made by branching.
- `EventsRepository.cacheKey(sessionId): string | undefined`, kept per session in `ContextCompactor.cacheKey`.
- `prefixFingerprints(messages, counts): Map<number, string>` in `agent/compaction.ts`: `messagesFingerprint` of several prefixes in one pass.
- OpenCode's `x-opencode-session` header keeps the session's own ID: its routing cannot be measured here.

**Long sessions (added in build, after the measurement)**

- `moveStoredImages` asks `prefixFingerprints` for the fingerprints of all summaries at once instead of hashing the covered history again for each one.
- The reducer looks for the messages of a `usage.updated` event from the end of the conversation and stops when it has found all of them. The result is the same.

**Files and test seams**

- shared `events.ts`, `session-state.ts`; core `agent/compaction.ts`, `sessions/branch.ts`, `sessions/service.ts`, `storage/repos/events.ts`, `llm/gateway.ts`, `llm/providers.ts`; renderer mock `mocks/sessions.ts`.
- `sessions/branch-turn.test.ts`: the key of a branch and of a branch of a branch, for a message and a compaction, after the originals are deleted and the workbench is reopened. `llm/subscription.test.ts`: what the ChatGPT request carries. `llm/gateway.test.ts`: OpenRouter's header. `main/opencode-presets.test.ts`: OpenCode's header keeps the session's own ID. `agent/compaction.test.ts`: several fingerprints in one pass equal each one alone.
- `tests/e2e/session-branch.spec.ts` (new): the scenario of #451 in the real application with the scripted model, and Bypass.

**Risks and open decisions**

- The original and its branches use one key at the same time. The key only selects the cache; each request still carries its whole conversation.
- A provider can miss by chance or drop its cache; VERA shows nothing about it, as before.

**Requirement map**

REQ-NFR-496e9f63: all of the above except **Long sessions**. REQ-DATA-a8302e85: **Long sessions**, which changes no behavior; proved by `sessions/branch-files.test.ts` and `sessions/branch-turn.test.ts`. The other requirements: no design impact, the native spec tests them.

Diagrams: [diagram_TASK-ec04e27e.md](diagram_TASK-ec04e27e.md)

## Log

- 2026-12-25 frame: journal opened
- 2026-12-25 frame: authorization: the user authorized one local commit per ticket on develop, made by the coordinating session; this task commits nothing
- 2026-12-25 frame: completed; next specify - scope recorded in autopilot
- 2026-12-25 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-25 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-25 build: red: npx vitest run branch-turn.test.ts and subscription.test.ts -t cache exit 1, 2 failed - a branch sends no cache key and the provider gets the branch's own ID (REQ-NFR-496e9f63)
- 2026-12-25 build: green: npx vitest run branch*, export, subscription, gateway, session-state, main/session-branch, opencode-presets, mocks/sessions, transcript-branch exit 0, 152 passed; typecheck exit 0 (REQ-NFR-496e9f63)
- 2026-12-25 build: live, GPT-6.2 Sol medium, before the fix: first request of 5 branches read 0, 0, 17920, 0, 0 of about 18200 cached tokens; the original's requests read all but the new 57 to 135 tokens. After the fix (REQ-NFR-496e9f63): 5 of 5 branches, one of them a branch of a branch, read 18313, 18367, 18474, 18474 and 18421 tokens
- 2026-12-25 build: live, GPT-6.2 Sol medium: a file changed after the cut was read again before the edit in 2 of 2 branches, once as the branch's first message, and the outside changes stayed; a branch of a session with a summary sent 3560 tokens (original 3507, whole history about 18400) and wrote no second context.compacted. ChatGPT models have no context limit setting, so the summary was made with session.compact and recentTailTokens 0
- 2026-12-25 build: native: npm run test:e2e -- tests/e2e/session-branch.spec.ts exit 0, 2 passed on Windows (17.9 s) and exit 0, 2 passed on Ubuntu 24.04 in WSL2 (16.4 s, own clone in the home folder with the candidate applied, setup.py, xvfb)
- 2026-12-25 build: measured in the main process (Electron 45.8.2, Windows, generated sessions with 3 tool steps per turn; size as VERA shows it; longest block of the event loop while session.branch runs), before: 20 MB 0.24-0.54 s, 50 MB 0.8-1.0 s, 50 MB with images and 36 summaries 2.4 s, 200 MB 7.9 s, 200 MB with images and 144 summaries 32 s
- 2026-12-25 build: discovery: two costs grew with the square of the length: moveStoredImages hashed the whole covered history again for each summary, and the reducer walked all items for each usage event. Both fixed without a behavior change (prefixFingerprints; search from the end). After: 5 MB 0.06-0.09 s, 20 MB 0.2-0.3 s, 50 MB 0.7-1.0 s, 200 MB 3.8-4.1 s; opening the 200 MB session blocks 0.6 s instead of 2.2 s
- 2026-12-25 build: DEVIATION build: a 200 MB session still blocks for about 4 s and is not copied in parts - the ticket's way (session row last) is impossible with foreign_keys=ON, since events and messages reference sessions; it needs a schema change or a visible half copy, so it is reported, not started
- 2026-12-25 build: green (final code, after both speed fixes): npx vitest run compaction*, sessions/branch*, compaction*, hub, export, llm/subscription, gateway, opencode, shared session-state, prompt-usage, activity-usage, main/session-branch, mocks/sessions, transcript-branch, session-branch-app exit 0, 18 files, 209 passed; typecheck exit 0; lint exit 0 (REQ-NFR-496e9f63, REQ-DATA-a8302e85)
- 2026-12-25 build: manual (REQ-NFR-496e9f63): with the ChatGPT subscription the first request of 5 of 5 branches read the copied conversation from the cache, see the live entry above; numbers in BRN-04-results.md
- 2026-12-25 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-25 validate: review round 1: spec changes_required (REQ-NFR-496e9f63 does not name OpenCode's own header; native spec linked to REQ-DATA-a8302e85 instead of REQ-DATA-f80afabb and REQ-DATA-2212c81e; no test that an ordinary session has no key; CHANGELOG line; wording of results and design); quality approved with minor findings (every session scans its events for the key at each turn; wrong pi-ai file named)
- 2026-12-25 validate: returned to build - review round 1: requirement text, links, boundary test, event scan only for branches
- 2026-12-25 build: green (round 2): the same focused tests plus main/opencode-presets exit 0, 19 files, 216 passed; typecheck exit 0; lint exit 0. Fixed: the key is read once per session in SessionService.compactor; tests for an ordinary session and for OpenCode's header; requirement, links, design, component pages, CHANGELOG
- 2026-12-25 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-25 validate: review round 2: both approved; minor findings fixed afterwards (test for OpenRouter's header, release note in four languages, diagram, change map, requirement map); round 3 confirms them
- 2026-12-25 validate: native (final application code): npm run test:e2e -- tests/e2e/session-branch.spec.ts exit 0, 2 passed on Windows (19.3 s) and exit 0, 2 passed on Ubuntu 24.04 in WSL2 (16.6 s); all 19 files of the WSL2 clone identical to the candidate
- 2026-12-25 validate: review round 3: both approved, no open findings
- 2026-12-25 validate: DEVIATION validate: the complete suites (verify, test:e2e, test:plugins) are not run here - handed to the coordinating session, which runs them once on Windows and once on Ubuntu for the committed code
- 2026-12-25 validate: final: python .agentic/aegis.py check --task TASK-ec04e27e --strict --run exit 0; ran lint, typecheck, i18n, help; 0 errors, 48 warnings: page sizes, ticket patterns and similar findings in files that this task did not add; last focused run 8 files, 134 passed, before it 19 files, 216 passed; git diff --check clean
- 2026-12-25 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-25 | decision=large sessions are measured on generated sessions only | reason=the user decided it (Doar date generate); none of the user's own sessions is opened or copied | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-ec04e27e.md
changed: cache key of a branch, two speed fixes for long sessions, native spec, component pages, requirement REQ-NFR-496e9f63
evidence: check --task TASK-ec04e27e --strict --run exit 0
issues: a 200 MB session still blocks for about 4 s while it is branched; complete suites handed to the coordinating session
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-25)

- stage: validate; type: change; branch: develop
- requirements:
  - REQ-NFR-496e9f63 - Keep the provider's cache for a branch
  - REQ-FUNC-d4eb6db7 - Branch a session before a turn or at its end
  - REQ-DATA-a8302e85 - Send the copied history of a branch unchanged
  - REQ-DATA-f80afabb - Give a branch its own copies of pasted images
  - REQ-DATA-2212c81e - Copy artifacts into a branch
  - REQ-SEC-f8c9b2e3 - Start the branch of a Bypass session in Ask
  - REQ-UX-68afa2df - Open a branch with the message to edit
  - REQ-UX-a6ac9188 - Open a branch after a reply with an empty message box
  - REQ-UX-93365eb2 - Open the original from its branch
- deviations: 2 recorded
  - build: a 200 MB session still blocks for about 4 s and is not copied in parts - the ticket's way (session row last) is impossible with foreign_keys=ON, since events and messages reference sessions; it needs a schema change or a visible half copy, so it is reported, not started
  - validate: the complete suites (verify, test:e2e, test:plugins) are not run here - handed to the coordinating session, which runs them once on Windows and once on Ubuntu for the committed code
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base 2496a20: 53 file(s) changed, 3186 line(s) added
- checks: errors=0 warnings=48 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
