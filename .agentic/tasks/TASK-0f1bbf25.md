# TASK-0f1bbf25 - MiniMax M Plan quota in Usage and Limits (Gitea #417)

stage: done
type: feature
interaction: autopilot
requirements: REQ-SEC-381edf27, REQ-FUNC-646fa1c4, REQ-REL-cc7307b3, REQ-UX-816d2b15, REQ-UX-1ee4ef0e, REQ-UX-4f7966cf
parent:
branch: master
base: 210d2f20585b4283953e65303b9a52af4c87d3be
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

Problem: OBSERVED — `session-inspector.tsx` reports provider limits unavailable for MiniMax M Plan.
Desired outcome: STATED (#417) — show the general 5-hour and weekly subscription quota in Provider limits, independently of model context and VERA-recorded tokens.
Actors: STATED — desktop chat user with a saved international MiniMax M Plan connection; desktop host owns the key.
Primary scenario: STATED — open Usage and Limits for the active plan, read percentage used and local reset, retry after failure.
Examples: STATED — `8%` is usage; status 3 means no limit, not zero or exhausted.
Counterexamples: STATED — MiniMax pay-as-you-go must not trigger the quota lookup; an old response must not be shown after switching connections or replacing the key.
In scope: STATED — bounded authenticated fixed-origin GET, safe field mapping and failures, non-overlapping reads, localized UI/help and mocked regression tests.
Out of scope: STATED — right panel, OpenAI quota integration, inference changes and version bump.
Constraints: STATED — implement in the shared master checkout; coordinator alone is authorized to create the local commit after validation. No staging, commit, push or issue closure in this session. Targeted proof only; milestone gate deferred to release.
Success signals: STATED — both windows, no-limit/unknown values, safe retries, bounded requests and late response suppression are verified without a real key.
Evidence: OBSERVED — `tea issues 417`; exact HEAD in the header; `session-inspector.tsx`, `provider-settings.ts`, and `provider-presets.ts` show the current projection and separate plan binding.
Assumptions: INFERRED — discard previous values before refresh rather than retaining stale data; #417 explicitly permits not showing retained values.
Unknowns: UNKNOWN — live account responses beyond the issue contract (mocked validation only).
Decision-blocking questions: None.
Proposed behaviors: No behavior beyond the ticket.

## Requirement coverage

| Requirement | Design decision |
|---|---|
| REQ-SEC-381edf27 | Fixed origin and saved slot |
| REQ-FUNC-646fa1c4 | Window parser |
| REQ-REL-cc7307b3 | In-flight map and deadline |
| REQ-UX-816d2b15 | Dialog panel and local formatters |
| REQ-UX-1ee4ef0e | Failure state and Retry action |
| REQ-UX-4f7966cf | Host scope revision and renderer request identity |

## Design

**Approach.** OBSERVED — `SessionInspector` already projects the current model connection. Keep its three sections and mount the quota panel only for a saved international M Plan preset. `ProviderSettings` owns saved connections and key transactions; call a separate host-only transport from that seam, not the inference gateway (REQ-SEC-381edf27, REQ-UX-816d2b15).

**Interfaces and data.** INFERRED from L2/L6/L7 and the issue: strict `providers.minimaxQuota` takes a saved custom ID and transient observation UUID, and returns discriminated normalized windows or generic failure. Host serializes scope checks with provider writes, not the network; one in-flight request per ID coalesces duplicates only within the same revision and observation, and rechecks the scoped key revision before publication. A newer observation waits for the previous read to settle and cannot reuse its result. An initial provider metadata failure gets its own retry. Remote fetch uses a finite deadline and a small body cap. Renderer keys by connection, invalidates via a connection-scoped key/removal notification, drops old results and never retains failed observations (REQ-FUNC-646fa1c4, REQ-REL-cc7307b3, REQ-UX-1ee4ef0e, REQ-UX-4f7966cf).

**Files and test seams.** Host `minimax-quota.ts`, `provider-settings.ts`, `index.ts`; shared `ipc.ts` and quota schema; renderer `session-inspector.tsx`, `minimax-quota.tsx`, mock and locales. Mock host transport with real credential/settings fixtures and render the dialog with mocked IPC. Update four chat help pages and release records.

**Risks and open decisions.** OBSERVED — pin origin independently from inference, refuse redirects, project only numbers and enums; scope revision protects even key reuse after replacement. UNKNOWN — live account behavior beyond #417. No storage format change.

**Requirement map.** OBSERVED — coverage table names the design seam per requirement; host tests cover authorization, parser, failure and key races; dialog tests cover eligibility, local display, retry and stale suppression.

Diagrams: [diagram_TASK-0f1bbf25.md](diagram_TASK-0f1bbf25.md).

## Log

- 2026-12-10 frame: journal opened
- 2026-12-10 frame: Coordinator authorized to make one local commit on master after validation; implementation session must not stage, commit, push or close #417. Full milestone suites deferred to release.
- 2026-12-10 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-10 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-10 design: completed; next build
- 2026-12-10 build: red: focused Vitest minimax-quota.test.ts and workspace.test.ts with quota|inspector identifies filter exit 1; host lookup missing and eligible dialog still unavailable
- 2026-12-10 build: green: focused Vitest quota and provider settings 26/26, workspace inspector/context 3/3, and IPC router, preload/shared events and import boundaries 52/52 (all exits 0). Scope-specific quota invalidation avoids re-fetching on unrelated app settings events.
- 2026-12-10 build: Diff review: scoped host transport, provider/IPC wiring, dialog, four locales, help and release notes; no inference or right-panel changes. Existing over-length context pages and broad traceability warnings remain; anchor treats test-first files as already present.
- 2026-12-10 build: completed; next validate
- 2026-12-10 validate: Independent round 1: spec approved (session 01a25fc6-6fe1-7062-9ade-7a44e0cf97cc); quality changes required (session 01a25fc6-713d-7b41-a518-5172b5b0f82f): re-opening a connection can share its obsolete read, provider metadata failure lacks retry, and pre-header timeout and size cap lack proofs.
- 2026-12-10 validate: returned to build - Separate dialog observation identifiers, recover from metadata errors, and cover pre-header timeout and body cap
- 2026-12-10 build: Round 2 red: Vitest minimax-quota.test.ts and workspace.test.ts -t observation does not reuse|inspector loads only exit 1; reopened observation received 99% from old fetch, and initial metadata failure had no Retry action.
- 2026-12-10 build: Round 2 green: pnpm not used; pinned npmw npx vitest run for quota, router and bridge exit 0 (42 tests); workspace inspector/context filter exit 0 (3 tests). New observation waits for old transport and does not inherit it; metadata error retries; mocked fetch checks pre-header abort and oversized valid response rejection plus recovery.
- 2026-12-10 build: completed; next validate
- 2026-12-10 validate: Round 2 spec approved; quality identified FIFO defect with three distinct observations: C supersedes queued B instead of giving B its own read. Fix and request targeted confirmation from both reviewers on corrected candidate.
- 2026-12-10 validate: returned to build - Keep one serialized host tail per connection and independent entries for observation coalescing
- 2026-12-10 build: Round 2 follow-up red: focused Vitest -t three pending exit 1; after a third observation queued, a duplicate of the second did not share the second response. Use a FIFO tail per connection plus a separate pending entry per revision and observation UUID.
- 2026-12-10 build: Round 2 follow-up green: focused Vitest quota/provider-settings exit 0 (29/29), including three pending distinct observations, ordered results without overlap, and duplicate of the middle observation.
- 2026-12-10 build: completed; next validate
- 2026-12-10 validate: Round 2 targeted confirmation: spec approved; quality confirmed host implementation corrected but requested draining runnable work while B is held before asserting C has not started. Added setImmediate before the assertion, with no production changes; focused Vitest -t three pending exit 0.
- 2026-12-10 validate: Independent specification and implementation quality both approved round 2 after targeted closeout. Review receipts: .vera/runs/01M9FXDX3QGR1W9NQE8Z4EAGQF.log and .vera/runs/01M9FXDX8VQ65CH6QE1KWANCYK.log.
- 2026-12-10 validate: First strict --run exit 1: lint, typecheck and help passed; i18n flagged a dynamic t(conditional) for the no-limit and unavailable labels. Correct to explicit static calls and rerun affected proof.
- 2026-12-10 validate: Both reviewers independently approved translation-call-only correction (.vera/runs/01M9FXQAFY48VTQZY0GQRFZQG7.log and .vera/runs/01M9FXQAP3KAZM1S5BC3T6E7JQ.log); inspector test and pinned npm run check:i18n exit 0. No user-visible behavior changed in this correction.
- 2026-12-10 validate: Second strict --run exit 1: i18n/typecheck/help passed; Biome requested wrapping the now-static translation expression. Pinned Biome format and targeted Biome check exit 0. Inspected formatter-only JSX wrapping: identical condition and translation calls; prior approved behavior and focused proof retained.
- 2026-12-10 validate: final: python .agentic/aegis.py check --task TASK-0f1bbf25 --strict --run exit 0 (.vera/runs/01M9FXV8DCY8FAYQ4RH0TTJG6R.log); lint, typecheck, i18n and help passed; 711 nonpromoted advisories are historical register/context checks or layout/coverage heuristics (documentation paths, fixtures, locales, mocks and shared export), with all changed behavior linked and tested. Pinned check:release-notes exit 0 and git diff --check exit 0. No live MiniMax account used; full suites deferred to release.
- 2026-12-10 validate: completed; next done

## Rulings

- RULING-001 | date=2026-12-10 | decision=Coordinator alone may commit locally on master after validation; do not stage, commit, push or close #417 in this session | reason=Explicit parent instruction and repository implementation-cycle authorization | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-0f1bbf25.md
changed: Gitea #417 only; 39 unstaged paths on master
evidence: Strict --run exit 0; 84 focused tests passed across scoped runs; release-notes and diff checks exit 0; spec and quality approved
issues: No blockers; mock provider only; full milestone verification deferred to release
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-10)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-SEC-381edf27 - Use only the saved international MiniMax M Plan key for quota
  - REQ-FUNC-646fa1c4 - Normalize the general MiniMax M Plan quota windows
  - REQ-REL-cc7307b3 - Bound and isolate MiniMax M Plan quota requests
  - REQ-UX-816d2b15 - Show MiniMax M Plan usage and reset times in Provider limits
  - REQ-UX-1ee4ef0e - Offer a retry after a MiniMax M Plan quota failure
  - REQ-UX-4f7966cf - Discard MiniMax M Plan quota when the connection or key changes
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 210d2f2: 39 file(s) changed, 1156 line(s) added
- checks: errors=0 warnings=711 notes=44
- checklist: 8/9 done; open: `report` appended
