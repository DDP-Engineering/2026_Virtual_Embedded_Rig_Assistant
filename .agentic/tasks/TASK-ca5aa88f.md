# TASK-ca5aa88f - Judge and budget local models by what the server reports

stage: done
type: fix
interaction: autopilot
requirements: REQ-FUNC-09ab55e0, REQ-FUNC-95dd1cf1, REQ-FUNC-2fb58753, REQ-FUNC-29854976
parent:
branch: master
base: a3529eb60fa90f60e8e3a0d7801927e8099fa5a0
opened: 2026-12-30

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

Problem: finding C-11 of 00_Planning/2026-12-28_VERA_Review.md. The connection test gives a model 256 output
tokens and needs a text part to authenticate (OBSERVED, connection.ts); a thinking model that spends them fails
Authentication, or fails Tools and is then recorded as a model without tools (OBSERVED, provider-gateway.ts).
Ollama connections keep the saved 32,768 tokens whatever the server loaded (OBSERVED, providers.ts).
Desired outcome: the test judges what the server did, and VERA budgets an Ollama model by its loaded context.
Actors: an engineer with a local model server.
Primary scenario: add an Ollama connection, test it, send messages.
Examples: Ollama on a card under 24 GB loads 4,096 tokens; VERA must not plan with 32,768.
Counterexamples: qwen/qwen3.8-27b on LM Studio used 14-87 tokens per probe and passes today (OBSERVED 2026-12-30),
so the first defect needs a model that thinks longer.
In scope: connection test, Ollama connections in Desktop, help in four languages.
Out of scope: changing the context Ollama loads (not possible through /v1); vera-cli, which reads no loaded
context for LM Studio either.
Constraints: STATED "Repară C-9 și C-11", "work on master but do not push". No migration before 1.0.0. On the
default branch by the repository's rule.
Success signals: the requirements below.
Evidence: Ollama documentation: GET /api/ps returns name, model and context_length; default context by VRAM.
Assumptions: no Ollama here, so its answers are scripted from the documentation (INFERRED).
Unknowns: Ollama versions that do not report context_length; then nothing is lowered.
Decision-blocking questions: none.
Proposed behaviors: accepted by the request; recorded as requirements.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Ollama window follows the loaded context | REQ-FUNC-09ab55e0 | marker, /api/ps reader, existing loadedWindows |
| Reasoning-only answer authenticates | REQ-FUNC-95dd1cf1 | connection.ts |
| Cut tools probe does not record "no tools" | REQ-FUNC-2fb58753 | connection.ts error, provider-gateway.ts |
| Probe budget | REQ-FUNC-29854976 (revised) | connection.ts default |

## Design

**Approach**: `protocol` also takes "ollama", set by the editor for a new Ollama connection. The gateway's
background refresh reads /api/ps for it and fills the map that LM Studio already uses (REQ-FUNC-09ab55e0). A guess
by port or a probe of every custom server was rejected: it would send stray requests to unrelated servers. The
probe budget is 4,096, or 256 when the probe turns reasoning off (as today), so the presets' own 4,096 values go (REQ-FUNC-29854976).
**Interfaces and data**: settings field `providers.custom[].protocol: "lmstudio" | "ollama"`, format stays 1. Failure
of /api/ps leaves the last known window. A cut probe carries `provider.emptyReply` (REQ-FUNC-2fb58753).
**Files and test seams**: see affected_paths; provider-gateway-ollama.test.ts, gateway.test.ts, editor and schema tests.
**Risks and open decisions**: the first message to a model that is not loaded still uses the saved window, because
Ollama reports the context only after loading. Connections saved earlier have no marker and must be added again.
**Requirement map**: each requirement has its row above.

## Log

- 2026-12-30 frame: journal opened
- 2026-12-30 frame: completed; next specify
- 2026-12-30 specify: completed; next design
- 2026-12-30 design: completed; next build
- 2026-12-30 build: red: vitest run provider-gateway-ollama.test.ts gateway.test.ts exit 1 - 7 failures: budget 256, reasoning-only login fails, no emptyReply, protocol ollama unknown (REQ-FUNC-09ab55e0, REQ-FUNC-95dd1cf1, REQ-FUNC-2fb58753, REQ-FUNC-29854976)
- 2026-12-30 build: green: vitest run provider, preset, llm, shared and editor tests exit 0; typecheck, lint, i18n, help, release-notes, build exit 0 (all four REQ-ids)
- 2026-12-30 build: completed; next validate
- 2026-12-30 validate: returned to build - review round 1: a zero context_length discards the whole /api/ps answer; HTTP 401 clause not asserted; release note missing; model list shows the saved window for Ollama
- 2026-12-30 build: red then green: provider-gateway-ollama.test.ts with a zero context_length and the model list; 401 asserted; focused suite exit 0 (REQ-FUNC-09ab55e0, REQ-FUNC-95dd1cf1)
- 2026-12-30 build: completed; next validate
- 2026-12-30 validate: returned to build - review round 2: a running model whose context leaves no input budget (512 tokens) makes the model list fail with INVALID
- 2026-12-30 build: red then green: provider-gateway-ollama.test.ts with loaded contexts of 1,365 and 1,366; focused suite exit 0 (REQ-FUNC-09ab55e0)
- 2026-12-30 build: completed; next validate
- 2026-12-30 validate: ruling basis: local commit on master authorized by AGENTS.md and by the user (no push)
- 2026-12-30 validate: final: aegis check --task TASK-ca5aa88f --strict --run exit 0; both reviewers approved in round 3; warnings are earlier records' stale paths; not run: full suite, Linux, a real Ollama server
- 2026-12-30 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-ca5aa88f.md
changed: 3 created, 1 revised
evidence: check --strict --run exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-30)

- stage: validate; type: fix; branch: master
- requirements:
  - REQ-FUNC-09ab55e0 - Lower the window of an Ollama model to its loaded context
  - REQ-FUNC-95dd1cf1 - Authenticate a model that answers the test with reasoning only
  - REQ-FUNC-2fb58753 - Keep recorded tool support when the tools probe ends at the output limit
  - REQ-FUNC-29854976 - Report connection test steps
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base a3529eb: 28 file(s) changed, 534 line(s) added
- checks: errors=0 warnings=52 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
