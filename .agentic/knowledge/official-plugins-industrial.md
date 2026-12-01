# Official plugins: industrial communications (Modbus)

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

## Purpose and boundaries

`modbus` 0.1.0 (ecosystem `industrial`, pack `industrial` "Industrial communications", group "Modbus RTU and TCP",
default on; activities testing, communication, debug; Windows x64 and Linux x64) runs one program, `modbus-tool`
(`scripts/modbus_tool.py`, PEP 723, `pymodbus==3.16.2`, `pyserial==3.5`, timeout 120 s, env
`MODBUS_REGISTRY=${workbench}/lab/resources.json`, `resources {option: --device, kinds: [modbus-device], grace: 5,
cleanup: [release], cleanupTimeout: 30}`). It identifies a declared device, reads and captures the points a workbench
profile declares, compares two runs and writes one writable point with readback. The helper owns arguments, the
registry entry check, profiles, encoding and the device traffic; VERA owns approval, the lease on the endpoint or
serial line, stop and the cleanup run. Skills `modbus-devices` and `modbus-profiles`; an example profile
`profiles/example-vfd.json`.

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

## Invariants

- Only function codes 1, 2, 3, 4, 5, 6, 16 and 43/14 are sent, to the registry entry's unit only (never 0), to the
  PDU addresses the profile declares; no scan and no raw frame. pymodbus clients run with `retries=0`: `link.py`
  alone repeats a plain read without answer (at most `--retries`); a `readClears` read, every write and its one
  readback are sent once. An answer with another function code counts as no answer. A call whose worst-case time
  (every timeout and retry) could exceed 110 s, or a capture's duration plus one cycle 3590 s, is refused as
  `time-budget`, so VERA never kills a run before it writes its result.
- capture runs one cycle per interval slot until its duration ends and skips the slots a slow cycle overran.
- Every refusal (registry and its approved hash, profile, points, value, limits, effect acknowledgement, run folder)
  comes before the connection opens; a declared identity is checked with FC 43/14 before any point request
  (`identity-mismatch`, `identity-unknown` block the run).
- A write without an answer is `response-lost` with physical `unknown`; it is not re-sent and not read back. A write
  is `confirmed` only when its readback words equal the written ones; a point with `readback: false`, a mismatch or
  an exception leave the physical state `unknown`.
- `release` opens nothing and reports `released` / `unknown`, so the runner records the cleanup as not confirmed and
  keeps the device's keys unknown; a later run warns `previous-state-unknown`.
- `workspace.py` is a byte-identical copy of bus-tools'; `lifecycle.py` follows bus-tools' state.json and stop file.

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

## Files

- `05_Software/plugins/modbus/plugin.yaml`, `README.md`, `help/{en,ro,de,fr}.md`, `skills/`, `profiles/` — package.
- `05_Software/plugins/modbus/scripts/modbus_tool.py`, `scripts/modbus_support/` — helper (cli, registry, profile,
  codec, link, operations, compare, report, lifecycle, workspace).
- `05_Software/tests/plugins/modbus.test.ts` — package, rules, helper and runner cases against the simulator.
- `05_Software/tests/support/modbus-test-sim.py` — Modbus TCP/RTU server with request log and faults (drop, delay,
  exception, clamp).
- `05_Software/tests/fixtures/modbus/fake-serial/serial/__init__.py` — `serial_for_url` routing COM ports to the
  simulator's RTU port.
