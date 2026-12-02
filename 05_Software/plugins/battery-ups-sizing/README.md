# battery-ups-sizing

UPS and battery autonomy, offline and on the Python standard library: load profile from the electrical model,
autonomy from manufacturer discharge tables with the sectional method, limit checks, candidate sizing from the project
or an industrial catalog, and comparison. Contract: spec `.agentic/specs/REQ-DATA-1f9962ef.md`; results follow the
electrical result format of `REQ-DATA-06c0bd54`; catalog batteries the battery vocabulary of `REQ-DATA-d7e27def`.

## Program

`ups-sizing` - `scripts/ups_sizing.py`, a PEP 723 script (Python >= 3.12, no dependencies) over
`scripts/ups_sizing_support/`: `project.py` (strict project reader, units by dimension from `units.py`), `loads.py`
(model loads, supply reconciliation, snapshots), `profile.py` (steps), `tables.py` (table choice, log-log reading,
efficiency, temperature factor), `engine.py` (sectional method, autonomy, Peukert and energy fallbacks, verdict),
`constraints.py` (criteria), `catalog.py` (battery items), `candidates.py` (sizing and ranking), `result.py`,
`report.py`, `cli.py`. `workspace.py` is a byte-identical copy of the shared path rules; a test compares it.

| Operation | Writes |
|---|---|
| `validate-profile --project <f>` | nothing |
| `estimate-autonomy --project <f> [--system <id> ...]` | `electrical-automation-results/<run-id>/` |
| `check-constraints --project <f> [--system <id> ...]` | run folder |
| `size-candidates --project <f> [--catalog <id>]` | run folder |
| `compare --project <f> --system <id> --system <id> ...` | run folder |
| `report --run <folder>` | nothing |

A run folder holds `result.json` (a format 1 `vera-electrical-result`, producer `battery-ups-sizing`) and
`report.md`. Exit codes: 0 completed, 2 refused, 3 incomplete (a load power unknown or the profile not reconciled
with the supply), 4 error.

## Engine

Battery power per step = load / UPS efficiency; the table is chosen by the UPS cut-off per cell and the ambient;
capacity factor = temperature factor × state of health × depth of discharge / design margin. Section s of the profile
needs Σ (L_j − L_j−1) / (k · c(T_js)) ≤ 1, with c read log-log from the table and never beyond its longest duration.
Required strings follow from the linearity in 1/strings. Missing data use the optimistic bound and make the result
preliminary: a pass becomes unknown, a fail stays.

## Evidence (2026-12-01)

- Manufacturer runtime: the Vertiv Liebert GXT4-1500RT230B user guide (SLI-23202 rev 4, table 9.5, 25 °C, ±5 %)
  against ups-sizing on the CSB HR1234W W-per-block table (RA240531), one of the batteries the guide lists, with an
  assumed 1.67 V/cell cut-off and 88 % efficiency (neither is published): 16 points from 20 to 100 % load, internal
  battery and 3 strings, from -16.5 % to +3.7 % (mean 10.5 %); shorter than published except +3 to +4 % at 90-100 % load;
  loads beyond the table's 90 min reported as a lower bound, never a pass.
- Linux: the test suite passes on WSL Ubuntu 24.04 with Python 3.12.3. Native Ubuntu is not yet run.
- Live VERA session (ChatGPT): from synthetic datasheet extracts and the electrical model the agent wrote the project
  with the UPS supply and the cooling shed, sized both batteries, chose 1 string of 32 x 12 V 55 Ah (83.8 min against
  15 min, checked by hand) and, after a load change through `electrical_model_change`, listed both runs stale.

## Tests

`tests/plugins/battery-ups-sizing.test.ts`. The helper suite runs with `VERA_UPS_PYTHON` set to a Python 3.12 or
later; the expected values come from an independent log-log and sectional calculation in the test, and
`tests/support/fuzz-ups.py` replaces every project and catalog value with a wrong type or range and fails on any
exit 4.
