---
name: modbus-profiles
description: How to write a modbus-tool device profile from a device's register map - address base, tables, types, byte and word order, scaling, units, limits, read-to-clear registers and declared effects. Use when a Modbus device needs a profile, or a read returns wrong values or illegal-data-address.
---
# modbus-profiles

A profile is a JSON file in the workbench (for example `modbus/vfd.json`) that names a device's points. The plugin
ships `profiles/example-vfd.json` as a pattern. `modbus-tool capabilities --profile FILE` checks it without
contacting a device.

```json
{
  "format": 1,
  "name": "Pump VFD",
  "addressBase": 0,
  "byteOrder": "big",
  "wordOrder": "high-first",
  "points": [
    { "name": "speed_ref", "table": "holding-register", "address": 3, "type": "uint16", "scale": 0.1, "unit": "Hz",
      "writable": true, "min": 0, "max": 50, "effect": "changes the speed of pump P1", "tolerance": 0.5 },
    { "name": "output_power", "table": "input-register", "address": 0, "type": "float32", "unit": "kW" },
    { "name": "fault_latch", "table": "input-register", "address": 10, "type": "uint16", "readClears": true },
    { "name": "run", "table": "coil", "address": 0, "type": "bool", "writable": true, "effect": "starts pump P1" }
  ]
}
```

## Addresses: read the documentation's convention

- `addressBase` is required: `0` when the manual numbers registers from 0 (protocol addresses), `1` when it numbers
  them from 1. The request goes to `address - addressBase`.
- `table` is always given separately: `coil`, `discrete-input`, `holding-register` or `input-register`. A manual
  that writes `40001` or `30010` uses the old 5-digit notation: the first digit is the table (4 holding, 3 input,
  1 discrete input, 0 coil) and the rest is a 1-based number, so `40001` is `table: holding-register`,
  `addressBase: 1`, `address: 1`. modbus-tool never decodes such a number itself; capabilities warns
  (`register-notation`) when a base-1 register address lies between 30001 and 49999.
- `illegal-data-address` on a read usually means the base is off by one or the table is wrong.

## Types and order

- `bool` for coils and discrete inputs (only). Registers: `int16`, `uint16` (1 register), `int32`, `uint32`,
  `float32` (2), `int64`, `uint64`, `float64` (4).
- `wordOrder` `high-first` (the first register holds the most significant word, the Modbus default) or `low-first`
  (common on meters: "word swapped", "CDAB"). `byteOrder` `big` or `little` swaps the two bytes inside each register
  ("byte swapped", "BADC"). Both default at the top and can be set per point.
- A float that reads as a huge or tiny number usually needs the other `wordOrder`.

## Scaling, units and limits

- Engineering value = raw x `scale` + `offset` (for example `scale: 0.1` for a register in tenths of a hertz).
- `unit` (up to 16 characters) and `tolerance` (engineering units; used by compare) per point; `tag` links a point to
  an electrical model designation such as `M1`; `note` for anything else.
- A writable point needs `writable: true` on a coil or holding register and, for registers, `min` and `max` in
  engineering units. `writeFunction` 6 (default for one register) or 16; values over several registers always use 16.
  `readback: false` for command registers that do not read back what was written.

## Effects

- `readClears: true`: reading the point changes the device (acknowledges an alarm, resets a counter). It is skipped
  unless a read names `--clears`, and that read is approved like a write.
- `effect`: what a write does physically ("starts pump P1"). A write of such a point needs `--acknowledge-effect`,
  after the user was told. Declare it for every point that moves, heats, opens, energizes or resets something.
