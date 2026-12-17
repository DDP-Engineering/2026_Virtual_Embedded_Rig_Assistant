# TASK-cc8d777b - Add workbench memory tools and explicit confirmation (#421)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-7b3f1049, REQ-SEC-fb73402a, REQ-REL-dbcc4dd1, REQ-SEC-589af804
parent:
branch: master
base: c3330ec38c239c90cd319910a7b7b3b155c59733
opened: 2026-12-17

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

Problem: STATED Gitea #421 requires the agent to read or propose changes to memory within its own workbench. OBSERVED #420 provides persistent note storage and effective settings.
Desired outcome: STATED Scoped search and deliberate confirmation of exact write proposals.
Actors: Desktop user, agent, and current workbench runtime.
Primary scenario: An ordinary turn searches an owned note, proposes a revision, and the user confirms that exact draft.
Examples: A new chat retrieves a note by ID or keywords and confirms an update with its expected revision.
Counterexamples: A pending proposal does not survive Stop, disabled access, or restart. A foreground switch cannot change the background turn's owner.
In scope: Search, exact confirmation, ownership and permission checks, masking, durable receipt, typed Desktop IPC and events, targeted proof.
Out of scope: STATED #422 owns Desktop presentation and native end-to-end UI.
Constraints: STATED User authorized only the coordinator's local master commit and focused tests.
Success signals: Notes persist once per confirmation. Rejected, cancelled, and stale proposals do not write. Search respects ownership, current policy and response limits.
Evidence: Gitea #419–422, #420 storage API, runtime and session event pipeline, live desktop question dispatch.
Assumptions: INFERRED The active turn can use the existing SessionHub transaction when recording the receipt.
Unknowns: Native UI verification follows #422.
Decision-blocking questions: None.
Proposed behaviors: Implement the accepted #421 contract.

## Requirement coverage

| Behavior | Requirement |
| --- | --- |
| Owned search and bounded model results | REQ-FUNC-7b3f1049 |
| Exact explicit approval and live write authorization | REQ-SEC-fb73402a |
| Cancellation, restart and atomic retry receipt | REQ-REL-dbcc4dd1 |
| Known-secret and masking boundaries | REQ-SEC-589af804 |

## Design

Approach — Ordinary desktop turns bind two session tools to an owned repository. The active session owns pending proposals. A separate exact confirmation route is needed because ordinary write approvals can be resolved automatically.

Interfaces and data — The core exposes pending and decision methods. Typed session events carry only proposal identity and settlement metadata. The current draft and existing note are available through a scoped read. The decision records the receipt in the same SQLite transaction as the note mutation.

Files and test seams — Shared arguments, pending/decision and event contracts; core session memory service and tool registry; desktop session routing and live settings reconciliation. Test ordinary model calls with an instrumented session and regression fixtures at the memory boundary.

Risks and open decisions — Reject stale mutation, secret exposure, and altered display drafts before write. Recheck live authority at dispatch, publication and decision. The next ticket covers rendering and integrated native operation.

Requirement map — The coverage table names the implemented seams.

Diagrams — [diagram_TASK-cc8d777b.md](diagram_TASK-cc8d777b.md)

## Log

- 2026-12-17 frame: journal opened
- 2026-12-17 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-17 specify: The user authorized the coordinator to commit #421 locally on master after targeted verification. No push.
- 2026-12-17 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-17 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-17 build: Targeted red run failed at the missing scoped session.memory API.
- 2026-12-17 build: Green: focused core memory, Desktop router and preload checks passed 39 tests before refinements. Independent reviews identified committed-result handling, headless confirmation, live ownership checks on search publication, provider object-root arguments, secret masking before excerpts, and tool-name reservation. Added focused stop and restart cases.
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: returned to build - Correct committed Stop results, live confirmation and ownership, provider schema, and excerpts.
- 2026-12-17 build: Green: final focused core memory, shared session events, Desktop router and preload Vitest checks passed 64 tests. Added startup receipt and expiry, immediate Stop, and lost window checks. Live LM Studio probe unavailable on loopback and LAN; replay exercises actual runtime tool calls.
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: returned to build - Handle live Electron renderer crashes and physical owner loss alongside window closure, and preserve plugin result compatibility.
- 2026-12-17 build: Green: six focused files passed 87 tests after renderer-loss reconciliation and plugin compatibility follow-up (Vitest exit 0). git diff --check exit 0.
- 2026-12-17 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-17 validate: DEVIATION validate: live local model unavailable - both documented LM Studio endpoints refused or timed out. Deterministic ReplayGateway verified real SessionService and ReferenceRuntime tool calls. Native presentation remains #422.
- 2026-12-17 validate: Coordinator found documentation encoding damage before staging. Restored original Unicode punctuation in the affected documentation and requirement text, with git diff --check clean. Production and test inputs are unchanged.
- 2026-12-17 validate: Final AEGIS strict check exited 0 with lint, TypeScript, four locales, and help passing. 87 targeted tests and both independent review verdicts are green. Repo-wide traceability warnings remain advisory.
- 2026-12-17 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-cc8d777b.md
changed:
evidence: Strict AEGIS exit 0; Windows targeted Vitest 87/87; both independent reviews approved in round 3
issues: Live LM Studio was unavailable; integrated Desktop proof belongs to #422.
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-17)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-7b3f1049 - Search owned workbench memory with bounded reference results
  - REQ-SEC-fb73402a - Bind memory saves to exact explicit confirmation
  - REQ-REL-dbcc4dd1 - Recover memory save receipts and revoke pending proposals
  - REQ-SEC-589af804 - Protect secrets at memory tool and approval boundaries
- deviations: 1 recorded
  - validate: live local model unavailable - both documented LM Studio endpoints refused or timed out. Deterministic ReplayGateway verified real SessionService and ReferenceRuntime tool calls. Native presentation remains #422.
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base c3330ec: 96 file(s) changed, 3514 line(s) added
- checks: errors=0 warnings=738 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
