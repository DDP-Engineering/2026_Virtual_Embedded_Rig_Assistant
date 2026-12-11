# TASK-b052d69e - Connect providers and navigate VERA terminal sessions

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-19f9e1fe, REQ-FUNC-d66fb5d2, REQ-SEC-faeb7ed2, REQ-REL-35b77c3c, REQ-FUNC-3ca37c2e, REQ-UX-16f61603, REQ-REL-c83a9162, REQ-FUNC-ae546455, REQ-FUNC-5a88d2bc
parent:
branch: master
base: e89601850e8377a78b0fa3cee158a7b0374ea4f1
opened: 2026-12-12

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

STATED: Package 4 of 00_Planning/vera-terminal-commands.md. An engineer needs provider setup and session navigation inside a profile terminal.
OBSERVED: main/profile-terminal.ts opens a session once and requires a model. ProviderSettings, ChatgptAuth, ProviderGateway and WorkbenchRuntimes already own durable configuration, sign-in, tests and leases.
STATED: Support /providers, /workbench, /new, /resume, /rename, /archive, a keyboard chooser and one foreground session per terminal. Configure a fresh profile against a synthetic endpoint, switch boards and resume the selected session in Desktop. Failed connection or cancelled sign-in leaves the working model intact.
INFERRED: Keep the old lease through target validation, restrict session IDs to the selected workbench and block switching during a turn or pending decision. Reuse protected Desktop services and preserve standalone providers.
STATED: AGENTS authorizes coordinator local commits on master. User requests sequential packages with targeted checks only on Windows and Ubuntu, with no release work. Context/export belongs to package 5.
UNKNOWN: No user-specific endpoint or live login required. No blocking questions.

## Requirement coverage

| Accepted outcome | Requirement | Design |
|---|---|---|
| Set up providers in a fresh terminal profile | REQ-UX-19f9e1fe | Profile provider panel |
| Manage terminal connections through the profile | REQ-FUNC-d66fb5d2 | Profile provider panel |
| Protect terminal provider sign-in input | REQ-SEC-faeb7ed2 | Profile provider panel |
| Preserve the model on connection failure | REQ-REL-35b77c3c | Profile provider panel |
| Select enabled provider models in the terminal | REQ-FUNC-3ca37c2e | Profile provider panel |
| Navigate workbenches and sessions with the keyboard | REQ-UX-16f61603 | Bound session navigation |
| Reject unsafe terminal navigation | REQ-REL-c83a9162 | Bound session navigation |
| Rename a session from the terminal | REQ-FUNC-ae546455 | Bound session navigation |
| Archive a session from the terminal | REQ-FUNC-5a88d2bc | Bound session navigation |


## Design

Approach: OBSERVED Desktop provider settings and ChatgptAuth own connections. Use one keyboard panel for connection lifecycle, a navigation panel for the bound owner, and retain the authenticated transport. Mapping is in Requirement coverage.
Interfaces: INFERRED typed shared commands, provider projections without credential hints or values, secret entry inside the panel, binding change before replaying decisions. Only the host acquires another lease.
Data: OBSERVED services save profile changes, workbench database entries and archive flags. No new data format. A null model is valid for an unconfigured session.
Files and test seams: terminal-controls and profile-terminal tests exercise keys and real local protocol respectively. Terminal-preview receives binding changes and clears local state, shared terminal-session checks requests.
Risks and open decisions: keep an existing target until validation completes, reject switches during pending decisions, isolate configuration and keep draft credentials out of history. No blocking decisions.


## Log

- 2026-12-12 frame: journal opened
- 2026-12-12 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-12 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-12 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-12 build: red: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts exit 1, six missing provider and navigation behaviors (REQ-UX-19f9e1fe, REQ-FUNC-d66fb5d2, REQ-SEC-faeb7ed2, REQ-REL-35b77c3c, REQ-FUNC-3ca37c2e, REQ-UX-16f61603, REQ-REL-c83a9162, REQ-FUNC-ae546455, REQ-FUNC-5a88d2bc)
- 2026-12-12 build: green: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/cli/src/terminal-preview.test.ts src/apps/cli/src/profile-terminal.test.ts src/apps/cli/src/run-args.test.ts src/apps/desktop/src/main/profile-terminal.test.ts src/apps/desktop/src/main/chatgpt-auth.test.ts src/apps/desktop/src/main/provider-settings.test.ts exit 0 Windows 84 passed (REQ-UX-19f9e1fe, REQ-FUNC-d66fb5d2, REQ-SEC-faeb7ed2, REQ-REL-35b77c3c, REQ-FUNC-3ca37c2e, REQ-UX-16f61603, REQ-REL-c83a9162, REQ-FUNC-ae546455, REQ-FUNC-5a88d2bc)
- 2026-12-12 build: red: npx vitest run src/apps/cli/src/terminal-preview.test.ts -t removes exit 1 stale no-model hint after selecting a model in a new profile (REQ-UX-19f9e1fe)
- 2026-12-12 build: green: npx vitest run src/apps/cli/src/terminal-preview.test.ts src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/profile-terminal.test.ts src/apps/desktop/src/main/chatgpt-auth.test.ts exit 0 61 passed, conditional no-model hint and login owner cancellation covered (REQ-UX-19f9e1fe, REQ-REL-35b77c3c)
- 2026-12-12 build: red: npx vitest run src/apps/cli/src/terminal-controls.test.ts -t malformed exit 1 forwarded malformed discovery instead of isolating invalid input locally (REQ-REL-35b77c3c)
- 2026-12-12 build: green: npx vitest run src/apps/cli/src/terminal-controls.test.ts exit 0 Windows 17 passed including malformed endpoint rejection (REQ-REL-35b77c3c)
- 2026-12-12 build: Coordinator Ubuntu WSL2 7 focused files exit 0 84 passed. Win and Ubuntu native PTYs: fresh profile LM Studio discovery and add, four passed probes, two enabled models, cancelled add, HTTP 400 retained selection, rename, new, archive persisted, resume by id and picker, workbench A to B to A, resumed two turns confirmed via Xvfb Desktop session.get. External sign-ins mocked only. Release notes 12 files clean.
- 2026-12-12 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-12 validate: Ubuntu coordinator repeated the four affected CLI and main test files on the latest changes, 62 passed. Knowledge updated, no environment changes.
- 2026-12-12 validate: Review 1 requires tracking manual prompt and loopback completion until success, preserving null model on cancellation, validating endpoint identity inside the serialized provider queue and checking busy navigation while a turn is active without a decision.
- 2026-12-12 validate: returned to build - Review 1 corrections to sign-in handling, overlapping edits and active-turn navigation proof.
- 2026-12-12 build: red: npx vitest run src/apps/desktop/src/main/profile-terminal.test.ts src/apps/desktop/src/main/provider-settings.test.ts (focused inherited, delayed browser, Desktop turn and overlapping cases) exit 1 three failed including pending model writes and overlapping changed key reuse (REQ-REL-35b77c3c, REQ-SEC-faeb7ed2)
- 2026-12-12 build: green: npx vitest run src/apps/desktop/src/main/profile-terminal.test.ts src/apps/desktop/src/main/provider-settings.test.ts src/apps/cli/src/terminal-controls.test.ts src/apps/desktop/src/main/chatgpt-auth.test.ts src/apps/cli/src/terminal-preview.test.ts exit 0 Windows and Ubuntu 88 passed. Both systems covered browser fallback and manual completion, cancellation without inherited model write, active-turn switch rejection and serialized overlapping endpoint edits. Ubuntu repeated profile-terminal.test.ts on the final per-attempt owner change, 19 passed (REQ-REL-35b77c3c, REQ-SEC-faeb7ed2, REQ-REL-c83a9162).
- 2026-12-12 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-12 validate: final: python .agentic/aegis.py check --task TASK-b052d69e --strict --run exit 0. Lint, typecheck, i18n and help passed. Strict OK with 706 advisory warnings from existing context sizes and traceability records, required help, release notes and changelog outside layout globs, and five modified tests classified also as source but linked via linked_tests. git diff --check clean. External provider sign-ins simulated.
- 2026-12-12 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-b052d69e.md
changed: Providers and session navigation, four-language help and release notes
evidence: python .agentic/aegis.py check --task TASK-b052d69e --strict --run exit 0. Both independent reviews approved. Focused tests and native PTYs passed on Windows and Ubuntu.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-12)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-19f9e1fe - Set up providers in a fresh terminal profile
  - REQ-FUNC-d66fb5d2 - Manage terminal connections through the profile
  - REQ-SEC-faeb7ed2 - Protect terminal provider sign-in input
  - REQ-REL-35b77c3c - Preserve the model on connection failure
  - REQ-FUNC-3ca37c2e - Select enabled provider models in the terminal
  - REQ-UX-16f61603 - Navigate workbenches and sessions with the keyboard
  - REQ-REL-c83a9162 - Reject unsafe terminal navigation
  - REQ-FUNC-ae546455 - Rename a session from the terminal
  - REQ-FUNC-5a88d2bc - Archive a session from the terminal
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base e896018: 44 file(s) changed, 2011 line(s) added
- checks: errors=0 warnings=706 notes=44
- checklist: 9/9 done
