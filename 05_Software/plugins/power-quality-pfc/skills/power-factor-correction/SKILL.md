---
name: power-factor-correction
description: Size reactive power compensation at a board - import a power analyser or energy meter export, or use a current network result, state the target, pick cited capacitors, detuned reactors, contactors and protection, run power_quality and explain displacement versus total power factor, the need, the fixed or automatic bank, overcompensation, equipment and resonance. Use when asked about power factor correction, cos phi, kvar, capacitor banks, detuned reactors, harmonics with capacitors or tariff penalties for reactive energy.
---

The host tool `power_quality` evaluates and stores a result; it never changes the model, switches no step and sets
no regulator. It reads an optional current `electrical_network` result, a measurement file and an industrial catalog.
What the request or the data leave open gets a default that the result lists under its assumptions: read them back
to the user instead of asking first.

## 1. The data at the board

- A measurement file, a current network result, or both. Without a network result the fault level comes from
  `shortCircuitPower` when the user states it (for example `{"value": 20, "unit": "MVA"}`), else from the supplying
  transformer's `apparentPower` and `impedanceVoltage` in the model (Ssc = Sn / uk, an assumption in the result).
- A current network result (`electrical_model {"view": "results"}`, the newest `electrical-network` result whose
  freshness is `current`, skill `network-sizing`) adds the board's P and Q per scenario and the maximum and minimum
  fault levels.

## 2. Import the measurements

Keep the analyser or meter export as `electrical-automation-measurements/<id>.csv` unchanged and write
`<id>.json` next to it (approved write). `id` is the file name without `.json`; every field below except `origin`,
`conventions` and `frequency` is required:

```json
{"kind": "vera-power-measurements", "format": 1, "id": "mdb-week-48", "title": "MDB analyser export, week 48",
 "origin": "measured", "source": {"title": "PQ analyser export of the main board", "license": "own measurement"},
 "board": "brd-mdb", "interval": {"value": 15, "unit": "min"}, "nominalVoltage": {"value": 400, "unit": "V"},
 "csv": "mdb-week-48.csv",
 "columns": [{"name": "Datum", "quantity": "date"}, {"name": "Uhrzeit", "quantity": "time"},
             {"name": "P [kW]", "quantity": "activePower", "unit": "kW"},
             {"name": "Q [kvar]", "quantity": "reactivePower", "unit": "kvar"},
             {"name": "U5 [%]", "quantity": "harmonicVoltage", "order": 5, "unit": "%"}]}
```

`columns` is a list in any order of the export, the time column first: `time` (date and time in one cell), or `date`
followed by `time` when the export splits them; neither takes a unit. The other quantities are `activePower`,
`reactivePower`, `apparentPower`, `voltage`, `current`, `powerFactor`, `displacementFactor`, `thdCurrent`,
`thdVoltage`, and `harmonicCurrent` / `harmonicVoltage` with their `order`; `name` is the CSV header text and `unit`
the export's unit (kW, kvar, kVA, V, A, %, 1 for a factor, or kWh, kvarh, kVAh per interval for meter data). The
import finds the header line, detects `;`, tab or `,`, reads decimal commas, quoted or padded cells, ISO or local
times and `---`/`NaN` as missing, and skips undeclared columns; each of these is a message in the result.

`origin` (default `measured`; `fictional` for made-up data), `source.license`, `frequency` (default 50 Hz) and the
`conventions` (defaults: load, inductive Q positive, unsigned power factor, Q not declared fundamental) are optional.
Set `conventions.reactive` to `fundamental` when the analyser documents Q1; otherwise Q is read as Q1 with a
warning (with harmonics a non-active Q overstates the need). Keep a third-party set's licence and attribution in
`source`.

## 3. Ask only what changes the answer

- `targetPowerFactor` (displacement, lagging): from the tariff; ask when the user has not said it.
- `maxSteps` of the regulator and `harmonicGeneratorPower` (kVA of the drives, rectifiers and other non-linear loads)
  when known; `totalPowerFactorMin` only when the tariff bills the total power factor.
- `voltageTolerance` (default 10 %), `resonanceMargin` (default 0.1 of the order) and `harmonicThreshold` (default
  0.5 % of the fundamental) need no question; pass them when the user states other values.

## 4. Pick catalog items and run

`industrial_catalog` items of categories `capacitor`, `detuned-reactor`, `capacitor-contactor` and the step
protection; a capacitor with a reactor needs a cited `detuned step` table of the manufacturer for its output. Call
`power_quality` with 1..4 step candidates (items by item ID or order code), then explain:

- per scenario: P, Q1, displacement factor and total power factor, the need and both factors after compensation -
  capacitors correct the displacement part only;
- why the bank is fixed or automatic (overcompensation at the lightest load, the 15 % rule), the steps, the share of
  measured intervals a step cannot reach (at most 1 % passes) and the control-logic proposal;
- per step candidate the open or failing checks (output, voltage, harmonic duty, non-linear share, configuration,
  resonance, contactor, protection, inrush) and what data would close them;
- the assumptions the result lists, and the limits: no filter design, no switching transients, no full
  power-quality report.

It is preliminary engineering support: no verified design and no conformity statement.
