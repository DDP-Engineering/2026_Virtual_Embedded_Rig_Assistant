# REQ-DATA-79118f9a — Motor drives request, model and catalog conventions and the motor drives result, format 1

## Behavior

The plugin `motor-drives` (ecosystem `electrical`) brings the skill; VERA brings the engine and the write tool
`motor_drives`, offered only while the plugin `motor-drives` is loaded (never read-only). One run reads the
electrical model (REQ-DATA-06c0bd54), ONE industrial catalog (REQ-DATA-d7e27def) and, when the request names one, ONE
stored `protection-coordination` result (REQ-DATA-a5673202) with the `electrical-network` result it names. Per
requested motor it compares direct-on-line (`dol`), reversing (`reversing`), star-delta (`star-delta`), softstarter
(`softstarter`) and variable-speed drive (`vfd`) against the process function, proposes the simplest feasible method,
sizes the assembly for that method and prepares one new result file
`electrical-automation-results/<run-id>/result.json` with a logical power and control connection and interlock scheme
(`assemblies`). The model, the catalog and every device are only read; no drive is configured or parameterised and no
safety function is claimed. A value the engine derives or defaults is listed in the result's `assumptions`.

The engine is "VERA motor drives 1" (`vera-motor-drives-1`). It is preliminary engineering support, not a verified
design and no conformity statement.

## Request (`motor_drives` arguments)

```json
{"protection": "20261115-111500-ab12", "catalog": "cat-motor-drives", "ambientTemperature": 35, "altitude": 400,
 "motors": [{"motor": "M2", "startingCurrentMax": 80, "accelerationTimeMax": 10, "switchover": 0.85,
             "protection": "itm-c10g32", "contactor": "itm-lc1d18p7", "starContactor": "itm-lc1d09p7",
             "overloadRelay": "itm-lrd21"}]}
```

Numbers carry fixed units; bounds are refinements.

- `protection` (optional): run ID of a `protection-coordination` / `protection` result; its condition `networkRun`
  names the network result. A stale result is used as stored and the result's first message says so; a network
  result that is missing, foreign or unreadable is not used (message) and the nominal voltage comes from the model.
  Without `protection` the protective-device and starter-coordination verdicts are not evaluated (message).
- `catalog`: catalog ID (read tolerantly with `readCatalogFile`; its read warnings are one message of the result).
- `ambientTemperature` (°C, -50 < x <= 100) and `altitude` (m, 0 <= x <= 6000): panel conditions for the devices;
  absent = not stated (values whose catalog conditions need them stay covered only if the item names no bound).
- `motors` 1..4, each a model object of type `motor` named by its ID, its `ref` or its `name` (compared by the shared text
  normaliser: case, spacing and dashes ignored),
  fed by exactly one circuit (`feeds`); the same motor twice is refused.
  - `reversing`, `speedControl`, `inching` (booleans, default false): the process function.
  - `startingCurrentMax` (A, line, > 0): network or utility limit on the starting current.
  - `accelerationTimeMax` (s, 0 < t <= 600), `stopTimeMax` (s, 0 < t <= 600): process limits.
  - `switchover` (ratio of rated speed, 0 < x < 1): star-delta switch-over speed; absent = 0.8 (assumption).
  - `method` (optional, one of `dol`, `reversing`, `star-delta`, `softstarter`, `vfd`): the method the user chose;
    its assembly is sized and proposed even when a simpler method passes (the comparison still evaluates every
    method; the proposal fails when the chosen method fails).
  - `currentLimit` (ratio x In, 1 < x <= 10): softstarter current limit; absent = the lowest multiple from 2 x In in
    steps of 0.5 x In, up to the smaller of the device's `currentLimitMax` and Ist/In, whose start accelerates the
    load within the time limits (else the lowest that accelerates it, else the top of the range; assumption).
  - items (catalog IDs or order codes, an order code compared by the shared text normaliser and only when no ID
    matches; an order code several items carry is refused): `protection` (the circuit's protective device; absent = the protection result's candidate
    for the circuit, a passing one first, as an assumption), `contactor` (line, reversing, delta or bypass contactor),
    `starContactor` (else `contactor`), `overloadRelay`, `softstarter`, `drive`.
- Strict: an unknown key, a motor that matches no motor of the model (the error lists the model's motors, at most
  20) or is not fed by one circuit (the error says to add a circuit with a `feeds` relation to the motor), an item missing from the catalog, a repeated motor or an invalid number throw
  before anything is prepared.

## Model data read (motor object; absent or `null` = unknown, never zero)

| Property / attribute | Unit | Meaning |
|---|---|---|
| `ratedPower`, `ratedVoltage`, `ratedCurrent` | W, V, A | nameplate at the stated connection; without `ratedCurrent`, In = P / (sqrt(3) U efficiency cos phi) from `efficiency` and `powerFactor` (assumption) |
| `speed`, `frequency` | rpm, Hz | rated speed and supply frequency; synchronous speed = 120 f / p with p the even pole count 2 x floor(60 f / n) |
| `startingCurrentRatio` | ratio | locked-rotor current Ist / In |
| `startingTorqueRatio`, `pullUpTorqueRatio`, `breakdownTorqueRatio` | ratio | Tst, Tu, Tk over the rated torque |
| `inertia`, `loadInertia` | kg·m² | rotor and load inertia (load referred to the motor shaft) |
| attribute `loadCharacteristic` | text | `constant`, `linear` or `quadratic` |
| `loadTorque`, `breakawayTorque` | Nm | load torque at rated speed; at standstill (needed for linear and quadratic) |
| `lockedRotorTime` | s | permissible locked-rotor (starting) time from the motor data |
| `startsPerHour`, `startsPerHourMax` | 1/h | required starts; permissible motor starts |
| `terminals` | ratio | terminals brought out (6 for star-delta) |
| attribute `connection` | text | `delta` or `star`: winding connection at `ratedVoltage` |
| attribute `duty` | text | duty type (S1..S10), reported only |

The nominal voltage Un: the network result's `nominalVoltage` condition, else the `ratedVoltage` the model's sources
agree on (assumption; the sources become inputs). From the protection result: `selection:<orderCode>` and
`starter-type-<n>:<protection>/<contactor>` criteria of the motor's circuit. From the model: the cable that `routes`
the circuit (`length`).

## Catalog conventions read

Family categories: `contactor`, `overload-relay`, `softstarter`, `variable-speed-drive`; protective devices are named
only to find their verdicts in the protection result (by order code).

| Parameter / attribute | Unit | Meaning |
|---|---|---|
| `ratedCurrent` (conditions `utilisationCategory`, `voltage*`, `ambientTemperature*`) | A | contactor Ie per utilisation category |
| `ratedVoltage` (condition `circuit` power or `currentKind` AC) | V | Ue |
| accessory role `mechanical-interlock` | - | interlock for reversing and star-delta contactor pairs |
| `settingCurrentMin`, `settingCurrentMax` | A | overload relay setting range |
| `tripTimeMin`, `tripTimeMax` (condition `currentMultiple`) | s | tripping time band from cold at that multiple of the setting |
| attribute `tripUnit` containing `thermal` | text | a protective device that also protects against overload |
| attribute `motorThermalProtection` `integrated` | text | softstarter or drive protecting the motor thermally |
| softstarter `ratedCurrent` (condition `dutyClass`, ambient/altitude bounds), `currentLimitMax` | A, ratio | IcL and the maximum current limit x In |
| attribute `bypass` `internal` | text | built-in bypass; otherwise a bypass contactor is needed |
| `ambientDeratingPerKelvin` (condition `ambientTemperatureMin/Max`), `altitudeDeratingPer100m` (`altitudeMin/Max`) | % | current derating above the bound of the base rating, computed by `deratedValue` of the industrial catalog (the rule industrial_catalog also applies) |
| drive `ratedCurrent` and `overloadCurrent` (conditions `dutyClass`, `overloadTime`) | A, s | continuous and transient output current per duty class |
| `supplyVoltageMin`, `supplyVoltageMax`, `inputCurrentMax` | V, A | supply range and maximum input current |
| attributes `brakingChopper`, `emcCategory`, `rcdTypes`; `motorCableLengthMax` | text, m | braking, EMC and protection data |

Values follow the catalog selection rules (REQ-FUNC-742db7ea): confirmed, covering the requested conditions, the most
conservative decides.

## Method (implemented)

Motor: In, Tn = P / (2 pi n / 60), synchronous speed ns, rated slip sN. Torque curve: Kloss
T = 2 Tk / (s/sk + sk/s) from breakdown speed to synchronous speed with sk = sN (k + sqrt(k² - 1)), k = Tk/Tn; below
breakdown speed the torque is the smaller of Tu (when stated; by definition the lowest torque in that range) and Tst.
When Tu is not stated, Tst stands in, the result says so and the `starting-torque` verdict of the non-VFD methods stays
unknown, because Tst is not a lower bound of the curve. Direct-on-line current I(n)/In = Ist/In up to breakdown speed,
then falling linearly to 1 at rated speed. Load: constant Tl = loadTorque; linear and quadratic
Tl = Tb + (Tload - Tb)(n/nN)^k. Acceleration time t = (J + JL) 2 pi / 60 x integral dn / (Tm(n) - Tl(n)), midpoint
rule over 2000 steps from 0 to 98 % of the direct-on-line steady speed where Tm = Tl (star-delta: at least to the
switch-over; VFD: to rated speed). A non-positive accelerating torque below the end speed = stall; the stall check
needs both torques, not the inertia.

Per method: `dol`/`reversing` Tm, Ist. `star-delta` Tm/3 and Ist/3 up to `switchover` x nN, then Tm and the
direct-on-line current I(switch-over speed) (the reconnection transient is not modelled and can exceed it).
`softstarter` Tm x (r / I(n))² capped at Tm, line current min(r, Ist/In) x In with r = `currentLimit` or the searched
limit (see Request; without a load model the device's `currentLimitMax`). `vfd` constant torque min(Iov / In, Tk/Tn)
x Tn to rated speed (Iov = the selected drive's transient current; a current of k x In with k >= 1 gives at least
k x Tn at rated flux), line current = the drive's `inputCurrentMax`. The VFD start needs no motor curve: without a
stated `breakdownTorqueRatio` the cap is the IEC 60034-1 minimum breakdown torque 1.6 x Tn when Iov / In <= 1.6 (the
note says so), and the start stays unknown above it; it runs up to rated speed from the nameplate, the load and the
inertias.

Criteria per motor (subject = motor): `motor-voltage` (pass when |ratedVoltage - Un| <= 10 % Un, fail otherwise with
the connection the motor would need, not-evaluated when either is unknown; a fail fails every evaluated method), and
per method `<check>:<method>`: `function` (reversing not required -> method `reversing` not evaluated; speed control ->
every other method fails; reversing -> dol fails, reversing and vfd pass, star-delta and softstarter not evaluated;
inching -> star-delta and softstarter not evaluated), `star-delta-eligibility` (terminals >= 6, connection delta,
|ratedVoltage - Un| <= 10 % Un), `starting-current` (<= startingCurrentMax), `switchover-current` (star-delta only:
I(switch-over speed) <= startingCurrentMax; on a fail the note gives the highest speed the star stage reaches and the
current there), `starting-torque` (no stall; star stage reaches the switch-over), `acceleration-time` (<=
accelerationTimeMax and < the permissible locked-rotor time; with a limit stated but no lockedRotorTime the stated
limit decides and the note names the missing time), `starts-per-hour` (<= motor `startsPerHourMax` and the
softstarter's), and `method:<m>` (fail when one fails; not-evaluated when `function` is; unknown when one is unknown;
else pass). The permissible locked-rotor time of a reduced-current start follows adiabatic I²t in the winding:
t allowed = lockedRotorTime x (Ist / I start)²; softstarter lockedRotorTime x (Ist/In / r)²; star-delta
3 x lockedRotorTime - 2 x t delta (the star stage counts a third, the delta stage in full); dol and reversing
lockedRotorTime; vfd none. `proposal`: the first passing method in the order dol, reversing, star-delta, softstarter,
vfd; conditional (unknown) when an earlier method is unknown, its assembly is not established or no method passes but
one is unknown; fail when every method fails.

Assembly for the proposed method: contactor currents In (dol/reversing, AC-3; AC-4 with inching), In/sqrt(3) line and
delta, both fed from the protective device, and In/3 star (AC-3), external bypass In (AC-1); `mechanical-interlock`
accessory for reversing and star-delta; overload relay at In (dol/reversing, unless the protective device has a
thermal trip), at In/sqrt(3) in the phase behind the line contactor (star-delta), at In for a softstarter or drive
unless its attribute `motorThermalProtection` is `integrated`; relay start check: pass when the starting current
multiple <= the cited `currentMultiple` and t <= `tripTimeMin`, fail when the multiple >= it and t > `tripTimeMax`;
star-delta time relay `KT1` set to the modelled time of the star stage; softstarter IcL >= In after cited derating and
the used limit <= `currentLimitMax`; drive: the first cited duty class (light, normal, heavy, then others by name)
with continuous current >= In after derating, transient current >= required current (k x In, k = (max Tl + J ω /
accelerationTimeMax) / Tn; with `accelerationTimeMax` stated but an inertia unknown the need is unknown and the
duty class unknown, or fail when its continuous current is below In) and t <= `overloadTime`. Braking (with `stopTimeMax`): kinetic energy, the coast-down time
under the load torque alone, and the mean and peak braking power of a linear ramp, (J ω / stopTimeMax - Tl(n)) x ω(n);
pass without a braking resistor when the coast-down is within `stopTimeMax`, else unknown with the drive's chopper
attribute and a braking resistor `R1` when the chopper is integrated; EMC category, motor cable length and RCD types
only from cited data. Protection: the protection result's `selection:<code>` and `starter-type-*` verdicts are
copied, never recomputed; without a protection result the protective device is not evaluated and does not hold the
proposal back. Control connections (`kind` control): `control-supply` to the overload relay (or the first coil), the
relay's NC to each coil, each reversing or star/delta contactor's NC to the other's coil, `KT1` to the star and delta
coils, the softstarter to its bypass coil, `control-supply` to a softstarter's or drive's control inputs.

## Result written

`producer {plugin: "motor-drives", operation: "motor-starting", engine {name: "vera-motor-drives", version:
"1.0.0"}}`, `method {id: "vera-motor-drives-1", ...}`, `preliminary: true`, `catalog {id, version}`. `inputs`: every
input of the protection result (when named) plus the motors, their circuits, cables and relations this run read (and
the sources when Un comes from the model). `conditions`: `protectionRun` and `networkRun` (when used), `catalog`,
`ambientTemperature`, `altitude`, `proposal<N>` (text `<motor> <method>`). Intermediate per motor: `ratedTorque` Nm,
`synchronousSpeed` rpm, `totalInertia` kg·m²; per method `startingCurrent:<m>` A, `startingTorque:<m>` Nm,
`accelerationTime:<m>` s; `switchoverCurrent:star-delta` A; for the proposed method torque curve points
`motorTorque:<m>@<pct>` and `loadTorque@<pct>` (pct 0, 25, 50, 75, 90, 100 of synchronous speed); braking
`brakingEnergy` J, `coastTime` s, `brakingPower` and `brakingPowerPeak` W. `assemblies`: per proposed motor `{motor,
circuit, method, conditional, devices [{tag, role, item, orderCode, setting?}], connections [{from, to, kind power |
control}], interlocks [{kind, devices, note}]}` (REQ-DATA-e3d5c15f). Status `completed` only when every criterion is
pass or fail.
