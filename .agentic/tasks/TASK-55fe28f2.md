# TASK-55fe28f2 - Resolve the agent masking choice once per context preparation

stage: done
type: fix
interaction: autopilot
requirements: REQ-FUNC-dd416ac8, REQ-NFR-ff6ac468
parent:
branch: master
base: 422b0716546faa97d6f91ffd4ef039fb9b5dc860
opened: 2026-12-10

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

Problem: STATED: on a weaker computer "the app sometimes runs jerkily ... when several sessions run in parallel and I try to type new text into chat - keys are pressed but the text appears later" (user, translated from Romanian). OBSERVED: before each model request `MaskingContextPolicy.prepare` (05_Software/src/libraries/core/src/sessions/masking.ts) masks the whole transcript and asks the host for the Agent masking choice for every string and object key (`SessionService.maskContent`, sessions/service.ts); the Desktop host answers each question with two workbench snapshot copies and one settings copy (05_Software/src/apps/desktop/src/main/sessions.ts `masking`, `assertScope`). OBSERVED (CPU profile of a production build, 4 sessions with 20 earlier tool calls each, loopback provider): 10.4 s of 15.1 s main-process JavaScript in 40 s were in that preparation, main thread blocked 30.5% of the time, key-to-paint p95 167 ms; with 110 earlier tool calls each, p95 788 ms.
Desired outcome: Preparing a model request reads the Agent masking choice once per preparation, so its cost no longer grows with the number of strings in the transcript, and typing stays responsive while several sessions run. The masked content sent to the model is unchanged.
Actors: The desktop user typing in the composer; the agent runtime preparing model requests in the Electron main process.
Primary scenario: Four sessions with long tool-call histories run turns in parallel; the user types in another chat; each keystroke appears without a visible delay.
Examples: A transcript with 20 assistant tool calls is prepared: the host is asked for the Agent masking choice once in that preparation (before: once per string and key, several hundred times). Agent masking is switched from off to on between two model requests: the second request is masked (existing live behavior, REQ-FUNC-dd416ac8).
Counterexamples: The choice is not cached across preparations or for a time window: a change saved between two requests applies to the next request. Single-string masking calls (titles, markers) keep asking per call.
In scope: The context preparation path used for model requests and compaction: `MaskingContextPolicy` and its two construction sites in `SessionService`.
Out of scope: INFERRED from the measured profile (other paths were under 2% of main-process time): the per-event ownership check that reads `.vera/lock` synchronously, other per-string masking callers (search, tool arguments, list titles), the defensive snapshot copies of `WorkbenchService.getSnapshot` and `SettingsService.get`, and the unlogged cause of a turn that ends with INTERNAL. They are reported to the user, not changed.
Constraints: Work is on the default branch `master` in the shared checkout (root AGENTS.md); the developer may move it to a task branch. Secret masking semantics stay as REQ-FUNC-dd416ac8, REQ-FUNC-a1040001 and REQ-SEC-a4fbf2c9 require: live choice, owner workbench, stale-scope refusal. L1: core gains no host dependency. L11: tests use the replay provider or a scripted loopback endpoint.
Success signals: A regression test shows the number of masking-choice reads per preparation does not grow with transcript size. The existing masking suites stay green. A live rerun of the 4-session typing measurement shows main-thread blocking and key-to-paint p95 near the idle values.
Evidence: OBSERVED measurement harness, JSON results and CPU profiles of 2026-12-10 kept outside the repository (session scratch); the experiment with the choice held for 50 ms in the build output gave p95 6 ms and 3.8% blocked for the same load. OBSERVED `ContextPolicy.prepare` (agent/context.ts) and `maskMessages` are synchronous, so one read per preparation cannot differ from per-string reads within the same preparation.
Assumptions: INFERRED: the user's laptop (i5-10210U) shows the same cause with longer stalls; it was not measured there.
Unknowns: Behavior with a real ChatGPT subscription was not measured; the code path is provider-independent (OBSERVED). The remaining per-event costs on the slower laptop are UNKNOWN.
Decision-blocking questions: none. STATED: the user answered "Da, remediaza" to "Implementez remedierea pentru decizia de mascare?" after the proposal to resolve the choice once per context preparation.
Proposed behaviors: Accepted by the user's go-ahead: resolve the Agent masking choice once per context preparation instead of once per string.

## Requirement coverage

| Behavior | Requirement | Design | Tests |
|---|---|---|---|
| A context preparation reads the Agent masking choice once, whatever the transcript size | REQ-NFR-ff6ac468 (new) | `MaskingContextPolicy` takes a per-preparation masker factory | masking.test.ts |
| The model receives content masked by the live choice, also after a change between requests | REQ-FUNC-dd416ac8 (unchanged) | factory is called at each `prepare` | masking.test.ts (existing live-transition tests) |

## Design

**Approach**: `MaskingContextPolicy` receives a masker factory, `() => (text) => string`, instead of a per-string scrub function. `prepare` calls the factory once and uses the returned function for the whole synchronous pass (`maskMessages` and the attachment text handed to the inner `ContextPolicy.prepare`). `SessionService` gains a private `masker(area)` that reads `host.masking(area)` once and returns either the identity or the host scrub; both construction sites pass `() => this.masker("agent")` (REQ-NFR-ff6ac468). Rejected: caching the choice in the Desktop host for a time window - a saved change would apply late and a stale-scope refusal could be skipped, against REQ-FUNC-dd416ac8 and REQ-SEC-a4fbf2c9. Rejected: cheaper host reads (narrow accessors on `WorkbenchService` and `SettingsService`) - a wider interface change that still pays one read per string.

**Interfaces and data**: `MaskingContextPolicy(policy, masker, toolLimit?, toolMask?)`; the second parameter changes type, so a caller passing a scrub function no longer compiles. `SessionService.masker` is private; `maskContent` is unchanged for single strings. The choice is read at the start of each `prepare`, so an error from the host (a stale workbench scope answers CONFLICT) surfaces there, as it did at the first masked string; a preparation over no strings now also reads the choice once. One preparation is one `prepare` call: a model request makes a few, and a compaction pass above its trigger makes one or two per measured message. No stored data, IPC or settings change.

**Files and test seams**: `05_Software/src/libraries/core/src/sessions/masking.ts` (policy), `05_Software/src/libraries/core/src/sessions/service.ts` (`masker`, two construction sites). Tests in `05_Software/src/libraries/core/src/sessions/masking.test.ts`: a policy-level test counting factory calls for small and large transcripts and a change between preparations; a session-level test counting `host.masking("agent")` reads per turn over growing tool history.

**Risks and open decisions**: The returned function must not outlive the synchronous preparation; `ContextPolicy.prepare`, `maskMessages` and tool `mask` hooks are synchronous (named constraint: no `await` inside the pass), so no change of the choice can be observed within one preparation. No open decision.

**Requirement map**: REQ-NFR-ff6ac468 - factory called once per `prepare`. REQ-FUNC-dd416ac8 - no design impact beyond keeping the read per preparation live.

Diagrams: [diagram_TASK-55fe28f2.md](diagram_TASK-55fe28f2.md)

## Log

- 2026-12-10 frame: journal opened
- 2026-12-10 frame: completed; next specify - scope recorded (autopilot); user approved the remedy
- 2026-12-10 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-10 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-10 build: red: npmw.py npx vitest run src/libraries/core/src/sessions/masking.test.ts exit 1 - 3 new tests fail: the policy has no per-preparation masker (factory treated as a scrub function), and agent choice reads per turn grow with retained history (5505 vs 1355) (REQ-NFR-ff6ac468)
- 2026-12-10 build: green: npmw.py npx vitest run src/libraries/core/src/sessions src/libraries/core/src/agent src/libraries/core/src/llm src/apps/desktop/src/main/sessions.test.ts src/apps/desktop/src/main/session-export.test.ts exit 0 (54 files, 636 passed, 1 skipped); masking.test.ts 19 passed after formatting; npm run typecheck exit 0; npm run lint exit 0; npm run check:release-notes exit 0 (REQ-NFR-ff6ac468, REQ-FUNC-dd416ac8)
- 2026-12-10 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-10 validate: measured: production build of the candidate, loopback provider, typing into an empty chat while 4 sessions run (session scratch harness). 20 earlier tool calls each: key-to-input p95 167 -> 5 ms, main thread blocked 30.5% -> 2.5%, history build 8.3 -> 2.4 s. 110 earlier tool calls each: median 729 -> 2 ms, p95 788 -> 4 ms, blocked 96.7% -> 1.6%, history build 147 -> 9 s. Renderer long tasks 0 in every run.
- 2026-12-10 validate: review round 1: both approved, no blocking findings. Minor findings applied afterwards: non-zero read assertion in the session test, requirement wording (one preparation = one prepare call), rationale without history, two Design sentences. Accepted without change: compactNow site and throwing-host path have no dedicated test (type change and policy test cover the site; the throw is the host's own, earlier in the same call); maskContent and masker stay two adjacent definitions. Round 2 reviews the post-approval edits.
- 2026-12-10 validate: review round 2: both approved the post-approval delta, no findings. Accepted: the first linked test is a title prefix because it.each expands the title per case; check raises nothing on it.
- 2026-12-10 validate: final: python .agentic/aegis.py check --task TASK-55fe28f2 --strict --run exit 0; strict ok; ran lint, typecheck, i18n, help (all ok), test not in the run list per 02_Tools/verification-policy.md; focused vitest masking.test.ts 19 passed after the last edit. Remaining warnings on this task's files: secret-in-diff is the synthetic fixture string already in masking.test.ts; outside-layout for CHANGELOG.md and release-notes/unreleased.yaml and context-size for knowledge/sessions.md predate the task; the other 700 warnings are unrelated records.
- 2026-12-10 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-10 | decision=Fix the typing stutter by resolving the Agent masking choice once per context preparation | reason=User answered 'Da, remediaza' to the proposed remedy after the diagnosis | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-55fe28f2.md
changed: sessions/masking.ts, sessions/service.ts, sessions/masking.test.ts, CHANGELOG.md, release-notes/unreleased.yaml, REQ-NFR-ff6ac468, knowledge/sessions.md
evidence: aegis check --task TASK-55fe28f2 --strict --run exit 0; vitest focused run 636 passed; masking.test.ts 19 passed; live typing measurement p95 167 -> 5 ms
issues: Not committed. Not run: full suite and e2e (milestone gate per verification policy). Not measured on the i5-10210U laptop or with a real ChatGPT subscription. Out of scope and unchanged: per-event synchronous lock-file read, other per-string masking callers, unlogged INTERNAL turn failure cause.
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-10)

- stage: validate; type: fix; branch: master
- requirements:
  - REQ-FUNC-dd416ac8 - Live agent masking at session disclosure boundaries
  - REQ-NFR-ff6ac468 - Read the agent masking choice once per context preparation
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 422b071: 9 file(s) changed, 271 line(s) added
- checks: errors=0 warnings=703 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
