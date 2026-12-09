# TASK-a688e9cf - Replay encrypted reasoning in OpenAI Responses sessions

stage: done
type: fix
interaction: autopilot
requirements: REQ-FUNC-d8eb63f8, REQ-FUNC-68b75ba4, REQ-DATA-24394d5f
parent:
branch: ddp/help-tab
base: 72e94384658619bc9b9eb34ba440c49a882a8960
opened: 2026-12-07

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

Problem: OBSERVED the current gateway sends ChatGPT Responses with store:false and neither Default nor explicit effort requests reasoning.encrypted_content (providers.ts and the intercepted requests in the preceding analysis).
Desired outcome: STATED request and replay provider-issued encrypted reasoning across requests of the same VERA session.
Actors: SessionService, the existing OpenAI Responses gateway and its pinned pi-ai adapter.
Primary scenario: A completed response contains opaque encrypted reasoning and the user's next message continues the same session and model.
Examples: The next request contains the original reasoning item, its encrypted content, and the previous assistant message in order.
Counterexamples: A new session starts without the previous session's encrypted reasoning. Unsupported adapters must keep their established payloads.
In scope: Reasoning-capable OpenAI Responses routes already in VERA, with existing Default and explicit effort settings and an offline test through session and transport boundaries.
Out of scope: API credentials and live model tests, changes to prompts or reasoning defaults, alternative provider routes, retention formats, publication.
Constraints: STATED ddp/help-tab and no push. OBSERVED VERA uses store:false, private durable message rows, separate transcript projection, and bounded context. The same storage and masking policies apply.
Success signals: Request includes encrypted reasoning, next same-session request returns the opaque item in order, and neither a new session nor a separate connection receives the previous item.
Evidence: providers.ts, SessionService transcript and sync, pi-ai signature serialization, and OpenAI Responses reference for reasoning.encrypted_content.
Assumptions: INFERRED the narrowest change is the missing include option because the SDK already consumes and serializes signed reasoning blocks.
Unknowns: Performance and quality impact on live models.
Decision-blocking questions: None.
Proposed behaviors: None.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
| --- | --- | --- | --- |
| Request and replay encrypted reasoning in the matching session. | REQ-FUNC-d8eb63f8 | Add include only to reasoning-capable OpenAI Responses and retain the originating model reference in private history and let SDK replay retain its order. | Real session turns over scripted SSE, including a new session and an equal-model-ID switch between connections. |
| Preserve native effort choices and defaults. | REQ-FUNC-68b75ba4 | Add include independently of the existing effort override. | Assert wire shape for Default and High with store:false. |
| Keep the existing private history path. | REQ-DATA-24394d5f | Reuse existing assistant message storage and the projected public transcript. | Follow up after persistence and check the opaque item is absent from the session projection. |


## Design

Add the existing Responses include option in providers.ts without changing the model, reasoning choices, transport, or store:false. The pinned SDK handles opaque thinkingSignature in the ordered input. Existing private history saves and replays assistant messages with originating VERA model references. Opaque items are removed from the request view when the reference differs; the public event view excludes the encrypted field. The offline test observes the request through the real session entry point. The narrow request-option change needs no new interface, storage format, dependency, or diagram.


## Log

- 2026-12-07 frame: journal opened
- 2026-12-07 frame: completed; next specify
- 2026-12-07 specify: completed; next design
- 2026-12-07 design: skipped; next build - One production file adds a supported request option using the existing transport and transcript
- 2026-12-07 build: red: focused SessionService transport regression exit 1. Both Default and High omit reasoning.encrypted_content from the Responses include list (REQ-FUNC-d8eb63f8).
- 2026-12-07 build: green: focused gateway, subscription and SessionService Vitest suites exit 0 with 103 tests. Default and High both request the encrypted block and replay the unchanged item through the durable same-session path. The fixture confirms new-session isolation and the non-reasoning subscription route.
- 2026-12-07 build: completed; next validate
- 2026-12-07 validate: Review round 1: the SDK provider/API/model tuple aliases API-key and ChatGPT slots. Scope opaque Responses replay to the originating VERA model reference, and prove a same-session equal-model-ID switch retains text without forwarding the opaque item.
- 2026-12-07 validate: returned to build - Fix replay provenance across overlapping model IDs in separate VERA connections.
- 2026-12-07 build: red: same-session switch from chatgpt/gpt-5.2 to openai/gpt-5.2 forwarded a prior opaque reasoning item with Default and High. No network used.
- 2026-12-07 build: Corrected the cross-connection fixture to honor the session model override and assert Authorization headers for both fictional credential routes; the first attempt at the expanded fixture was still sending both requests over OAuth.
- 2026-12-07 build: red/green: with Authorization assertions proving the route switch, disabling the origin check fails both Default and High at the opaque-item assertion; the restored implementation passes both.
- 2026-12-07 build: green: npmw.py npx vitest run for core gateway, subscription, SessionService and renderer diagnostic-capture exit 0; 108 tests. Playwright diagnostic export geometry passed at 1440 and 900 pixels. Biome and release-note checks passed. End-to-end tests use local mocks.
- 2026-12-07 build: completed; next validate
- 2026-12-07 validate: First strict run exit 1: TypeScript flagged possible missing array rows in the separately requested diagnostic export browser fixture. Guard added to that fixture. Encrypted reasoning candidate and both review verdicts are unchanged.
- 2026-12-07 validate: final: python .agentic/aegis.py check --task TASK-a688e9cf --strict --run exit 0; lint, typecheck, i18n and help passed. No errors. Advisory warnings concern established repository metadata/layout, release-note paths and fictional credentials in the offline test. The browser test passed again at 1440 and 900 pixels after its type guard.
- 2026-12-07 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-a688e9cf.md
changed: Requested and scoped encrypted Responses reasoning in existing private history
evidence: Strict validation passed. 108 focused tests and the diagnostic export browser regression passed.
issues: Advisory repository warnings and a false positive on fictional test credentials.
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-07)

- stage: validate; type: fix; branch: ddp/help-tab
- requirements:
  - REQ-FUNC-d8eb63f8 - Replay encrypted reasoning in the same OpenAI Responses session
  - REQ-FUNC-68b75ba4 - Dispatch validated native reasoning efforts with provider defaults
  - REQ-DATA-24394d5f - Persist completed turn messages and events
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 72e9438: 10 file(s) changed, 392 line(s) added
- checks: errors=0 warnings=702 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
