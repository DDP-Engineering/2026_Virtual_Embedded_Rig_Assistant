# photovoltaic-design

Photovoltaic yield with pvlib, offline: weather checks, DC/AC power and clipping per interval, string and inverter
limits from datasheet values, configuration comparison and load matching with the electrical model. Contract: spec
`.agentic/specs/REQ-DATA-0bd14a9e.md`; results follow the electrical result format of `REQ-DATA-06c0bd54`.

## Program

`pv-design` - `scripts/pv_design.py`, a PEP 723 script (Python >= 3.12, `pvlib==0.16.1`, `pandas==3.1.2`,
`numpy==2.5.5`) over `scripts/photovoltaic_design/`: `project.py` (strict project reader), `weather.py` (EPW, PVGIS
TMY JSON, CSV; regular UTC grid, gaps, timing checks), `engine.py` (pvlib chain), `limits.py` (string and inverter
criteria), `loads.py` (electrical model loads and profiles), `result.py` (run folder and result document),
`report.py` (Markdown), `cli.py`. `workspace.py` is a byte-identical copy of the shared path rules; a test compares it.

| Operation | Writes |
|---|---|
| `validate-site-data --project <f>` | nothing |
| `simulate-yield --project <f>` | `electrical-automation-results/<run-id>/` |
| `compare-configurations --project <f> --project <f> ...` | run folder |
| `match-load-profile --project <f>` | run folder |
| `report --run <folder>` | nothing |

A run folder holds `result.json` (a format 1 `vera-electrical-result`, producer `photovoltaic-design`), `series.csv`
(one row per interval) and `report.md`. Exit codes: 0 completed (validate: pass), 1 validate fail, 2 refused,
3 incomplete (validate: unknown, no daylight data), 4 error.

## Engine

Solar position (NREL SPA), Perez/Hay-Davies/isotropic transposition, ASHRAE IAM on the beam, SAPM cell temperature by
mounting, PVWatts DC with the PVWatts loss components and the PVWatts inverter clipped at its AC power. Time stamps
are placed by their interval label; the sun position is computed at interval centers. Gaps stay unknown. Results
list the AC and DC energy per calendar month of the site's local time. The Vmp limit checks move Vmp with
gammaPmax - alphaIsc, not betaVoc.

## Evidence (2026-12-01)

- Independent engine: PVGIS v5.3 PVcalc for Bucharest (SARAH3 2005-2023, 1 kWp, 30 degrees south, 14 % loss) gives
  1291.6 kWh/kWp and 1653.6 kWh/m² in plane; pv-design on the PVGIS TMY of the same site gives 1327.9 kWh/kWp
  (+2.8 %) and 1647.1 kWh/m² (-0.4 %). PVGIS also models horizon shading and spectrum.
- Linux: the test suite passes on WSL Ubuntu 24.04 with the same pins. Native Ubuntu is not yet run.
- Live VERA session (ChatGPT): from two datasheet extracts and a PVGIS TMY the agent wrote the project, found that one
  string of 20 modules reaches 1108 V on a 1000 V inverter, chose 2 x 10, simulated and matched the electrical model
  loads; after a load change through `electrical_model_change` the match run was listed stale, the yield run current.

## Tests

`tests/plugins/photovoltaic-design.test.ts`. The helper suite runs with `VERA_PV_PYTHON` set to a Python with the
pins; `tests/support/make-pv-weather.py` writes weather years and the overcast closed form with numpy only.
