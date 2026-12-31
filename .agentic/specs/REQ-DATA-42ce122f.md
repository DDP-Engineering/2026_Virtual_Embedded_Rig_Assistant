# REQ-DATA-42ce122f — Cable tables and the radial LV network calculation, format 1

## Behavior

The plugin `electrical-network` (ecosystem `electrical`) brings the skill, the engine and the
write tool `electrical_network`. One run reads the electrical model (REQ-DATA-06c0bd54) and one cable
table, computes the load balance per scenario, design currents, cable sections, voltage drop and fault
currents of one RADIAL LV network, and prepares one new result file
`electrical-automation-results/<run-id>/result.json` (format 1 of the PWR-00 result contract). The
model is never written. `electrical_model` view `report` renders any stored result as Markdown.

The engine is "VERA radial LV network 1" (`vera-radial-lv-1`). It is preliminary engineering support,
not a verified design and no conformity statement.

## Cable table file

`electrical-automation-tables/<id>.json`, file name = id. Strict: an unknown key is a problem. Units
are fixed by the format (no unit fields): cross-sections in mm², currents in A, temperatures in °C,
conductor resistance and reactance in Ω/km, `k` in A·s^0.5/mm².

```json
{
  "kind": "vera-cable-table", "format": 1, "id": "tbl-...", "title": "...", "version": "...",
  "source": {"title": "...", "publisher": "...", "revision": "...", "readAt": "2026-11-15",
             "uri": "https://...", "pages": "page 4, table 2", "license": "..."},
  "cable": {"designation": "NYY-J 0.6/1 kV", "material": "copper", "insulation": "PVC",
            "maxConductorTemperature": 70, "shortCircuitTemperature": 160, "k": 115},
  "conductors": [{"crossSection": 1.5, "resistance20": 12.1, "reactance": 0.115}],
  "methods": [{"id": "air", "title": "...", "referenceTemperature": 30, "note": "...",
               "ratings": [{"crossSection": 1.5, "loadedConductors": 3, "current": 19.5}]}],
  "temperatureFactors": [{"methods": ["air"], "points": [{"ambient": 30, "factor": 1.0}]}],
  "groupingFactors": [{"methods": ["air"], "points": [{"circuits": 1, "factor": 1.0}]}]
}
```

- `id` like a model ID; `title`, `version`, texts 1..200 characters without control characters;
  `source` needs `title`, `publisher`, `revision`, `readAt` (date `YYYY-MM-DD`), `uri` (http(s), kept as
  written), `pages` (page or table) and `license` (the terms under which the
  values are used). `material` is `copper` or `aluminium`; `k` may be `null` (the adiabatic k of the IEC formula is used).
- `conductors`: 1..40, unique ascending `crossSection` > 0, `resistance20` > 0, `reactance` > 0 or
  `null` (unknown). `methods`: 1..20 unique ids; ratings 1..200, each `crossSection` listed in
  `conductors`, `loadedConductors` 2 or 3, unique per (crossSection, loadedConductors), `current` > 0.
- `temperatureFactors` / `groupingFactors`: entries name existing methods; a method appears in at most
  one entry of each list; points 1..30 strictly ascending by `ambient` / `circuits` (integer >= 1),
  `factor` > 0.
- A factor is looked up at the next tabulated value at or above the input (conservative: never
  interpolated). Where the table has no temperature factor for the method or the ambient, the engine uses
  IEC 60364-5-52's sqrt((thetaMax - thetaA)/(thetaMax - thetaRef)) (unknown only at or above thetaMax);
  where it has no grouping factor, Table B.52.17 row 1 (1.00, 0.80, 0.70, 0.65, 0.60, 0.57, 0.54, 0.52,
  0.50 for 1-9 circuits, 0.45 for 12, 0.41 for 16, 0.38 for 20; between columns the next higher count).
  `k: null` takes k from IEC 60364-5-54 Annex A (material, maximum and short-circuit temperature); a `null`
  reactance takes `assumedReactance`, else 0.08 Ω/km (CLC/TR 50480). Each is recorded as an assumption.
- The core reads at most 50 files of 1 MiB, confined to the workbench (PathGuard). An invalid table
  refuses the run with its problems (`Invalid cable table:` lines, at most 20).

## Model inputs the engine reads

Names are property (quantity) or attribute (text) names on model objects; the units are any unit of
the dimension in the unit table. Missing data takes the default in the last column; every default is
recorded as an assumption (the same default on several objects is one line naming them).

| Object | Name | Meaning | Absent |
|---|---|---|---|
| source | attr `kind` | `transformer` or `supply` (LV supply point); any other kind: no fault currents | transformer with `apparentPower`, supply with `shortCircuitCurrent` |
| source | attr `system` | earthing `TN-S`, `TN-C`, `TN-C-S`, `TT`, `IT` | TN for earth faults |
| source | `ratedVoltage`, `phases` | LV line voltage (50..1000 V), phases must be 3 | voltage: blocked; phases 3 |
| transformer | `apparentPower`, `impedanceVoltage` (%), `loadLosses` (W) | SrT, ukr, PkrT | SrT: no fault currents; ukr 4 % up to 630 kVA, else 6 %; PkrT EN 50588-1 tier Ak, interpolated |
| transformer | `primaryVoltage`, `networkShortCircuitPower`, `networkShortCircuitPowerMin` (VA) | UnQ, S''kQmax/min | max: infinite network; min: S''kQmax, else infinite with a message (not conservative) |
| transformer | `networkResistanceReactanceRatio` (1), attr `vectorGroup` | RQ/XQ; Dyn* for earth faults | 0.1; Dyn11 |
| supply | `shortCircuitCurrent`, `shortCircuitCurrentMin`, `resistanceReactanceRatio`, `earthFaultLoopImpedance` | Ik3 at the origin, R/X, Ze | Ik3: no fault currents; min: Ik3 with a message; R/X 0.1 (RQ = 0.1 XQ); Ze = Z1min (loop 2 Z1 + Z0 = 3 Z1min) |
| circuit | `phases` (1 or 3), attr `phase` (`L1`/`L2`/`L3`) | single-phase circuits name their phase | phases from the loads; phase: see load |
| cable (routes the circuit) | `length`, `crossSection`, `ambientTemperature`, `groupedCircuits`, `protectiveConductorCrossSection` | absent/null section: the engine proposes one; equal cables routing one circuit are in parallel | length: unknown; ambient the method's reference temperature; grouping 1; PE of IEC 60364-5-54 Table 54.2 |
| cable | attr `installationMethod` | a method id of the table | the table's only method; with several: unknown |
| load | `power` or `apparentPower`, `powerFactor`, `phases`, `demandFactor`, `thirdHarmonicShare` (%), attr `category`, `phase` | `lighting` uses the lighting limit; third-harmonic share of the phase current | pf 0.9 (1 for `heating`); phases 1 up to 3.68 kW, else 3; single-phase without phase on the most loaded phase of its board (worst case); demand 1 |
| motor | `ratedPower`, `efficiency`, `powerFactor` or `ratedCurrent`, `phases`, `demandFactor`, `startingCurrentRatio` | input P = Pn / eta; Ist/In for the start dip | eta IE3 4-pole 50 Hz of IEC 60034-30-1 at Pn, interpolated; pf 0.9; phases 3; Ist/In 7 |
| protection (protects the circuit or its cable) | `ratedCurrent`, attr `curveCode` (B/C/D), attr `category` | In: Iz must reach it; Ia for the disconnection length (a fuse: none) | In proposed from the standard series; curve C |

A board, busbar or circuit feeds through `feeds`; a circuit's cable is the cable that `routes` it.
Board and busbar connections have no impedance. A circuit's phases default to 3 when it feeds a board.

## Request (`electrical_network` arguments)

```json
{"cableTable": "tbl-...", "source": "sup-...?", "voltageTolerance": 10,
 "scenarios": [{"id": "normal", "title": "Normal operation", "simultaneity": {"brd-main": 0.8},
                "loads": {"mot-p2": 0}}],
 "voltageDropLimit": {"value": 5, "unit": "%"}, "voltageDropLimitLighting": {"value": 3, "unit": "%"},
 "faultDuration": {"value": 0.1, "unit": "s"}, "faultDurations": {"cir-m1": {"value": 10, "unit": "ms"}},
 "feederDropShare": 0.5, "motorStartDipLimit": {"value": 15, "unit": "%"}}
```

Every field is optional; each default the run takes is recorded as an assumption.

- `cableTable`: default the only table of `electrical-automation-tables/`; with several the call names
  them and asks for one, with none it says so.
- `scenarios` 1..8, ids `^[a-z][a-z0-9-]{0,31}$`; factors 0..1 (simultaneity) and 0..1 (load factor,
  0 switches a load off); default one scenario `normal` without factors. Scenario titles are 1..160
  characters without control characters.
- `voltageTolerance` 6 or 10 (%) chooses cmax 1.05 or 1.10 (default 10); cmin is 0.95.
- `voltageDropLimit` default 5 %, `voltageDropLimitLighting` default 3 % or the general limit when lower
  (IEC 60364-5-52 Annex G).
- `faultDuration` (global) and `faultDurations` (per circuit ID, overriding it) are optional: a circuit
  without a duration gets no withstand check; one run-level `short-circuit-withstand` criterion says so.
- `assumedReactance` (Ω/km, 0 < x <= 1) stands in for conductors whose table reactance is `null`; default
  0.08 Ω/km.
- `feederDropShare` (0 < x <= 1, default 0.5): a proposed feeder (a circuit that feeds a board or
  busbar) keeps its cumulative drop within this share of the strictest limit of the final circuits it
  feeds; when no table section reaches it, the section that keeps the full limit is proposed.
- `motorStartDipLimit` (%, default 15): the largest voltage dip at a three-phase motor's terminals while
  it starts (at least 85 % of the rated voltage, the usual design rule).
- `source` names the source when the model has more than one; each run covers the tree of one source.

## Method (implemented)

- Load balance: per scenario, each load contributes P = P·u·f (u demand factor, f scenario load factor),
  Q = P·tan(phi); a board or busbar sums its feeds and applies its scenario simultaneity factor ks to the
  sum; currents are phasor sums per phase (balanced three-phase loads, single-phase loads on their phase
  at U0 = Un/sqrt(3)); the neutral current is the phasor sum of the phases. A final circuit's design
  current Ib is its load's current with the scenario load factor (no demand factor); a circuit feeding a
  board carries that board's current. Ib = the highest phase current; the governing scenario has the
  highest Ib.
- Voltage drop: three-phase sqrt(3)·Ib·(R cos phi + X sin phi)·100/Un, single-phase
  2·Ib·(R cos phi + X sin phi)·100/U0, R at the table's maximum conductor temperature
  (alpha 0.00393 copper, 0.00403 aluminium), summed from the origin of the installation (the source's
  LV terminals). Limit: `voltageDropLimitLighting` for lighting loads when given, else `voltageDropLimit`.
- Cable sizing, top-down from the source: Iz = Itable(method, S, loaded conductors 3 or 2) · k_theta · k_g;
  required Iz >= max(Ib, In of a device that protects the circuit or its cable); cumulative drop <= limit
  (a final circuit's own; a feeder's the strictest of the final circuits it feeds, and a proposed feeder
  `feederDropShare` of it); with a fault duration t and k: S >= Ik3max(origin)·sqrt(t)/k; in TN, a final
  circuit whose In (given or proposed) is at most 32 A must disconnect within 0.4 s (IEC 60364-4-41), so
  Ik1min at its end >= Ia of the device (`disconnection`, the maximum length rule below). A given section
  is checked: it fails when a check fails, and the note names the smallest table section that meets them
  all. Otherwise the smallest table section that meets all criteria is proposed, with the governing
  criterion (the one demanding the largest section). When none meets them all, the smallest section that
  carries the current (else the largest) is proposed with `cable-section` fail naming the failing
  criteria, and the fault currents downstream are still computed. A final circuit that fails its drop
  names the share of the limit used upstream.
- Device rating (no protection object gives In): the smallest of 6, 10, 13, 16, 20, 25, 32, 40, 50, 63,
  80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000,
  6300 A at or above Ib; a proposed section must carry it (Ib <= In <= Iz); a given section whose Iz lies
  below it gets a note.
- Parallel cables: cables routing one circuit with equal section, length and installation method are n
  in parallel: Iz = n x Itable x k_theta x k_g with the group counted as `groupedCircuits` + n - 1
  circuits, impedances / n, withstand on n·S. Unequal ones are not evaluated. When the largest table
  section cannot carry the current alone, the fewest cables (2..4) of the smallest section that meets
  every criterion are proposed.
- Third harmonics (IEC 60364-5-52 Annex E), three-phase circuits: h = the load-weighted
  `thirdHarmonicShare`; up to 15 % no change; 15..33 % Iz x 0.86 on Ib; 33..45 % Iz x 0.86 on the neutral
  current IN = 3·h·Ib; above 45 % Iz on IN.
- Protective conductor without `protectiveConductorCrossSection`: IEC 60364-5-54 Table 54.2, same
  material (S <= 16: S; S <= 35: 16; else S/2 at the next table section); it is used for Ik1.
- Maximum length: for the drop, (limit - upstream drop) / drop per metre, worst scenario; for
  disconnection (TN only), the length where Ik1min = Ia, Ia = 5/10/20 x In for curve B/C/D (IEC 60898-1
  upper band; curve C when the device states none; no length for a fuse or another device).
- Motor start (three-phase motors): Ist = `startingCurrentRatio` x In, cos phi 0.35, dip =
  sqrt(3)·Ist·(R cos phi + X sin phi)/Un over the transformer without KT on the weakest network (or the
  supply's minimum fault level) and the cables at their operating temperature, at the motor terminals and
  at its board; other loads ignored.
- Fault currents: equivalent voltage source c·Un/sqrt(3) (IEC 60909-0:2016 principle), far from
  generator, no motor contribution, no fault impedance. Network feeder ZQ = cQ·Un²/S''kQ (cQ 1.1 max /
  1.0 min) with RQ/XQ; transformer ZT = ukr·Un²/(100 SrT), RT = PkrT·Un²/SrT², KT =
  0.95·cmax/(1 + 0.6 xT) applied for both max and min; cables R at 20 °C (max) and at the table's
  short-circuit temperature with alpha 0.004 (min). Ik3 = c·Un/(sqrt(3)|Z1|); ip = kappa·sqrt(2)·Ik3,
  kappa = 1.02 + 0.98·e^(-3R/X). Ik1 (TN systems with a Dyn transformer or a supply with Ze) =
  sqrt(3)·cmin·Un/|2 Z1 + Z0|, Z0T = Z1T, cable Z0 = Z_L + 3 Z_PE with X_PE = X_L; the PE section is
  the cable's `protectiveConductorCrossSection`, else that of Table 54.2 (assumption recorded).
  Supply point: Z1 = c·Un/(sqrt(3)·Ik3 at origin) with its R/X; Ik1 source part = Ze. TT and IT: no
  Ik1 (earth faults are left to RCDs).

## Result written

`producer {plugin: "electrical-network", operation: "network", engine {name: "vera-radial-lv",
version: "1.0.0"}}`, `method {id: "vera-radial-lv-1", title, reference: "IEC 60909-0:2016 (c, KT);
cable table <id> <version>"}`, `preliminary: true`, `catalog: null`. `inputs`: the project, the source,
every object of its tree, the cables, protections and relations read. `conditions`: `scenario<N>`
(text: id, title, factors), `cableTable` (id, version, sha256), `voltageTolerance`, `cMax`, `cMin`,
`earthing`, `faultDuration`, `voltageDropLimit` (and `voltageDropLimitLighting`).

Stable intermediate names (subject = entity ID; `:<scenario>` suffix per scenario):

| Subject | Names |
|---|---|
| source (transformer) | `transformerCorrectionFactor` 1 (KT) |
| board, busbar | `activePower:<s>` kW, `reactivePower:<s>` kvar, `apparentPower:<s>` kVA, `current:<s>` A, `phaseCurrentL1..L3:<s>` A, `neutralCurrent:<s>` A, `ik3Max` kA, `peakCurrent` kA |
| circuit | `designCurrent` A (governing), `designCurrent:<s>` A (only with several scenarios), `voltageDrop:<s>` % (cumulative at its end), `ik3MaxStart` kA, `peakCurrentStart` kA, `ik3MinEnd` kA, `ik1MinEnd` kA, `proposedRatedCurrent` A (without a protection), `maximumLengthVoltageDrop` m, `maximumLengthDisconnection` m (TN, breaker), `parallelCables` 1 (n > 1), `neutralDesignCurrent` A and `harmonicFactor` 1 (with third harmonics) |
| cable | `crossSection` mm² (checked or proposed, on each parallel cable), `currentCapacity` A (corrected Iz of all parallel cables), `tableCurrent` A, `temperatureFactor` 1, `groupingFactor` 1, `thermalMinimumSection` mm² (only with a fault duration), `protectiveConductorSection` mm² (Table 54.2, when not given) |
| motor | `startDipTerminals` %, `startDipBoard` % |

Unknown values are `value: null`. Criteria per circuit: `current-capacity` (measured Iz, limit
max(Ib, In)), `voltage-drop` (measured worst cumulative %, limit), `short-circuit-withstand` (with a
fault duration: measured section, limit thermal minimum), `cable-section` (note "Proposed|Checked <S>
mm², governing <criterion>, scenario <s>"; fail as described under cable sizing); per three-phase motor
`motor-start-dip` (subject the motor; measured terminal dip, limit `motorStartDipLimit`). Run-level criteria
(subject the source): `short-circuit` `not-evaluated` when the source kind or data does not allow fault
currents; `earth-fault` `not-evaluated` when line-to-earth faults cannot be computed (a transformer that
is not Dyn, an earthing that is not TN, TT or IT), and in TT or IT with the note "Not applicable in
TT/IT; earth-fault protection by RCD."; `short-circuit-withstand` `not-evaluated` naming how many
circuits have no fault duration (protection_coordination checks the device's let-through energy);
`network-coverage` `not-evaluated` when network objects are fed from no source. A checked or proposed
`cable-section` is `unknown` when its current capacity or voltage drop is unknown. Status: `completed`
when every criterion is pass or fail, apart from the TT/IT `earth-fault` and the run-level
`short-circuit-withstand`, which are expected; `incomplete` when another is unknown or not-evaluated;
`blocked` when no network can be built. Lists over 2000 entries, and inputs over 1000, are cut with the
status `incomplete` and a message; a result over 4 MiB is refused.

`summary` (optional in every result, at most 500 rows): `columns` and one row per circuit with
`subject` and one cell per column (at most 16) - Ib A, In A, Section mm² ("n x S" in parallel), PE mm²,
Iz A, Drop at end % (worst scenario / limit), Max length m (the shorter of drop and disconnection),
Ik3max start kA, Ik1min end kA, Start dip % (the circuit's motors, at the terminals), Governing
(criterion, or the failing ones), Verdict (the worst of the circuit's criteria); "proposed" marks a
value the engine chose.

## Refusals and not-evaluated cases

Blocked (no criteria evaluated): no source, or several without `source` (the message lists their IDs
and how to name one), the source not three-phase AC, ratedVoltage outside 50..1000 V or unknown, a cable
that `connects` two busbars or boards of the analysed source's tree (tie, not radial; a tie elsewhere in
the model is ignored). An invalid or missing table refuses the call (nothing is prepared); a method the
table lacks makes that cable's criteria unknown. Not evaluated: source kind other than
transformer/supply (fault currents, withstand), a circuit routed by no cable or by parallel cables that
differ in section, length or installation method, objects not reached from the source (listed in messages). Unknown: an input without a
default (cable length, rated voltage, a load's power) is absent or `null`.

## Report (`electrical_model` view `report`, `runId`)

Markdown, what decides the next step first: title with producer and run, status, freshness (stale lists
changed and removed inputs), verdict counts, "Needs attention" (fail, unknown, not-evaluated, at most 30),
the `summary` table when the result has one, messages, assumptions, criteria (with `ref` from the current
model when it exists), intermediate values, limits, conditions, sources, provenance and the preliminary
notice. At most 64 KiB; a longer report is cut with a note.

## Acceptance

PWR-02-A..D: the focused plugin tests pass on Windows and Linux (WSL2); the fault currents agree with
pandapower 3.1.2 within the tolerance stated in the test.
