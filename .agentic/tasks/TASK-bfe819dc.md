# TASK-bfe819dc - Interactive terminal renderer and launcher prototype

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-29f75a67, REQ-REL-b8372fc4, REQ-PLAT-76554db4
parent:
branch: master
base: e0eb4f8fa70eec3fa382ebafb921d4f65f38c162
opened: 2026-12-11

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

Problem: STATED: engineers want to try a human-operated terminal in both VERA packages.
Desired outcome: STATED: a launchable offline renderer prototype using pi-tui.
Actors: STATED: an engineer operating a Windows or Linux terminal.
Primary scenario: STATED: launch, type/paste a draft, resize during sample replay, exit to shell.
Examples: OBSERVED: 00_Planning/vera-terminal-plan.md WP1 specifies launcher paths with spaces and Unicode and terminal restoration.
Counterexamples: STATED: model/workbench lifecycle belongs to later work packages.
In scope: STATED: WP1, including launcher, rendering, terminal cleanup and focused host verification.
Out of scope: STATED: WP2-6.
Constraints: STATED: master, one local commit by coordinator after validation (AGENTS.md). Existing source CLI and embedded Electron launcher.
Success signals: STATED: both platforms open the prototype and accept keyboard input; shell state returns on exit and failures.
Evidence: OBSERVED: 02_Tools/release/package.mjs cliLauncher and CLI index.ts dispatch; integration fixtures use headless CLI.
Assumptions: INFERRED: offline in-memory scripted output gives a reproducible renderer exercise.
Unknowns: UNKNOWN: measured host latency and packaging overhead until exercised.
Decision-blocking questions: None.
Proposed behaviors: STATED: pi-tui selected by user; prototype only.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| When an engineer opens chat in an interactive terminal, the CLI shall provide a local, editable, multiline terminal preview with a deterministic streamed sample. | REQ-UX-29f75a67 | terminal-preview.ts |
| When the terminal preview ends, the CLI shall release its owned interactive terminal state on ordinary exit, interruption and runtime failure. | REQ-REL-b8372fc4 | terminal-preview.ts |
| If either terminal input or output is redirected or TERM indicates a dumb terminal, the chat command shall give a plain diagnostic before entering interactive mode. | REQ-PLAT-76554db4 | terminal-command.ts |


## Design

Diagrams: [diagram_TASK-bfe819dc.md](diagram_TASK-bfe819dc.md)

Approach: STATED: pi-tui main screen supplies scrollback, input and rendering. Isolate chat before loading the headless runtime for startup latency.
Interfaces and data: INFERRED: local draft and fixed synthetic response in memory only. Explicit locale from four supported languages; system locale default. No provider, storage or workbench operation.
Files and test seams: OBSERVED: index.ts routes CLI commands; build-cli.mjs and release/package.mjs stage the bundle and its external packages. A fake terminal exercises actual Pi widgets, errors and cleanup. PTY verification covers the production launcher.
Windows launcher: OBSERVED: Electron GUI Node mode disconnects inherited console input on the packaged Windows host. A small console launcher checks both original TTY handles, passes ownership to the chat entry and restores the original console modes.
Risks and open decisions: UNKNOWN: Windows native payload location and host metrics pending verification. Ensure pasted terminal controls cannot write commands to the terminal.
Requirement map: REQ-UX-29f75a67 editor and replay; REQ-REL-b8372fc4 finally-based cleanup; REQ-PLAT-76554db4 preflight before loading Pi.


## Log

- 2026-12-11 frame: journal opened
- 2026-12-11 frame: completed; next specify - User authorized WP1 on master and selected pi-tui (7 Done checklist item(s) left unticked)
- 2026-12-11 specify: completed; next design
- 2026-12-11 design: completed; next build
- 2026-12-11 build: red: npmw npx vitest run tests/integration/cli.test.ts -t "declines the offline terminal" exit 1; command unrecognized instead of plain TTY diagnostic (REQ-PLAT-76554db4)
- 2026-12-11 build: red: focused scheduled replay frame injection exit 1; uncaught timer error bypassed terminal.stop (REQ-REL-b8372fc4)
- 2026-12-11 build: green: focused integration, renderer, packaging and notices passed; scheduled replay injection re-ran all 4 renderer cases, exit 0. Pi v1.9.1 MIT, main screen, matching platform x64 native helpers.
- 2026-12-11 build: green: terminal-command and terminal-preview tests exit 0 (7); full focused runtime/packaging/notices exit 0 (29), real parse_log + redirected preview exit 0 (2), typecheck exit 0, release notes exit 0. Design diagrams include the verified Windows input boundary.
- 2026-12-11 build: DEVIATION build: the positive multiline/render interaction regression was first exercised against the implemented renderer, without a recorded before-change failure. Red/green evidence exists for rejection of redirected streams and asynchronous frame failure.
- 2026-12-11 build: Advisory project check exit 0: 0 errors; repository-wide historic linked-path/context-size findings outside the three preview requirements retained. Code and focused verification cover all three requirements.
- 2026-12-11 build: completed; next validate (1 Done checklist item(s) left unticked)
- 2026-12-11 validate: Coordinator OS receipts: Windows Terminal cmd and PowerShell restored input/output console modes and visible cursor on Ctrl+C; ConPTY Unicode multiline paste, resize, Esc and draft preservation passed. Ubuntu WSL2 Linux PTY with display unset restored termios and shell, status 0. See 05_Software/test-outputs/terminal-prototype/{wt-fixture-clean,fixture-resize,linux-pty}.json.
- 2026-12-11 validate: Initial strict exit 1: Biome requested only a blank line and final LF in index.ts and cli.test.ts. Applied formatter, tooling Biome exit 0. No executable behavior changed. Both reviewers rechecking final whitespace delta.
- 2026-12-11 validate: Final packaged Ubuntu 24.04 WSL2 bash PTY passed multiline paste, resize, Esc, Ctrl+C, cursor and termios restoration, including injected frame error exit 1. Linux unpacked +275643 bytes vs release 0.11.0. Under concurrent packaging: 20 warm starts p95 3829 ms, 120 typing samples p95 63 ms (WP5 target pending idle qualification).
- 2026-12-11 validate: final: python .agentic/aegis.py check --task TASK-bfe819dc --strict --run exit 0. lint, typecheck, i18n and help passed; focused product tests ran separately. Advisory 712 warnings, 44 notes from repository/global coverage, context size and classification (includes moved headless entry, test paths and standalone desktop styling); zero errors and zero promoted warnings.
- 2026-12-11 validate: Final packaged Windows Terminal cmd/PowerShell returned 0 normally and 1 on injected frame failure with matching before/after input/output modes and visible cursor. Both .cmd ConPTY runs passed multiline Unicode paste, resize/draft, Esc, Ctrl+C and next shell input. Loaded resources/app.asar.unpacked/node_modules/@earendil-works/pi-tui/native/win32/prebuilds/win32-x64/win32-platform.node matched upstream SHA-256 51bee02bcb73b165ab92af75ae15b88aba3f5d99f072e63ef60af92ffdc4d565. Windows unpacked +249516 bytes vs 0.11.0 excluding empty portable marker. See windows-{cmd,powershell,terminal-ordinary,terminal-fault,size}.json.
- 2026-12-11 validate: Repeated packaged PTY timings, 20 warm starts and 120 key events per host, no model: Windows startup p95 456 ms, key-to-PTY p95 32 ms (earlier under load: 1242/124 ms). Ubuntu WSL2 231/4 ms (earlier under concurrent builds: 3829/63 ms). Windows +96528 bytes ZIP, +141286 bytes NSIS vs 0.11.0. These timings measure PTY output arrival, not display hardware.
- 2026-12-11 validate: completed; next done
- 2026-12-11 done: Final Linux packaging report after metadata generation: unpacked +275856 bytes vs 0.11.0, AppImage +94124 bytes, Debian +147364 bytes; the earlier +275643 measurement was the runnable layout before packaging finished. Both platform package reports and help checks passed.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-bfe819dc.md
changed: Runnable offline pi-tui preview in Windows and Linux packages
evidence: Platform PTYs, fault recovery, package native path/sizes, focused tests and strict gate passed; spec and quality approved round 2.
issues: Warm measurements vary with concurrent load; absolute display latency and live model behavior belong to later packages.
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-11)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-29f75a67 - Interact with an offline terminal preview
  - REQ-REL-b8372fc4 - Restore terminal ownership on preview exit
  - REQ-PLAT-76554db4 - Require an interactive console for the terminal preview
- deviations: 1 recorded
  - build: the positive multiline/render interaction regression was first exercised against the implemented renderer, without a recorded before-change failure. Red/green evidence exists for rejection of redirected streams and asynchronous frame failure.
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base e0eb4f8: 42 file(s) changed, 1245 line(s) added
- checks: errors=0 warnings=712 notes=44
- checklist: 8/9 done; open: `report` appended
