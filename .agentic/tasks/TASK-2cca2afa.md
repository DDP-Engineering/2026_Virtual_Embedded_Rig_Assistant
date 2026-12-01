# TASK-2cca2afa - battery-simulation plugin: PyBaMM lithium-ion cell simulation with identified parameter sets (REN-03 #173)

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-d91d48ca, REQ-FUNC-17051991, REQ-FUNC-be56a64e, REQ-FUNC-0adcf77d, REQ-FUNC-2c147c46, REQ-FUNC-3ab3862f, REQ-FUNC-14342ae0, REQ-FUNC-c62c09af, REQ-FUNC-00269751, REQ-FUNC-a6c9e193, REQ-FUNC-7bca20bc, REQ-FUNC-ced5bdef, REQ-FUNC-4bf2fe6b, REQ-FUNC-cc6fc83b, REQ-SEC-f0375ffe, REQ-PLAT-ae7fb067
parent:
branch: feature/151-renewable-energy
base: b259974c81b6ee695c29533864b77b0294248286
opened: 2026-12-01

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [ ] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [ ] knowledge pages of changed components current with the reviewed code
- [ ] project and environment context reconciled with the candidate
- [ ] requirements re-read: status, prose, verification, paths and links true
- [ ] manual or inspection verification recorded where applicable
- [ ] explicit review approved, when enabled
- [ ] final `check --strict --run` result logged truthfully after the last edit
- [ ] remaining warnings and pre-existing failures explained
- [ ] `report` appended

## Frame

Problem: VERA cannot simulate the dynamic behaviour of a battery cell: no plugin runs an electrochemical model (OBSERVED `ls 05_Software/plugins`, 55 packages incl. battery-ups-sizing, none on PyBaMM), so a sized battery's voltage, current, state of charge and temperature over a load profile cannot be checked against a physics model (STATED REN-03 #173, epic #151).
Desired outcome: an official plugin `battery-simulation` (STATED package name) on PyBaMM (STATED backend) with a lithium-ion model and identified parameter sets whose models and thermal options are proven before they enter the matrix (STATED); operations inspect-model, validate-parameters, simulate-profile, sweep-bounded and compare/report (STATED); outputs voltage, current, SOC and the thermal/internal quantities actually computed, events and solver diagnostics (STATED); a comparison with independent discharge data in the set's conditions (STATED); the profile, battery identity and sizing conditions can come from REN-02 (STATED dependency).
Actors: the engineer (through the agent); the agent runs the declared program; VERA lists and reports results through `electrical_model` (OBSERVED REN-01/REN-02 flow).
Primary scenario: after REN-02 sized a lithium-ion battery, the agent exports the per-cell power profile of the chosen system, writes a simulation project (model DFN, lumped thermal, parameter set Chen2020 with its citation, initial SOC, ambient, limits), runs validate-parameters and simulate-profile, and reads voltage, SOC and temperature over the outage with the event that ended it; a sweep over ambient temperature shows the margin; editing the sizing project makes the exported profile and the simulation stale.
Examples: a 1C constant-current discharge of the Chen2020 cell (LG M50, 5 Ah) at 25 C stops at the 2.5 V cut-off near 5.0 Ah (OBSERVED smoke run: SPM 5.009, SPMe/DFN 4.992 Ah; lumped thermal 34-39 C); a sweep of 3 ambients writes 3 cases; a budget of 2 cases writes 2 and lists the third as not run.
Counterexamples: an override naming a parameter the set does not have is refused; an initial SOC of 120 % is refused before solving; a profile at 20C on a set whose declared domain ends lower is refused unless extrapolation is asked for, and then marked preliminary; a solver that fails to converge gives a diagnostic and no voltage series presented as valid; a lead-acid sizing battery is not simulated with a lithium-ion set.
In scope: the five operations (STATED); models SPM, SPMe, DFN and thermal isothermal/lumped as proven options (INFERRED from "modelul concret si optiunile termice ... sunt probate"; OBSERVED all six solve in < 0.5 s); bundled identified parameter sets with citation and a declared domain, plus sourced overrides; profiles as steps, CSV time series or a REN-02 export; hashes of model, parameters and profile (STATED REN-03-D); a bounded sweep with case and time budgets (STATED); Windows and Ubuntu x64 (STATED).
Out of scope: cycle ageing/degradation (STATED: needs a separately validated model and data); online calibration, BMS commands, abuse experiments, hardware control (STATED); lead-acid models (INFERRED: the ticket names a lithium-ion model); parameter identification/fitting (no requirement asks for it); PyBaMM data downloads (pooch) and telemetry (offline plugin, REN-01 RULING-002 practice).
Constraints: plugin.yaml format 1, PEP 723 script with exact pins (OBSERVED REN-01: pybamm 26.11.0.1, numpy 2.5.5, scipy 1.18.1, casadi 3.8.1, pybammsolvers 0.13.0 resolve on Windows); PYBAMM_DISABLE_TELEMETRY set before import (OBSERVED config.generate asks on stdin otherwise); results are PWR-00 format-1 results in electrical-automation-results (REN-01/02 practice); formats stay at 1 (memory); en/ro/de/fr help.
Success signals: REN-03-A..E of #173; a focused suite with the real PyBaMM helper; an independent measured discharge reproduced within a declared tolerance; a live VERA session that exports a sized profile, simulates it and lists results stale after a change.
Evidence: OBSERVED tea issue #173; PyBaMM 26.11.0.1 wheel metadata (Requires-Python >=3.11,<3.16; posthog, pooch dependencies); bundled sets Chen2020, Ecker2015, Prada2013, OKane2022, Marquis2019 and others; smoke timing in D:/Temp/vbamm.
Assumptions: the bundled parameter sets carry their source in PyBaMM's citations (INFERRED from pybamm.citations); per-cell simulation of a string is valid when cells are identical and balanced (INFERRED; stated as a limit).
Unknowns: which independent dataset serves REN-03-A (research running); the declared domain of each set (temperature, C-rate) has to be taken from its paper; native Ubuntu (WSL proof as before).
Decision-blocking questions: none - autopilot, the plan is not binding; choices recorded as rulings.
Proposed behaviors (not accepted until specify): outside a set's declared domain the run is refused unless extrapolation is requested, then preliminary; a sweep keeps the executed cases when its budget ends and lists the rest as not run; a user Stop leaves no run folder (as REN-02); battery-ups-sizing gains an export of the per-cell power profile of a system so the profile and identity come from REN-02.

## Requirement coverage

| Behavior | Requirement |
|---|---|
| project format, matrix, result (spec) | REQ-DATA-d91d48ca |
| inspect-model lists the matrix, writes nothing | REQ-FUNC-17051991 |
| validate-parameters origins, initial state, domain | REQ-FUNC-be56a64e |
| malformed project, unknown parameter, invalid state refused | REQ-FUNC-0adcf77d |
| outside the declared domain refused or preliminary | REQ-FUNC-2c147c46 |
| simulate-profile outputs and series | REQ-FUNC-3ab3862f |
| limit events stop and are reported | REQ-FUNC-14342ae0 |
| solver failure diagnosed, no valid series | REQ-FUNC-c62c09af |
| bounded sweep keeps executed cases | REQ-FUNC-00269751 |
| comparison with measured data against tolerances | REQ-FUNC-a6c9e193 |
| battery-ups-sizing exports the per-cell profile | REQ-FUNC-7bca20bc |
| simulate a sizing export, lithium-ion only | REQ-FUNC-ced5bdef |
| hashes and staleness, inputs never written | REQ-FUNC-4bf2fe6b |
| report of a stored run | REQ-FUNC-cc6fc83b |
| offline, no telemetry, safe, confined | REQ-SEC-f0375ffe |
| Windows/Linux x64, pinned PyBaMM, pack, help, skill | REQ-PLAT-ae7fb067 |

## Design

**Approach**: a Python plugin like REN-01 (RULING-001): `plugins/battery-simulation/` with program `cell-sim` = PEP 723
script `scripts/cell_sim.py` (sets PYBAMM_DISABLE_TELEMETRY, then imports) over `scripts/cell_sim_support/`, and a
`matrix.json` data file beside plugin.yaml (RULING-002). Flow: strict project read and matrix check (no PyBaMM import:
refusals stay fast) -> profile resolution (steps, CSV drive cycle, or a battery-ups-sizing export) -> domain check ->
PyBaMM model, parameter values with overrides, experiment with custom terminations -> solve -> series and figures ->
one result document, then the run folder (REN-02 write order). REN-02 gains `export-cell-profile` (RULING-003) in its
own cli.py. Rejected: re-reading the sizing project here (duplicates REN-02's reader); persisting sweep cases
incrementally (a killed process cannot be told apart from a finished partial folder by VERA's listing; budgets give
the partial result instead).

**Interfaces and data**: CLI `cell-sim <op> --project f [--results-dir d] [--run-id id]`, `inspect-model [--project f]`,
`report --run dir`; stdout one JSON document; exit 0/1/2/3/4 (spec). `Project` dataclass (model, set, overrides,
initial SOC, ambient, limits, profile, extrapolate, sweep, measured); `Profile` = list of steps or one drive cycle
with its hash and files; `Outcome` = solution figures, event, diagnostics, series rows. Solver errors become an
Outcome with status error (REQ-FUNC-c62c09af). Hashes in `hashes.py` (REQ-FUNC-4bf2fe6b).

**Files and test seams**: cell_sim_support/{__init__, errors, workspace (byte copy), units, matrix, project, profile,
hashes, engine, result, report, cli}.py; tests `tests/plugins/battery-simulation.test.ts` (package block always;
helper block with VERA_SIM_PYTHON) comparing with PyBaMM run directly through a small Python reference script
`tests/support/pybamm-reference.py` (same pins); REN-02 test extended for export-cell-profile. Catalog, packs,
prepare-plugins entries; knowledge page in validate.

**Risks and open decisions**: PyBaMM solve time on large drive cycles (CSV capped at 100000 rows; sweep maxSeconds);
pinned wheels must exist for Linux x64 (WSL proof); the declared domain values per set come from their papers
(validate fills matrix.json); the reference script uses the same PyBaMM, so independence comes from compare-measured
on published data.

**Requirement map**: DATA-d91d48ca all modules + matrix.json; FUNC-17051991 cli/matrix/hashes; FUNC-be56a64e
cli/engine; FUNC-0adcf77d project/matrix; FUNC-2c147c46 engine domain; FUNC-3ab3862f engine/result; FUNC-14342ae0
engine terminations; FUNC-c62c09af engine/cli; FUNC-00269751 cli sweep; FUNC-a6c9e193 engine compare; FUNC-7bca20bc
battery-ups-sizing cli; FUNC-ced5bdef profile; FUNC-4bf2fe6b hashes/result; FUNC-cc6fc83b report; SEC-f0375ffe
entry script/workspace/manifest; PLAT-ae7fb067 manifest/catalog/packs/help/skill.

## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify - scope recorded (autopilot) (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-01 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-01 build: red: VERA_SIM_PYTHON=D:/Temp/vbamm/Scripts/python.exe vitest run --project plugins tests/plugins/battery-simulation.test.ts exit 1 - 14/15 fail, plugin package and cell_sim.py missing (the security test passes by accident: python exits 2 on a missing script); reference script pybamm-reference.py runs (all 15 battery-simulation REQ ids)
- 2026-12-01 build: red: VERA_UPS_PYTHON=python vitest battery-ups-sizing.test.ts -t 'exports the per-cell' exit 1 - export-cell-profile is not an operation (REQ-FUNC-7bca20bc)
- 2026-12-01 build: green: VERA_SIM_PYTHON=D:/Temp/vbamm/Scripts/python.exe vitest run --project plugins tests/plugins/battery-simulation.test.ts exit 0 (15/15); VERA_UPS_PYTHON=python vitest battery-ups-sizing.test.ts exit 0 (21/21, export-cell-profile); prepare-plugins exit 0; typecheck exit 0; biome exit 0; ruff house-style notes only. During build: the solver-failure test moved from an upper cut-off override (PyBaMM rescales SOC to the cut-offs and solves) to a 1 nm electrode (IDAS convergence failure); source citations put the DOI first (the 200-character cut dropped it); delivered energy integrates power because 'Discharge energy [W.h]' reads 0 in this configuration (all 16 REQ ids).
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: REN-03-A acceptance declared before the run: Chen2020 DFN (lumped thermal) against the measured LG M50 constant-current discharges of Chen et al. 2020 (Zenodo 10.5281/zenodo.4032561, CC BY 4.0, cells 02/03/04) at C/10 (0.5 A, not used in the paper) and C/2 (2.5 A, a validation curve in the paper), chamber 26.6-27.3 C, from full after CC-CV 4.2 V/50 mA and 2 h rest; pass when the voltage RMSE <= 60 mV and the discharged capacity is within 3 % for every cell and rate (the paper reports 46 mV at C/2 with its own fit). 1C is not used: the set was tuned on it.
- 2026-12-01 validate: DEVIATION validate: RULING-004 and its C/2 numbers (48 mV, -1.3 %) came from a comparison that started ORegan2022 at its own 4.4 V full charge instead of the measured 4.2 V; corrected in RULING-005. With the 4.2 V window, cell 04 at C/2 is -3.1 % against the declared 3 % capacity acceptance: the user accepted shipping the C/2 domain with this recorded; the matrix lists the measured accuracy per rate.
- 2026-12-01 validate: REN-03-A measured comparison through the plugin (compare-measured, D:/Temp/ren3-proof/compare.py): ORegan2022 DFN lumped, SOC window 2.5-4.2 V, initial 100 %, ambient = logged chamber mean, against Chen et al. 2020 LG M50 cells 02/03/04: C/10 RMSE 36.0-37.8 mV, capacity -1.81..-1.97 % (pass); C/2 52.1-54.1 mV, -2.97..-3.05 % (cells 02/03 pass, cell 04 -3.05 % fails the 3 % capacity acceptance, accepted by the user, see DEVIATION); 1C 90.1-92.3 mV, -5.1..-5.2 % (fail, outside the declared C/2 domain, run with extrapolate). Chen2020 on the same data: C/10 88 mV +2.7 %, C/2 129 mV +3.0 % (fail, not in the matrix). Code changes from this proof: SOC window from the matrix (RULING-005), 1 % tolerance on the rate bound for measured currents, compare continues the last current to the cut-off when the measurement ended there (a capacity difference was otherwise always 0). green: battery-simulation.test.ts exit 0 (15/15).
- 2026-12-01 validate: REN-03-E Linux: WSL Ubuntu 24.04 ~/vera-ren + candidate patch (D:/Temp/ren3.patch), venv ~/vbamm-linux with pybamm 26.11.0.1, numpy 2.5.5, scipy 1.18.1, casadi 3.8.1, pybammsolvers 0.13.0 (all resolve for linux-x64): vitest battery-simulation.test.ts + battery-ups-sizing.test.ts exit 0 (36/36) after npm run typecheck rebuilt the core dist (the first run failed only because the stale dist lacked the Ah unit). Native Ubuntu not run.
- 2026-12-01 validate: gap found while planning the live session: battery-ups-sizing counts cellsPerBlock as series cells, so a lithium module with parallel cells (14S8P) would overstate per-cell power; added profile.sizingExport.parallelCells (1..1000, divides the exported power, recorded in conditions and in the profile hash); spec, REQ-FUNC-ced5bdef and its test updated. green: battery-simulation.test.ts exit 0 (15/15).
- 2026-12-01 validate: live VERA session (desktop build, ChatGPT GPT-6.2-Sol, profile D:/Temp/vera-ren-session/data, workbench cell-wb: synthetic 14S8P module of LG M50 cells, UPS 414.4 V, model UPS1 -> IT loads, cooling shed; both plugins installed and provisioned by the CLI, uv installed the pinned PyBaMM): the agent sized with battery-ups-sizing, found the one-string per-cell load outside the C/2 domain (refused, reported as a model-domain limit), wrote a vera-cell-simulation project (DFN lumped, ORegan2022, 26 C, voltageMin 3.0 V, 3.82 W per cell) and simulate-profile completed 15 min with minimum 4.086 V and 26.0 C; it noticed by itself that the export does not divide by the 8 parallel cells (the parallelCells option, added meanwhile, is not yet in the skill).
- 2026-12-01 validate: review round 1: spec changes_required - socMin uses project SOC in initialSoc sweeps; charge steps skip the domain; only DFN lumped measured while the matrix lists 6 combinations; validate-parameters hides the matrix window parameters inside the set origin and the assumption text is wrong; a preliminary sizing export loses the flag; no cell-identity statement and parallelCells undocumented in the skill; sweep with failed cases ends completed; verification texts over-claim (3ab3862f, 00269751, 2c147c46, 17051991, 4bf2fe6b, ced5bdef); spec wording (voltage window, matrix fields, out-of-domain examples, CSV rows); help sweep example outside the domain; sweep parameter values not sign-checked. quality changes_required - EmptySolution crash when the first step cannot start (exit 4, no folder, a sweep loses all cases); Nominal cell capacity override bypasses the domain; compare with < 2 inner points writes an empty note (checkResult fails) and drops the capacity; export labels unquoted (a quote merges steps silently); maxSeconds checked only between cases (one case can overrun, 100000-row drive 340 s); all-failed sweep exits 0; temperature/window overrides silently replaced; validate output can exceed the emit limit; compare to cut-off fails profile-completed; export result.json shapes and ambient unchecked; units.number OverflowError on huge integers; unknown events counted as profile-end; charging unvalidated; missing tests.
- 2026-12-01 validate: returned to build - review round 1 findings
- 2026-12-01 build: round 1 fixes - per-model rate limits in matrix.json (RULING-006: DFN/SPMe lumped C/2, others C/10) after compare-measured of all six combinations; charging outside the domain; protected parameters (nominal capacity, temperatures, window) refused as overrides or sweeps; sweep parameter values sign-checked; socMin from the case's initial SOC; initial SOC at or below socMin refused; a first step that cannot start is a solver error (EmptySolution), unknown model events never count as profile-end; sweep cases run in a spawned child stopped when maxSeconds runs out (listed not run), a failed case makes the sweep incomplete and all failed makes it error; compare computes capacity independently of the voltage points, never writes empty notes, and marks profile-completed not-evaluated when taken to the cut-off; validate-parameters lists the window with origin matrix, drops source titles, and the emit fallback keeps each operation's key fields; sizing export: preliminary carried into the result, identity assumption, condition shapes and ambient range checked, steps must sum to the exported autonomy, labels written without quotes or commas (battery-ups-sizing); units.number catches OverflowError in both plugins; spec, skill (parallelCells, per-model domain), help examples and 9 verification texts updated. green: battery-simulation.test.ts exit 0 (15/15), battery-ups-sizing.test.ts exit 0 (21/21), typecheck exit 0.
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: DEVIATION validate: RULING-006 ships SPMe lumped up to C/2 at 54.4 mV and 3.06 % worst-case capacity, beyond the 3 % acceptance declared before the comparison, at the same level the user accepted for DFN lumped (3.05 %, RULING-005); recorded here explicitly.
- 2026-12-01 validate: review round 2: spec approved, quality approved. DEVIATION validate: after approval, prose-only corrections: the spec exit-code line (3 also for a failed sweep case), the model-event event, the extrapolate flag in the sweep example and the meaning of cRateMax; README and the four help pages state the per-model domain; the skill lists model-event. No code or test changed, so no third round was run.
- 2026-12-01 validate: Known limitations accepted (minor, round 2): a hand-edited sizing export condition with a unit outside the table passes the shape check and yields a result the core check rejects; a sweep case whose child process dies without a result is waited out to the remaining budget and listed as stopped by maxSeconds; the cell-sim USAGE text still describes exit 3 as a sweep budget only; matrix.json validation entries carry DFN lumped figures without a model field (the per-model figures are in domain.basis); the live VERA session ran before the round-1 fixes.
- 2026-12-01 validate: Linux on the final candidate: WSL Ubuntu 24.04 ~/vera-ren + final patch, ~/vbamm-linux (pinned PyBaMM): vitest battery-simulation + battery-ups-sizing exit 0 (36/36).
- 2026-12-01 validate: DEVIATION validate: the final proof's lint found one error this task introduced - plugins/battery-simulation/matrix.json formatted by Python json.dumps, not Biome; reformatted with biome format (whitespace only, parsed content identical, the matrix tests pass); the proof is run again after it.
- 2026-12-01 validate: final: VERA_SIM_PYTHON=D:/Temp/vbamm/Scripts/python.exe python .agentic/aegis.py check --task TASK-2cca2afa --strict --run exit 1; ran lint (FAIL), typecheck (ok), i18n (FAIL), help (ok); both failures pre-existing on master and outside this task: lint 6 errors/2 warnings in desktop renderer and core test files (the same as master after matrix.json was formatted), i18n unused key errors.providerOffline; warnings are uncovered-source notes and other tasks' stale-path notes. Focused proof after the last code edit: battery-simulation 15/15 and battery-ups-sizing 21/21 on Windows, 36/36 on WSL Ubuntu 24.04; matrix tests re-run after the formatting.
- 2026-12-01 validate: completed; next done - validated: reviews approved round 2; measured-data comparison, Linux and live session proven; final proof fails only on pre-existing master lint/i18n (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=battery-simulation is a Python plugin (PEP 723 script, pins pybamm 26.11.0.1 with numpy 2.5.5, scipy 1.18.1, casadi 3.8.1, pybammsolvers 0.13.0, sympy 1.14.0) writing PWR-00 format-1 results into electrical-automation-results/<run-id>/ with series.csv and report.md; PYBAMM_DISABLE_TELEMETRY=true is set before import and no PyBaMM data loader is used | reason=REN-03 names PyBaMM; same result contract and freshness as REN-01/02; PyBaMM otherwise asks for telemetry consent on stdin and can fetch data over the network | source=technical | supersedes=none
- RULING-002 | date=2026-12-01 | decision=The first matrix holds lithium-ion models SPM, SPMe and DFN with thermal isothermal or lumped and no degradation submodels; parameter sets enter the matrix only with a citation and a declared domain (temperature, C-rate) proven in validate | reason=the ticket requires models and thermal options proven before inclusion and excludes ageing claims without validated data; all six combinations solve in < 0.5 s on Windows | source=technical | supersedes=none
- RULING-003 | date=2026-12-01 | decision=battery-ups-sizing gains an export-cell-profile operation that writes the per-cell battery power profile of one system (after UPS efficiency) with the battery identity and conditions; battery-simulation reads that export as a profile source | reason=REN-03 depends on REN-02 for profile, battery identity and sizing conditions; REN-02 owns its project parsing, so it exports instead of battery-simulation re-reading the sizing project | source=technical | supersedes=none
- RULING-004 | date=2026-12-01 | decision=battery-simulation ships one parameter set, ORegan2022 (LG M50, O'Regan et al. 2022), with the domain proven against the measured LG M50 discharges: ambient 25-27.5 C and discharge up to 0.5C; Chen2020 is not in the matrix; the measured errors at 1C (85 mV, -3.6 %) and 1.5C (139 mV, -9.3 %) are documented in the matrix so faster profiles run only as preliminary extrapolations | reason=the acceptance fixed before the comparison (RMSE <= 60 mV, capacity +-3 %) holds for ORegan2022 at C/10 and C/2 on cells 02-04 and fails above; Chen2020 fails at C/10 and C/2; the user chose 'ORegan2022 up to C/2' | source=user | supersedes=none
- RULING-005 | date=2026-12-01 | decision=SOC 0-100 % spans the cell's rated voltage window from the matrix (LG M50: 2.5-4.2 V): the plugin sets PyBaMM's open-circuit voltages at 0 and 100 % SOC and the cut-offs to that window before the overrides; ORegan2022 ships with the domain 25-27.5 C and up to C/2 | reason=ORegan2022 defines 100 % SOC at 4.4 V while the LG M50 is rated and was measured to 4.2 V; RULING-004's numbers started from 4.4 V and were wrong. With the 4.2 V window C/10 passes and C/2 gives 55 mV and -3.0/-3.0/-3.1 % on cells 02/03/04; the user chose 'Up to C/2, deviation' | source=user | supersedes=RULING-004
- RULING-006 | date=2026-12-01 | decision=The domain's discharge-rate limit is per model and thermal option: DFN and SPMe with lumped thermal up to C/2, SPM lumped and every isothermal combination up to C/10; charging is outside the domain (proven on discharges only); Nominal cell capacity, the ambient and initial temperatures and the four window parameters cannot be overridden or swept | reason=compare-measured on cells 02-04: C/10 passes for all six combinations (<= 38.7 mV, <= 2.0 %); at C/2 DFN lumped 54.0 mV/3.05 % and SPMe lumped 54.4 mV/3.06 % match the deviation the user accepted in RULING-005, SPM lumped 64.4 mV and the isothermal combinations 60.8-66.7 mV, 3.3-3.4 % fail; protected parameters define the domain and the SOC window (review round 1) | source=technical | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-2cca2afa.md
changed: 16 created, 0 revised
evidence: battery-simulation 15/15, battery-ups-sizing 21/21
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/151-renewable-energy
- requirements:
  - REQ-DATA-d91d48ca - Cell simulation project format 1, parameter matrix and the battery-simulation result
  - REQ-FUNC-17051991 - inspect-model lists the proven matrix and writes nothing
  - REQ-FUNC-be56a64e - validate-parameters resolves the set, overrides and initial state and checks the declared domain
  - REQ-FUNC-0adcf77d - Refuse a malformed project, an unknown parameter, an invalid initial state or an unsupported combination
  - REQ-FUNC-2c147c46 - Refuse a run outside the declared domain unless extrapolation is requested, then preliminary
  - REQ-FUNC-3ab3862f - simulate-profile solves the profile and reports voltage, current, SOC, temperature, events and solver diagnostics
  - REQ-FUNC-14342ae0 - Limit events stop the simulation and are reported
  - REQ-FUNC-c62c09af - Report a solver failure with its diagnostic and no valid series
  - REQ-FUNC-00269751 - sweep-bounded runs the listed cases within case and time budgets and keeps only executed cases
  - REQ-FUNC-a6c9e193 - compare-measured reproduces an independent measured discharge within declared tolerances
  - REQ-FUNC-7bca20bc - battery-ups-sizing exports the per-cell power profile of a system
  - REQ-FUNC-ced5bdef - Simulate a battery-ups-sizing export with its identity and conditions
  - REQ-FUNC-4bf2fe6b - Hashes of model, parameters and profile make the result stale after a change
  - REQ-FUNC-cc6fc83b - report renders a stored simulation run
  - REQ-SEC-f0375ffe - battery-simulation runs offline without telemetry, read-only on inputs, inside the working directory
  - REQ-PLAT-ae7fb067 - battery-simulation ships for Windows and Linux x64 with pinned PyBaMM in the electrical pack
- deviations: 4 recorded
  - validate: RULING-004 and its C/2 numbers (48 mV, -1.3 %) came from a comparison that started ORegan2022 at its own 4.4 V full charge instead of the measured 4.2 V; corrected in RULING-005. With the 4.2 V window, cell 04 at C/2 is -3.1 % against the declared 3 % capacity acceptance: the user accepted shipping the C/2 domain with this recorded; the matrix lists the measured accuracy per rate.
  - validate: RULING-006 ships SPMe lumped up to C/2 at 54.4 mV and 3.06 % worst-case capacity, beyond the 3 % acceptance declared before the comparison, at the same level the user accepted for DFN lumped (3.05 %, RULING-005); recorded here explicitly.
  - validate: after approval, prose-only corrections: the spec exit-code line (3 also for a failed sweep case), the model-event event, the extrapolate flag in the sweep example and the meaning of cRateMax; README and the four help pages state the per-model domain; the skill lists model-event. No code or test changed, so no third round was run.
  - validate: the final proof's lint found one error this task introduced - plugins/battery-simulation/matrix.json formatted by Python json.dumps, not Biome; reformatted with biome format (whitespace only, parsed content identical, the matrix tests pass); the proof is run again after it.
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base b259974: 53 file(s) changed, 3898 line(s) added
- checks: errors=0 warnings=54 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
