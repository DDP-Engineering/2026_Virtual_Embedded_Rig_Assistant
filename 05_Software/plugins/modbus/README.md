# modbus

Bounded Modbus TCP and RTU operations on a declared device. One program, `modbus-tool`, a PEP 723 script pinned to
pymodbus 3.16.2 and pyserial 3.5, which VERA installs with its own uv.

## Supported transports

| Transport | Framing | Reached through | Verified |
|---|---|---|---|
| `tcp` | Modbus TCP (MBAP) | host and port (502) | simulator only |
| `rtu` | Modbus RTU (CRC-16), 8 data bits | a serial port (`COM<n>`, `/dev/...`), baud, parity, stop bits | simulator only |

Function codes: 1 read coils, 2 read discrete inputs, 3 read holding registers, 4 read input registers, 5 write single
coil, 6 write single register, 16 write multiple registers, 43/14 read device identification (basic objects). Nothing
else is sent: no broadcast (unit 0), no scan of addresses or units, no raw frames. Modbus ASCII, Modbus over UDP and
Modbus/TCP Security (TLS) are not supported. Windows x64 and native Ubuntu x64 are the targets; neither has seen a
real device.

## Declare the device

`lab/resources.json` (the bench registry shared with the other lab plugins):

```json
{ "format": 1, "resources": [
  { "alias": "vfd", "kind": "modbus-device", "transport": "tcp", "host": "192.168.10.20", "port": 502, "unit": 1,
    "identity": { "vendor": "ACME", "product": "VFD-7" } },
  { "alias": "meter", "kind": "modbus-device", "transport": "rtu", "resource": "COM7", "baud": 19200,
    "parity": "even", "stopBits": 1, "unit": 3 } ] }
```

- `unit`: 1-255 on TCP, 1-247 on RTU. `parity` defaults to `even`, `stopBits` to 1.
- `identity` (optional): the basic identification objects the device must report; every call then checks them
  before any point request (`identity-mismatch`, `identity-unknown`).
- Every run on a TCP device reserves its endpoint (`modbus-tcp:<host>:<port>`), every run on an RTU device its serial
  port, across VERA windows and the CLI: two devices on one line, or serial-monitor on that port, are BUSY.

## The profile

A JSON file in the workbench (example in `profiles/`) with `format` 1, `name`, a required `addressBase` (0 or 1, the
documentation's convention), optional `byteOrder` (`big`/`little`) and `wordOrder` (`high-first`/`low-first`), and up
to 256 `points`: `name`, `table` (`coil`, `discrete-input`, `holding-register`, `input-register`), `address`, `type`
(`bool` for bits; `int16`, `uint16`, `int32`, `uint32`, `float32`, `int64`, `uint64`, `float64` for registers), and
optionally `scale`, `offset`, `unit`, `tolerance`, `readClears`, `tag`, `note`, per-point orders, and for writable
points `writable`, `min`, `max`, `effect`, `readback`, `writeFunction`. No 4xxxx notation is decoded.

## Operations

| Operation | Risk | What it does |
|---|---|---|
| `capabilities [--profile P]` | safe | backend, limits and a profile's points, without device contact |
| `compare --baseline D --candidate D` | safe | two read or capture runs point by point within the candidate's tolerances |
| `release --device A` | safe | VERA's cleanup: records the device state unknown, opens nothing |
| `identify --device A` | device-read | function 43/14: vendor, product, revision |
| `read --device A --profile P [--point N]...` | device-read | one request per point: raw words and engineering value |
| `capture ... --duration S --interval MS` | device-read | the points every interval, up to 3500 s and 10000 cycles, into `capture.csv` with statistics |
| `read`/`capture ... --clears` | device-write | also reads `readClears` points, which changes the device |
| `write --device A --profile P --point N --value V [--acknowledge-effect]` | device-write | one writable point within its limits, sent once, then read back |

Device operations take `--timeout MS` (100-10000, default 1000) and `--retries N` (0-2, default 1). A plain read
without an answer is sent again at most `--retries` times; a `readClears` read and every write are sent once. An
exception response ends the call (`exception`, with the code's name). A write without an answer is `response-lost`:
it may have been applied, it is not sent again and not read back. A write whose readback differs is
`readback-mismatch`.

Results go to `electrical-automation-results/<run-id>/` (result.json, report.md, and for a capture capture.csv), with
the first 256 transmitted and received frames. Exit codes: 0 pass, 1 fail, 2 blocked before any device effect,
3 incomplete or error.

## Tests

`tests/plugins/modbus.test.ts` runs the helper against `tests/support/modbus-test-sim.py`, a Modbus TCP and RTU server
written from the specification without pymodbus, on 127.0.0.1; RTU cases reach it through a serial stand-in in
`tests/fixtures/modbus/fake-serial`. The test Python needs pymodbus 3.16.2 and pyserial 3.5. It is offline evidence
only; a real device and native Ubuntu are still pending.
