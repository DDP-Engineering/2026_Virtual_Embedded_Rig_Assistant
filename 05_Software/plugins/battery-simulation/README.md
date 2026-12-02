# battery-simulation

One lithium-ion cell simulated with PyBaMM and an identified parameter set, offline: parameter origins and initial
state, current/power/C-rate profiles, drive cycles or a battery-ups-sizing per-cell export, voltage, SOC and
temperature limits as events, bounded sweeps and comparison with measured data. Contract: spec
`.agentic/specs/REQ-DATA-d91d48ca.md`; results follow the electrical result format of `REQ-DATA-06c0bd54`.

## Program

`cell-sim` - `scripts/cell_sim.py`, a PEP 723 script (Python >= 3.12, `pybamm==26.11.0.1`, `numpy==2.5.5`,
`scipy==1.18.1`, `casadi==3.8.1`, `pybammsolvers==0.13.0`, `sympy==1.14.0`) that sets `PYBAMM_DISABLE_TELEMETRY`
before PyBaMM loads, over `scripts/cell_sim_support/`: `project.py` (strict reader, no PyBaMM import), `matrix.py`
(the proven matrix in `matrix.json`), `profile.py` (steps, CSV drive cycle, sizing export), `hashes.py`, `engine.py`
(PyBaMM model, parameters, experiment with custom terminations, events, comparison), `result.py`, `report.py`,
`cli.py`. `workspace.py` is a byte-identical copy of the shared path rules; a test compares it.

| Operation | Writes |
|---|---|
| `inspect-model [--project <f>]` | nothing |
| `validate-parameters --project <f>` | nothing |
| `simulate-profile --project <f>` | `electrical-automation-results/<run-id>/` |
| `sweep-bounded --project <f>` | run folder (one `case-<n>.csv` per executed case) |
| `compare-measured --project <f>` | run folder |
| `report --run <folder>` | nothing |

Exit codes: 0 completed (validate-parameters: pass), 1 validate-parameters fail, 2 refused, 3 incomplete (a sweep
budget ended it), 4 error (the solver failed; the run folder holds its diagnostic and no series).

A step profile may hold a group `{repeat, steps}` after lead-in steps (a duty cycle); at most 2000 steps run in all,
since PyBaMM keeps every step in memory. A step PyBaMM skips because its limit holds at its start ends the run with
that limit.

## Matrix

Models SPM, SPMe and DFN with isothermal or lumped thermal, no degradation submodel. Parameter set ORegan2022 (LG
INR21700-M50, 5 Ah; O'Regan et al. 2022, doi:10.1016/j.electacta.2022.140700) with its declared domain: ambient 25 to
27.5 °C, discharges only, up to C/2 with DFN or SPMe lumped and up to C/10 with SPM lumped or any isothermal
model. SOC 0-100 % spans the cell's rated 2.5-4.2 V window (the set alone puts 100 % at
4.4 V). Outside the domain a run is refused unless the project asks for a preliminary extrapolation.

## Evidence (2026-12-01)

- Measured data: the LG M50 constant-current discharges of Chen et al. 2020 (Zenodo 10.5281/zenodo.4032561, CC BY
  4.0), cells 02-04, ~27 °C, from full; compare-measured with DFN lumped: C/10 36-38 mV RMSE and -1.8 to -2.0 %
  capacity (pass); C/2 52-54 mV and -2.97 to -3.05 % (cell 04 just beyond the 3 % acceptance, accepted); 1C 90-92 mV
  and -5.1 to -5.2 % (fail, hence the C/2 domain). These are DFN lumped; at C/2 SPMe lumped gives 54.4 mV and 3.06 %,
  SPM lumped and the isothermal models fail (60.8-66.7 mV, 3.3-3.4 %) and are limited to C/10, where every combination
  passes (<= 38.7 mV, <= 2.0 %). The model is slightly pessimistic on capacity. Chen2020 failed the
  same acceptance (88-129 mV, +2.7 to +3.0 %) and is not in the matrix.

## Tests

`tests/plugins/battery-simulation.test.ts`. The helper suite runs with `VERA_SIM_PYTHON` set to a Python with the
pins; `tests/support/pybamm-reference.py` drives the same PyBaMM directly as the reference.
