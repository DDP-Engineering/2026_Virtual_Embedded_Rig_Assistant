# TASK-11dd38d4 - Gitea #418 OpenAI API request and token rate-limit snapshots

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-2dc07a8e, REQ-REL-489a902f, REQ-UX-aec21e9f, REQ-UX-a056e913, REQ-UX-1584e528
parent:
branch: master
base: f2c6f8984e14d170a9d0503f6119004937d85727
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

Problem: STATED (#418) Usage and Limits should show native OpenAI API limits observed during inference.
Desired outcome: STATED Last observed request/token counts, reset and time for the active API model, separate from usage, billing or subscription.
Actors: STATED Desktop chat operator using a native OpenAI API-key connection.
Primary scenario: STATED Send a normal streaming request, then open the context ring's Provider limits.
Examples: STATED `1s`, `6m0s` relative reset durations and valid zero remaining.
Counterexamples: STATED ChatGPT OAuth and OpenAI-compatible endpoints do not supply native snapshots; blank values are not zero.
In scope: STATED Passive inference headers, host normalization, connection/credential/model isolation, stale status, localized UI/help and focused proof.
Out of scope: STATED Monthly usage, spending, credits, subscription quota, inference probes, administrator keys, right panel and MiniMax changes.
Constraints: STATED Work on shared master without staging/commits/push; full suites deferred to release. OBSERVED exact base f2c6f8984e14d170a9d0503f6119004937d85727.
Success signals: STATED Mock real SDK streaming fetch; valid/partial/malformed headers, zero, project isolation if implemented, expiry and scope changes tested.
Evidence: OBSERVED `tea issues 418 -l ddp -r dpasare/2026_Virtual_Embedded_Rig_Assistant`, pinned pi-ai `openai-responses.js`, core `llm/providers.ts`, desktop `provider-settings.ts` and `session-inspector.tsx`.
Assumptions: INFERRED The exact native model reference is the lookup scope, not the SDK provider identifier shared with OAuth.
Unknowns: UNKNOWN Live header availability varies by account/response; exercise mocked SDK HTTP, not production egress.
Decision-blocking questions: None.
Proposed behaviors: None beyond #418.

## Requirement coverage

| Behavior | Requirement | Design decision |
|---|---|---|
| Passive normalization | REQ-FUNC-2dc07a8e | Native streaming fetch seam; header allowlist |
| Scope and ordering | REQ-REL-489a902f | Host entry identity and credential write suspension |
| Last observed display | REQ-UX-aec21e9f | Model keyed inspector and normalized IPC |
| Expiry | REQ-UX-a056e913 | Per-group reset timer |
| Unavailable | REQ-UX-1584e528 | Null result and invalidation event |

## Design

**Approach.** OBSERVED pi-ai Responses SSE passes its request-local fetch to the SDK; extend that seam only for the native OpenAI model slot and exact HTTPS Responses POST (REQ-FUNC-2dc07a8e). No probe, body changes or OAuth/custom capture.

**Interfaces and data.** INFERRED from REQ-REL-489a902f: ProviderSettings owns in-memory OpenAiRateLimits; begin installs a request-local entry per exact model and snapshots only if that entry is still current. Suspend and clear across native key writes/removals, including rollback. Use a strict nullable `providers.openaiRateLimits` DTO and an app event with no header payload: a model reference refreshes that model without clearing; an event without a model clears all on key mutation and re-reads. The model-keyed inspector ignores other models and superseded IPC results. Count and reset fields are independently optional; reset timers mark only their own group stale (REQ-UX-a056e913); absence becomes unavailable (REQ-UX-1584e528).

**Files and test seams.** OBSERVED gateway stream fetch and main ProviderGateway composition; use main tests with real gateway, mocked HTTP and settings/credentials fixtures, plus workspace inspector test, shared channel contracts and bridge/router consumers. Update help/locales and releases for REQ-UX-aec21e9f.

**Risks and open decisions.** OBSERVED transport and model metadata are SDK-owned; strict IPC projects only normalized values. No storage/schema version changes. UNKNOWN live service/account coverage; this change adds no external calls.

**Requirement map.** See coverage rows: fetch/parser, entry identity/credential suspension, model-keyed display, per-group expiry, nullable result.

Diagrams: [diagram_TASK-11dd38d4.md](diagram_TASK-11dd38d4.md).

## Log

- 2026-12-10 frame: journal opened
- 2026-12-10 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-10 specify: completed; next design
- 2026-12-10 design: completed; next build
- 2026-12-10 build: Red: pinned Vitest openai-rate-limits.test.ts exit 1 (3 missing store reads after SDK fixture streamed OK); workspace.test.ts -t last observed OpenAI exit 1 (dialog only shows unavailable). Covers all five requirements.
- 2026-12-10 build: Green first increment: pinned Vitest native observations/provider settings/MiniMax/gateway/subscription 92 passed, and workspace inspector/context 4 passed. Added excluded-transport proof (4/4 host tests green), plus renderer invalidation race red (mock did not emit native key-change event).
- 2026-12-10 build: Focused green: 4/4 OpenAI integration tests including actual SSE and excluded transports; 89 related gateway/provider settings/MiniMax/subscription tests; 5/5 filtered workspace inspector/context cases including expiry and late IPC/key changes; 70 router, preload, events and boundaries checks. All scoped runs exit 0. Release-notes and diff checks exit 0. Evolution contains only #418 paths; test-first files are already in the anchor.
- 2026-12-10 build: completed; next validate
- 2026-12-10 validate: Round 1 independent reviews: spec changes required (.vera/runs/01M9G1R9GG0AE2AKW6G5Q8WAJY.log): add native 429 and assert all group values. Quality changes required (.vera/runs/01M9G1R9RDTT2R0B28531A4FPE.log): model-scoped refresh without flicker, prove headerless clearing, credential suspension during mutation and late removal response.
- 2026-12-10 validate: returned to build - Scope passive refresh to its model; close native HTTP and display/credential race proof gaps
- 2026-12-10 build: Round 2: pinned Vitest workspace -t discards stale OpenAI exit 1, scoped refresh absent from app event schema; added native 429, seeded headerless replacement and transaction/removal race assertions already pass (6 host tests, exit 0).
- 2026-12-10 build: Round 2 green: pinned Vitest 106/106 desktop host/shared events/router/preload/boundaries and 5/5 inspector/context (2 new host cases; all groups asserted; other model refresh ignored and credential invalidation supersedes pending read). Exit 0 for both; prior core gateway/subscription 60/60 reused unchanged. Biome targeted write/check and diff check passed. Evolution refreshed.
- 2026-12-10 build: completed; next validate
- 2026-12-10 validate: Round 2: spec approved (.vera/runs/01M9G71Q80QQESNEN8HSH67VKS.log); quality confirmed prior fixes but requires scrubbing modelRef on the app event to preserve L7 (.vera/runs/01M9G71QE5P72BZNZ1CQ922QFJ.log). Targeted follow-up to both reviewers, within round 2.
- 2026-12-10 validate: returned to build - Apply existing model-reference redaction to scoped app events; add a boundary assertion
- 2026-12-10 build: Round 2 targeted closeout red: pinned Vitest events.test.ts -t scoped OpenAI limit exit 1; emitter passed model-shaped credential material unsanitized.
- 2026-12-10 build: Round 2 targeted closeout green: pinned Vitest events.test.ts and boundaries.test.ts 36/36, exit 0. Event projector uses existing model scrubber with a native redacted fallback; emitted payload assertion passes. No changes to renderer or HTTP capture. Diff/evolution checked, other proof reused.
- 2026-12-10 build: completed; next validate
- 2026-12-10 validate: Round 2 targeted closeout: independent specification and quality both approved the corrected candidate (.vera/runs/01M9G78WCN818QAREY5K28GA7A.log and .vera/runs/01M9G78WJSKHB5G9138B7VFN4S.log).
- 2026-12-10 validate: First strict --run exit 1 (.vera/runs/01M9G7AWTJDV5K1D0B3RPZGPFS.log): lint, i18n and help passed; typecheck exit 2 on two test-only fixture annotations (Promise.withResolvers beyond TS target, and contextual generic IPC resolver). Correct only those fixtures and refresh targeted proof and reviews.
- 2026-12-10 validate: returned to build - Correct test-only TypeScript target and generic contextual inference errors
- 2026-12-10 build: Typecheck repair changed only two test fixtures: ES-compatible deferred and explicit Promise<unknown> as in prior IPC fixtures. Targeted pinned Biome plus Vitest -t credential transaction|inspector discards stale OpenAI exit 0 (2/2); 170 unchanged scoped tests reused. Diff check and refreshed evolution passed.
- 2026-12-10 build: completed; next validate
- 2026-12-10 validate: Both independent reviews confirmed the two fixture-only portability corrections after inspection (.vera/runs/01M9G7GHDZJYEY7PEQR2DXN9BP.log and .vera/runs/01M9G7GHGGNZXYHSR89T1JY69N.log). All previous assertions and production behavior remain unchanged.
- 2026-12-10 validate: Final strict --run exit 0 (.vera/runs/01M9G7H922KRCR4EW8G2VWH733.log): lint, typecheck, i18n and help passed. No promoted warnings or errors; 715 nonblocking advisories are historical register/context checks or layout/coverage heuristics, plus two scanner matches in synthetic provider-key test fixtures inspected as non-secrets. Scoped Vitest proof remains 172 distinct tests. Release notes and diff/index checks exit 0. No live OpenAI credentials used; full milestone verification deferred to release.
- 2026-12-10 validate: completed; next done

## Rulings

- RULING-001 | date=2026-12-10 | decision=Coordinator alone may commit locally on master after validation; do not stage, commit, push or close #418 in this session | reason=Explicit parent instruction and repository implementation-cycle authorization; full gate deferred to release | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-11dd38d4.md
changed: Gitea #418 only; 43 unstaged paths on master
evidence: Strict --run exit 0; 172 focused tests passed; release-notes and diff checks exit 0; both reviews approved
issues: No blockers; mock HTTP only; full milestone verification deferred to release
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-10)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-2dc07a8e - Normalize passive OpenAI API inference rate-limit headers
  - REQ-REL-489a902f - Isolate OpenAI rate-limit observations by credential and exact model
  - REQ-UX-aec21e9f - Show the last observed OpenAI API limits in the chat inspector
  - REQ-UX-a056e913 - Mark expired OpenAI rate-limit groups as stale
  - REQ-UX-1584e528 - Show unavailable when there is no OpenAI limit observation
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base f2c6f89: 43 file(s) changed, 1086 line(s) added
- checks: errors=0 warnings=715 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended

## Delivery report (2026-12-10)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-2dc07a8e - Normalize passive OpenAI API inference rate-limit headers
  - REQ-REL-489a902f - Isolate OpenAI rate-limit observations by credential and exact model
  - REQ-UX-aec21e9f - Show the last observed OpenAI API limits in the chat inspector
  - REQ-UX-a056e913 - Mark expired OpenAI rate-limit groups as stale
  - REQ-UX-1584e528 - Show unavailable when there is no OpenAI limit observation
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base f2c6f89: 43 file(s) changed, 1101 line(s) added
- checks: errors=0 warnings=715 notes=44
- checklist: 9/9 done
