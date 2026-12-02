---
name: motor-starting
description: Choose how a motor is started or driven and size its starter - agree the process function and limits, complete the motor and load data, pick cited contactors, overload relays, softstarters or drives, run motor_drives (with a protection result when the user wants protection verdicts) and explain the method comparison, the proposal, the assumptions, the assembly and its connection and interlock scheme. Use when asked about DOL, reversing, star-delta, softstarter or VFD selection, starting current or time, contactor or overload relay sizing, drive duty class, braking or motor cable limits of three-phase induction motors; not for steppers, BLDC or servo motors.
---

The host tool `motor_drives` evaluates and stores a result; it never changes the model and never configures or
parameterises a device. It needs the electrical model and an industrial catalog. A `protection_coordination` result
is optional: named in `protection`, its protective-device and starter-coordination verdicts are copied; without it
those stay not evaluated and the nominal voltage comes from the model's source.

## 1. Protection verdicts, when wanted

`electrical_model {"view": "results"}`: take the newest `protection-coordination` result. A stale one is used with a
warning in the result; offer to run `electrical_network` and `protection_coordination` again (skills
`network-sizing`, `protection-selection`). Name the motor circuit's protective device as a candidate there, and the
starter pair (protection + contactor, type 1 or 2) when the user wants coordination. Skip this step when the user
only wants the method comparison.

## 2. Agree the process function and limits with the user

Never choose these yourself: `reversing`, `speedControl`, `inching`, the network or utility `startingCurrentMax`
(A, line), `accelerationTimeMax` and `stopTimeMax` (s), and the panel `ambientTemperature` (°C) and `altitude` (m).
When the user has already chosen the method ("use a VFD", "size a star-delta starter"), pass it as `method`: its
assembly is sized even when a simpler method passes, and the comparison still lists every method.
The star-delta `switchover` (share of rated speed) and the softstarter `currentLimit` (x In) may stay unstated: the
tool then assumes 80 % and the lowest limit that accelerates the load, and lists both as assumptions.

## 3. Complete the motor data

The motor needs a supply path in the model: a `source` (with `ratedVoltage`), a `circuit` fed by it and a `feeds`
relation from the circuit to the motor (a `cable` that `routes` the circuit gives the motor cable length). Then,
from the motor and machine datasheets, through `electrical_model_change` approved by the user: nameplate
(`ratedPower`, `ratedVoltage` with attribute `connection`, `ratedCurrent` or `efficiency` and `powerFactor`, `speed`,
`frequency`, `terminals`), the torque and current ratios (`startingCurrentRatio`, `startingTorqueRatio`,
`pullUpTorqueRatio`, `breakdownTorqueRatio`), `inertia`, `loadInertia`, `loadTorque`, `breakawayTorque`, attribute
`loadCharacteristic`, `lockedRotorTime`, `startsPerHour` and `startsPerHourMax`. A missing value stays unknown and
keeps the dependent checks open - never fill it with a typical value. A VFD start needs only the nameplate, the
inertias (`inertia` from the motor datasheet, `loadInertia` referred to the motor shaft) and the load torque; the
DOL, star-delta and softstarter starts also need the torque and current ratios.

## 4. Pick catalog items and run

`industrial_catalog` items of categories `contactor`, `overload-relay`, `softstarter` and `variable-speed-drive`
(drives with `ratedCurrent` and `overloadCurrent` per `dutyClass`); name them by order code or item ID. Call
`motor_drives` with 1..4 motors (ID, reference or name), then explain:

- per motor the voltage check and the method table: function, eligibility, starting current (star-delta: also the
  current at the switch-over to delta), accelerating torque (stall), acceleration time against the limit and the
  locked-rotor time, starts per hour, and why each method passes, fails or stays open;
- the assumptions the tool made (derived rated current, switch-over, current limit, nominal voltage from the model);
- the proposal and whether it is conditional, with the open or failing assembly checks (contactor per position and
  utilisation category, interlock accessory, overload relay setting and band, softstarter or drive current and
  overload, protective device and starter coordination from the protection result);
- the curve points (`motorTorque:<method>@<pct>`, `loadTorque@<pct>`) and the acceleration time as model values with
  the stated assumptions, not guaranteed performance;
- braking (coast-down, mean and peak power), EMC and motor cable only as far as cited data reach; anything else is a
  question for the manufacturer.

The scheme in `assemblies` (power and control connections, interlocks, the star-delta time relay) is a logical
starting point for drawings. It is preliminary engineering support: no verified design, no conformity statement and
no validated safety function.
