# TASK-ddfd2d26 - IND-02 #144 opcua plugin: bounded OPC UA browse, read, subscribe and approved write/method call through asyncua

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-cc17ab09, REQ-DATA-4c7eda34, REQ-FUNC-e7d29b0e, REQ-SEC-daaa82ea, REQ-SEC-ca52c489, REQ-FUNC-0495ebfe, REQ-REL-0304fda8, REQ-SEC-4177e3c6, REQ-SEC-a3527e4d, REQ-SEC-9ca26e9e, REQ-REL-cc9c587e, REQ-REL-8d7be02e, REQ-FUNC-aaefb45c, REQ-FUNC-dc968ec9, REQ-REL-21ddff71, REQ-SEC-f07302f8, REQ-SEC-0ec833b6, REQ-FUNC-be7a6717, REQ-SEC-899627bb, REQ-REL-ce3f5cd6, REQ-REL-dcadfd72, REQ-REL-9964b9ef, REQ-SEC-639492da, REQ-REL-8288b3d2, REQ-FUNC-8ef3c909, REQ-FUNC-a5b25613, REQ-SEC-795bceb9, REQ-FUNC-f677c63b, REQ-TEST-d17fe5eb, REQ-DATA-f2cbfc23
parent:
branch: feature/125-industrial-comms
base: 880059615c2bd4217c6183bfc673c94264a0a95e
opened: 2026-12-01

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

Problem: VERA cannot observe or command an OPC UA server. OBSERVED (`05_Software/plugins/`, `catalog.yaml` at
880059615): no plugin speaks OPC UA; `modbus` (IND-01, 88005961) covers Modbus TCP/RTU only, and the plan rules that
MQTT/BLE never stand in for OPC UA/Modbus (STATED plan section 4). PLC-06 (HMI/SCADA) and IND-03 (commissioning) depend
on IND-02 (STATED plan table).

Desired outcome:
- An official plugin `opcua` (STATED ticket IND-02): a client for selected endpoints, bounded browse, read,
  subscriptions and authorized write/method call (STATED).
- A profile declares the application/server, namespace URIs, node IDs, types, units, limits and permitted operations
  (STATED). Namespace indexes may change: nodes are resolved by URI, never silently retargeted (STATED).
- Certificates and trust are explicit: a new server certificate is never accepted automatically, the security policy
  is never downgraded to None, and no raw command is exposed (STATED). Secrets and the private key never appear in
  argv, logs or artifacts (STATED).
- Types, status/quality, source and server timestamps are kept (STATED); subscriptions use bounded queues with
  backpressure (STATED).
- Reconnect restores reads/subscriptions where permitted without replaying a write or method call (STATED); methods may
  actuate a machine and are classified by the profile's semantics (STATED). The backend is pinned (STATED); no
  Companion Specification support is assumed (STATED).

Actors: the user (declares the server in `lab/resources.json`, writes the node profile, pins the server certificate,
approves runs), the agent (runs `opcua-tool`), VERA's runner, approval gate, lease registry and supervised cleanup
(OBSERVED knowledge/plugins-bench-resources.md), and the OPC UA server.

Primary scenario: the user declares `skid` (`opc.tcp://192.168.10.30:4840`, expected application URI) in
`lab/resources.json` and a profile `opcua/skid.json` with security Basic256Sha256 SignAndEncrypt, the pinned server
certificate and the client application certificate files, namespace `urn:acme:skid`, variable `speed` (Double, Hz,
writable 0..50) and method `start`. The agent lists the endpoints, browses the declared root, reads `speed` with its
status and timestamps, subscribes to it for 30 s, writes 25 Hz (device-write approval) with one readback, and calls
`start` with --acknowledge-effect.

Examples: STATED IND-02-A..D. A: a real test server and an identified device/softPLC show browse/read/notify with
correct types and quality on Windows/Ubuntu. B: a changed certificate, identity or namespace yields a safe diagnostic;
the secret and the private key do not appear in artifacts. C: write/method on the fixture are validated and approved;
reconnect does not resend the command and stale state is not good. D: subscription overflow, timeout, revoked
authentication, Stop and a disabled plugin clean up resources or report unknown.
Example needing a value the user has not given: the subscription duration ceiling and notification bound (`M s`,
`N notifications`), here a plugin limit the helper reports in `capabilities`.

Counterexamples: STATED - no automatic acceptance of a new server certificate, no fallback to SecurityPolicy None when
the declared endpoint is missing, no raw/administrative command, no replay of a write or method after reconnect, no
node addressed by a namespace index that is not resolved from its URI, no general network scan.

In scope: the package (manifest with ro/de/fr translations, README, skills, help in en/ro/de/fr, PEP 723 helper
`opcua-tool` with a support package, pinned asyncua), catalog and the `industrial` pack (new group), a new registry
kind `opcua-server` (INFERRED from the registry's extension rule, OBSERVED shared/src/lab-resources.ts) with its lease
key and core claim display, the scpi `OTHER_KINDS` list, a local OPC UA test server with a TCP fault/tap proxy under
`tests/support/`, package, helper and runner tests, requirements, spec and knowledge pages.

Out of scope: IND-03 commissioning (STATED separate ticket); Companion Specifications (STATED); a real server,
device/softPLC and native Ubuntu proof (STATED parent instruction 2026-12-01 "simulators only"; criteria needing them
stay unticked); user-name and X.509 user identity tokens through a new host credential scope (INFERRED: the host
credential store holds only the `mqtt` and `wokwi` scopes, OBSERVED shared/src/plugin-credentials.ts; adding a scope
touches shared, core, CLI, desktop main, renderer and four locales - see ruling); server administration, certificate
management (trust-list push, GDS) and event/alarm subscriptions (INFERRED: not named by the ticket).

Constraints: plan sections 3-5 (STATED): results format 1 under `electrical-automation-results/<run-id>/`; all stored
formats version 1; credentials never in argv; unconfirmed state is `unknown`; Stop closes the process and connections
and does not promise to stop the machine. L3/L4: programs run only as declared, risk per command form. Branch
`feature/125-industrial-comms` in worktree `_ind` (STATED parent 2026-12-01). Pinned PyPI packages allowed (STATED).
Refusals come before connecting; calls fit the runner time limits; browse and subscribe stay within declared nodes and
limits; tests use throwaway certificates or None security against a 127.0.0.1 server (STATED parent 2026-12-01).

Success signals: focused tests pass against the local test server for endpoints, browse, read with types/quality/
timestamps, subscribe with bounds, writes with readback, method calls, refusals, a pinned-certificate change, a
namespace change, a server identity change, a rejected client certificate, a lost write/call response, reconnect
without replay, overflow, Stop and the runner cleanup; `check --strict --run` green on the changed area.

Evidence: ticket #144 text (F:/ProjectsDDP/VERA_Electrical_Automation_Plugins_Tickets/IND-02.md, read 2026-12-01);
`05_Software/plugins/modbus/` (template, OBSERVED); asyncua 2.1.0 (OBSERVED in the test venv: `Client.set_security`
fetches and trusts the endpoint certificate when no server certificate is given - so the helper must always pin it;
a wrong pinned certificate ends in a TimeoutError, not a clear error; `connect(auto_reconnect=...)` can recreate
subscriptions and hold requests while reconnecting; Server supports None and Basic256Sha256 endpoints together).

Assumptions: the test Python can carry asyncua 2.1.0 and its dependencies (cryptography, aiosqlite, pytz,
python-dateutil, sortedcontainers) like pymodbus for the modbus suite (OBSERVED: installed in
02_Tools/runtime/test-python).

Unknowns: behaviour of real vendor servers (CODESYS, TIA/WinCC, Kepware) with their certificate rules and limits;
whether a server reports SourceTimestamp for every variable; Windows/native Ubuntu differences of real servers.

Decision-blocking questions: none. The parent session started the ticket in autopilot with simulator-only proof and
asked for recorded rulings instead of questions.

Proposed behaviors (not accepted until specify):
- Registry kind `opcua-server`: alias, endpoint `opc.tcp://host:port[/path]`, optional `applicationUri`, note; key
  `opcua:<host lower-case>:<port>`; resource shown as the endpoint URL.
- Profile JSON: `security` {policy, mode, serverCertificate, clientCertificate, clientKey} with policy None only when
  declared so; `namespaces` by URI; `points` (node `nsu=<uri>;<s|i|g|b>=<id>`, OPC UA built-in type, unit, min/max,
  writable, effect, readback, tolerance); `methods` (object, method, typed inputs with limits, effect); `browse` roots
  and limits.
- Operations: capabilities (safe), release (safe), endpoints, browse, read, subscribe (device-read), write and call
  (device-write). Exit codes as modbus-tool.

## Requirement coverage

| Behavior | Requirement | Change |
|---|---|---|
| Command line, profile, registry fields, results, exit codes (spec REQ-DATA-cc17ab09) | REQ-DATA-cc17ab09 | new |
| Registry kind opcua-server and its identity key | REQ-DATA-4c7eda34 | new |
| Registry spec lists the new kind and key | REQ-DATA-f2cbfc23 | revised spec sections 1-2 |
| Official package, skills, help, catalog, industrial pack group, resources declaration | REQ-FUNC-e7d29b0e | new |
| Only the pinned helper, fixed service set, no raw service, admin or scan | REQ-SEC-daaa82ea | new |
| Risk per command form | REQ-SEC-ca52c489 | new |
| Typed reads with status, severity and timestamps; bad status and type mismatch fail | REQ-FUNC-0495ebfe | new |
| Invalid profile/point/value/argument/time budget blocked before connecting | REQ-REL-0304fda8 | new |
| Pinned server certificate, changed certificate blocked | REQ-SEC-4177e3c6 | new |
| No fallback to another policy or mode | REQ-SEC-a3527e4d | new |
| Server application URI checked before a session | REQ-SEC-9ca26e9e | new |
| Namespace URIs resolved on every connection, missing URI blocked | REQ-REL-cc9c587e | new |
| Write refused on data type or access level mismatch | REQ-REL-8d7be02e | new |
| Bounded browse from declared roots | REQ-FUNC-aaefb45c | new |
| Bounded subscription, overflow counted and reported | REQ-FUNC-dc968ec9 | new |
| Subscription reconnect with gap and stale marks | REQ-REL-21ddff71 | new |
| Write only writable points within limits | REQ-SEC-f07302f8 | new |
| Declared effect needs --acknowledge-effect (write and call) | REQ-SEC-0ec833b6 | new |
| One readback confirms or reports mismatch | REQ-FUNC-be7a6717 | new |
| Only declared methods with typed, bounded arguments | REQ-SEC-899627bb | new |
| Lost write/call response: no replay, unknown state | REQ-REL-ce3f5cd6 | new |
| Bad status answer to write/call: fail, not retried | REQ-REL-dcadfd72 | new |
| Timed-out read/browse retried a bounded number of times | REQ-REL-9964b9ef | new |
| Client private key never in output | REQ-SEC-639492da | new |
| Rejected client certificate (revoked authentication) | REQ-REL-8288b3d2 | new |
| Endpoint listing without a session, certificates saved for pinning | REQ-FUNC-8ef3c909 | new |
| Cleanup release records unknown | REQ-FUNC-a5b25613 | new |
| Changed registry refused | REQ-SEC-795bceb9 | new |
| Stop at next safe point | REQ-FUNC-f677c63b | new |
| Local test server behind an independent fault proxy as test evidence | REQ-TEST-d17fe5eb | new |

Disabling the plugin (IND-02-D) is covered by the existing plugin enablement rules; a second run on the same server is
BUSY through REQ-DATA-4c7eda34 with the existing lease rules REQ-FUNC-a5770245 / REQ-FUNC-b9a25608. Not covered:
real server, device/softPLC and native Ubuntu proof (RULING-001); user-name and X.509 user identity (RULING-003).

## Design

**Approach**: a new official plugin `opcua` shaped like `modbus` (technical constraint: one proven pattern for
leased, supervised helpers): one PEP 723 program `opcua-tool` (asyncua 2.1.0, async client driven by `asyncio.run`)
with a support package `opcua_support`, declared `resources {option --server, kinds [opcua-server], cleanup
[release]}` (REQ-FUNC-e7d29b0e). VERA stays generic: the only host change is the registry kind `opcua-server` in shared
`lab-resources.ts` (schema branch + key) and its display string in core `resource-registry.ts` (REQ-DATA-4c7eda34).
Primary flow: parse and validate everything (arguments, registry with its approved hash, profile, certificates, value
or arguments, time budget) -> discovery GetEndpoints -> endpoint/identity/pin checks -> secure session -> namespace
resolution -> the operation -> run folder. Rejected: asyncua `auto_reconnect` (it re-creates subscriptions and holds
requests itself; the helper must decide that no write or call is replayed, REQ-REL-ce3f5cd6) and asyncua's
`set_security` without a server certificate (it fetches and trusts whatever the server presents, REQ-SEC-4177e3c6).

**Interfaces and data**: command line, profile, registry entry, result fields and exit codes as spec
REQ-DATA-cc17ab09 sections 2-8. Every refusal raises before the first socket (REQ-REL-0304fda8, REQ-SEC-f07302f8,
REQ-SEC-0ec833b6, REQ-SEC-899627bb, REQ-SEC-795bceb9). `link.Link` owns the client: `discover()` (fresh None client,
GetEndpoints, closed), `open()` (pinned `set_security`, Anonymous `connect`, NamespaceArray), `plain(fn)` (bounded
retries with reconnect, REQ-REL-9964b9ef) and `once(fn)` (no retry; timeout or connection loss -> `ResponseLost`,
REQ-REL-ce3f5cd6); it counts requests per service. Status codes map to severity in `values.py`, which also converts
values both ways (REQ-FUNC-0495ebfe, REQ-SEC-f07302f8). `subscribe.py` owns a handler with a bounded list and a
dropped counter (REQ-FUNC-dc968ec9) and the reconnect/gap loop (REQ-REL-21ddff71). `security.py` loads and checks
the certificates and computes thumbprints; the key bytes go only to asyncua (REQ-SEC-639492da). Lifecycle (state.json,
stop file) and workspace are byte-identical copies from modbus/bus-tools (REQ-FUNC-f677c63b); `release` opens nothing
(REQ-FUNC-a5b25613).

**Files and test seams**: plugins/opcua/{plugin.yaml, README.md, skills/opcua-servers, skills/opcua-profiles,
help/{en,ro,de,fr}.md, profiles/example-skid.json, scripts/opcua_tool.py, scripts/opcua_support/{__init__, cli,
registry, profile, values, security, link, operations, browse, subscribe, lifecycle, report, workspace}.py};
catalog.yaml, packs.yaml (group in the industrial pack); shared lab-resources.ts (+test); core resource-registry.ts;
scpi registry OTHER_KINDS; tests/support/opcua-test-server.py (asyncua Server on 127.0.0.1 behind a raw chunk-header
proxy with faults and a JSONL request log, certificate generation); tests/plugins/opcua.test.ts (package, rules,
helper cases per requirement, runner cleanup case); prepare-plugins test list.

**Risks and open decisions**: asyncua internals (exceptions on timeout, connection loss and rejected certificates)
differ between releases - pinned exactly and mapped in one place (link.py). Discovery uses a None channel without a
session, as OPC UA requires of every server; that is not a downgrade of the session. The client key is a workbench
file (DEVIATION frame); user-name identity is a follow-up (RULING-003). The test server shares asyncua with the
helper; fault injection and request counting stay in the independent proxy (RULING-004).

**Requirement map**: REQ-DATA-cc17ab09 cli/report/profile; REQ-DATA-4c7eda34 + REQ-DATA-f2cbfc23 shared kind and key,
core display, registry.py, scpi OTHER_KINDS; REQ-FUNC-e7d29b0e package files; REQ-SEC-daaa82ea cli (no raw options) +
link service set; REQ-SEC-ca52c489 plugin.yaml rules; REQ-FUNC-0495ebfe operations.read + values; REQ-REL-0304fda8
profile + cli + operations.prepare budget; REQ-SEC-4177e3c6, REQ-SEC-a3527e4d, REQ-SEC-9ca26e9e link.discover checks;
REQ-REL-cc9c587e link.open namespaces; REQ-REL-8d7be02e operations.write attribute check; REQ-FUNC-aaefb45c browse.py;
REQ-FUNC-dc968ec9, REQ-REL-21ddff71 subscribe.py; REQ-SEC-f07302f8, REQ-SEC-0ec833b6, REQ-SEC-899627bb
operations.prepare + values; REQ-FUNC-be7a6717 operations.write readback; REQ-REL-ce3f5cd6 link.once;
REQ-REL-dcadfd72 operations write/call status; REQ-REL-9964b9ef link.plain; REQ-SEC-639492da security.py;
REQ-REL-8288b3d2 link.open error mapping; REQ-FUNC-8ef3c909 operations.endpoints; REQ-FUNC-a5b25613 cli release;
REQ-SEC-795bceb9 registry.py; REQ-FUNC-f677c63b lifecycle + subscribe wait; REQ-TEST-d17fe5eb test server and proxy.
All tests in tests/plugins/opcua.test.ts except the shared kind (lab-resources.test.ts).

Diagrams: [diagram_TASK-ddfd2d26.md](diagram_TASK-ddfd2d26.md)


## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: DEVIATION frame: user identity is Anonymous only and the client private key is a workbench file named by the profile, not a host credential - the plan asks for CredentialStore/OS custody; user-name tokens and stored keys stay a follow-up, the key is never copied into results or output
- 2026-12-01 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-01 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-01 build: red: npx vitest run src/libraries/shared/src/lab-resources.test.ts tests/plugins/opcua.test.ts exit 1 - 32 failed: kind opcua-server unknown to labRegistrySchema (REQ-DATA-4c7eda34) and no plugins/opcua package or opcua-tool helper; the test server and proxy fixture start in every beforeEach (REQ-DATA-cc17ab09 REQ-FUNC-e7d29b0e REQ-SEC-daaa82ea REQ-SEC-ca52c489 REQ-FUNC-0495ebfe REQ-REL-0304fda8 REQ-SEC-4177e3c6 REQ-SEC-a3527e4d REQ-SEC-9ca26e9e REQ-REL-cc9c587e REQ-REL-8d7be02e REQ-FUNC-aaefb45c REQ-FUNC-dc968ec9 REQ-REL-21ddff71 REQ-SEC-f07302f8 REQ-SEC-0ec833b6 REQ-FUNC-be7a6717 REQ-SEC-899627bb REQ-REL-ce3f5cd6 REQ-REL-dcadfd72 REQ-REL-9964b9ef REQ-SEC-639492da REQ-REL-8288b3d2 REQ-FUNC-8ef3c909 REQ-FUNC-a5b25613 REQ-SEC-795bceb9 REQ-FUNC-f677c63b)
- 2026-12-01 build: green: npx vitest run tests/plugins/opcua.test.ts tests/plugins/modbus.test.ts tests/plugins/scpi-instruments.test.ts tests/packaging/prepare-plugins.test.ts src/libraries/shared/src/lab-resources.test.ts src/libraries/core/src/plugins/program-resources.test.ts exit 0 (116 passed, 3 skipped; all 29 task requirements; neighbours modbus, scpi-instruments, prepare-plugins, program-resources) after npm run typecheck exit 0 rebuilt the shared dist
- 2026-12-01 build: Build finding: a delay fault that forwards a later request first breaks OPC UA chunk sequence numbers on one secure channel (the asyncua server drops it), so the read-retry success case uses a dropped connection and a new session; REQ-REL-9964b9ef wording covers the lost connection
- 2026-12-01 build: Build finding: asyncua's client watchdog sends its own Read every second; the helper sets watchdog_intervall to 24 h and detects a lost transport by the client state, so every request on the wire is one the helper chose
- 2026-12-01 build: check: secret-in-diff WARN on opcua_support/security.py is load_pem_private_key(key_data, password=None) - no secret, false positive; the other 47 warnings are outside this task
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: inspection REQ-TEST-d17fe5eb: tests/support/opcua-test-server.py binds the asyncua endpoint and the proxy to HOST=127.0.0.1 (set_endpoint and asyncio.start_server), class Proxy parses chunk headers with struct and imports nothing from asyncua (asyncua is imported only inside serve), --make-certs writes throwaway certificates into the test's mkdtemp folder (beforeAll), and every registry endpoint in opcua.test.ts is opc.tcp://127.0.0.1 - observed, holds
- 2026-12-01 validate: review round 1 findings: (1) asyncua loads certificate/key by file extension, so PEM files named .crt/.key fail after contact as internal error; (2) a reconnect in plain() reuses node ids built with the previous session's namespace indexes; (3) subscribe ignores per-item CreateMonitoredItems errors and can pass with a dead node; (4) time-budget formulas undercount session (10t), close (2t), per-request t+0.5 and the write check's retries; (5) a Stop before the Write leaves physical unknown, readback connection-lost message wrong; (6) subscribe timeouts and status errors end as error/internal; (7) Linux SIGTERM via signal.signal can be swallowed by asyncua background tasks; spec reviewer: request-type assertion missing (REQ-SEC-daaa82ea), spec says no later request after a lost write while CloseSession follows
- 2026-12-01 validate: returned to build - review round 1: quality changes_required (3 major, 4 minor), spec approved with minors
- 2026-12-01 build: green: npx vitest run opcua, modbus, scpi-instruments, prepare-plugins, lab-resources, program-resources exit 0 (118 passed, 3 skipped) - review round 1 fixed: certificates go to asyncua as checked DER bytes and the key as PEM by content; a later session with another namespace array ends as namespace-changed (subscribe rebuilds its node ids); refused monitored items fail as bad-status; time budget counts session 10t, close 2t, request t+0.5 and the write check is sent once; pending set only right before Write/Call; subscribe timeouts/refusals mapped; SIGTERM sets the stop flag via loop.add_signal_handler; spec wording for CloseSession after a lost command
- 2026-12-01 build: DEVIATION build: namespace-changed after a reconnect (inspection of link.session: previous array compared before self.namespaces is replaced) and the Linux SIGTERM path (loop.add_signal_handler) have no automated test - a namespace reorder between two sessions of one run needs a server restart mid-call, and SIGTERM cannot be sent on Windows; both are small code paths reviewed by hand
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 2 approved by both; accepted minor items: the browse budget counts (a-1) new sessions per run while plain() may reconnect per request (read-only, a kill costs only the result) and is conservative for maxDepth 3 with maxReferences above 900; namespace-changed and subscription-refused have no automated test (already a recorded deviation)
- 2026-12-01 validate: final: python .agentic/aegis.py check --task TASK-ddfd2d26 --strict --run exit 1; ran lint, typecheck, i18n, help: typecheck and help pass; lint fails with 10 errors in files outside this task (gdb-debug/ble-tools/bus-tools profile JSONs, desktop git/history.ts, web-access.ts, plugins.tsx, display-documents.ts, safe-history.test.ts; biome lists no opcua, lab-resources, resource-registry, catalog or prepare-plugins file) and i18n on the unused source key errors.providerOffline, both pre-existing on the branch base; secret-in-diff warnings are password=None in security.py, the refused 'password' field in lab-resources.test.ts and the journal text - no secrets; context-size warnings on environment.md/project.md predate the task (one line each changed); focused tests opcua, modbus, scpi-instruments, prepare-plugins, lab-resources, program-resources 118 passed, 3 skipped after the last code edit
- 2026-12-01 validate: DEVIATION validate: strict proof exits 1 on pre-existing lint (11 unrelated files) and i18n (errors.providerOffline) failures outside the task's files - accepted, kept out of scope; no real OPC UA server, softPLC or native Ubuntu run (RULING-001); IND-02-A real-server/softPLC part and the Windows/Ubuntu device proofs stay open
- 2026-12-01 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=Proof uses a local OPC UA test server only (asyncua Server behind an independent TCP fault and tap proxy on 127.0.0.1, throwaway certificates); criteria needing a real server, device/softPLC or native Ubuntu stay unticked and #144 records them | reason=Parent session instruction 2026-12-01 (simulators only, epic #125 user decision 2026-11-15) | source=user | supersedes=none
- RULING-002 | date=2026-12-01 | decision=Work in worktree F:/2026_Virtual_Embedded_Rig_Assistant_ind on branch feature/125-industrial-comms after IND-01 88005961, AEGIS autopilot, nothing committed | reason=Parent session instruction 2026-12-01 | source=user | supersedes=none
- RULING-003 | date=2026-12-01 | decision=Backend asyncua 2.1.0 (async client, auto_reconnect off; the helper owns reconnect) in a PEP 723 helper; security policies None, Basic256Sha256, Aes128_Sha256_RsaOaep and Aes256_Sha256_RsaPss with an always pinned server certificate; user identity Anonymous only in 0.1.0 - user-name and X.509 user tokens need a new host credential scope and are a follow-up | reason=Ticket asks for a pinned backend and stored credentials through the host; asyncua is the maintained Python stack (newest release, minimum-version rule); a host credential scope touches shared, core, CLI, desktop and four locales and is not needed for the simulator golden path (good-enough rule) | source=technical | supersedes=none
- RULING-004 | date=2026-12-01 | decision=The test server uses asyncua's Server; independence comes from a raw TCP proxy that parses OPC UA chunk headers itself, injects faults (drop after a request, swallow, delay, cut) and logs request types, and from wire-byte checks computed in the test | reason=An independent OPC UA binary stack is out of proportion for an offline fixture; the proxy keeps fault injection and request counting outside the library both ends share | source=technical | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-ddfd2d26.md
changed: plugins/opcua, registry kind opcua-server, core claim display, scpi other kinds, catalog, industrial pack group, test server with fault proxy, tests, knowledge pages
evidence: check --strict --run exit 1 (pre-existing lint/i18n only); focused vitest 6 files exit 0, 118 passed 3 skipped; reviews approved round 2
issues: pre-existing lint (11 files) and i18n errors.providerOffline; real server, softPLC, user-name identity and native Ubuntu open; namespace-changed and Linux SIGTERM paths untested
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/125-industrial-comms
- requirements:
  - REQ-DATA-cc17ab09 - Run opcua-tool operations, profiles and results as its spec defines
  - REQ-DATA-4c7eda34 - Declare an OPC UA server as an opcua-server registry entry keyed by its endpoint host and port
  - REQ-FUNC-e7d29b0e - Publish the official opcua plugin
  - REQ-SEC-daaa82ea - Reach OPC UA servers only through the pinned opcua-tool with a fixed service set
  - REQ-SEC-ca52c489 - Classify opcua-tool calls at their highest risk
  - REQ-FUNC-0495ebfe - Read declared OPC UA variables with type, status and timestamps
  - REQ-REL-0304fda8 - Refuse an invalid OPC UA profile, point, value or argument before any connection
  - REQ-SEC-4177e3c6 - Never accept an OPC UA server certificate other than the pinned one
  - REQ-SEC-a3527e4d - Never fall back to another OPC UA security policy or mode than declared
  - REQ-SEC-9ca26e9e - Check the OPC UA server's application URI before a session
  - REQ-REL-cc9c587e - Resolve OPC UA nodes by namespace URI on every connection
  - REQ-REL-8d7be02e - Refuse an OPC UA write to a node whose data type or access level differs from the declaration
  - REQ-FUNC-aaefb45c - Browse an OPC UA server within declared roots and limits
  - REQ-FUNC-dc968ec9 - Subscribe to declared OPC UA variables for a bounded time and notification count
  - REQ-REL-21ddff71 - Restore an OPC UA subscription after a lost connection and mark the gap
  - REQ-SEC-f07302f8 - Write only writable OPC UA points within their declared limits
  - REQ-SEC-0ec833b6 - Require an explicit acknowledgement for an OPC UA write or method call with a declared effect
  - REQ-FUNC-be7a6717 - Confirm an OPC UA write by reading the point back once
  - REQ-SEC-899627bb - Call only declared OPC UA methods with typed arguments within limits
  - REQ-REL-ce3f5cd6 - Never re-send an OPC UA write or method call whose response was lost
  - REQ-REL-dcadfd72 - Report an OPC UA write or call the server rejects as a failure without retrying
  - REQ-REL-9964b9ef - Retry a timed-out OPC UA read a bounded number of times
  - REQ-SEC-639492da - Keep the OPC UA client private key out of every output
  - REQ-REL-8288b3d2 - Report a server that rejects the client certificate as authentication rejected
  - REQ-FUNC-8ef3c909 - List the OPC UA server endpoints without a session
  - REQ-FUNC-a5b25613 - Record the OPC UA server state unknown as the opcua cleanup
  - REQ-SEC-795bceb9 - Refuse an opcua-tool run whose registry changed after approval
  - REQ-FUNC-f677c63b - Stop an opcua-tool run at its next safe point
  - REQ-TEST-d17fe5eb - Prove opcua-tool against a local OPC UA test server behind an independent fault proxy
  - REQ-DATA-f2cbfc23 - Declare bench resources in one host-guarded registry lookup
- deviations: 3 recorded
  - frame: user identity is Anonymous only and the client private key is a workbench file named by the profile, not a host credential - the plan asks for CredentialStore/OS custody; user-name tokens and stored keys stay a follow-up, the key is never copied into results or output
  - build: namespace-changed after a reconnect (inspection of link.session: previous array compared before self.namespaces is replaced) and the Linux SIGTERM path (loop.add_signal_handler) have no automated test - a namespace reorder between two sessions of one run needs a server restart mid-call, and SIGTERM cannot be sent on Windows; both are small code paths reviewed by hand
  - validate: strict proof exits 1 on pre-existing lint (11 unrelated files) and i18n (errors.providerOffline) failures outside the task's files - accepted, kept out of scope; no real OPC UA server, softPLC or native Ubuntu run (RULING-001); IND-02-A real-server/softPLC part and the Windows/Ubuntu device proofs stay open
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 8800596: 70 file(s) changed, 6156 line(s) added
- checks: errors=0 warnings=46 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
