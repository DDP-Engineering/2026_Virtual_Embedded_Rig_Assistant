# TASK-f9b5342b - Per-workbench environment context with serial ports, fixed per session (PRM-02 #425)

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-27aa1ed7, REQ-DATA-f6345050, REQ-FUNC-a1cd50fc, REQ-FUNC-4f6389c5, REQ-REL-88f80f78, REQ-FUNC-90aa3568, REQ-FUNC-ccb22310, REQ-UX-2ebed62c, REQ-UX-81b7a8c8, REQ-UX-843f200d, REQ-FUNC-23917ffb, REQ-FUNC-9441c5d6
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

Problem: The agent knows only the OS family, shell, VERA version, mode, document count, UTC date and Git branch (OBSERVED `core/src/agent/prompt.ts` Environment block). It does not know the machine, the folders, the Git state or the serial ports of the bench (STATED ticket #425 Goal), and it gets no local date, time or time zone.
Desired outcome: When a workbench turns Environment context on, each new session records one machine snapshot at its first model request and renders it as its own block after Environment, in both prompt profiles, unchanged for every request of that session and after restart; each user message sent to the model carries one recorded local date, time and time zone line that the transcript does not show (STATED ticket #425).
Actors: The engineer who edits the workbench and chats; the agent (model) that receives the prompt; the desktop and CLI hosts that collect the snapshot.
Primary scenario: The engineer turns Environment context on in Edit workbench > Instructions and saves. A new session sends its first message: the host collects OS, CPU, RAM, folders, Git and serial ports within a bounded time, the session records the snapshot with the choice, and the system prompt has a Machine block; the user message reaches the model with a local time line. The next turn and a restart send the same block and the same earlier message text.
Examples: STATED ticket list: OS name, version and build; CPU architecture; CPU model and logical cores; total RAM; workbench absolute path and additional folders; Git repository yes or no, branch, short HEAD, uncommitted changes; serial ports with name, description or manufacturer, USB VID:PID when available. Example port line (INFERRED format): `COM5: USB Serial Device (Microsoft), USB 2341:0043`.
Counterexamples: Free RAM and other per-second values are not collected (STATED). A session whose first request was before the setting was turned on stays without the block (STATED). The snapshot is never refreshed during a session (STATED).
In scope: Workbench setting `agent.environment_context` (absent = off) in schema and patch; freeze of the choice with the prompt profile at the first request; snapshot collection on Windows and Linux bounded in time with unavailable parts; Machine block rendering in both profiles; local time line per user message recorded in the model transcript and hidden from the transcript view; the toggle in Edit workbench > Instructions; the prompt preview showing the block with live values; help and strings en/ro/fr/de; CHANGELOG (STATED ticket #425 Done).
Out of scope: Masking or filtering of any snapshot value (STATED ticket: "no masking or filtering is added"; CLAUDE.md security posture). Refreshing the snapshot mid-session (STATED). macOS (STATED "Windows and Linux"; INFERRED VERA ships Windows and Linux packages).
Constraints: L1 core never imports child_process: processes run through the `ProcessHost` port (OBSERVED project.md L1, `core/src/plugins/process-tree.ts` pattern). L10 persisted formats stay v1 with no migrations: new data are optional fields on `session.updated`, `workbench.yaml` agent, and the stored model transcript (OBSERVED). L11 tests never call a real model. Requirement text states the details go to the model provider the user chose (STATED). The settings UI stays compact: label only, descriptions as tooltips (STATED by the user on 2026-12-20: "reduce the text and labels for settings - remove the descriptive text - we want the user to have the maximum view of prompts"). Works on master (OBSERVED `branch: master`; moving to a task branch is the developer's call). A concurrent session may edit credentials files in the same checkout (OBSERVED earlier this session); do not touch them.
Success signals: Unit tests for block rendering, unavailable parts, Git outside a repository and with uncommitted changes; session tests for one snapshot, identical system prompt across requests and after restart, a later setting change not affecting the session; time line tests (recorded, resent unchanged, absent when off, hidden from transcript text); a collection timeout test with slow or failing serial enumeration; the preview shows the block with live values; help and strings in four languages; CHANGELOG (STATED ticket Done list).
Evidence: `core/src/agent/prompt.ts` (Environment block, sections), `core/src/sessions/service.ts` (promptProfile freeze from PRM-01, runTurn is synchronous, `sync()` stores the model transcript as JSON per message), `core/src/agent/runtime.ts` (`userMessage()` builds the model content; the `message.user` event keeps the user's text), `core/src/plugins/process-tree.ts` (bounded ProcessHost query pattern), `core/src/workbench/git-head.ts`, desktop `main/sessions.ts` run preparation (`purpose: "ordinary"`, `ordinarySessionId`), CLI `session-host.ts`. No serial enumeration exists in TypeScript; the arduino-cli plugin lists boards through its own Python program (OBSERVED grep), so none is reusable by the host.
Assumptions: Node's `os` module and `Intl` time zone data are available to core (INFERRED: core already imports node built-ins such as fs and path). The serial query can use PowerShell CIM on Windows and sysfs on Linux without a native dependency (INFERRED).
Unknowns: The exact wording and format of the Machine block and the time line (ticket gives contents only). Whether untracked files count as uncommitted changes. Which Linux tty devices count as serial ports. The time budget per part. The manual check with a USB serial adapter on Windows and Linux needs hardware and a Linux machine (UNKNOWN availability).
Decision-blocking questions: None. Each unknown has a proposed behavior below that serves the success signals; none changes the scope or data handling.
Proposed behaviors (not accepted until specify):
- Time line text `[Local time: 2026-12-20 15:42 Europe/Bucharest (UTC+02:00)]` on its own first line of the model's copy of the user message.
- Uncommitted changes = tracked files only (`git status --porcelain=v2 --branch --untracked-files=no`), one Git process.
- Linux ports: `/sys/class/tty/*` entries with a device link, excluding platform `ttyS` placeholders without hardware; USB VID:PID, manufacturer and product from the USB device.
- Windows ports: `Win32_PnPEntity` of class Ports through PowerShell, port name from the device name, VID:PID from the device id.
- Each probe at most 5 s, run in parallel; a failed or late probe is `unavailable`.
- The host collects during the ordinary send preparation; a delegated child session uses its parent's snapshot; with nothing prepared, the session records the immediate parts (OS, CPU, RAM, folders, Git HEAD file) and marks Git changes and serial ports unavailable.

## Requirement coverage

| Behavior | Requirement | Source |
| --- | --- | --- |
| Setting stored per workbench, absent = off | REQ-DATA-27aa1ed7 | ticket Setting and freezing |
| Invalid setting value rejected | REQ-DATA-f6345050 | ticket "validated" (via PRM-01 pattern) |
| Choice recorded at first request, legacy = off | REQ-FUNC-a1cd50fc | ticket Setting and freezing |
| One snapshot per session, contents, unmasked | REQ-FUNC-4f6389c5 (spec) | ticket Snapshot |
| Bounded collection, unavailable parts | REQ-REL-88f80f78 | ticket Snapshot, Done timeout test |
| Machine block after Environment, both profiles | REQ-FUNC-90aa3568 | ticket Snapshot |
| Recorded local time line per user message | REQ-FUNC-ccb22310 | ticket Local date and time |
| Transcript hides the time line | REQ-UX-2ebed62c | ticket Local date and time |
| Toggle in Instructions, tooltips only | REQ-UX-81b7a8c8 | ticket + user 2026-12-20 compact settings |
| Preview shows the block with live values | REQ-UX-843f200d | ticket Done |
| Session without prepared snapshot | REQ-FUNC-23917ffb | proposed behavior (delegation, unprepared hosts) |
| System prompt contract names the Machine block | REQ-FUNC-9441c5d6 (spec revised) | prompt contract |

Manual check with a USB serial adapter on Windows and Linux (ticket Done) stays a manual item for the user; the Windows check runs here when a port is present.

## Design

### Approach

Core owns the snapshot: `core/src/environment/machine.ts` reads the system part with `node:os`, runs Git and the Windows serial query through the `ProcessHost` port (L1; the `processStartTime` pattern of `core/src/plugins/process-tree.ts`), reads Linux sysfs with `node:fs`, and renders the Machine block and the time line (REQ-FUNC-4f6389c5, REQ-FUNC-90aa3568, REQ-FUNC-ccb22310). `runTurn` is synchronous, so the async collection happens before it: the hosts' ordinary send preparation calls `SessionService.prepareEnvironment(id)`, which stages a snapshot in memory only when the first request would record "on"; the first ordinary request records the staged snapshot with the prompt profile in one `session.updated` (REQ-FUNC-a1cd50fc). Rejected: collecting inside `runTurn` (would make every send entry asynchronous) and collecting at session creation (a session with no request must follow the current setting).

### Interfaces and data

- `shared/src/machine.ts`: `machineSnapshotSchema`, `MachineSnapshot` (spec). `workbench.ts`: `agent.environment_context: z.boolean().optional()` in config and patch, `resolveEnvironmentContext(config)` = value ?? false (REQ-DATA-27aa1ed7, REQ-DATA-f6345050). `events.ts`: `session.updated` gains `environmentContext?: boolean` and `environment?: MachineSnapshot` (L10: optional fields, no migration). `ipc.ts`: `workbench.prompt.preview` request gains `environment: boolean` (REQ-UX-843f200d).
- Core: `collectMachineSnapshot({processes, folder, additionalFolders, timeoutMs = 5000, probes?})` never rejects; `immediateMachineSnapshot(folder, additionalFolders)` is synchronous (system, folders, `gitHead`, serial unavailable; REQ-FUNC-23917ffb); `renderMachineBlock(snapshot)`; `localTimeLine(ms, timeZone?)`.
- `SessionHost.environment?: { enabled(): boolean; collect(): Promise<MachineSnapshot>; immediate(): MachineSnapshot }`; `SessionHost.prompt(mode, {profile?, pinned?, machine?})`. `buildSystemPrompt({..., machine?})` adds a `machine` section after Environment and before Bypass; the context breakdown counts it as Environment.
- `SessionService`: `prepareEnvironment(id)`; `promptChoices(id, record)` replaces `promptProfile(id, record)` and returns `{profile, machine?}`: recorded values, else off for a session with a turn or with choices recorded without `environmentContext`, else the host's current setting; recording takes the staged snapshot, else the delegated parent's recorded snapshot, else `immediate()`. `promptPreview` becomes async and collects when `environment` is true.
- Runtime: `RuntimeInit.localTime?(timestamp): string`; `userMessage()` prefixes the line, so typed, queued, steering and parent messages get it and the stored model transcript keeps it, while `message.user` keeps the user's text (REQ-FUNC-ccb22310, REQ-UX-2ebed62c).
- Desktop `main/sessions.ts` gets the `ProcessHost` (new `processes` option from `index.ts`), builds `environment` from the current config's folder and `additional_folders`, and calls `prepareEnvironment` after `waitReady` in ordinary preparation. CLI `session-host.ts` does the same before its send.
- Renderer: an Environment context checkbox in the compact prompt row with the description and note as tooltip (REQ-UX-81b7a8c8, user's compact-settings decision); the preview request carries `environment`.

### Files and test seams

- `core/src/environment/machine.test.ts` (new): rendering, Git parsing, Windows JSON, Linux sysfs tree with directory junctions, timeouts, time line (REQ-FUNC-4f6389c5, REQ-REL-88f80f78, REQ-FUNC-90aa3568, REQ-FUNC-ccb22310).
- `core/src/agent/prompt.test.ts`: block position, both profiles, absent without snapshot (REQ-FUNC-90aa3568, REQ-FUNC-9441c5d6).
- `core/src/sessions/environment-context.test.ts` (new): freeze, reuse after reopen, setting change, legacy, delegated parent, unprepared fallback, failing probe, time line resent, transcript text, preview (REQ-FUNC-a1cd50fc, REQ-FUNC-4f6389c5, REQ-REL-88f80f78, REQ-FUNC-ccb22310, REQ-UX-2ebed62c, REQ-UX-843f200d, REQ-FUNC-23917ffb).
- `shared/src/workbench.test.ts`, `core/src/workbench/service.test.ts` (REQ-DATA-27aa1ed7, REQ-DATA-f6345050).
- `renderer/components/workbench-prompt-profile.test.ts` (REQ-UX-81b7a8c8, REQ-UX-843f200d).
- Also changed: `core/src/agent/runtime.ts`, `types.ts`, `context-breakdown.ts`, `storage/repos/events.ts`, `core/src/index.ts`, `shared/src/index.ts`, desktop `main/sessions.ts`, `main/index.ts`, CLI `session-host.ts`, renderer `workbench-editor.tsx`, `mocks/mockApi.ts`, `styles.css`, locales x4, help `workbenches.md` x4, CHANGELOG, release notes.

### Risks and open decisions

- Windows PowerShell start costs about a second on the first send of a session with the setting on; it runs in parallel with Git and only once per session.
- The Linux probe cannot be exercised on this Windows machine except through a junction tree; the manual adapter check on Linux stays with the user.
- PowerShell output encoding: the script sets UTF-8 output in a try block; on failure non-ASCII manufacturer names may be garbled, not lost.
- Sessions recorded since PRM-01 (today, development only) have a profile without `environmentContext` and resolve to off (REQ-FUNC-a1cd50fc).

### Requirement map

REQ-DATA-27aa1ed7, REQ-DATA-f6345050: shared schema field and resolver. REQ-FUNC-a1cd50fc: `promptChoices` resolution and one recording event. REQ-FUNC-4f6389c5: core collector, host preparation, staged snapshot. REQ-REL-88f80f78: per-probe 5 s race with terminate. REQ-FUNC-90aa3568: `renderMachineBlock` and the `machine` section. REQ-FUNC-ccb22310: `RuntimeInit.localTime` in `userMessage`. REQ-UX-2ebed62c: event text unchanged. REQ-UX-81b7a8c8: checkbox in the compact row. REQ-UX-843f200d: preview flag and async collection. REQ-FUNC-23917ffb: parent snapshot, then `immediate()`. REQ-FUNC-9441c5d6: spec contract names the block.

## Log

- 2026-12-20 frame: journal opened
- 2026-12-20 frame: completed; next specify - autopilot: no decision-blocking question; proposed behaviors go to specify (7 Done checklist item(s) left unticked)
- 2026-12-20 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-20 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-20 build: red: npx vitest run shared workbench.test.ts + core workbench/service.test.ts -t 'Environment context' exit 1 - resolveEnvironmentContext missing, environment_context not stored (REQ-DATA-27aa1ed7, REQ-DATA-f6345050)
- 2026-12-20 build: green: same command exit 0, 2 passed (REQ-DATA-27aa1ed7, REQ-DATA-f6345050)
- 2026-12-20 build: red: npx vitest run core environment/machine.test.ts exit 1 - module environment/machine.js absent: no system/Git/serial collection, block or time line (REQ-FUNC-4f6389c5, REQ-REL-88f80f78, REQ-FUNC-90aa3568, REQ-FUNC-ccb22310, REQ-FUNC-23917ffb)
- 2026-12-20 build: green: npx vitest run core environment/machine.test.ts exit 0, 12 passed (real git repos, Windows port JSON, Linux sysfs tree via directory junctions, timeouts with terminate) (REQ-FUNC-4f6389c5, REQ-REL-88f80f78, REQ-FUNC-90aa3568, REQ-FUNC-ccb22310, REQ-FUNC-23917ffb)
- 2026-12-20 build: red: npx vitest run core prompt.test.ts -t 'Machine block' exit 1 - no machine section after environment (REQ-FUNC-90aa3568, REQ-FUNC-9441c5d6)
- 2026-12-20 build: green: npx vitest run core prompt.test.ts + context-breakdown.test.ts exit 0, 38 passed (REQ-FUNC-90aa3568, REQ-FUNC-9441c5d6)
- 2026-12-20 build: scope: the PRM-03 prompt viewer (shared ipc.ts session.context.prompt section kinds, renderer session/context-breakdown.tsx) also needs the machine kind, else the viewer response fails its schema; component chat-ui/context breakdown, not named in the design. DEVIATION build: viewer mapping edited before its test - the new renderer test passed at once; it still pins Environment = environment + machine and keeps Machine out of System rules. green: vitest renderer session/context-breakdown.test.ts exit 0, 7 passed (REQ-FUNC-90aa3568)
- 2026-12-20 build: red: npx vitest run core sessions/environment-context.test.ts exit 1, 8 failed - prepareEnvironment, recorded choice, Machine block, time line and preview environment missing (REQ-FUNC-a1cd50fc, REQ-FUNC-4f6389c5, REQ-REL-88f80f78, REQ-FUNC-90aa3568, REQ-FUNC-ccb22310, REQ-UX-2ebed62c, REQ-UX-843f200d, REQ-FUNC-23917ffb)
- 2026-12-20 build: green: npx vitest run core sessions/environment-context.test.ts + prompt-profile.test.ts exit 0, 14 passed; neighbours service, delegation, compaction-durable, context-prompt, review-turn, runtime, storage: 155 passed (REQ-FUNC-a1cd50fc, REQ-FUNC-4f6389c5, REQ-REL-88f80f78, REQ-FUNC-90aa3568, REQ-FUNC-ccb22310, REQ-UX-2ebed62c, REQ-UX-843f200d, REQ-FUNC-23917ffb). The launch turn of a delegated child runs before its relationship row exists, so promptChoices takes the parent from the staged launch
- 2026-12-20 build: red: npx vitest run renderer workbench-prompt-profile.test.ts exit 1, 4 failed - no Environment context checkbox, preview request without environment (REQ-UX-81b7a8c8, REQ-UX-843f200d). green: same exit 0, 8 passed; typecheck exit 0; check:i18n exit 0; vitest ipc-router, bridge, renderer mocks, CLI src: 184 passed after the CLI preview test waits for waitIdle (send is now async: it prepares the snapshot first) (REQ-UX-81b7a8c8, REQ-UX-843f200d, REQ-FUNC-4f6389c5)
- 2026-12-20 build: DEVIATION build: desktop host wiring test (main/sessions.test.ts 'gives sessions the workbench's Environment context...') written after the wiring and passed at once; it pins enabled(), immediate() folders and prepareEnvironment in ordinary preparation. Also fixed PRM-03 fallout in the same file: the help-host test read host.prompt() as a string, now .text (13 + 1 passed)
- 2026-12-20 build: manual (REQ-FUNC-4f6389c5, REQ-REL-88f80f78): live collectMachineSnapshot through NodeProcessHost on this Windows 11 machine (PowerShell in ConstrainedLanguage mode) in 1404 ms: OS Windows 11 Enterprise 10.0.26300 build 26300 x64, CPU Intel Core Ultra 9 275HX 24 cores, RAM 63.4 GiB, Git branch master commit 7e5cb85 uncommitted changes, serial COM3 and COM4 'Standard Serial over Bluetooth link; Microsoft' (Bluetooth VID& ids correctly not read as USB). No USB serial adapter attached here and no Linux machine: the USB VID:PID path and Linux sysfs are covered by unit tests only; the ticket's manual adapter check on Windows and Linux stays with the user
- 2026-12-20 build: visual (REQ-UX-81b7a8c8, REQ-UX-843f200d): mock renderer on port 5199, Edit workbench > Instructions: Environment context checkbox on the Prompt profile row with only its label and the tooltip text; ticking it rebuilds the preview, which ends with the mock Machine block
- 2026-12-20 build: green: typecheck exit 0; biome check clean on changed files; check:help exit 0; check:release-notes exit 0 (PRM-02 merged into the Chat prompt entry, new category stays at 10); check:i18n exit 0; help paragraph en/ro/de/fr in workbenches.md; CHANGELOG Added line (REQ-UX-81b7a8c8, REQ-FUNC-4f6389c5, REQ-FUNC-ccb22310)
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: self-review of service.ts, runtime.ts, events repo and desktop run(): only session.send uses ordinary preparation, so prepareEnvironment never delays other operations; time line uses each message's own timestamp so resends repeat it. Knowledge updated: agent-runtime.md (machine? input, localTime; trimmed to 24537 B under page_kb), sessions.md (recording, staging, fallbacks, preview, files), workbench-editor.md (compact row checkbox, preview trigger), workbench.md (agent.environment_context), chat-ui.md (Environment includes Machine), context/project.md (workbench line)
- 2026-12-20 validate: review round 1: spec approved, quality approved, non-blocking findings taken into one fix cycle: (1) prepareEnvironment awaits collect() unguarded - a final schema parse or host rejection fails the send against REQ-REL-88f80f78; immediateMachineSnapshot does not cut the branch; (2) Linux unreadable /sys/class/tty reads as none found instead of unavailable; (3) platform-subsystem rule drops real ARM UARTs (ttyAMA) - narrow to serial8250 placeholders; (4) preview collects a full snapshot per 300 ms debounce in the serial host queue - reuse one recent snapshot; (5) snapshot staged for a session deleted mid-collect; (6) tests for queued/steering time line, rejecting collect, setting flipped off, CLI host wiring
- 2026-12-20 validate: returned to build - review round 1 non-blocking findings: guard collect, Linux unavailable, ARM UART rule, preview snapshot reuse, staged cleanup, missing tests
- 2026-12-20 build: fix cycle 1 red: vitest machine.test.ts + environment-context.test.ts exit 1, 5 failed - ttyAMA0 platform UART dropped, unreadable sysfs gave [], prepareEnvironment rejected on a failing collect, snapshot staged for a session deleted mid-collect, preview collected per call; the queued-message time line test passed at once (pins existing behavior). green: same exit 0, 24 passed; neighbours service, delegation, prompt-profile, desktop sessions 120 passed; typecheck exit 0; biome clean (REQ-REL-88f80f78, REQ-FUNC-4f6389c5, REQ-UX-843f200d, REQ-FUNC-ccb22310). The long-branch finding is unreachable: gitHead refuses branch names over 120 characters, pinned by a test expecting Git unavailable. Spec Serial Linux and REQ-UX-843f200d prose/verification updated (serial8250 placeholder rule, 30 s preview reuse)
- 2026-12-20 build: DEVIATION build: CLI host wiring (session-host.ts environment port, prepareEnvironment before send) has no focused test - the CLI host has no test harness; the same port shape is tested in the desktop host and core, and CLI send ordering is exercised by terminal-preview.test.ts
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: review round 2: spec approved, quality approved. Accepted non-blocking notes: preview snapshot reuse is keyed on time only (additional folders saved within 30 s show in the next preview after the window); failed preview collection falling back to immediate parts and the Linux undefined-to-unavailable mapping are single-line paths without their own test; a staged snapshot of an abandoned send stays until the first request or delete
- 2026-12-20 validate: strict proof attempt 1: check --task --strict --run exit 1 - lint: workbench.test.ts import order and cli-session integration test calling now-async CliSession.send without await (both from this task). Fixed test-only: imports sorted, six sends awaited, stale-session assertion now expects a CONFLICT rejection. vitest cli-session 1 passed, cli.test 41 passed 4 skipped, workbench.test passed, biome error-level clean. Round 3 review requested on these edits
- 2026-12-20 validate: DEVIATION validate: strict proof attempt 2 failed only on biome format in prompt-profile.test.ts and workbench/service.test.ts (lines over width after promptPreview became async and the environment_context persistence assertion); formatted with biome format, a diff showing line breaks and one trailing comma only, no token change - not re-reviewed
- 2026-12-20 validate: final: python .agentic/aegis.py check --task TASK-f9b5342b --strict --run exit 0 (lint, typecheck, i18n, help ok; test step not in [check] run); targeted vitest over all PRM-02 test files: 35 files, 308 passed, 3 skipped, exit 0. Remaining 84 warnings are repository-wide (context-size of other pages, legacy ticket refs) and none name this task or its requirements. Open: manual USB serial adapter check on Windows and Linux stays with the user
- 2026-12-20 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-f9b5342b.md
changed: 11 created, 1 revised (REQ-FUNC-9441c5d6 spec contract)
evidence: python .agentic/aegis.py check --task TASK-f9b5342b --strict --run exit 0; targeted vitest 308 passed
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-20)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-DATA-27aa1ed7 - Store Environment context per workbench
  - REQ-DATA-f6345050 - Reject an invalid Environment context value
  - REQ-FUNC-a1cd50fc - Fix the Environment context choice at a session's first request
  - REQ-FUNC-4f6389c5 - Record one machine snapshot per session
  - REQ-REL-88f80f78 - Bound snapshot collection and mark failed parts unavailable
  - REQ-FUNC-90aa3568 - Render the recorded machine snapshot after Environment
  - REQ-FUNC-ccb22310 - Send a recorded local time line with each user message
  - REQ-UX-2ebed62c - Hide the local time line from the transcript
  - REQ-UX-81b7a8c8 - Toggle Environment context in the workbench Instructions section
  - REQ-UX-843f200d - Preview the machine block with live values
  - REQ-FUNC-23917ffb - Snapshot a session that had no prepared collection
  - REQ-FUNC-9441c5d6 - Compose the canonical engineering system prompt
- deviations: 4 recorded
  - build: viewer mapping edited before its test - the new renderer test passed at once; it still pins Environment = environment + machine and keeps Machine out of System rules. green: vitest renderer session/context-breakdown.test.ts exit 0, 7 passed (REQ-FUNC-90aa3568)
  - build: desktop host wiring test (main/sessions.test.ts 'gives sessions the workbench's Environment context...') written after the wiring and passed at once; it pins enabled(), immediate() folders and prepareEnvironment in ordinary preparation. Also fixed PRM-03 fallout in the same file: the help-host test read host.prompt() as a string, now .text (13 + 1 passed)
  - build: CLI host wiring (session-host.ts environment port, prepareEnvironment before send) has no focused test - the CLI host has no test harness; the same port shape is tested in the desktop host and core, and CLI send ordering is exercised by terminal-preview.test.ts
  - validate: strict proof attempt 2 failed only on biome format in prompt-profile.test.ts and workbench/service.test.ts (lines over width after promptPreview became async and the environment_context persistence assertion); formatted with biome format, a diff showing line breaks and one trailing comma only, no token change - not re-reviewed
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base 7e5cb85: 126 file(s) changed, 6442 line(s) added
- checks: errors=0 warnings=84 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
