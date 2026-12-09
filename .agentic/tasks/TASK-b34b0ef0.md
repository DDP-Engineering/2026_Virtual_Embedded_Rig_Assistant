# TASK-b34b0ef0 - Discover additional agent tools on demand

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-3058a78d, REQ-FUNC-cc826564, REQ-SEC-40b28fee
parent:
branch: ddp/help-tab
base: 1e88b8ddc7ffeb4953d2b31f48be2500f04b1526
opened: 2026-12-08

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

Problem: OBSERVED The normal agent runtime sends every eligible tool schema on each request. The paired evaluator measured lower input with a restricted initial catalog.
Desired outcome: STATED VERA starts with the compact tool set and makes the other eligible tools available on demand, while preserving the current prompt rules.
Actors: VERA users, the session runtime, and the model.
Primary scenario: OBSERVED The evaluated read/edit/search/check tools cover ordinary turns. A specialist task asks for discovery before its additional tool is called.
Examples: STATED Validate on Qwen3.8-27B with 65,536 context and 16,384 output. OBSERVED The pilot successfully discovered and used the register decoder.
Counterexamples: INFERRED A tool hidden by permissions, availability or model capability remains ineligible after discovery. A call outside the current request's offered set cannot execute.
In scope: Native discovery in live desktop and CLI sessions, the compact request and context-budget projection, runtime permission enforcement, focused tests and a live Qwen probe.
Out of scope: Other prompt rules, model defaults, stored formats, plugin changes and publication.
Constraints: STATED Work on ddp/help-tab without pushing. Existing approvals and host/capability rules govern both tool sets.
Success signals: Eligible base tools and discovery in the initial request; the authorized full set after a successful discovery; a fresh compact set in the next turn; preserved prompt and successful native Qwen decoder plus evidence for edit checking and document citations.
Evidence: OBSERVED core/src/agent/runtime.ts assembles and enforces the request's offered definitions. The local verification evaluator saved the full and compact Qwen A/B with a 40% mean input saving.
Assumptions: INFERRED A per-turn discovery transition matches the A/B's fresh-turn behavior. Discovery returns exact available names, as the successful candidate did.
Unknowns: Model behavior outside the synthetic live sample remains empirical.
Decision-blocking questions: None.
Proposed behaviors: The staged behavior follows the explicit request. No additional product behavior proposed.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
|---|---|---|---|
| Compact initial live tool offer | REQ-FUNC-3058a78d | Select from the session's eligible definitions in the runtime | Inspect first dispatches on separate turns |
| Turn-local discovery | REQ-FUNC-cc826564 | Publish the names with a session-class tool and expand the next offer | Script discovery and run a specialist tool |
| Per-request enforcement | REQ-SEC-40b28fee | Reuse the offered snapshot, revocation and approval gates | Try a hidden and a revoked tool |


## Design

**Approach.** Give live CLI and desktop sessions the same runtime policy. Keep the starter set from the A/B. The native `discover_tools` call replaces the evaluator's catalog read and publishes the exact available names. REQ-FUNC-3058a78d and REQ-FUNC-cc826564.

**Interfaces and data.** The session opts the runtime in for live model turns. Scripted replay and dedicated plan review retain their host-supplied tool sets. A turn-local offer function filters revocable and image-only tools on each use. A successful discovery result expands the next request, with no persisted flag. No discovery call is needed for an unchanged offer when every eligible tool is a starter or a narrowly scoped turn has no starter tools.

**Files and test seams.** Agent runtime and types plus a turn-local offer function. CLI and desktop select the production policy through SessionService. A fake gateway checks exact schemas, tool result and approval boundaries. The verification profile observes native CLI requests without touching their tool sets. Release notes and activity labels expose the change.

**Risks and open decisions.** Keep the same system prompt and normal authorization for every discovered write or program. Recheck live mode and host availability within the turn's admitted set. An offer removed during provider dispatch stays ineligible for that request. The live offer owns the discovery name and excludes a host entry with that name. Keep the original proxy A/B reproducible with a compatible prior CLI build.

**Requirement map.** REQ-FUNC-3058a78d selects starter definitions each turn. REQ-FUNC-cc826564 adopts discovery only when its result publishes. REQ-SEC-40b28fee binds execution to the exact offered snapshot and still checks availability and permissions.

Diagrams: [diagram_TASK-b34b0ef0.md](diagram_TASK-b34b0ef0.md)


## Log

- 2026-12-08 frame: journal opened
- 2026-12-08 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-08 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-08 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-08 build: red: runtime-edge.test.ts exit 1. Initial requests advertised specialist tools and the hidden program reached approval.
- 2026-12-08 build: green: focused Vitest run across runtime-edge, runtime, prompt, context, sessions/service and eval-verification exited 0 with 115 tests. Evolution lists the expected native runtime, composition, activity, documentation and evaluator paths. Advisory check exited 0 with existing repository warnings for context sizes and requirement links.
- 2026-12-08 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-08 validate: Round 1 found a live eligibility mismatch on session mode and disabled tools, reversible filtering within one provider request, and native discovery name collisions.
- 2026-12-08 validate: returned to build - Align discovery with live eligibility and reserve the native discovery name.
- 2026-12-08 build: red: three focused regression assertions failed on stale live eligibility, reversible provider filtering and discovery name shadowing.
- 2026-12-08 build: green: six focused suites exited 0 with 117 tests. The new cases exercise live Permission/disabled changes, a provider-filtered tool becoming available again within the request, and the reserved discovery name. Tool-details suite passed 28 tests and release-note check found no errors.
- 2026-12-08 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-08 validate: Final CLI build live proof: Qwen3.8-27B discover-decoder.1 at context 65536/output 16384 called native discover_tools, then read the definition and called decode_register. The turn ended normally. The remaining confirmation cases continue without candidate edits.
- 2026-12-08 validate: Strict final check exit 1. Typecheck reported TS2339 in the new runtime-edge assertion because filter(event => event.type === tool.done && !event.ok) does not narrow RuntimeEvent for map. Lint, i18n and help separately exited 0.
- 2026-12-08 validate: returned to build - Narrow the RuntimeEvent test result at the assertion.
- 2026-12-08 build: green: equivalent assertion uses flatMap to narrow RuntimeEvent; runtime-edge focused run exited 0 with 22 tests. Product code and completed live Qwen evidence are unchanged.
- 2026-12-08 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-08 validate: Final native profile exit 0. Six turns completed on Qwen3.8-27B Q4_K_M at 65536/16384. Decoder offer expanded from 6 to 17 following discover_tools and no unadvertised calls were observed. Recovery passed; both factual target citations passed. The simple edit used a readback and therefore missed the evaluator checker criterion.
- 2026-12-08 validate: Final strict check exited 0 after the test typing fix. Lint, typecheck, i18n and help passed. No warning was promoted. Repository context-size, traceability and layout warnings remain, including local evaluator work that predates this task.
- 2026-12-08 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-b34b0ef0.md
changed: Native compact tool offer, on-demand discovery and live permission enforcement
evidence: Strict AEGIS run exit 0. Final native Qwen probe at 65536/16384 exit 0.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-08)

- stage: validate; type: feature; branch: ddp/help-tab
- requirements:
  - REQ-FUNC-3058a78d - Offer the compact tool set at turn start
  - REQ-FUNC-cc826564 - Expand the current turn after tool discovery
  - REQ-SEC-40b28fee - Enforce the tools offered to the current model request
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base 1e88b8d: 38 file(s) changed, 1974 line(s) added
- checks: errors=0 warnings=723 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
