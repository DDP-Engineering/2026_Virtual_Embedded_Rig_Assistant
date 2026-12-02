# TASK-cfef684f - IND-01 #143 modbus plugin: bounded Modbus TCP and RTU reads, capture, compare and approved writes through pymodbus

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-50e0a9b5, REQ-DATA-1b28277d, REQ-FUNC-2a73cba7, REQ-SEC-a7f6a654, REQ-SEC-a42fc641, REQ-FUNC-790aedb4, REQ-REL-121dadfd, REQ-FUNC-4b09ea07, REQ-FUNC-63a54b9e, REQ-SEC-951e177c, REQ-SEC-8f1607a3, REQ-FUNC-624e5832, REQ-REL-1e178e18, REQ-REL-b1d51edb, REQ-REL-663160ca, REQ-SEC-b6c37755, REQ-FUNC-5dd07ae1, REQ-SEC-73a0137e, REQ-FUNC-f22a5acc, REQ-TEST-85cbd9f5, REQ-DATA-f2cbfc23
parent:
branch: feature/125-industrial-comms
base: eb5e52c66276d5aa73b323adcdac3f0311e4cc94
opened: 2026-12-01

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

Problem: VERA cannot read or write a Modbus device. OBSERVED (`05_Software/plugins/`, `catalog.yaml`, origin/master
eb5e52c6): no plugin speaks Modbus RTU or TCP; mqtt-tools, ble-tools and bus-tools cover other links, and the
plan rules that MQTT/BLE never stand in for Modbus (STATED plan section 4). The electrical plugins of PWR-00..06
(#126, merged in PR #273, OBSERVED git log) model the installation but cannot observe a device on it.

Desired outcome:
- An official plugin `modbus` (STATED ticket IND-01) with profiles holding endpoint/port/unit ID, functions,
  registers, types, byte/word order, scaling, units, limits and operation semantics (STATED). An address is never
  derived from the 40001 notation without the documentation's explicit convention (STATED).
- Operations identify/inspect-profile, bounded read, capture, compare and an authorized write on permitted
  registers/coils (STATED). A read-to-clear register and a write that starts a motor have declared effects (STATED);
  broadcast and arbitrary commands are excluded initially (STATED).
- Timeout, polling, volume and retry are bounded; physical writes are never repeated automatically after a lost
  response (STATED).
- Backend pinned PyModbus (STATED); TCP/RTU are not treated as implicit authentication (STATED); a resource lease
  covers the serial line and the endpoint (STATED); a report with raw frames/values and provenance, and no general
  network scan (STATED).

Actors: the user (declares the device in `lab/resources.json`, writes the register profile, approves runs), the
agent (runs `modbus-tool`), VERA's runner, approval gate, lease registry and supervised cleanup (OBSERVED
knowledge/plugins-bench-resources.md), and the Modbus device (a TCP server, or an RTU server on a serial line).

Primary scenario: the user declares `pump-vfd` (Modbus TCP 192.168.10.20:502, unit 1) in `lab/resources.json` and a
profile `modbus/vfd.json` with address base 0, holding register 3 `speed_ref` (uint16, scale 0.1, Hz, writable 0..50
Hz), input registers 0-1 `output_power` (float32, word order high-low, kW). The agent identifies the device, reads
`output_power` (device-read approval; the endpoint is leased), captures it every 500 ms for 30 s, and writes
`speed_ref` = 25 Hz (device-write approval) with readback 250 confirmed; a second capture is compared with the first.

Examples: STATED IND-01-A..D. A: profile fixtures verify addressing, endianness, sign/scaling and invalid values; real
TCP and RTU reads are demonstrated. B: a write on the fixture has limits/approvals and readback where possible; a
function/address not permitted is refused. C: an exception response, a timeout, a response lost after a write, a serial
conflict and Stop produce no physical replay and no false success. D: Windows/native Ubuntu probes with a simulator and
a real identified device; disabling the plugin closes managed access.
Example needing a value the user has not given: the bench's polling interval floor and capture duration ceiling
(`N ms`, `M s`), here a plugin limit the helper reports in `capabilities`.

Counterexamples: STATED - no broadcast (unit 0), no arbitrary function code, no general network scan, no automatic
re-send of a write after a lost response, no address computed from 4xxxx notation, no TCP/RTU reachability taken as
authentication or identity.

In scope: the package (manifest with ro/de/fr translations, README, skills, help in en/ro/de/fr, PEP 723 helper
`modbus-tool` with a support package, pinned pymodbus and pyserial), catalog and a new `industrial` pack, a new
identity kind `modbus-device` in LAB-01's registry (INFERRED from the registry's documented extension rule "later
kinds add a branch here and a key function", OBSERVED shared/src/lab-resources.ts) with its identity keys and its
core claim projection, an independent Modbus TCP/RTU simulator and an RTU serial stand-in for tests, package,
helper and runner tests, requirements, spec and knowledge pages.

Out of scope: IND-02 OPC UA and IND-03 commissioning (STATED separate tickets); Modbus ASCII, Modbus over UDP and
TLS (INFERRED: the ticket names RTU and TCP only); a real identified device and native Ubuntu proof (STATED user
decision 2026-11-15 "simulators only", memory ind-epic-autopilot; criteria needing them stay unticked); any
electrical-model write-back (STATED plan section 2: no automatic rewrites).

Constraints: plan section 3-5 (STATED): results format 1 under `electrical-automation-results/<run-id>/` with
pass/fail/unknown per criterion and completed/incomplete/blocked/error/interrupted per execution; all stored formats
version 1 (L10); credentials never in argv (none needed for Modbus); unconfirmed state is `unknown`; Stop closes the
process and connections and does not promise to stop the machine. L3/L4: the program runs only as declared, risk per
command form. Branch `feature/125-industrial-comms` in worktree `_ind`, cut from origin/master eb5e52c6 (STATED user
2026-12-01). Pinned PyPI packages allowed (STATED memory).

Success signals: the focused package/helper/runner tests pass against the simulator for TCP and RTU reads, capture,
compare, writes with readback, refusals, exception responses, timeouts, a lost write response, a BUSY serial
conflict and Stop with cleanup; `check --strict --run` is green on the changed area.

Evidence: ticket #143 and plan sections 2-6 (Gitea, read 2026-12-01); `05_Software/plugins/bus-tools/` (template:
registry, lifecycle, report, run folders, risk rules); shared `lab-resources.ts` and core `resource-registry.ts`
(kinds and keys); pymodbus 3.16.2 sync clients (OBSERVED in a scratch venv: `ModbusSerialClient.connect` calls
`serial.serial_for_url`, clients accept `retries`, `timeout`, `trace_packet`).

Assumptions: the toolchain Python used by tests can carry pymodbus 3.16.2 and pyserial 3.5, like paho-mqtt for
mqtt-tools (OBSERVED environment.md "Plugin suites").

Unknowns: the behaviour of real vendor devices (gateways that answer for absent units, devices without FC 43
identification); Windows and native Ubuntu serial drivers with a real RTU adapter.

Decision-blocking questions: none. The user started the ticket in autopilot with simulator-only proof decided
(rulings below).

Proposed behaviors (not accepted until specify):
- Registry kind `modbus-device`: transport tcp (host, port 502) or rtu (serial port, baud, parity, stop bits), unit
  1-247 (tcp up to 255), optional expected identity; keys `modbus-tcp:<host>:<port>` or the serial port key.
- Profile JSON: explicit `addressBase` 0 or 1, points per table (coil, discrete-input, holding-register,
  input-register) with type, byte/word order, scale/offset, unit, min/max, `writable`, `readClears`, `effect`,
  `readback`, tolerance.
- Operations: capabilities and compare (safe), identify, read and capture (device-read; `--clears` reads
  device-write), write and release (device-write). Exit codes as bus-tools.

## Requirement coverage

| Behavior | Requirement | Change |
|---|---|---|
| Command line, profile, registry fields, results, exit codes (spec REQ-DATA-50e0a9b5) | REQ-DATA-50e0a9b5 | new |
| Registry kind modbus-device and its identity keys | REQ-DATA-1b28277d | new |
| Registry spec lists the new kind and keys | REQ-DATA-f2cbfc23 | revised spec sections 1-2 |
| Official package, skills, help, catalog, industrial pack, resources declaration | REQ-FUNC-2a73cba7 | new |
| Only the pinned helper, fixed function set, no broadcast or scan | REQ-SEC-a7f6a654 | new |
| Risk per command form, --clears raises reads to device-write | REQ-SEC-a42fc641 | new |
| Typed point reads with byte/word order, scaling, raw words, frames | REQ-FUNC-790aedb4 | new |
| Invalid profile/point/value/argument blocked before contact | REQ-REL-121dadfd | new |
| Bounded capture with CSV and statistics | REQ-FUNC-4b09ea07 | new |
| Offline compare within tolerances | REQ-FUNC-63a54b9e | new |
| Write only writable points within limits | REQ-SEC-951e177c | new |
| Declared effect needs --acknowledge-effect | REQ-SEC-8f1607a3 | new |
| Readback confirms or reports mismatch | REQ-FUNC-624e5832 | new |
| Lost write response: no replay, unknown state | REQ-REL-1e178e18 | new |
| Exception response: fail, not retried | REQ-REL-b1d51edb | new |
| Read timeout: bounded retries, none for read-to-clear | REQ-REL-663160ca | new |
| Declared identity checked before acting | REQ-SEC-b6c37755 | new |
| Cleanup release records unknown | REQ-FUNC-5dd07ae1 | new |
| Changed registry refused | REQ-SEC-73a0137e | new |
| Stop at next safe point | REQ-FUNC-f22a5acc | new |
| Independent TCP/RTU simulator as test evidence | REQ-TEST-85cbd9f5 | new |

Serial conflict (IND-01-C) is covered by REQ-DATA-1b28277d (rtu key = serial port key) with the existing
REQ-FUNC-a5770245 / REQ-FUNC-b9a25608 BUSY rules; disabling the plugin (IND-01-D) by the existing plugin enablement
rules. Not covered: real-device and native Ubuntu proof (ruling, simulators only).

## Design

**Approach**: a new official plugin `modbus` shaped like bus-tools (technical constraint: one proven pattern for
leased, supervised helpers): one PEP 723 program `modbus-tool` (pymodbus 3.16.2 sync clients, pyserial 3.5) with a
support package `modbus_support`, declared `resources {option --device, kinds [modbus-device], cleanup [release]}`
(REQ-FUNC-2a73cba7). VERA stays generic: the only host change is the registry kind `modbus-device` in shared
`lab-resources.ts` (schema branch + keys) and its display string in core `resource-registry.ts` (REQ-DATA-1b28277d);
leases, BUSY, stop, grace and cleanup are reused unchanged. Primary flow: parse and validate everything (arguments,
registry with its approved hash, profile, point selection, write value) -> open the client -> identity check ->
point requests -> run folder. Rejected: a pymodbus-based test server (same library on both ends proves nothing about
framing) - the simulator is written independently (REQ-TEST-85cbd9f5); a generic `--function` option (REQ-SEC-a7f6a654).

**Interfaces and data**: command line, profile, registry entry, result fields and exit codes as spec
REQ-DATA-50e0a9b5 sections 2-8. Statuses pass/fail/blocked/incomplete/error, like the other lab helpers. Every
refusal raises before `client.connect()` (REQ-REL-121dadfd, REQ-SEC-951e177c, REQ-SEC-8f1607a3, REQ-SEC-73a0137e).
Requests go through one `Link.request(kind, pdu, count, once)` wrapper that records frames via pymodbus
`trace_packet`, turns `ExceptionResponse` into `exception` (REQ-REL-b1d51edb), retries only plain reads on
`ModbusIOException`/no response (REQ-REL-663160ca; client `retries=0`, the helper owns retries) and maps a write
without response to `response-lost` with physical unknown (REQ-REL-1e178e18). Codec functions are pure
(words <-> value, REQ-FUNC-790aedb4). Lifecycle (state.json, stop file) is the bus-tools module (REQ-FUNC-f22a5acc);
`release` writes released/unknown and opens nothing (REQ-FUNC-5dd07ae1).

**Files and test seams**: plugins/modbus/{plugin.yaml, README.md, skills/modbus-devices, skills/modbus-profiles,
help/{en,ro,de,fr}.md, profiles/example-vfd.json, scripts/modbus_tool.py, scripts/modbus_support/{__init__, cli,
registry, profile, codec, link, operations, compare, lifecycle, report, workspace}.py}; catalog.yaml, packs.yaml
(new pack `industrial`); shared lab-resources.ts (+test); core resource-registry.ts (+program-resources test);
scpi registry OTHER_KINDS; tests/support/modbus-test-sim.py (TCP + RTU-over-TCP, control file, JSONL request log);
tests/fixtures/modbus/fake-serial/serial/__init__.py (serial_for_url COMn -> simulator socket);
tests/plugins/modbus.test.ts (package, rules, helper cases, one runner cleanup case); prepare-plugins test list.

**Risks and open decisions**: pymodbus sync client internals (retry/timeout exceptions) differ between releases -
pinned exactly. Two devices on one TCP gateway are serialized by the endpoint key (conservative). No real device:
vendor quirks stay UNKNOWN (ruling). The toolchain test Python needs pymodbus 3.16.2 and pyserial 3.5
(environment.md).

**Requirement map**: REQ-DATA-50e0a9b5 cli/report/profile; REQ-DATA-1b28277d + REQ-DATA-f2cbfc23 shared kind and
keys, core display, registry.py; REQ-FUNC-2a73cba7 package files; REQ-SEC-a7f6a654 link.py fixed function set;
REQ-SEC-a42fc641 plugin.yaml rules; REQ-FUNC-790aedb4 codec + operations.read; REQ-REL-121dadfd profile + cli
checks; REQ-FUNC-4b09ea07 operations.capture; REQ-FUNC-63a54b9e compare.py; REQ-SEC-951e177c and REQ-SEC-8f1607a3
operations.prepare_write; REQ-FUNC-624e5832 operations.write readback; REQ-REL-1e178e18, REQ-REL-b1d51edb,
REQ-REL-663160ca link.py; REQ-SEC-b6c37755 operations.identity; REQ-FUNC-5dd07ae1 cli release; REQ-SEC-73a0137e
registry.py; REQ-FUNC-f22a5acc lifecycle + capture wait; REQ-TEST-85cbd9f5 simulator + fake serial. All tests in
tests/plugins/modbus.test.ts except the shared kind (lab-resources.test.ts).

Diagrams: [diagram_TASK-cfef684f.md](diagram_TASK-cfef684f.md)


## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify
- 2026-12-01 specify: completed; next design
- 2026-12-01 design: completed; next build
- 2026-12-01 build: red: npx vitest run src/libraries/shared/src/lab-resources.test.ts exit 1 - kind modbus-device unknown to labRegistrySchema (REQ-DATA-1b28277d)
- 2026-12-01 build: red: npx vitest run tests/plugins/modbus.test.ts exit 1 - 23/23 fail: no plugins/modbus package, helper or registry kind (REQ-DATA-50e0a9b5 REQ-FUNC-2a73cba7 REQ-SEC-a7f6a654 REQ-SEC-a42fc641 REQ-FUNC-790aedb4 REQ-REL-121dadfd REQ-FUNC-4b09ea07 REQ-FUNC-63a54b9e REQ-SEC-951e177c REQ-SEC-8f1607a3 REQ-FUNC-624e5832 REQ-REL-1e178e18 REQ-REL-b1d51edb REQ-REL-663160ca REQ-SEC-b6c37755 REQ-FUNC-5dd07ae1 REQ-SEC-73a0137e REQ-FUNC-f22a5acc)
- 2026-12-01 build: green: npx vitest run src/libraries/shared/src/lab-resources.test.ts tests/plugins/modbus.test.ts src/libraries/core/src/plugins/program-resources.test.ts tests/plugins/scpi-instruments.test.ts tests/plugins/bus-tools.test.ts tests/packaging/prepare-plugins.test.ts exit 0 (all 20 task requirements; neighbours scpi, bus-tools, prepare-plugins)
- 2026-12-01 build: Build finding: the runner reports a cleanup that cannot confirm a state as cleanup failed; release truthfully reports unknown (Modbus has no safe state), so the test asserts failed and the spec says so - no core change
- 2026-12-01 build: Build finding: rule timeouts cap at 3600 s, so capture --duration is 1-3500 s (spec, cli, test, REQ-REL-121dadfd updated)
- 2026-12-01 build: lint: npm run lint exit 1 with 10 errors, none in this task's files (pre-existing on origin/master: gdb-debug/ble-tools/bus-tools profile JSON formatting, desktop git/history.ts, web-access.ts, plugins.tsx); biome check --write applied to the task's files
- 2026-12-01 build: completed; next validate
- 2026-12-01 validate: inspection REQ-TEST-85cbd9f5: tests/support/modbus-test-sim.py binds 127.0.0.1:0 for both ports (line 250); the fake serial connects only to 127.0.0.1 ports from VERA_FAKE_SERIAL; every registry entry in modbus.test.ts uses host 127.0.0.1; environment() puts tests/fixtures/modbus/fake-serial first on PYTHONPATH; the plugins vitest project carries the loopback network guard - observed, holds
- 2026-12-01 validate: review round 1 findings: (1) capture not bounded by wall clock, catches up in bursts; (2) write readback sent with retries, readClears point re-read; (3) SIGTERM path writes no result.json; (4) stdout not trimmed for profile.points; (5) response function code not checked (late RTU answer); (6) worst-case request time can exceed rule/program timeouts; (7) identify without declared identity lacks identity-not-declared; (8) bool capture stats/compare off-spec (true/last); (9) profile top-level note unspecified and unchecked; (10) stop test bound loose, CSV rows unchecked; (11) word assertions missing for multi-register and RTU reads
- 2026-12-01 validate: returned to build - review round 1: 11 findings from spec and quality reviewers
- 2026-12-01 build: red: npx vitest run tests/plugins/modbus.test.ts exit 1 - 6 fail on review findings: output trim for profile.points, top-level note and time-budget refusals, function-code mismatch, identify identity-not-declared, readback retried, capture wall clock and bool stats (REQ-DATA-50e0a9b5 REQ-REL-121dadfd REQ-REL-663160ca REQ-FUNC-624e5832 REQ-FUNC-4b09ea07 REQ-SEC-b6c37755 REQ-SEC-a7f6a654); stop test tightened passes; SIGTERM case Linux-only (skipped on Windows)
- 2026-12-01 build: green: npx vitest run tests/plugins/modbus.test.ts src/libraries/shared/src/lab-resources.test.ts exit 0 (50 passed, SIGTERM case skipped on Windows) - review round 1 findings 1-11 fixed
- 2026-12-01 build: manual REQ-FUNC-f22a5acc / REQ-DATA-50e0a9b5 on Linux: WSL Ubuntu python3.12 venv with pymodbus 3.16.2, simulator on 127.0.0.1, capture 30 s at 200 ms, SIGTERM after 1.5 s: exit 3, result.json written with status incomplete, code stopped, 8 rows
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 2 findings: capture.stats not trimmed from stdout (64-point capture prints 14k chars); spec time-budget sentence for capture omits connect and identity time (alignment, non-blocking)
- 2026-12-01 validate: returned to build - review round 2: trim capture.stats; align capture time-budget wording
- 2026-12-01 build: red: npx vitest run tests/plugins/modbus.test.ts -t 'wide capture' exit 1 - 64-point capture stdout over 12000 chars, capture.stats untrimmed (REQ-DATA-50e0a9b5)
- 2026-12-01 build: green: npx vitest run tests/plugins/modbus.test.ts lab-resources.test.ts prepare-plugins.test.ts exit 0 (52 passed, SIGTERM skipped on Windows) - capture.stats trimmed; spec time-budget and output-trim wording aligned
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: final: python .agentic/aegis.py check --task TASK-cfef684f --strict --run exit 1; ran lint, typecheck, i18n, help: typecheck and help pass; lint fails on 11 files and i18n on the unused source key errors.providerOffline, all outside this task's diff (pre-existing on origin/master eb5e52c6); focused tests modbus.test.ts, lab-resources.test.ts, prepare-plugins.test.ts 52 passed, 1 skipped (SIGTERM on Windows, proven in WSL); bus-tools, scpi-instruments, program-resources neighbours passed in build
- 2026-12-01 validate: DEVIATION validate: strict proof exits 1 on pre-existing lint and i18n failures outside the task's files - accepted, kept out of scope; no real Modbus device or native Ubuntu run (simulator-only ruling); IND-01-D real-device criterion stays open
- 2026-12-01 validate: completed; next done

## Rulings

- RULING-001 | date=2026-12-01 | decision=Proof uses simulators only: an independent Modbus TCP/RTU simulator and an RTU serial stand-in; criteria needing a real identified device or native Ubuntu stay unticked and #143 records them | reason=User decision for epic #125 on 2026-11-15 (simulators only) and the request of 2026-12-01 for work without hardware | source=user | supersedes=none
- RULING-002 | date=2026-12-01 | decision=Work in worktree F:/2026_Virtual_Embedded_Rig_Assistant_ind on branch feature/125-industrial-comms from origin/master eb5e52c6, AEGIS in autopilot | reason=User request 2026-12-01: create a worktree from remote master sibling and use AEGIS autopilot | source=user | supersedes=none
- RULING-003 | date=2026-12-01 | decision=Backend pymodbus 3.16.2 with pyserial 3.5 in a PEP 723 helper; Modbus ASCII, UDP and TLS are out of scope | reason=Ticket names pinned PyModbus and RTU/TCP only; newest release per the minimum-version-over-legacy rule | source=technical | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-cfef684f.md
changed: plugins/modbus, lab-resources kind modbus-device, core claim display, scpi other kinds, catalog, industrial pack, simulator, fake serial, tests, knowledge official-plugins-industrial
evidence: check --strict --run exit 1 (pre-existing lint/i18n outside the task); focused vitest 52 passed 1 skipped; reviews approved round 3
issues: pre-existing lint (11 files) and i18n (errors.providerOffline) failures on origin/master; real device, real RTU adapter and native Ubuntu proof open
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/125-industrial-comms
- requirements:
  - REQ-DATA-50e0a9b5 - Run modbus-tool operations, profiles and results as its spec defines
  - REQ-DATA-1b28277d - Declare a Modbus device as a modbus-device registry entry keyed by its endpoint or serial line
  - REQ-FUNC-2a73cba7 - Publish the official modbus plugin
  - REQ-SEC-a7f6a654 - Reach Modbus devices only through the pinned modbus-tool with a fixed function set
  - REQ-SEC-a42fc641 - Classify modbus-tool calls at their highest risk
  - REQ-FUNC-790aedb4 - Read declared Modbus points as typed engineering values with raw words and frames
  - REQ-REL-121dadfd - Refuse an invalid profile, point or argument before any device contact
  - REQ-FUNC-4b09ea07 - Capture declared points at a bounded interval and duration
  - REQ-FUNC-63a54b9e - Compare two Modbus runs point by point within declared tolerances
  - REQ-SEC-951e177c - Write only writable points within their declared limits
  - REQ-SEC-8f1607a3 - Require an explicit acknowledgement to write a point with a declared effect
  - REQ-FUNC-624e5832 - Confirm a Modbus write by reading the point back
  - REQ-REL-1e178e18 - Never re-send a Modbus write whose response was lost
  - REQ-REL-b1d51edb - Report a Modbus exception response as a failure without retrying it
  - REQ-REL-663160ca - Retry a timed-out plain read a bounded number of times
  - REQ-SEC-b6c37755 - Check a declared device identity before acting on the device
  - REQ-FUNC-5dd07ae1 - Record the device state unknown as the modbus cleanup
  - REQ-SEC-73a0137e - Refuse a run whose registry changed after approval
  - REQ-FUNC-f22a5acc - Stop a modbus-tool run at its next safe point
  - REQ-TEST-85cbd9f5 - Prove modbus-tool against an independent Modbus TCP and RTU simulator
  - REQ-DATA-f2cbfc23 - Declare bench resources in one host-guarded registry lookup
- deviations: 1 recorded
  - validate: strict proof exits 1 on pre-existing lint and i18n failures outside the task's files - accepted, kept out of scope; no real Modbus device or native Ubuntu run (simulator-only ruling); IND-01-D real-device criterion stays open
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base eb5e52c: 60 file(s) changed, 5271 line(s) added
- checks: errors=0 warnings=50 notes=44
- checklist: 8/9 done; open: `report` appended
