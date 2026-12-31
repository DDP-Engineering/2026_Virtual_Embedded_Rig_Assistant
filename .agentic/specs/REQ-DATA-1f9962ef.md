<!--
SPDX-FileCopyrightText: 2026 DDP Engineering
SPDX-License-Identifier: LicenseRef-PolyForm-Noncommercial-1.0.0
-->

# REQ-DATA-1f9962ef — UPS sizing project format 1, discharge data and the battery-ups-sizing result

## Behavior

The plugin `battery-ups-sizing` (ecosystem `electrical`) ships the program `ups-sizing`, a PEP 723 script on the
Python standard library only. It reads one sizing project file, the electrical model (REQ-DATA-06c0bd54) when a
step lists model loads or the profile names a supply, and for size-candidates optionally one industrial catalog
(REQ-DATA-d7e27def). It writes only a new run folder `<results-dir>/<run-id>/` (default results directory
`electrical-automation-results`) holding `result.json` (a format 1 `vera-electrical-result`) and `report.md`. It
never writes the project, the model or a catalog, uses no network and commands no device. It does not design the
battery protection, the BMS or the charging installation.

Operations and exit codes (0 completed; 2 refused, nothing written; 3 incomplete: a load power is unknown or the
profile does not reconcile with the model; 4 error):

| Operation | Options | Writes |
|---|---|---|
| `validate-profile` | `--project <file>` | nothing; prints the totals and the first 40 steps (`stepCount`) |
| `estimate-autonomy` | `--project <file>`, `--system <id>` 0..20 times (none: every system) | run folder |
| `check-constraints` | `--project <file>`, `--system <id>` 0..20 times | run folder |
| `size-candidates` | `--project <file>`, `--catalog <id>` optional | run folder |
| `compare` | `--project <file>`, `--system <id>` 2..10 times (no default) | run folder |
| `report` | `--run <run folder>` | nothing; prints Markdown |

Writing operations also take `--results-dir <dir>` and `--run-id <id>`; an existing run folder is refused. The run
folder is created only after the calculation finished and the result is serialised, and its files are created
exclusively, so a run stopped during its calculation leaves no folder. Every path stays inside the working
directory (anywhere a file tool reaches in Bypass); the results directory never lies in `.vera`.

## Sizing project file

```json
{
  "kind": "vera-ups-project",
  "format": 1,
  "id": "ups-server-room",
  "title": "Server room UPS",
  "electricalModel": "electrical-automation-model.json",
  "sources": [{ "id": "src-np-datasheet", "kind": "datasheet", "title": "...", "revision": "2024" }],
  "profile": { "steps": [Step], "supply": "sup-ups1", "shed": ["lod-aircon"] },
  "requiredAutonomy": { "value": 15, "unit": "min" },
  "conditions": {
    "ambientTemperature": { "value": 20, "unit": "°C" },
    "stateOfHealth": { "value": 80, "unit": "%" },
    "designMargin": { "value": 1.1, "unit": "1" },
    "depthOfDischarge": { "value": 100, "unit": "%" }
  },
  "batteries": [Battery],
  "ups": [Ups],
  "systems": [{ "id": "sys-a", "ups": "ups-main", "battery": "bat-np100", "blocksPerString": 32, "strings": 2 }],
  "candidates": { "ups": "ups-main", "batteries": ["bat-np100"], "catalog": "cat-batteries", "maxStrings": 4 }
}
```

- IDs (`id`, sources, batteries, ups, systems) are electrical IDs (lowercase words joined by `-`), unique per list;
  batteries and ups share no ID with each other.
- A Quantity is `{value, unit, source?}`: `value` a finite number, `unit` from the electrical unit table and of the
  dimension the field names, `source` `{id, page?, table?}` naming a `sources` entry. Every quantity and table under
  `batteries` and `ups` requires `source`; profile and condition quantities may omit it.
- Sources: 1..50, as the model's source (`id`, `kind` datasheet|standard|drawing|measurement|user|calculation|other,
  `title`, optional `publisher`, `revision`, `date`, `uri` https/http).
- Step: `duration` (time, > 0), `loads` [model object IDs] (0..200), `power` (power, >= 0), `apparentPower`
  (apparent power, >= 0), `label` (text). A step has loads or power or both; 1..100 steps. The step's active power is
  the sum of its loads plus `power`; its apparent power the sum of the loads' apparent power plus `apparentPower`
  (or `power` alone when `apparentPower` is absent and `power` is 0). The last step holds until the battery is
  exhausted; steps beyond `requiredAutonomy` are listed but not required.
- Conditions: `ambientTemperature` (temperature), `stateOfHealth` (ratio, 0 < x <= 1: the capacity left at end of
  life), `designMargin` (ratio >= 1) are required; `depthOfDischarge` (ratio, 0 < x <= 1) is optional: absent, the
  table's end voltage alone limits the discharge (an assumption line).
- `requiredAutonomy`: time > 0.
- Battery: `id`, optional `name`, `manufacturer`, `model`; `chemistry` lead-acid|lithium-ion|nickel-cadmium|other;
  `cellsPerBlock` integer 1..64; `nominalVoltage` (voltage, per block); optional `ratedCapacity` (charge, per
  block) with `ratedHours` (time, the discharge time of the rating), `ratedEnergy` (energy, per block),
  `discharge` [Table] (0..16), `averageVoltagePerCell` (voltage), `temperatureFactors`, `endVoltagePerCellMin`,
  `floatVoltagePerCell` (voltage), `maxDischargeCurrent`, `maxChargeCurrent` (current, per string of blocks),
  `dischargeTemperatureMin`, `dischargeTemperatureMax` (temperature), `peukertExponent` (ratio, 1 < k <= 2).
- Table: `basis` power|current, `per` block|cell, `endVoltagePerCell` (voltage), `temperature` (temperature),
  `durationUnit` (time unit), `valueUnit` (a power unit for basis power, a current unit for basis current),
  `source`, `points` [[duration, value]] 2..64 with durations strictly increasing and values strictly decreasing,
  all > 0. A table states what one block (or cell) delivers at constant power (or current) for that duration down
  to the end voltage at that temperature.
- temperatureFactors: `source`, `referenceTemperature` (temperature), `points` [[°C, factor]] 2..32 with
  temperatures strictly increasing and factors > 0: available capacity relative to the reference temperature.
- Ups: `id`, optional `name`, `manufacturer`, `model`; `ratedPower` (power); optional `ratedApparentPower`
  (apparent power), `dcNominalVoltage`, `dcVoltageMin` (the end-of-discharge cut-off), `dcVoltageMax` (voltage),
  `efficiency` {`source`, `points` [[output load % of ratedPower, efficiency %]] 1..32, loads strictly increasing,
  efficiencies in (0, 100]} (battery mode), `chargerCurrentMax` (current, total), `maxStrings` integer 1..64,
  `operatingTemperatureMin`, `operatingTemperatureMax` (temperature), `runtimes` [{`battery` ID,
  `blocksPerString`, `strings`, `loadUnit` (power unit), `runtimeUnit` (time unit), `source`, `points`
  [[load, runtime]] 2..64, loads strictly increasing, runtimes strictly decreasing}] (0..8): the manufacturer's
  runtime chart for that battery configuration.
- System: `id`, `ups`, `battery` (IDs of the project), `blocksPerString` integer 1..1000, `strings` integer 1..64.
- Candidates: `ups` (ID), optional `batteries` [IDs] (absent: every project battery), optional `catalog` (catalog
  ID; `--catalog` wins), `maxStrings` integer 1..64 (required).
- `peukertExponent` on a chemistry other than lead-acid or nickel-cadmium, or without `ratedCapacity` and
  `ratedHours`, is refused.

A file that is not UTF-8 JSON (a byte-order mark is accepted), larger than 4 MiB, of another `kind` or `format`, with an unknown key, a missing
required field, a unit outside the table or of the wrong dimension (a step `power` in VA, a capacity in Wh), a
non-finite or out-of-range number, a dangling ID or a repeated ID is refused with exit 2, listing at most 20
problems with their JSON paths.

## Model loads and reconciliation

A step load must be a model object of type `load` or `motor`. Its active power is `activePower`, else `ratedPower`
(a motor's divided by its `efficiency` when present), multiplied by `demandFactor` when present; its apparent power
is `apparentPower`, else the active power divided by `powerFactor` when present. A missing or null value makes it
unknown: the steps using it have unknown power, the run is `incomplete` (exit 3) and the criteria that need it are
`not-evaluated`. A step load that is not in the model or is another type is refused.

With `profile.supply` (a model object of type `source`), the run follows the `feeds` relations from it. A load or
motor fed from the supply that no step lists and `shed` does not name, and a step load not fed from the supply, are
each listed in `messages` and make the run `incomplete`. Every load read, the supply and the `feeds` relations
followed are copied into `inputs` as snapshots; a load added later under the supply does not make an old result
stale (freshness compares snapshots), the next run lists it.

## Engine

Units are converted to W, VA, min, V, A, °C, Ah and Wh. For one system (UPS `U`, battery `B`, `ns` blocks per string,
`np` strings): cells per string `N = ns × cellsPerBlock`.

1. Battery power per step `Pb = P / eta(P / ratedPower)` with `eta` linearly interpolated in the efficiency points;
   outside the points the nearest point is used and the estimate is conditional; without efficiency `eta = 1`,
   conditional.
2. Cut-off per cell `vcut = dcVoltageMin / N`. Table choice among the tables of the preferred basis (power, else
   current): the end voltage is the smallest tabulated one `>= vcut`; when every table ends below `vcut`, the
   highest, conditional; without `dcVoltageMin`, the lowest, conditional. Among those, the highest table temperature
   `<=` ambient, else the lowest.
3. Capacity factor `k = kT × stateOfHealth × depthOfDischarge / designMargin`. `kT = f(ambient) / f(Ttable)` from
   temperatureFactors (linear; outside its points the nearest factor, conditional); without factors `kT = 1`,
   conditional when the ambient is below the table temperature. On the energy and Peukert bases the rated capacity
   is taken at the factors' reference temperature; without factors `kT = 1`, conditional.
4. Capability per block at duration `t`: `c(t)` interpolated log-log between table points (per cell × cellsPerBlock
   for a power table with `per: cell`; a current is the same for a cell and its block). For a current table the step current per string is `Pb / np / (N × v)` with `v =
   averageVoltagePerCell`, else `vcut` (else the table end voltage). Below the shortest tabulated duration `c(t)`
   holds the first point (a note: conservative); beyond the longest it is undefined.
5. Sectional check for the profile truncated at time `tau` (the last step extended as needed), with step loads `L1..Ls`
   per block (`Pb / (ns × np)`, or the string current) and `L0 = 0`: section `s` uses
   `F_s = Σ_{j<=s} (L_j − L_{j−1}) / (k × c(T_js))`, `T_js` the time from the start of step `j` to the end of section
   `s`. The battery carries the profile up to `tau` when `max_s F_s <= 1`.
6. Autonomy: the first `tau` where `max_s F_s > 1`, found by scanning the step boundaries and 64 geometric points up
   to the longest tabulated duration, then bisection to 0.01 min. When no point exceeds 1 within the table, the
   autonomy is at least the longest tabulated duration (a lower bound).
7. Required strings (size-candidates): `F` scales with `1/np`, so `np = ceil(max_s F_s(np = 1) − 1e-9)` at
   `tau = requiredAutonomy`, at least 1; when the requirement lies beyond the longest tabulated duration, at that
   duration (the candidate is then conditional). Sections that end at a step boundary are computed once.
8. Without a table, a battery with `peukertExponent` uses `c(t) = (C/H) × (H/t)^(1/k)` as a current table (k the
   exponent, C the rated capacity, H the rated hours, at any duration): Peukert basis, preliminary. Without either,
   the energy basis: usable energy `ns × np × E × k` with `E = ratedEnergy`, else `nominalVoltage × ratedCapacity`,
   against the cumulative battery energy `Σ Pb × t`: preliminary. Without either, the battery cannot be estimated
   (autonomy `not-evaluated`).

Verdict of `autonomy` (measured autonomy, limit `requiredAutonomy`): table basis and not conditional: pass or fail;
conditional or energy basis (optimistic bounds): fail stays fail, pass becomes unknown; Peukert basis: unknown;
a lower bound (no crossing within the table) passes a requirement within the tabulated durations and is unknown
for one beyond them. The result is `preliminary` when any subject's estimate is conditional (an optimistic bound,
the energy or the Peukert basis). Each conditional cause is one `assumptions` line naming the subject.

## Criteria

| id | measured | limit | not-evaluated when |
|---|---|---|---|
| `autonomy` | autonomy (min) | requiredAutonomy | a load power unknown or no basis |
| `series-voltage` | ns × nominalVoltage (V) | dcNominalVoltage (equal within 0.1 %) | dcNominalVoltage absent |
| `end-voltage-min` | dcVoltageMin / N (V per cell) | endVoltagePerCellMin (>=) | either absent |
| `float-voltage-max` | floatVoltagePerCell × N (V) | dcVoltageMax (<=) | either absent |
| `peak-power` | highest step active power (W) | ratedPower (<=) | a load power unknown |
| `peak-apparent-power` | highest step apparent power (VA) | ratedApparentPower (<=) | either unknown |
| `peak-discharge-current` | Pb,max / np / (N × vcut) (A per string) | maxDischargeCurrent (<=) | dcVoltageMin, maxDischargeCurrent or a power unknown |
| `charger-current` | chargerCurrentMax / np (A per string) | maxChargeCurrent (<=) | either absent |
| `battery-temperature` | ambient (°C) | dischargeTemperatureMin..Max | both absent |
| `ups-temperature` | ambient (°C) | operatingTemperatureMin..Max | both absent |
| `strings-max` | np | U.maxStrings (size: the smaller of candidates.maxStrings and U.maxStrings) (<=) | absent |

A limit criterion that holds only with an assumed efficiency (`peak-discharge-current` with eta taken as 1 or from
outside its curve) is unknown, not pass. estimate-autonomy and compare evaluate all criteria; check-constraints all but `autonomy`; size-candidates all of
them at the required strings.

## size-candidates

Candidates are the listed project batteries and, with a catalog, every catalog item whose family category is
`battery` (after the catalog normaliser; a `capacitor` or any other category is never a candidate). `ns =
dcNominalVoltage / nominalVoltage` must be an integer within 1e-6, else the candidate is eliminated by
`series-voltage` (whatever the 0.1 % tolerance of that criterion would allow); without `dcNominalVoltage` on the UPS size-candidates is refused. The required strings follow
engine step 7 (energy and Peukert bases solve the same inequality); more than the smaller of `candidates.maxStrings` and
the UPS `maxStrings` eliminates by `strings-max`. A candidate with any failed criterion at its required strings is `eliminated`, the first failed
criterion is its reason; one that was conditional, used extracted catalog values or whose required strings are
unknown is `conditional`; the others are `eligible`. Order: eligible, conditional, eliminated; then fewer blocks
(`ns × np`), then lower installed nominal energy, then ID.

Catalog battery item mapping (values with status `confirmed`; `extracted` values, and values without a status,
are used and make the candidate conditional; null values, values of another type, values outside the project
reader's bounds and values whose source is not a source of the catalog are set aside with one message per item; units by dimension, with the spellings VERA's catalog
reader accepts): `nominalVoltage`, `cellsPerBlock` (ratio, or the attribute
of that name), attribute `chemistry` (else `other`), `ratedCapacity` with condition `duration` (rated hours),
`ratedEnergy`, `dischargePower` (power basis) and `dischargeCurrent` (current basis) per block with conditions
`duration`, `endVoltagePerCell` and `temperature` (each table = one end voltage and temperature, at least 2
points), `capacityFactor` with conditions `temperature` and `referenceTemperature`, `endVoltagePerCellMin`,
`floatVoltagePerCell`, `averageVoltagePerCell`, `maxDischargeCurrent`, `maxChargeCurrent`,
`dischargeTemperatureMin`, `dischargeTemperatureMax`, `peukertExponent`. Each parameter's catalog source becomes a
result source. The candidate ID is the item ID, its name the order code.

## Result mapping

`producer` {plugin `battery-ups-sizing`, operation, engine {name `ups-sizing`, version}}, `method` {id `sectional-1`,
title "Sectional sizing on manufacturer discharge tables", reference "sectional method of IEEE 485 / IEEE 1184"},
`model` and `inputs` as above (null and empty when no model was read), `catalog` {id, version} or null, `files` the
project and the catalog with SHA-256, `sources` the cited sources (title, revision), `conditions` ambient, state of
health, design margin, depth of discharge, required autonomy; `intermediate` per subject (system or candidate):
Peak load power (W), Peak apparent power (VA), Load energy (Wh, over the required autonomy), Battery energy (Wh),
Conversion losses (Wh), Peak battery power (W), Installed nominal energy (Wh), Usable energy to cut-off (Wh,
battery energy over the autonomy), Peak battery capability (W, `c` at the shortest tabulated duration × blocks ×
`k`), Autonomy (min), Capacity use at the requirement (%, `max F × 100`), Strings required (size), Manufacturer
runtime (min) and Deviation from manufacturer runtime (%); `criteria` as above; `summary` one row per subject
(Autonomy min, Required min, Strings, Blocks, Peak W, Basis, Outcome); `messages` reconciliation, the steps
beyond the requirement and truncation notes. Lists are cut at 2000 entries and the summary at 500 rows, each with a message; a run that would record more
than 1000 model snapshots is refused before the calculation.

Manufacturer runtime: when the UPS has a runtime chart for the system's battery, blocks per string and strings, and
the profile has one step, the chart is interpolated log-log at the step's load power; outside the chart it is not
reported. Deviation = (autonomy − manufacturer runtime) / manufacturer runtime.

`report.md`: title, status, preliminary statement, conditions, summary table, criteria table, assumptions,
messages, sources.

## Examples

- Table per block at 25 °C to 1.75 V/cell: 15 min 300 W, 30 min 180 W. A 1 kW load, eta 0.9, 4 blocks, 1 string, k =
  1: 277.8 W per block; log-log between the points gives 15 × 2^(ln(277.8/300)/ln(180/300)) = 16.6 min.
- 12 V blocks (6 cells) on a 384 V UPS: ns = 32; dcVoltageMin 307 V gives vcut 1.60 V/cell, so the 1.60 V table
  applies; endVoltagePerCellMin 1.65 V fails `end-voltage-min`.
- A battery with only ratedCapacity 100 Ah, 12 V: energy basis; 32 × 1 × 1200 Wh × k against the profile;
  preliminary, a pass is unknown.

## Acceptance

tests/plugins/battery-ups-sizing.test.ts passes with VERA_UPS_PYTHON on Windows and on Linux (WSL); constant and
variable profiles match an independent calculation in the test within 0.5 %; results pass the core result check.
