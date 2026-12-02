---
name: modbus-devices
description: How to identify, read, capture, compare and write a Modbus TCP or RTU device with modbus-tool - declare the device, read profile points, record them over time, compare two runs and write a setpoint with readback. Use whenever a task reads or changes a PLC, drive, energy meter, sensor or gateway over Modbus.
---
# modbus-devices

Every call names a device declared in `lab/resources.json` (`--device ALIAS`) and, except identify, a profile of named
points (`--profile FILE`, see the modbus-profiles skill). There is no raw function code, no address scan and no
broadcast: if a register is not in the profile, add it to the profile first.

## Before the first call

1. The user declares the device in `lab/resources.json`, kind `modbus-device`:
   - TCP: `{"alias": "vfd", "kind": "modbus-device", "transport": "tcp", "host": "192.168.10.20", "port": 502, "unit": 1}`
   - RTU: `{"alias": "meter", "kind": "modbus-device", "transport": "rtu", "resource": "COM7", "baud": 19200,
     "parity": "even", "stopBits": 1, "unit": 3}`
   - Optional `"identity": {"vendor": "...", "product": "..."}`: every call then checks the device reports exactly
     that (function 43/14) before any point request. An IP address or a COM port alone does not prove which device
     answers; recommend declaring the identity when the device supports it.
2. `modbus-tool identify --device vfd`: vendor, product and revision as the device reports them.
   `identity-mismatch` or `identity-unknown`: stop and tell the user; nothing else was sent.
3. `modbus-tool capabilities --profile modbus/vfd.json`: the profile's points with their addresses, types and
   limits, checked without contacting the device.

## Reading

- `modbus-tool read --device vfd --profile modbus/vfd.json [--point NAME]...`: one request per point; the result
  gives each point's raw `words` (hex), its engineering `value` and `unit`. Without `--point` every point is read
  except those declared `readClears`.
- `--clears` also reads `readClears` points: reading them changes the device (for example acknowledges a latched
  fault), so the call is approved like a write. Tell the user before naming it. Such a read is sent once.
- `modbus-tool capture --device vfd --profile ... --point output_freq --point output_current --duration 30
  --interval 500`: reads the points every interval (100-60000 ms) for up to 3500 s and 10000 cycles; `capture.csv`
  (time_s and one column per point) and per-point samples, missing, min, max, mean and last.
- `--timeout MS` (100-10000, default 1000) per request; `--retries N` (0-2, default 1) repeats a plain read without
  an answer, never a write or a `readClears` read.

## Writing

- `modbus-tool write --device vfd --profile ... --point speed_ref --value 25`: only a point declared `writable`, within
  its `min`/`max`, in engineering units; the value must be a whole step of the point's scale. The write is sent once
  and the point is read back: `readback: confirmed`, or `readback-mismatch` (the device did not keep the value).
- A point with a declared `effect` (it starts a motor, opens a valve) is refused with `effect-not-acknowledged` until
  you have told the user the effect and repeat the call with `--acknowledge-effect`.
- Coils take `on`/`off`, `true`/`false` or `1`/`0`.

## Reading the result

- `exception` with `exceptionName`: the device refused the request (`illegal-data-address`: wrong address or base,
  `illegal-function`: the device does not support that table or function, `server-device-busy`). It is not repeated.
- `timeout`: no answer after the allowed attempts - check host, port, unit, wiring, baud and parity.
- `response-lost` after a write: the write may have been applied. It was **not** sent again. Read the point to see
  its value before doing anything else, and never repeat the write blindly.
- `previous-state-unknown`: an earlier run was interrupted; read the points before writing.
- A second run on the same TCP endpoint, the same serial line, or a serial-monitor on that port is BUSY.
- `modbus-tool compare --baseline electrical-automation-results/<run> --candidate electrical-automation-results/<run>`:
  each point's read value or capture mean, against the candidate's `tolerance`; exit 1 when a point differs.
- Exit codes: 0 pass, 1 fail, 2 blocked before any device effect, 3 incomplete (timeout, response-lost, stopped).
  Results: `electrical-automation-results/<run-id>/result.json` and `report.md`, with the transmitted and received
  frames.
