# modbus-tool: operations, device profile, registry entry and results

Governs REQ-DATA-50e0a9b5 and the modbus requirements that name this spec. The host side of the registry kind
`modbus-device` (schema and identity keys) is `.agentic/specs/REQ-DATA-f2cbfc23.md` sections 1 and 2.

## 1 Backend

pymodbus 3.16.2 synchronous clients (`ModbusTcpClient`, `ModbusSerialClient` with the RTU framer) and pyserial 3.5, in
the PEP 723 script `scripts/modbus_tool.py`. Transports: Modbus TCP and Modbus RTU on a serial line. Function codes
used: 1 read coils, 2 read discrete inputs, 3 read holding registers, 4 read input registers, 5 write single coil,
6 write single register, 16 write multiple registers and 43/14 read device identification (basic objects 0-2). No
other function code is sent; no broadcast (unit 0); no address or unit is scanned. Verified against the independent
test simulator only until a real device is connected (open blocker).

## 2 Command line

```text
modbus-tool --version | --help
modbus-tool capabilities [--profile FILE]
modbus-tool identify     --device ALIAS
modbus-tool read         --device ALIAS --profile FILE [--point NAME]... [--clears]
modbus-tool capture      --device ALIAS --profile FILE [--point NAME]... --duration S --interval MS [--clears]
modbus-tool write        --device ALIAS --profile FILE --point NAME --value V [--acknowledge-effect]
modbus-tool compare      --baseline DIR --candidate DIR
modbus-tool release      --device ALIAS
```

Device operations (identify, read, capture, write) take `--timeout MS` (100-10000, default 1000, per request) and
`--retries N` (0-2, default 1; section 6). Every operation except capabilities and release takes `--run-id ID` (1-64
of `[A-Za-z0-9._-]`, a letter or digit at both ends) and `--results-dir DIR` (default
`electrical-automation-results`, inside the working directory, anywhere with `VERA_PATH_SCOPE=filesystem`, never
under `.vera`). `--profile`, `--baseline` and `--candidate` stay inside the same directories; a profile is a regular file
of at most 64 KiB. `--point` repeats up to 64 times; without it `read` and `capture` take every point of the profile
except those declared `readClears`, which are read only when named with `--clears` (then every point when no
`--point` is given). `--duration` is 1-3500 s (the capture rule's timeout is 3600 s), `--interval` 100-60000 ms, and duration / interval is at most 10000
cycles. Abbreviated options are refused. The registry is the file `$MODBUS_REGISTRY` (VERA sets
`<workbench>/lab/resources.json`).

## 3 Registry entry (kind `modbus-device`)

```json
{ "alias": "pump-vfd", "kind": "modbus-device", "transport": "tcp", "host": "192.168.10.20", "port": 502, "unit": 1,
  "identity": { "vendor": "ACME", "product": "VFD-7" }, "note": "pump 1 drive" }
{ "alias": "meter", "kind": "modbus-device", "transport": "rtu", "resource": "COM7", "baud": 19200,
  "parity": "even", "stopBits": 1, "unit": 3 }
```

- `transport` `tcp`: `host` (a name or IPv4 address, or an IPv6 address without brackets), optional `port` 1-65535
  (502 when absent), `unit` 1-255. No serial field.
- `transport` `rtu`: `resource` (`COM<n>` or a `/dev/` path), `baud` one of 1200, 2400, 4800, 9600, 19200, 38400,
  57600, 115200, optional `parity` `none`, `even` or `odd` (`even` when absent), optional `stopBits` 1 or 2 (1 when
  absent), `unit` 1-247. No host or port. 8 data bits.
- Optional `identity` `{vendor?, product?, revision?}`, each 1-64 printable ASCII, at least one: the basic device
  identification objects 0 (VendorName), 1 (ProductCode) and 2 (MajorMinorRevision) the device must report.
- Optional `note` (at most 256 characters). Unknown keys are refused.
- Identity keys: tcp `modbus-tcp:<host lower-case>:<port>`; rtu `serial:<resource>` (COMn upper-cased), so two
  devices on one line or endpoint, and any other run naming that serial port, exclude each other.

## 4 Device profile (a workbench JSON file)

```json
{
  "format": 1,
  "name": "Pump VFD",
  "addressBase": 0,
  "byteOrder": "big",
  "wordOrder": "high-first",
  "points": [
    { "name": "speed_ref", "table": "holding-register", "address": 3, "type": "uint16", "scale": 0.1, "unit": "Hz",
      "writable": true, "min": 0, "max": 50, "effect": "changes the speed of pump P1", "tolerance": 0.5, "tag": "M1" },
    { "name": "output_power", "table": "input-register", "address": 0, "type": "float32", "unit": "kW", "tolerance": 0.2 },
    { "name": "fault_latch", "table": "input-register", "address": 10, "type": "uint16", "readClears": true },
    { "name": "run", "table": "coil", "address": 0, "type": "bool", "writable": true, "effect": "starts pump P1" }
  ]
}
```

- `format` 1; `name` 1-128 characters; optional `note` (at most 256 characters); `addressBase` 0 or 1, required: the convention of the device's documentation.
  A point's PDU address is `address - addressBase`, 0-65535 including every register of the point. A table and an
  address are always given separately; no 0xxxx/1xxxx/3xxxx/4xxxx notation is interpreted. A holding or input
  register address of 30001-49999 with base 1 gives the warning `register-notation` in capabilities and results.
- `byteOrder` `big` or `little` (bytes inside each 16-bit register) and `wordOrder` `high-first` or `low-first`
  (registers of a 32/64-bit value), both optional with these defaults, overridable per point.
- `points`: 1-256, unique `name` `^[a-z][a-z0-9_]{0,47}$`. `table` `coil`, `discrete-input`, `holding-register` or
  `input-register`. `type`: `bool` for coils and discrete inputs (only); `int16`, `uint16` (1 register), `int32`,
  `uint32`, `float32` (2), `int64`, `uint64`, `float64` (4) for registers.
- Optional per point: `scale` (finite, non-zero, default 1) and `offset` (finite, default 0), engineering value =
  raw × scale + offset (register types only); `unit` (at most 16 characters); `tolerance` (finite, ≥ 0, default 0,
  engineering units); `readClears` (true when reading the point changes the device); `tag` (at most 64 printable
  ASCII, a reference such as an electrical model designation, carried into results only); `note` (at most 256).
- Writable points: `writable: true` only on `coil` or `holding-register`; register points then need `min` and `max`
  (finite, min ≤ max, engineering units). Optional `effect` (1-200 characters, what the write does physically),
  `readback` (default true; false for command registers that do not read back what was written) and
  `writeFunction` 6 or 16 for a one-register point (default 6; multi-register points always use 16).
- Unknown keys are refused at every level.

## 5 Operations

| Operation | Device traffic | Physical state |
|---|---|---|
| capabilities | none: backend, limits, function codes, and with `--profile` its points and warnings | none |
| identify | FC 43/14 basic objects; compared with the registry's identity when declared | unchanged |
| read | the identity check (section 7), then one request per point | unchanged |
| capture | the identity check, then the points once per interval until the duration ends | unchanged |
| write | the identity check, one write request, then one readback request when `readback` | confirmed, or unknown |
| compare | none: two run folders of read or capture | none |
| release | none: VERA's cleanup after an interrupted run | unknown |

- A register point's raw value is assembled from its words with its byte and word order and converted with scale and
  offset. A value whose integer type is exceeded, a float that is NaN or infinite, or a read whose returned count
  differs ends the run as `count-mismatch` or `invalid-value` (status fail).
- A write converts the engineering value back to raw: `(value - offset) / scale`, which must be an integer within
  1e-9 x max(1, |raw|) for integer types and in the type's range (`not-representable`), and the engineering value must lie within
  `min`..`max` (`out-of-range`). A coil takes `true`, `false`, `1`, `0`, `on` or `off`. A point with an `effect`
  needs `--acknowledge-effect` (`effect-not-acknowledged`). All of these are refused before any device contact.
- The readback reads the same point once and compares the raw words: equal is `readback: confirmed` (physical
  confirmed, status pass); different is `readback-mismatch` (status fail, physical unknown). With `readback: false`
  the write is `readback: not-evaluated` and the physical state is unknown (status pass).
- capture reads the points once per slot of the interval, starting at 0, and takes at most ceil(duration / interval)
  slots, so an interval longer than the duration reads once; a cycle that overruns its slot skips the slots it missed. It writes `capture.csv` (`time_s` and one column per point; an empty cell is a missing sample) and per point
  `{samples, missing, min, max, mean, last}` (a bit counts 1 when true, so its mean is the share of true samples). Missing samples from timeouts are counted; three timed-out cycles in a
  row end the capture as `device-silent` (incomplete). An exception response ends it (section 6). A capture with
  missing samples is incomplete (`missing-samples`); one without is pass.
- compare takes `value` of a read and `mean` of a capture per point name; a point in only one run, or a bool against
  a number, is `not-evaluated`; numbers differ when `|candidate - baseline| > tolerance` (the candidate's tolerance),
  bools when unequal. Any difference is status fail with exit 1; otherwise pass. Different profile hashes or device
  aliases give the warnings `profile-changed` and `device-changed`.

## 6 Errors, retries and lost responses

- An exception response is status fail with the code `exception` and `{function, exceptionCode, exceptionName}`
  (1 illegal-function, 2 illegal-data-address, 3 illegal-data-value, 4 server-device-failure, 5 acknowledge,
  6 server-device-busy, 8 memory-parity-error, 10 gateway-path-unavailable, 11 gateway-target-no-response); it is
  never repeated and ends the operation.
- A plain read without an answer within `--timeout` is sent again up to `--retries` times; a read of a `readClears`
  point and every write are sent exactly once. A read still without an answer ends the run as `timeout`
  (incomplete). A connection that cannot be opened is `unreachable` (incomplete) before any request.
- An answer whose function code differs from the request's (a late reply to an earlier request) counts as no
  answer.
- Before any connection a call whose worst case - every request waiting its full `--timeout` with every allowed
  retry, plus the connection - could exceed 110 s (identify, read, write) or, for capture, the connection and
  identity time plus the duration plus one cycle could exceed 3590 s, is refused as `time-budget`.
- A write without an answer is `response-lost` (incomplete, physical unknown): the result says the write may have been
  applied and was not sent again; no readback is attempted.

## 7 Identity

When the registry entry declares `identity`, identify, read, capture and write first read FC 43/14 basic objects.
Every declared field must equal the reported object (exact string): otherwise `identity-mismatch` (identify: status
fail; other operations: status blocked, no point request sent). A device that answers FC 43 with an exception or not
at all leaves the identity unknown: `identity-unknown` (identify: fail; others: blocked). Without a declared identity
the result carries `identity.checked: false` and the warning `identity-not-declared`.

## 8 Results and exit codes

Every operation prints one JSON document; operations with a run folder also write it as `result.json` and a
`report.md` to `<results-dir>/<run-id>/` (an existing folder is refused). Fields: `format` 1, `kind`
`modbus-tool-result`, `tool`, `version`, `operation`, `status` (`pass`, `fail`, `blocked`, `incomplete`, `error`),
`errors` `[{code, message, ...}]`, `warnings`, `startedAt`, `finishedAt`, `runId`, `resultPath`; device operations
add `device {alias, transport, endpoint, unit, registrySha256}`, `backend {pymodbus, pyserial}`, `identity`,
`frames` (the first 256 ADUs as `{dir: tx|rx, hex}`), `lifecycle {phases, physical, stopRequested}`; profile
operations add `profile {path, sha256, name}` and `points [{name, table, address, pdu, function, type, unit, tag?,
words?, value?, check?, ...}]`. A previous unknown state of the device that VERA passes in `VERA_RESOURCE_STATE`
gives the warning `previous-state-unknown`. The printed document cuts `frames`, `points`, `profile.points`, `capture.stats`, `warnings` and `errors`
from the end until it fits 11000 UTF-16 units and counts the cuts in `omittedFromOutput`; `result.json` keeps
them whole. Exit codes: 0 pass, 1 fail, 2 blocked before any device effect,
3 incomplete or error.

## 9 Supervision

The run reports phases `start`, `identified`, `acting`, `cleaning`, `released` and the physical state through
`$VERA_RUN_CONTROL/state.json`, and stops at the next safe point (between requests, and every 100 ms of a capture
wait) when VERA creates `stop` there: status incomplete with `stopped`. A request already sent is not cancelled.
On Linux SIGTERM ends the run the same way. `release` opens nothing and reports `released` with physical unknown. The
runner therefore records the cleanup as not confirmed (`cleanup: failed`) and keeps the device's keys marked unknown
until a write is confirmed by its readback.
