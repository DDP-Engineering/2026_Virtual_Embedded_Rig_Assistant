# motor-drives

Starting-method comparison, starter or drive sizing and a logical connection scheme for the motors of VERA's
electrical project model, built on the model, an industrial catalog and, when named, a stored protection result.

- **The tool `motor_drives`** is VERA's own write tool, offered only while this plugin is loaded (never in read-only
  sessions). It reads `electrical-automation-model.json`, one catalog in `electrical-automation-catalogs/` and,
  optionally, one `protection_coordination` result with the `electrical_network` result it names (a stale one is used
  with a warning; without one the nominal voltage comes from the model's source and the protection verdicts are not
  evaluated). Motors are named by ID, reference or name. It stores a new
  `electrical-automation-results/<run-id>/result.json` after approval, like a file write, with copies of the motors,
  circuits and cables it read, so a later model change marks it stale. It never changes the model and never configures
  or parameterises a drive, softstarter or relay.
- **Per motor and method** (direct-on-line, reversing, star-delta, softstarter, variable-speed drive): the motor's
  rated voltage on the network, the process function (reversing, speed control, inching), star-delta eligibility (6
  terminals, delta winding at the network voltage), the line starting current against the stated limit (for
  star-delta also the current when it switches to delta), the accelerating torque over the speed range, the
  acceleration time against the stated limit and the locked-rotor time (scaled by the heating of a reduced-current
  start), starts per hour; then a proposal - the simplest method that passes, conditional when a simpler one or the
  assembly is not established - or the method the user chose (`method`), whose assembly is then sized. A VFD start
  needs no torque ratios while the drive's transient current stays within the IEC 60034-1 breakdown minimum of
  1.6 x In. Catalog items are named by item ID or order code. Three-phase induction motors only.
- **The model data**: motor `ratedPower`, `ratedVoltage`, `ratedCurrent` (or `efficiency` and `powerFactor` to derive
  it), `speed`, `frequency`, `startingCurrentRatio`, `startingTorqueRatio`, `pullUpTorqueRatio`,
  `breakdownTorqueRatio`, `inertia`, `loadInertia` (kg·m²), `loadTorque`, `breakawayTorque` (Nm), `lockedRotorTime`,
  `startsPerHour(Max)` (1/h), `terminals`, attributes `connection` (delta/star), `loadCharacteristic`
  (constant/linear/quadratic) and `duty`.
- **Defaults**: without a stated value the star-delta switch-over is 80 % of rated speed and the softstarter current
  limit the lowest multiple of In that accelerates the load; every derived or defaulted value is listed in the
  result's assumptions.
- **The assembly** for the proposal: contactors at their position current in the method's utilisation category
  (AC-3, AC-4 for inching, AC-1 for an external bypass; star-delta line and delta contactors both fed from the
  protective device), the mechanical-interlock accessory for reversing and star-delta, the star-delta time relay, the
  overload relay setting and its cited tripping band against the start, a softstarter after cited derating, or a
  drive chosen by continuous and transient current per duty class; braking energy, mean and peak braking power and a
  braking resistor only when the load does not stop the motor in time by itself; EMC category, motor cable length and
  RCD types only from cited data. Protective-device and starter-coordination verdicts are copied from the protection
  result.
- **The scheme**: `assemblies` in the result list device tags, roles and order codes, power and control connections
  and mechanical, electrical and sequence interlocks, for a later ECAD adapter.
- **Skill**: `motor-starting`, the workflow from the motor data to a reviewed motor result.

Results are preliminary engineering support: no verified design, no conformity statement, no validated safety
function and no safety certification. The exact formats are the specifications REQ-DATA-79118f9a, REQ-DATA-a5673202,
REQ-DATA-d7e27def and REQ-DATA-06c0bd54 in VERA's `.agentic/specs/`.
