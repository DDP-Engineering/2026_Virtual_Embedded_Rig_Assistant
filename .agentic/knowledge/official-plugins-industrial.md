# Official plugins: industrial communications and commissioning

## Routing

Select for the official `modbus` plugin: Modbus TCP and RTU, PLCs, drives, energy meters, register maps, coils,
holding and input registers, `modbus-tool`, device profiles with `addressBase`, registry kind `modbus-device`,
`electrical-automation-results/`, readback, `response-lost`. Start at `05_Software/plugins/modbus/plugin.yaml` and
`scripts/modbus_support/cli.py`; the contract is spec `.agentic/specs/REQ-DATA-50e0a9b5.md`. Focused tests:
`05_Software/tests/plugins/modbus.test.ts` (helper against `tests/support/modbus-test-sim.py`, an independent Modbus
TCP and RTU server, with `tests/fixtures/modbus/fake-serial` standing in for pyserial on RTU cases). The registry kind
itself (schema, identity keys, leases, supervised cleanup) belongs to [Plugin bench resources](plugins-bench-resources.md);
passive Modbus/TCP capture decoding belongs to the Wireshark plugins in
[CAN, network capture and bus transactions](official-plugins-communication.md); the electrical project model the
points' `tag` refers to belongs to [Electrical model](electrical-model.md).

Select also for the official `opcua` plugin: OPC UA servers, PLCs, SCADA and softPLCs over `opc.tcp`, `opcua-tool`,
endpoints and certificate pinning, browse, read with status and timestamps, subscriptions, writes and method calls,
node profiles with `nsu=` node ids, registry kind `opcua-server`. Start at `05_Software/plugins/opcua/plugin.yaml`
and `scripts/opcua_support/cli.py`; the contract is spec `.agentic/specs/REQ-DATA-cc17ab09.md`. Focused tests:
`05_Software/tests/plugins/opcua.test.ts` (helper against `tests/support/opcua-test-server.py`, an asyncua server
behind a TCP proxy that parses OPC UA chunk headers itself, logs request types and injects faults).

Select also for the official `commissioning` plugin: FAT, SAT, commissioning, acceptance tests, IO or loop checks,
checklists, nonconformities and retests, test reports, sign-off records, `commissioning-tool`, plans of kind
`commissioning-plan` and the input contracts `commissioning-io-list`, `commissioning-application` and
`commissioning-hmi` (plc-engineering's `design` writes the io list; the application and HMI contracts are written by hand).
Start at `05_Software/plugins/commissioning/plugin.yaml` and `scripts/commissioning_support/cli.py`; the contract is
spec `.agentic/specs/REQ-DATA-dbe88ed7.md`. Focused tests: `05_Software/tests/plugins/commissioning.test.ts` (the
helper under a sitecustomize guard that refuses sockets and processes, real modbus-tool runs against
`tests/support/modbus-test-sim.py` recorded as evidence, the plugin's `examples/` as fixtures).

## Purpose and boundaries

`modbus` 0.1.1 (ecosystem `industrial`, pack `industrial` "Industrial communications", group "Modbus RTU and TCP",
default on; activities testing, communication, debug; Windows x64 and Linux x64) runs one program, `modbus-tool`
(`scripts/modbus_tool.py`, PEP 723, `pymodbus==3.16.2`, `pyserial==3.5`, timeout 120 s, env
`MODBUS_REGISTRY=${workbench}/lab/resources.json`, `resources {option: --device, kinds: [modbus-device], grace: 5,
cleanup: [release], cleanupTimeout: 30}`). It identifies a declared device, reads and captures the points a workbench
profile declares, compares two runs and writes one writable point with readback. The helper owns arguments, the
registry entry check, profiles, encoding and the device traffic; VERA owns approval, the lease on the endpoint or
serial line, stop and the cleanup run. Skills `modbus-devices` and `modbus-profiles`; an example profile
`profiles/example-vfd.json`.

`opcua` 0.1.0 (same ecosystem and pack, group "OPC UA client", default on; activities testing, communication, debug;
Windows x64 and Linux x64) runs one program, `opcua-tool` (`scripts/opcua_tool.py`, PEP 723, `asyncua==2.1.0`,
timeout 120 s, env `OPCUA_REGISTRY=${workbench}/lab/resources.json`, `resources {option: --server, kinds:
[opcua-server], grace: 5, cleanup: [release], cleanupTimeout: 30}`). It lists a declared server's endpoints and
certificates without a session, browses below declared roots, reads and subscribes to declared variables, writes one
writable variable with readback and calls one declared method. Security is the profile's: policy None,
Basic256Sha256, Aes128_Sha256_RsaOaep or Aes256_Sha256_RsaPss, mode Sign or SignAndEncrypt, an always pinned server
certificate, a client application certificate and an unencrypted PEM key in workbench files; the user identity is
Anonymous only (user-name and X.509 user tokens need a host credential scope that does not exist yet). Skills
`opcua-servers` and `opcua-profiles`; an example profile `profiles/example-skid.json`.

`commissioning` 0.1.0 (same ecosystem and pack, group "Commissioning (FAT/SAT)", default on; activity testing;
Windows x64 and Linux x64) runs one program, `commissioning-tool` (`scripts/commissioning_tool.py`, PEP 723, standard
library only, timeout 120 s, env `COMMISSIONING_REGISTRY=${workbench}/lab/resources.json`, no `resources`). It never
contacts a device and never starts a process: an automatic step is handed out as the exact `modbus-tool` or
`opcua-tool` command, which the agent runs under that plugin's own rule and approval, and its `result.json` is then
recorded as evidence. It adds no registry kind and no HIL step kind. Skills `commissioning-plans` and
`commissioning-runs`; examples `examples/ps01-fat.json` with `io-list.json`, `application.json`, `hmi.json` and the
modbus profile `pump-vfd.json` (placeholder names only).

## Public interface

- `modbus-tool capabilities [--profile FILE]` and `compare --baseline DIR --candidate DIR` (safe; compare writes a
  run folder), `release --device ALIAS` (safe; VERA's cleanup).
- `identify --device ALIAS`, `read --device ALIAS --profile FILE [--point NAME]... [--clears]`, `capture ...
  --duration 1-3500 --interval 100-60000 [--clears]` (device-read; `--clears` device-write), `write --device ALIAS
  --profile FILE --point NAME --value V [--acknowledge-effect]` (device-write). Device operations
  take `--timeout 100-10000` (default 1000 ms) and `--retries 0-2` (default 1); run operations `--run-id` and
  `--results-dir` (default `electrical-automation-results`). Capture's rule timeout is 3600 s.
- Profile format 1: `name`, required `addressBase` 0 or 1, `byteOrder` big/little, `wordOrder` high-first/low-first,
  1-256 points (`table`, `address`, `type` bool or int16..float64, `scale`, `offset`, `unit`, `tolerance`,
  `readClears`, `tag`, `note`; writable points `min`, `max`, `effect`, `readback`, `writeFunction` 6/16).
- One JSON document on stdout, `kind: modbus-tool-result`, with `device`, `backend`, `identity`, `points` (words in
  hex, engineering `value`), `write`, `capture` (CSV path, rows, per-point statistics), `frames` (first 256 ADUs),
  `lifecycle`; `result.json`, `report.md` and `capture.csv` in the run folder. Exit 0 pass, 1 fail, 2 blocked before
  any device effect, 3 incomplete or error.
- `opcua-tool capabilities [--profile FILE]` and `release --server ALIAS` (safe); `endpoints --server ALIAS
  [--profile FILE]`, `browse --server ALIAS --profile FILE [--root NAME]... [--depth 1-3]`, `read ... [--point
  NAME]...`, `subscribe ... --duration 1-3500 --interval 100-60000 [--max-notifications 1-100000] [--reconnects 0-3]`
  (device-read; subscribe's rule timeout is 3600 s), `write ... --point NAME --value V [--acknowledge-effect]` and
  `call ... --method NAME [--arg NAME=VALUE]... [--acknowledge-effect]` (device-write). Server operations take
  `--timeout 100-10000` (default 2000 ms) and `--retries 0-2` (default 1), and `--run-id` / `--results-dir`.
- OPC UA profile format 1: `server.applicationUri`, `security {policy, mode, serverCertificate?, clientCertificate?,
  clientKey?}`, optional `browse {roots [{name, node}], maxDepth 1-3, maxReferences 1-1000}`, 0-256 points (`node`
  as `nsu=<uri>;<i|s|g|b>=<id>` or a namespace-0 id, never `ns=`; `type` one of 14 scalar built-in types; `unit`,
  `tolerance`, `tag`, `note`; writable points `min`/`max` or `maxLength`, `effect`, `readback`) and 0-64 methods
  (`object`, `method`, typed `inputs` with limits, `effect`).
- One JSON document, `kind: opcua-tool-result`, with `server`, `backend`, `security` (policy, mode, certificate
  thumbprints and subjects), `session` (application URI, namespace indexes), `requests` (count per service),
  `points` (value, variantType, status {code, name, severity}, source and server timestamps), `endpoints`, `browse`,
  `subscription` (CSV path, rows, dropped, gaps, per-point statistics), `write`, `call`, `lifecycle`; `result.json`,
  `report.md`, `notifications.csv` and endpoint certificates in the run folder. Same exit codes.
- `commissioning-tool` (every form safe): `capabilities`, `validate --plan FILE` (prints traceability and versions,
  writes nothing), `start --plan FILE [--run-id] [--results-dir]`, `status --run DIR`, `prepare --run DIR --step ID
  [--retest]` (prints `command {tool, program, args, risk, effect, acknowledge}`), `record --run DIR --step ID
  --evidence FILE`, `confirm --run DIR --step ID (--outcome pass|fail | --measured N [--unit U]) --by ROLE [--note]
  [--retest]`, `skip --run DIR --step ID --reason T`, `stop --run DIR --reason T`, `report --run DIR`, `signoff --run
  DIR --role R --name N --decision accepted|accepted-with-reservations|rejected [--note]`. One JSON document, `kind:
  commissioning-tool-result`, `status` ok/refused/error, exit 0/2/3, at most 11 000 UTF-16 units.
- Plan format 1 (`kind: commissioning-plan`, at most 1 MiB): `name`, `phase` FAT|SAT, `inputs` {ioList, application,
  hmi?}, `pins` {documentRevision, application {version, sha256}, hmi?}, 1-256 `requirements` {id, text, source},
  0-16 `resources` {alias, kind modbus-device|opcua-server}, 0-16 `profiles` {name: path}, `setup` lines, `limits`
  {maxAttempts 1-5, timeoutMs 100-10000}, 0-16 `preconditions`, 1-256 `steps`, 0-16 `cleanup`; a step has id, title,
  stage inspection|automatic|measurement|operator, requirements, objects, io, dependsOn, instruction, `action` {tool,
  resource, profile, operation (modbus read|write|capture, opcua read|write|subscribe), point, value, durationS,
  intervalMs}, `expect` {equals, tolerance, min, max, unit}, `confirm`.
- Run folder `<results-dir>/<run-id>/`: `run.json` (kind `commissioning-run`, state open|stopped, revision, frozen
  inputs with SHA-256, steps with attempts, holds, nonconformities, signoffs), `inputs/` copies,
  `evidence/<step>-<n>.json`, `report.json` (kind `commissioning-report`) and `report.md`.

## Invariants

- Only function codes 1, 2, 3, 4, 5, 6, 16 and 43/14 are sent, to the registry entry's unit only (never 0), to the
  PDU addresses the profile declares; no scan and no raw frame. pymodbus clients run with `retries=0`: `link.py`
  alone repeats a plain read without answer (at most `--retries`); a `readClears` read, every write and its one
  readback are sent once. An answer with another function code counts as no answer. A call whose worst-case time
  (every timeout and retry) could exceed 110 s, or a capture's duration plus one cycle 3590 s, is refused as
  `time-budget`, so VERA never kills a run before it writes its result.
- capture reads at once, then runs one cycle per interval slot until its duration ends, and skips the slots a slow cycle overran.
- Every refusal (registry and its approved hash, profile, points, value, limits, effect acknowledgement, run folder)
  comes before the connection opens; a declared identity is checked with FC 43/14 before any point request
  (`identity-mismatch`, `identity-unknown` block the run).
- A write without an answer is `response-lost` with physical `unknown`; it is not re-sent and not read back. A write
  is `confirmed` only when its readback words equal the written ones; a point with `readback: false`, a mismatch or
  an exception leave the physical state `unknown`.
- `release` opens nothing and reports `released` / `unknown`, so the runner records the cleanup as not confirmed and
  keeps the device's keys unknown; a later run warns `previous-state-unknown`.
- `workspace.py` is a byte-identical copy of bus-tools'; `lifecycle.py` follows bus-tools' state.json and stop file.
- opcua-tool sends only GetEndpoints (discovery channel, no session), OpenSecureChannel, CreateSession,
  ActivateSession (Anonymous), Read, Write, Browse, BrowseNext, Call, CreateSubscription, CreateMonitoredItems,
  Publish, DeleteSubscriptions and CloseSession, only to the registry's endpoint URL and only for declared nodes and
  below declared roots. asyncua runs with its reconnect off and its watchdog at 24 h: `link.py` alone decides every
  request. Every refusal (registry hash, profile, certificates and key, value, arguments, effect, time budget, run
  folder) comes before the first socket.
- Before each session (also on every reconnect) the endpoint with exactly the declared policy and mode must be
  offered (`endpoint-not-offered`, never another endpoint), report the declared application URI
  (`identity-mismatch`) and present the pinned certificate (`server-certificate-changed`, the presented one saved
  for review); all three block the run. Namespace URIs are resolved from the session's namespace array
  (`namespace-missing` blocks). A write first checks the node's DataType and UserAccessLevel (`type-mismatch`,
  `not-writable`, `node-unknown` block).
- A Read or Browse without answer is sent again up to `--retries` times, after a new session when the connection
  dropped. A Write or Call is sent once; without an answer it is `response-lost` with physical `unknown`, never
  re-sent or read back. A write is `confirmed` only by a Good readback equal to the written value (Float/Double
  within the tolerance); a call leaves the physical state `unknown`.
- A subscription keeps at most `--max-notifications` rows (excess counted as `dropped`, `overflow`); a lost
  connection marks the last values stale, reconnects up to `--reconnects` times and ends incomplete (`gap` or
  `connection-lost`), never pass. Stop deletes the subscription and closes the session.
- The client key file is read only to check it matches the certificate and is handed to asyncua by path; results
  name certificates by subject and SHA-256 thumbprint only.
- commissioning-tool uses no socket and starts no process; validate and start refuse (exit 2, no folder) unknown
  requirements, objects, IO tags and steps, a profile point whose `tag` or unit differs from the IO list, a write to a
  DI/DO/AI/AO (`forcing-refused`), to a point not declared writable or outside the IO range, contracts that differ from
  the pins (`application-changed`, `documentation-changed`, `hmi-changed`), a resource missing from the registry and a
  resource another open run in the same results folder holds (`resource-busy`). Every changing call holds `run.lock`
  (`run-busy`).
- prepare gates a step (run open except cleanup, preconditions passed, dependencies passed, for a non-cleanup write no
  held point and no other write handed out without a recorded result, inputs and profile unchanged on disk) and never
  adds `--acknowledge-effect`; a held point or an unrecorded write never withholds a
  cleanup write, while its dependencies, attempt limit and changed inputs do.
  record accepts only the prepared attempt's result: same tool, operation, alias, point and written value, the frozen
  profile SHA-256, not recorded before, started after prepare.
- Verdicts pass, fail, blocked, skipped, not-run, awaiting-confirmation. A failure opens `NC-nnn`; only a passing
  `--retest` attempt closes it. A write whose physical state is unknown adds a hold until a pass-status read of that
  point or a confirmed write of it is recorded; stop and skip turn a handed-out write without a result into such a hold.
  stop marks unfinished non-cleanup attempts not-run and leaves only cleanup steps. A finished open run (every step
  concluded, nothing pending or held) no longer holds its resources. Capture/subscribe are judged on min/max and opcua
  bad/uncertain sample counts. Confirmations and sign-offs carry `source: user-statement`; `accepted` needs every step passed and no
  open nonconformity; a sign-off needs the current report (`report-stale`) and does not change the run revision. The
  report states it is not a certificate, a declaration of conformity or a signature.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Arguments, limits, dispatch, exit codes | `scripts/modbus_support/cli.py` | `modbus.test.ts` "refuses invalid profiles, points and arguments" |
| Registry entry fields | `registry.py` and shared `lab-resources.ts` | `lab-resources.test.ts` modbus-device block, `modbus.test.ts` registry case |
| Profile rules, point selection | `profile.py` | `modbus.test.ts` profile and capabilities cases |
| Types, byte/word order, scaling | `codec.py` | `modbus.test.ts` "reads every declared point over TCP" |
| Retries, exceptions, frames, function set | `link.py` | retry, exception and lost-write cases |
| Identity, read, capture, write, readback | `operations.py` | identity, capture, stop and write cases |
| Run comparison | `compare.py` | "compares two runs point by point" |
| Lease keys, cleanup | `plugin.yaml` `resources`, shared `labResourceKeys` | runner block of `modbus.test.ts` |
| opcua arguments, limits, exit codes | `scripts/opcua_support/cli.py`, `operations.prepare` | `opcua.test.ts` refusal cases |
| opcua profile rules, node ids, types | `profile.py`, `values.py` | `opcua.test.ts` capabilities and refusal cases |
| Endpoint, identity, pin and namespace checks | `link.py` (`choose`, `session`), `security.py` | `opcua.test.ts` "endpoints, certificates and server identity" |
| Read, write, call, retries, lost responses | `operations.py`, `link.py` (`plain`, `once`) | `opcua.test.ts` reads and writes blocks |
| Browse, subscribe, reconnect, stop | `browse.py`, `subscribe.py` | `opcua.test.ts` browse/subscribe block |
| opcua-server lease key | shared `lab-resources.ts` (`opcuaEndpointAddress`) | `lab-resources.test.ts` opcua-server block, opcua runner block |
| Commissioning plan schema, references, contracts | `commissioning_support/plan.py`, `inputs.py` | `commissioning.test.ts` "validate and start refuse" block |
| IO/stimulus binding, printed command | `bindings.py` | "refuses stimuli and checks that do not match the IO list", FAT run block |
| Gate, attempts, holds, NCs, stop, sign-off | `run.py` | FAT run and "interruptions, holds and stop" blocks |
| Evidence binding and verdicts | `evidence.py` | "binds evidence only to the prepared step" |
| Report and printed documents | `report.py` | FAT run block (report, sign-off) |

## Key behaviors

- `REQ-DATA-50e0a9b5` — command line, profile, registry entry and results (spec).
- `REQ-DATA-1b28277d` — registry kind `modbus-device`, keys `modbus-tcp:<host>:<port>` and the serial port key.
- `REQ-FUNC-2a73cba7` / `REQ-SEC-a7f6a654` / `REQ-SEC-a42fc641` — official package, pinned helper with a fixed
  function set, risk per command form.
- `REQ-FUNC-790aedb4` / `REQ-REL-121dadfd` — typed reads with words and frames; refusals before contact.
- `REQ-FUNC-4b09ea07` / `REQ-FUNC-f22a5acc` / `REQ-FUNC-63a54b9e` — bounded capture, stop, compare.
- `REQ-SEC-951e177c` / `REQ-SEC-8f1607a3` / `REQ-FUNC-624e5832` — write limits, effect acknowledgement, readback.
- `REQ-REL-1e178e18` / `REQ-REL-b1d51edb` / `REQ-REL-663160ca` — no replay of a lost write, exceptions not retried,
  bounded read retries.
- `REQ-SEC-b6c37755` / `REQ-SEC-73a0137e` / `REQ-FUNC-5dd07ae1` — identity check, approved registry hash, cleanup.
- `REQ-TEST-85cbd9f5` — independent simulator and serial stand-in as offline evidence.
- `REQ-DATA-cc17ab09` / `REQ-DATA-4c7eda34` / `REQ-FUNC-e7d29b0e` / `REQ-SEC-daaa82ea` / `REQ-SEC-ca52c489` — opcua
  command line, profile and results (spec); registry kind `opcua-server` keyed `opcua:<host>:<port>`; package; fixed
  service set; risk per command form.
- `REQ-FUNC-8ef3c909` / `REQ-SEC-4177e3c6` / `REQ-SEC-a3527e4d` / `REQ-SEC-9ca26e9e` / `REQ-REL-cc9c587e` /
  `REQ-REL-8288b3d2` / `REQ-SEC-639492da` — endpoints, pinned certificate, no policy fallback, application URI,
  namespaces by URI, rejected client certificate, key never in output.
- `REQ-FUNC-0495ebfe` / `REQ-FUNC-aaefb45c` / `REQ-FUNC-dc968ec9` / `REQ-REL-21ddff71` / `REQ-REL-9964b9ef` — typed
  reads with status and timestamps, bounded browse, bounded subscription, reconnect with gap, read retries.
- `REQ-REL-0304fda8` / `REQ-SEC-f07302f8` / `REQ-SEC-0ec833b6` / `REQ-REL-8d7be02e` / `REQ-FUNC-be7a6717` /
  `REQ-SEC-899627bb` / `REQ-REL-ce3f5cd6` / `REQ-REL-dcadfd72` — refusals before contact, write limits, effect
  acknowledgement, node type and access check, readback, declared methods, no replay, rejected commands.
- `REQ-SEC-795bceb9` / `REQ-FUNC-a5b25613` / `REQ-FUNC-f677c63b` / `REQ-TEST-d17fe5eb` — approved registry hash,
  cleanup, stop, local test server behind an independent fault proxy.
- `REQ-DATA-dbe88ed7` / `REQ-FUNC-54c0d151` / `REQ-SEC-3a045171` — commissioning plan, contracts, run folder and
  documents (spec); package with safe forms; no device contact or process.
- `REQ-FUNC-ec62b68c` / `REQ-SEC-6e1681f1` / `REQ-SEC-65ee5b7e` / `REQ-REL-f828ff0e` / `REQ-SEC-c658699b` /
  `REQ-FUNC-cda7a140` — traceability, IO/stimulus refusals, changed versions, busy resource or run, sibling command
  with its approval, step gate.
- `REQ-FUNC-e9559aa4` / `REQ-FUNC-6fb9271f` / `REQ-REL-7e2d3347` / `REQ-REL-8446497e` / `REQ-FUNC-1e598d44` /
  `REQ-FUNC-f79988da` / `REQ-SEC-5aff7776` / `REQ-TEST-60e581e8` — evidence binding, verdicts, holds, stop,
  nonconformities and retests, report, sign-off, fixture proof with real modbus-tool results.

## Files

- `05_Software/plugins/modbus/plugin.yaml`, `README.md`, `help/{en,ro,de,fr}.md`, `skills/`, `profiles/` — package.
- `05_Software/plugins/modbus/scripts/modbus_tool.py`, `scripts/modbus_support/` — helper (cli, registry, profile,
  codec, link, operations, compare, report, lifecycle, workspace).
- `05_Software/tests/plugins/modbus.test.ts` — package, rules, helper and runner cases against the simulator.
- `05_Software/tests/support/modbus-test-sim.py` — Modbus TCP/RTU server with request log and faults (drop, delay,
  exception, clamp).
- `05_Software/tests/fixtures/modbus/fake-serial/serial/__init__.py` — `serial_for_url` routing COM ports to the
  simulator's RTU port.
- `05_Software/plugins/opcua/plugin.yaml`, `README.md`, `help/{en,ro,de,fr}.md`, `skills/`, `profiles/` — package.
- `05_Software/plugins/opcua/scripts/opcua_tool.py`, `scripts/opcua_support/` — helper (cli, registry, profile,
  values, security, link, operations, browse, subscribe, report, lifecycle, workspace).
- `05_Software/tests/plugins/opcua.test.ts` — package, rules, helper and runner cases against the test server.
- `05_Software/tests/support/opcua-test-server.py` — throwaway certificates (`--make-certs`), the asyncua fixture
  server (namespace padding, other application URI or certificate, client rejection) and the chunk-header proxy
  (request log, drop/swallow/delay faults, cut file).
- `05_Software/plugins/commissioning/plugin.yaml`, `README.md`, `help/{en,ro,de,fr}.md`, `skills/`, `examples/` —
  package and fixture contracts.
- `05_Software/plugins/commissioning/scripts/commissioning_tool.py`, `scripts/commissioning_support/` — helper (cli,
  jsonfile, inputs, plan, bindings, run, evidence, report, workspace).
- `05_Software/tests/plugins/commissioning.test.ts` — package, refusals, a FAT run with real modbus-tool evidence,
  interruptions, holds and stop.
