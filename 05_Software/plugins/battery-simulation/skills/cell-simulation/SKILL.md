---
name: cell-simulation
description: Simulate a lithium-ion cell with the battery-simulation plugin (PyBaMM) - write the simulation project, check the parameters and the initial state, simulate a current, power or C-rate profile or the per-cell profile exported by battery-ups-sizing, stop at voltage, SOC or temperature limits, sweep within budgets and compare with a measured discharge. Use when the user asks how a cell's voltage, SOC or temperature evolve over a load profile, whether a sized battery's cells stay within their limits, or how well the model matches measured data.
---

Use `run_program` with program `cell-sim`. Everything is offline: PyBaMM telemetry is off, nothing is downloaded,
inputs are only read, and each run writes a new folder under `electrical-automation-results/`.

## 1. What the model can stand for

`cell-sim inspect-model` lists the proven matrix: models SPM, SPMe, DFN; thermal isothermal or lumped; and the
parameter sets with their cell, citation and declared domain (ambient range, highest discharge rate). A set models the
cell of its citation only (ORegan2022 = LG M50 21700, 5 Ah; proven at about 25-27.5 °C, up to C/2 with DFN or SPMe lumped and up to C/10
with SPM or isothermal models, on discharges only; SOC on 2.5-4.2 V) - never present it as a model of another cell of the same
chemistry. Outside the domain a run is refused; set `"extrapolate": true` only when the user accepts a preliminary
extrapolation, and say so. There is no ageing model: never claim cycle life or lifetime.

## 2. The project file

`{"kind": "vera-cell-simulation", "format": 1, "id": "sim-...", "title"?, "sources"?: [{id "src-...", kind, title}],
"model": {"type": "SPM"|"SPMe"|"DFN", "thermal": "isothermal"|"lumped"}, "parameters": {"set": "ORegan2022",
"overrides"?: [{name (an existing numeric parameter, e.g. "Total heat transfer coefficient [W.m-2.K-1]"), value,
source: {id}}]}, "initialSoc": {value, "%"}, "conditions"?: {"ambientTemperature": {value, "°C"}}, "limits"?:
{voltageMin, voltageMax, socMin, temperatureMax (lumped only)}, "profile": {"steps": [{mode current|power|c-rate|rest,
value (A, W or 1; positive = discharge), duration} | {repeat, steps: [...]}]} | {"csv": {path, quantity current|power, timeUnit s|min|h}} |
{"sizingExport": {"run": "electrical-automation-results/<export run>"}}, "extrapolate"?: false, "sweep"?: {variable
ambientTemperature|initialSoc|profileScale|parameter:<name>, values, maxCases, maxSeconds}, "measured"?: {path (CSV
time,current,voltage), timeUnit, source, conditions, tolerance: {voltageRmse, capacity}}}`. Values are per cell;
every value, duration, limit and tolerance is a quantity `{"value": 1.2, "unit": "A"}`, never a bare number.

A duty cycle (an IoT node's wake, radio burst and sleep) is a group `{"repeat": n, "steps": [wake, burst, sleep]}`
in `steps`; at most 2000 steps run in all. For a runtime of weeks, put one lead-in step at the cycle's average current
for a little less than the expected runtime (capacity / average current), then the group repeated for the rest: the
run stops at the first limit, so the end time is the runtime and the minimum voltage the last burst's. A burst that
cannot start above voltageMin also ends the run (`voltage-min`, the diagnostic names the step). Do not generate
steps or CSV rows with a shell command.

From a battery-ups-sizing project: run `ups-sizing export-cell-profile --project <sizing.json> --system <id>` and
name that run folder under `profile.sizingExport` with `parallelCells` = the cells in parallel at each series
position of a block (8 for a 14S8P module); only lithium-ion batteries can be simulated, the export's ambient is
used when the project gives none, and each cell of the sized battery is simulated as the set's cell - say so.

## 3. Operations

- `cell-sim validate-parameters --project p.json`: parameter origins, the initial voltage against the cut-offs and
  the domain check; exit 1 names the failed check.
- `simulate-profile --project p.json`: series.csv (time, current, voltage, power, SOC, discharged Ah, temperature when
  lumped), the event that ended the run (profile-end, voltage-min, voltage-max, soc-min, temperature-max, or model-event:
another PyBaMM event, never a completed profile) and the
  solver diagnostics. Exit 4 means PyBaMM failed: report its diagnostic, never a result.
- `sweep-bounded --project p.json`: one case per sweep value until maxCases or maxSeconds; exit 3 lists cases not run.
- `compare-measured --project p.json`: voltage RMSE and capacity difference against the declared tolerances.
- `report --run electrical-automation-results/<run-id>`: the Markdown report.

## 4. Reporting

Quote the model, set, ambient, initial SOC and run ID with every number. A `profile-completed` fail means a limit
stopped the cell before the profile ended - say which. `preliminary: true` means extrapolation outside the declared
domain. A result listed stale by `electrical_model` view results was computed from an older project, profile or
measured file: run it again. This plugin commands no cell or BMS.
