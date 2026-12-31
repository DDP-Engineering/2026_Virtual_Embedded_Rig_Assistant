<!--
SPDX-FileCopyrightText: 2026 DDP Engineering
SPDX-License-Identifier: LicenseRef-PolyForm-Noncommercial-1.0.0
-->

# REQ-DATA-d91d48ca — Cell simulation project format 1, parameter matrix and the battery-simulation result

## Behavior

The plugin `battery-simulation` (ecosystem `electrical`) ships the program `cell-sim`, a PEP 723 script on PyBaMM
26.11.0.1 (pins: pybamm 26.11.0.1, numpy 2.5.5, scipy 1.18.1, casadi 3.8.1, pybammsolvers 0.13.0, sympy 1.14.0). It
sets `PYBAMM_DISABLE_TELEMETRY=true` before importing PyBaMM, never calls a PyBaMM data loader and uses no network.
It reads one simulation project file, a profile CSV or a battery-ups-sizing export it names, and for
compare-measured a measured CSV. It writes only a new run folder `<results-dir>/<run-id>/` (default
`electrical-automation-results`) holding `result.json` (a format 1 `vera-electrical-result`), `series.csv` (or
`case-<n>.csv` per sweep case) and `report.md`. It never writes its inputs, commands no device and makes no ageing or
lifetime claim. A parameter set models the cell of its citation, not any cell of the same chemistry; every result
says so.

Operations and exit codes (0 completed, validate-parameters: pass; 1 validate-parameters fail; 2 refused, nothing
written; 3 incomplete: a sweep case was not run (budget) or failed; 4 error: the solver failed, with its diagnostic in
the run folder, or an internal error):

| Operation | Options | Writes |
|---|---|---|
| `inspect-model` | `[--project <file>]` | nothing; prints the matrix, and for a project its model and hashes |
| `validate-parameters` | `--project <file>` | nothing; prints the resolved parameters' origins and the checks |
| `simulate-profile` | `--project <file>` | run folder |
| `sweep-bounded` | `--project <file>` (needs `sweep`) | run folder |
| `compare-measured` | `--project <file>` (needs `measured`) | run folder |
| `report` | `--run <run folder>` | nothing; prints Markdown |

Writing operations take `--results-dir <dir>` and `--run-id <id>`; an existing run folder is refused. The folder is
created only after the calculation finished and the result is serialised, so a run stopped during its calculation
leaves no folder. Paths stay inside the working directory (anywhere a file tool reaches in Bypass); the results
directory never lies in `.vera`.

## Matrix

The plugin ships `matrix.json` (format 1): models `SPM`, `SPMe`, `DFN` (PyBaMM `lithium_ion`), thermal options
`isothermal` and `lumped`, no degradation submodel, and the parameter sets proven for this delivery, each with
`id` (the PyBaMM set name), `cell` (manufacturer, model, chemistry, format, nominal capacity), `citation` (authors,
title, journal, year, DOI), `voltage` (the cell's rated window: SOC 0-100 % spans it), `domain` (`temperatureMin`,
`temperatureMax` in °C, `cRateMax` (the highest of the per-model limits, for display), `cRateByModel` {"<model>/<thermal>": discharge C-rate} and `basis`, the
measured evidence) and `validation` (per rate: RMSE and capacity ranges and the verdict). A set or option outside
the matrix is refused. `Nominal cell capacity [A.h]`, the ambient and initial temperatures and the four window
parameters (open-circuit voltages at 0 and 100 % SOC, both cut-offs) belong to the matrix and the conditions: an
override or a `parameter:` sweep of one of them is refused.

## Simulation project file

```json
{
  "kind": "vera-cell-simulation",
  "format": 1,
  "id": "sim-ups-cells",
  "title": "UPS cell check",
  "sources": [{ "id": "src-override", "kind": "measurement", "title": "..." }],
  "model": { "type": "DFN", "thermal": "lumped" },
  "parameters": { "set": "ORegan2022", "overrides": [{ "name": "Total heat transfer coefficient [W.m-2.K-1]",
    "value": 15, "source": { "id": "src-override" } }] },
  "initialSoc": { "value": 100, "unit": "%" },
  "conditions": { "ambientTemperature": { "value": 25, "unit": "°C" } },
  "limits": { "voltageMin": { "value": 2.8, "unit": "V" }, "socMin": { "value": 10, "unit": "%" },
    "temperatureMax": { "value": 60, "unit": "°C" } },
  "profile": { "steps": [ { "mode": "power", "value": { "value": 5, "unit": "W" },
    "duration": { "value": 15, "unit": "min" } } ] },
  "extrapolate": false,
  "sweep": { "variable": "ambientTemperature", "values": [25, 26, 27], "maxCases": 10, "maxSeconds": 600 },
  "measured": { "path": "data/m50-1c.csv", "timeUnit": "s", "source": { "id": "src-data" }, "conditions": "...",
    "tolerance": { "voltageRmse": { "value": 50, "unit": "mV" }, "capacity": { "value": 3, "unit": "%" } } }
}
```

- `id`, source IDs: electrical IDs. Quantities `{value, unit}` from the electrical unit table and of the field's
  dimension (`mV` for the voltage tolerance). Sources as in the electrical model; an override and `measured` cite one.
- `model.type` and `model.thermal` from the matrix; `parameters.set` a matrix set; `overrides` (0..50): `name` an
  existing parameter of the set whose value is a number, `value` finite with the sign of the set's value, `source`.
- `initialSoc` 0..100 %; `conditions.ambientTemperature` (also the initial temperature).
- `limits` (optional): `voltageMin` not below the set's lower cut-off (default that cut-off), `voltageMax` not above
  the upper cut-off, `socMin` 0..100 %, `temperatureMax` (lumped only, else refused).
- `profile`, one of: `steps` (1..100: `mode` current|power|c-rate|rest, `value` (A, W or ratio 1; positive =
  discharge; absent for rest), `duration` (time)); an entry may instead be a group {`repeat` 1..2000, `steps` 1..100
  steps}: a duty cycle run that many times in a row, after any lead-in steps (no group inside a group); at most 2000
  steps run in all, repeats included (PyBaMM keeps every step in memory: about 0.7 MB per DFN step); `csv` {`path`, `quantity` current|power, `timeUnit` s|min|h}: a
  file with a header `time,value` (2..100000 rows, time strictly increasing from 0, finite values), read as a drive
  cycle; `sizingExport` {`run`: a battery-ups-sizing export run folder, `parallelCells` 1..1000 (cells in parallel at
  each series position of a block, default 1)}: its `profile.csv` steps, divided by `parallelCells`, and its identity
  and conditions (see below). Values are per cell.
- `sweep` (sweep-bounded): `variable` ambientTemperature (°C) | initialSoc (%) | profileScale (1) |
  `parameter:<name>` (an existing numeric parameter), `values` 1..20 numbers, `maxCases` 1..50, `maxSeconds` 1..3600.
- `measured` (compare-measured): a CSV `time,current,voltage` (A positive = discharge, V), `timeUnit`, `source`,
  `conditions` (text), `tolerance` {`voltageRmse` (voltage), `capacity` (%)}; the simulation follows the measured
  current as a drive cycle from `initialSoc`; when the measurement ended within 50 mV of `voltageMin`, the last
current continues so that the capacities to the cut-off are compared in both directions.

A file that is not UTF-8 JSON (a byte-order mark is accepted), larger than 4 MiB, of another kind or format, with an unknown key, a missing field, a
unit of the wrong dimension, an out-of-range number, a parameter the set does not have, or a combination outside the
matrix is refused with exit 2 and at most 20 problems with their JSON paths.

## Domain

The domain check compares the ambient with the set's temperature range and the profile's highest discharge rate
(current / nominal capacity; for power, power / (nominal capacity × lower cut-off), a conservative bound) with
the `cRateByModel` limit of the project's model and thermal option (1 % above it still counts as inside: measured
currents carry noise); any charging step or negative drive value is outside the domain (proven on discharges only).
Outside it the run is refused (exit 2) naming the bound; with `extrapolate: true` it runs, the result is
`preliminary` and a `parameter-domain` criterion is `fail` with the bound. An initial SOC at or below `socMin` is
refused; an initial state from which PyBaMM cannot start the first step is a solver error (status error).

## Engine

The model is `pybamm.lithium_ion.<type>(options={"thermal": thermal})`; parameters are the set's values, then the
matrix voltage window (open-circuit voltages at 0 and 100 % SOC and both cut-offs, so SOC spans the cell's rated
window), then the overrides, with `Ambient temperature [K]` and `Initial temperature [K]` from the ambient. Steps become one PyBaMM
experiment: current, power and C-rate steps for their duration, rest steps, groups expanded; a CSV is one drive-cycle step (current
or power). Discharge and rest steps terminate at `voltageMin` and `socMin`, charging steps at `voltageMax`, and every
step at `temperatureMax`, through terminations. SOC = initialSoc − discharged capacity / nominal capacity. The solver is
PyBaMM's default for the experiment; its failure is caught. Hashes: the model hash is SHA-256 of the canonical JSON of
{type, thermal, pybamm version}; the parameter hash of the sorted resolved scalar parameters (functions by their
name); the profile hash of the expanded steps or of the CSV file bytes.

PyBaMM skips a step whose termination already holds at its start (a burst whose instant voltage drop crosses
`voltageMin`) and runs the next one; such a skip ends the run before that step with the limit that held (`voltage-max`
for a charge; `soc-min` or `temperature-max` when the cell is at them; else `voltage-min`), and the diagnostic names
the step.

Events: `profile-end` (every step ran), `voltage-min`, `voltage-max`, `soc-min`, `temperature-max`, `model-event`
(a PyBaMM model event other than a declared limit; never counted as the profile's end), or `solver-error`.

## Result mapping

`producer` {plugin `battery-simulation`, operation, engine {name `PyBaMM`, version}}, `method` {id `pybamm-li-ion-1`,
title "<type>, <thermal> thermal, <set>", reference the set's citation}, `model` null, `inputs` [], `files` the
project, the profile CSV or export files and the measured CSV with SHA-256, `sources` the set's citation, the
overrides' sources and the measured data source, `conditions` model, thermal, set, ambient, initial SOC, model hash,
parameter hash, profile hash, PyBaMM version; `intermediate` (subject = project ID, or the case ID `case-<n>` of a
sweep): end time (min), discharged capacity (Ah), delivered energy (Wh), minimum voltage (V), end SOC (%), maximum
cell temperature (°C, lumped only), solve time (s); `criteria`: `profile-completed` (pass when the event is
`profile-end`, fail on a limit event), `voltage-min`, `soc-min`, `temperature-max` (measured against the limit; not
evaluated without one or when isothermal), `parameter-domain`, `solver` (fail with the diagnostic), and for
compare-measured `voltage-rmse` and `capacity-difference` against the tolerance; `messages` the events and solver
diagnostics; `assumptions` the per-cell and identical-cell assumption, the set's scope, the SOC window and, for a
sizing export, the identity of the simulated cell and the export's own preliminary assumptions (a preliminary export
makes the result preliminary). Status `completed`,
`incomplete` (a sweep case not run or failed) or `error` (solver failure, or every sweep case failed; no series written).
In a sweep each case runs in a child process that is stopped when `maxSeconds` runs out; that case is listed as not
run. compare-measured taken to the cut-off marks `profile-completed` not-evaluated.

`series.csv`: `time_s,current_a,voltage_v,power_w,soc_pct,discharged_ah` and, when lumped, `temperature_c`; one row
per solver output point. compare-measured adds `measured_voltage_v`, the measured voltage
interpolated at each output point up to the last measured time.

## battery-ups-sizing export

`ups-sizing export-cell-profile --project <f> --system <id>` writes a run folder with `result.json` (operation
export-cell-profile, the same model inputs and files as estimate-autonomy), `profile.csv` (`duration_min,power_w,
label`: per step up to the required autonomy, battery power after UPS efficiency divided by the cells per string and
the strings) and `report.md`; `conditions` hold the battery ID, chemistry, cells per block, blocks per string,
strings, ambient and required autonomy. A step with unknown power is refused; labels are written without commas or quotes. battery-simulation refuses an
export whose chemistry is not `lithium-ion`, whose `conditions` is not an object, or whose steps do not sum
to the exported required autonomy, ignores a condition that is not a result condition, and takes the ambient from it when the project gives none (-40..80 °C).

## Examples

- ORegan2022 (LG M50, 5 Ah), DFN, lumped, ~27 °C, C/2 from 100 % (4.2 V): stops at 2.5 V near 4.78 Ah against
  4.92 Ah measured (`voltage-min` event, `profile-completed` fail when the profile asked for more).
- `initialSoc` 120 % is refused before solving; an override named `Electrode width [mm]` that the set lacks is refused.
- A sweep of ambients 5, 25, 40 °C with `extrapolate: true` and `maxCases` 2 writes 2 cases, lists the third as not run, status incomplete.

## Acceptance

tests/plugins/battery-simulation.test.ts passes with VERA_SIM_PYTHON on Windows and on Linux (WSL); the measured
comparison passes its declared tolerance; results pass the core result check.
