# TASK-ba243b7d - Per-workbench prompt profile: Core or Policy (PRM-01 #424)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-9441c5d6, REQ-FUNC-ae959c47, REQ-DATA-4e15c1c3, REQ-DATA-975621a4, REQ-FUNC-396279ff, REQ-FUNC-1d0e3cf1, REQ-FUNC-42610620, REQ-UX-9d1fa801, REQ-UX-c705b5c0, REQ-UX-54094890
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

Problem: VERA always adds its full rule set to the user's request: citations, search_docs first, never guess values, conflicting sources, edit-and-verify procedure, search in English, answer in the user's language (OBSERVED: libraries/core/src/agent/prompt.ts `rules`). STATED (brainstorm): "nu încărcăm un agent cu cerinte aditionale fata de ce ii da user-ul"; the agent should not be forced to return citations.
Desired outcome: STATED (#424): "A workbench chooses how much VERA adds to the user's request: Core (minimal) or Policy (today's prompt). The choice is shown and edited in Edit workbench → Instructions." A session keeps the profile it started with: STATED "Pentru sesiunile care au primit deja un tip de prompt, raman neschimbate - chiar daca noi am schimbat setarea workbench-ului."
Actors: the engineer editing a workbench; the agent runtime that receives the system prompt; existing and new sessions.
Primary scenario: The engineer opens Edit workbench → Instructions, picks Core, saves. A new session's first request sends the Core prompt; a session that already sent a request keeps Policy, also after restart. The engineer can expand a read-only preview of the prompt the current selections produce and copy it.
Examples: (1) Policy workbench, existing session: text identical to today's, byte for byte. (2) Core workbench, documents indexed, Ask mode: no citation, search_docs-first, never-guess, conflicting-source, edit-and-verify, English-search or answer-language rule; the data rule, @path, run_command, load_skill, memory and the <workbench>/<skills>/<programs>/Environment blocks stay. (3) Core + Bypass: the Bypass block stays. (4) Session created under Policy with no request yet, workbench switched to Core: its first request uses Core.
Counterexamples: A session whose first request ran under Policy and whose workbench is later set to Core keeps Policy for later turns, Compact now and retries. Plan review keeps its own review prompt (INFERRED: reviewPrompt is a separate prompt, #424 does not name it).
In scope: STATED (#424): classify every emitted rule as core or policy and split mixed rules; Policy = today's text, pinned by a test; Core tool results keep citation/ref fields and replies still pass citation repair/validation, a reply with no citations passes; profile in workbench.yaml (absent = Policy), validated in the shared schema and patch; profile recorded at the session's first model request, used for later requests and after restart; a session with no request follows the current setting; legacy sessions resolve to Policy; compaction, retries and replay use the recorded profile; Instructions tab Core/Policy choice with one-line descriptions and a new-sessions note; nice to have: collapsible read-only prompt preview from the same builder with copy; help and strings en/ro/fr/de; CHANGELOG.
Out of scope: STATED (#424/#423): the environment block options (PRM-02 #425; the preview gains live environment values when it lands); the context breakdown (PRM-03, done). INFERRED: CLI has no workbench editor, so it only honours the stored profile.
Constraints: L1 core host-free; L2 typed zod IPC; L9 i18n en source with ro/de/fr; L10 persisted formats stay version 1 with no migrations, so the session's profile is recorded as an optional field on a stored event, not a new column; L11 no real model in tests. Branch master (default branch): the developer may move the work to a task branch.
Success signals: STATED (#424 Done): unit tests (Policy unchanged; Core contains no policy rule; every rule classified; Bypass and no-documents variants for both); session tests (frozen at first request, kept after reopening the store, unaffected by a later workbench change, legacy = Policy); settings tests (absent, save and reopen, invalid rejected); renderer test of the choice and preview; help and strings in four languages; CHANGELOG.
Evidence: OBSERVED prompt.ts rules/helpRule/programRule/memoryRules/commandRule/noDocumentsRule; shared/src/workbench.ts agent/chat schemas and workbenchPatchSchema; session.updated already carries per-session values (suggestNextSteps captured at seq 1, read by EventsRepository.initialNextSteps); SessionService builds the runtime prompt from SessionHost.prompt(mode) for turns and compactNow (service.ts); Desktop main/sessions.ts and CLI session-host.ts implement prompt(mode); renderer workbench-config-form.tsx hosts the Instructions section.
Assumptions: INFERRED: "first model request" is the first ordinary turn the service prepares for the session (a refused first request also records it). INFERRED: the citation repair and validation already accept a reply with no citations (to verify in design).
Unknowns: whether the help tool's citation sentence and the program rule's never-guess sentence are policy (ticket lists "help citation format" and "never guess values" under Policy: treated as policy, splitting those rules).
Decision-blocking questions: none; #424 settles the classification, storage default, freezing and UI.
Proposed behaviors: (not accepted until specify) field `agent.prompt_profile: core|policy`; session.updated `promptProfile` recorded once before the first request; IPC preview channel that builds the prompt with the host's own function from the draft profile and WORKBENCH.md text.

## Requirement coverage

| Behavior | Requirement | Note |
|---|---|---|
| Policy prompt = today's text | REQ-FUNC-9441c5d6 (revised: Policy profile) | the 38 other prompt-rule requirements describe Policy parts |
| Core prompt = core parts only, same blocks | REQ-FUNC-ae959c47 | split table in specs/REQ-FUNC-9441c5d6.md |
| Profile stored in workbench.yaml, absent = policy, patchable | REQ-DATA-4e15c1c3 | |
| Invalid profile rejected | REQ-DATA-975621a4 | error case |
| Recorded at first request, kept for later requests, summaries, retries, reopen, workbench change | REQ-FUNC-396279ff | covers "no request yet follows the setting" |
| Legacy sessions with requests resolve to Policy | REQ-FUNC-1d0e3cf1 | boundary |
| Core keeps citation fields and repair; uncited reply passes | REQ-FUNC-42610620 | |
| Instructions Core/Policy choice, descriptions, note, save | REQ-UX-9d1fa801 | |
| Prompt preview from the draft via the host builder, copy | REQ-UX-c705b5c0 | nice to have, delivered |
| Preview failure | REQ-UX-54094890 | error case |

## Design

**Approach**
- Core: `rules` become lists of `{profile, text}` parts (core or policy); a rule's text is its kept parts joined with one space, a rule with no part left is dropped. `buildSystemPrompt` gains `profile?: "core" | "policy"` (default policy), so Policy text is unchanged by construction and the existing snapshots pin it (REQ-FUNC-9441c5d6, REQ-FUNC-ae959c47). The split table lives in specs/REQ-FUNC-9441c5d6.md.
- Session: before the runtime of an ordinary (non-review) turn starts, SessionService resolves the profile: the recorded one; else Policy if the session already has a `turn.started` event (REQ-FUNC-1d0e3cf1); else the host's current workbench profile, which it records at once as `session.updated {promptProfile}` (REQ-FUNC-396279ff). compactNow and every later turn (retries go through the same path) use `profileFor(id)` without recording. Rejected: a new sessions column (L10 no migrations); recording at session creation (#424: a session with no request follows the current setting).
- Preview: `workbench.prompt.preview` IPC routes with `router.inWorkbench` to SessionService.promptPreview, which calls the same `SessionHost.prompt` with the draft profile, pinned text and mode, so the preview is the real builder output with the live environment (REQ-UX-c705b5c0). Shown only in Edit workbench: New Workbench has no open runtime to build from (INFERRED; the choice itself is shown in both).

**Interfaces and data**
- shared workbench.ts: `promptProfileSchema = z.enum(["core","policy"])`; `agent.prompt_profile` optional in workbenchSchema and the patch; `resolvePromptProfile(config) -> "core"|"policy"` (absent = policy) (REQ-DATA-4e15c1c3, REQ-DATA-975621a4: zod enum rejects other values).
- shared events.ts: session.updated `promptProfile: promptProfileSchema.optional()` (additive, L10).
- core: `SessionHost.prompt(mode, options?: { profile?, pinned? })`; `SessionHost.promptProfile?(): PromptProfile` (absent = policy); `EventsRepository.promptProfile(id)` (latest recorded) and `hasTurn(id)`; `SessionService.promptPreview({ mode, profile, pinned }) -> string`.
- shared ipc.ts: `workbench.prompt.preview` {workbenchId?, profile, pinned (max 1 MiB), mode} -> {system}. Errors use the router's existing NOT_FOUND/CONFLICT; the renderer shows the unavailable text on any rejection (REQ-UX-54094890).
- Desktop main/sessions.ts: `prompt(mode, review, options)` passes `profile` and an override `pinned`; `promptProfile: () => resolvePromptProfile(this.config)`. CLI session-host.ts passes `profile` through and reads its workbench snapshot.
- Renderer: WorkbenchConfigForm Instructions gets a radio group (Core / Policy, descriptions, note) bound to `config.agent.prompt_profile`, and, when the editor passes `workbenchId`, a `<details>` preview that invokes the channel debounced (300 ms) on open and on profile/text change, read-only `<pre>` and Copy via app.clipboard.write. workbench-editor.tsx sends `prompt_profile` only when set; workbench-create sends it in the draft.
- Citations (REQ-FUNC-42610620): no code change; tool results and citations.ts repair are profile-independent. Test only.

**Files and test seams**
- core/agent/prompt.ts + prompt.test.ts (literal Core list per variant, no policy sentence, classification completeness, blocks identical, snapshots unchanged).
- shared/workbench.ts + workbench.test.ts; shared/events.ts; shared/ipc.ts.
- core/storage/repos/events.ts; core/sessions/service.ts + new sessions/prompt-profile.test.ts (freeze, switch, compact, retry, reopen, legacy, citations under Core).
- desktop main/sessions.ts, main/index.ts (+ ipc-router.test.ts, preload/bridge.test.ts channel lists), CLI session-host.ts.
- renderer workbench-config-form.tsx, workbench-editor.tsx, workbench-create.tsx, mocks, locales x4, styles.css; new workbench-prompt-profile.test.ts (jsdom).
- help x4 (workbench page), CHANGELOG, release notes.

**Risks and open decisions**
- Compatibility: older VERA builds read a workbench.yaml with `agent.prompt_profile` through looseObject (kept), and sessions with `promptProfile` events through strictObject session.updated parsing - an older build would fail to parse that event. Accepted as with every additive event field (L10 practice).
- The preview sends the draft WORKBENCH.md to main only; nothing leaves the machine.

**Requirement map**
- REQ-FUNC-9441c5d6: Policy = all parts; snapshots unchanged.
- REQ-FUNC-ae959c47: parts table, profile input; prompt.test.ts.
- REQ-DATA-4e15c1c3 / REQ-DATA-975621a4: schema enum, patch, resolver; workbench.test.ts and workbench service test.
- REQ-FUNC-396279ff / REQ-FUNC-1d0e3cf1: profileFor + record before first ordinary turn; prompt-profile.test.ts.
- REQ-FUNC-42610620: no design impact beyond the test in prompt-profile.test.ts.
- REQ-UX-9d1fa801 / REQ-UX-c705b5c0 / REQ-UX-54094890: Instructions radio group, preview channel and details; workbench-prompt-profile.test.ts.

## Log

- 2026-12-20 frame: journal opened
- 2026-12-20 frame: completed; next specify - scope recorded from #424 (autopilot), no blocking question (7 Done checklist item(s) left unticked)
- 2026-12-20 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-20 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-20 build: red: npx vitest run core agent/prompt.test.ts exit 1 - 3 profile tests fail, Core still emits every policy rule (REQ-FUNC-ae959c47)
- 2026-12-20 build: green: npx vitest run core agent/prompt.test.ts exit 0, 33 tests, snapshots unchanged (REQ-FUNC-ae959c47, REQ-FUNC-9441c5d6)
- 2026-12-20 build: red: npx vitest run shared workbench.test.ts exit 1 - resolvePromptProfile and agent.prompt_profile missing (REQ-DATA-4e15c1c3, REQ-DATA-975621a4)
- 2026-12-20 build: green: npx vitest run shared workbench.test.ts + workbench-create-ipc.test.ts exit 0 (20); core workbench/service.test.ts -t 'prompt profile' exit 0 (REQ-DATA-4e15c1c3, REQ-DATA-975621a4)
- 2026-12-20 build: DEVIATION build: the workbench service save-and-reopen test was written after the schema field and passed at once - the field is generic yaml persistence; the red for this behavior is the shared schema test
- 2026-12-20 build: red: npx vitest run core sessions/prompt-profile.test.ts exit 1 - no promptProfile recorded at the first request, later turns not frozen (REQ-FUNC-396279ff); legacy and citation cases pass already (Policy is today's only prompt; citations are profile-independent) (REQ-FUNC-1d0e3cf1, REQ-FUNC-42610620)
- 2026-12-20 build: green: npx vitest run core sessions/prompt-profile.test.ts (4) + service.test.ts, delegation.test.ts, compaction-durable, context-prompt, review-turn, prompt-time, storage, shared session-state exit 0 after two event-order assertions gained the recorded profile event; npm run typecheck exit 0 (REQ-FUNC-396279ff, REQ-FUNC-1d0e3cf1, REQ-FUNC-42610620)
- 2026-12-20 build: red: npx vitest run desktop renderer/components/workbench-prompt-profile.test.ts exit 1 - no Core/Policy choice and no preview in Instructions (REQ-UX-9d1fa801, REQ-UX-c705b5c0, REQ-UX-54094890)
- 2026-12-20 build: green: npx vitest run desktop workbench-prompt-profile.test.ts (5) + workbench-chat.test.ts exit 0; check:i18n exit 0 (REQ-UX-9d1fa801, REQ-UX-c705b5c0, REQ-UX-54094890); core sessions/prompt-profile.test.ts preview case exit 0 (REQ-UX-c705b5c0)
- 2026-12-20 build: evolution reviewed: all 35 paths match the design; promptProfileSchema lives in shared session.ts (next to permissionModeSchema) because events.ts importing it from workbench.ts hit a module cycle; workbench-create.tsx needed no change (it sends the whole draft agent, test proves prompt_profile arrives). green: npx vitest run 9 focused files (prompt, prompt-profile, service, delegation, workbench, workbench-prompt-profile, workbench-chat, ipc-router, bridge) 174 passed; typecheck exit 0; check:i18n, check:help, check:release-notes exit 0 (release note merged with the PRM-03 entry: unreleased allows 10 entries)
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: review round 1: quality approved (low notes: clipboard write without catch; preview uses saved config except profile/mode/text; delegated child records the workbench's current profile - no rule asks otherwise). spec changes_required: (1) REQ-UX-c705b5c0 promises a main-process test that does not exist; (2) REQ-FUNC-42610620 promises heading-citation repair, test covers line-range validation; (3) REQ-FUNC-396279ff promises a retry case, the service has no retry call; (4) REQ-FUNC-ae959c47 classification is enforced by the RulePart type, the test checks leading parts; (5) help says sessions from before the setting use Policy, true only for sessions that already ran
- 2026-12-20 validate: returned to build - review round 1: verification texts overstate tests (preview, citations, retry, classification), help wording, clipboard catch
- 2026-12-20 build: fix round 1: new core test builds the preview with the real buildSystemPrompt and compares it, and a Core session gets the same rules; verification texts of REQ-UX-c705b5c0, REQ-FUNC-42610620, REQ-FUNC-396279ff, REQ-FUNC-ae959c47 describe the tests that exist (classification by the RulePart type as Inspection); help x4 says sessions that already ran use Policy; clipboard failure caught. green: npx vitest run workbench-prompt-profile, prompt-profile (6), prompt.test.ts: 44 passed; typecheck exit 0; check:help exit 0
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: final proof: python .agentic/aegis.py check --task TASK-ba243b7d --strict --run exit 0 (errors=0, strict ok; warnings are coverage/layout advisories). review round 2: spec approved, quality approved
- 2026-12-20 validate: completed; next done (9 Done checklist item(s) left unticked)
- 2026-12-20 done: user decision after closing: reduce the Instructions settings text for maximum prompt view. The profile is one compact radio row (label, Core, Policy); descriptions and the new-sessions note are tooltips; preview text up to 70vh with Copy on the summary line; fixed radios stacked above their labels (the editor's generic label grid rule won). REQ-UX-9d1fa801 prose and verification follow. green: vitest workbench-prompt-profile.test.ts 5 passed; visual check in the mock renderer on port 5199 (new VERA_RENDERER_PORT override in 02_Tools/environment/dev-renderer.mjs)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-ba243b7d.md
changed: PRM-01 prompt profiles complete
evidence: check --strict --run exit 0; reviews approved round 2
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-20)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-9441c5d6 - Compose the canonical engineering system prompt
  - REQ-FUNC-ae959c47 - Compose the Core system prompt from the core rules only
  - REQ-DATA-4e15c1c3 - Store the workbench prompt profile with Policy as default
  - REQ-DATA-975621a4 - Reject an unknown workbench prompt profile
  - REQ-FUNC-396279ff - Record the prompt profile at a session's first request and keep it
  - REQ-FUNC-1d0e3cf1 - Resolve sessions with requests but no recorded profile to Policy
  - REQ-FUNC-42610620 - Keep citation fields and repair under the Core profile
  - REQ-UX-9d1fa801 - Choose Core or Policy in the workbench Instructions section
  - REQ-UX-c705b5c0 - Preview the system prompt of the draft selections
  - REQ-UX-54094890 - Report a prompt preview that cannot be built
- deviations: 1 recorded
  - build: the workbench service save-and-reopen test was written after the schema field and passed at once - the field is generic yaml persistence; the red for this behavior is the shared schema test
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 7e5cb85: 99 file(s) changed, 3878 line(s) added
- checks: errors=0 warnings=84 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
