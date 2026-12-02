# Battery simulation, UPS sizing and photovoltaic yield in VERA sessions — 2026-12-02

How an embedded or electrical developer uses VERA's three energy plugins: `battery-simulation` (PyBaMM) for the
runtime of an IoT node on one Li-ion cell, `battery-ups-sizing` for the strings a UPS needs, and
`photovoltaic-design` (pvlib) for a house roof and an off-grid sensor station. These are the first real VERA
sessions of the three plugins after their own live proofs of 2026-12-01.

**Verdict:** every number the plugins gave was right when checked by hand or against an independent engine (PyBaMM
driven directly, PVGIS PVcalc and SHScalc). The UPS turn was clean: 85 s, two calls, five strings and 36.2 min,
exactly the sectional calculation. The other turns paid for gaps in the plugins. An IoT duty cycle could not be
written as a cell profile (at most 100 steps, no repeat), so the model generated steps with six approved PowerShell
commands. Five of its fifteen `cell-sim` calls were refused because PowerShell wrote the files with a byte-order
mark, and then with an ANSI `°` while re-encoding them. One run reported a `solver-error` while PyBaMM had silently skipped a radio burst the cell could no
longer carry. The PV results had no monthly energy, so every question about December went through PowerShell. The
string check estimated the MPPT voltage of a hot string with the open-circuit coefficient, 12 % too optimistic on an
insulated roof. After the fixes the same IoT prompt took 106 s with no shell command: one lead-in step and a
repeated duty cycle reached 3.0 V at 618.5 h, equal to a full 5000-cycle simulation. The house roof turn read
December and July from the result. The off-grid battery balance still needs a shell command; it is the first proposal.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300, PowerShell in Constrained Language Mode |
| Plugins | `battery-simulation` 0.1.0 → 0.2.0 (PyBaMM 26.11.0.1), `battery-ups-sizing` 0.1.0 → 0.1.1, `photovoltaic-design` 0.1.0 → 0.2.0 (pvlib 0.16.1) |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask; four other review sessions shared it |
| Workbenches | "Energy review" (turns 1–4) and a clean "Energy review 2" (turns 5–8) with the three plugins enabled and two datasheet extracts in `docs/`; a new session per turn |
| Data | Synthetic datasheet extracts written for this review ([UPS and battery](data/projects/ups-and-battery-datasheets.md), [PV module, inverter, charge controller](data/projects/pv-datasheets.md)); PVGIS v5.3 TMY downloaded by the sessions |
| Driver | Playwright `_electron` through the live-session harness; it approved writes and the shell commands the model asked for, as a user would, and answered each question card with its recommended choice (the PVGIS download, "use the weather minimum") |

## The evaluation path

| # | Developer | VERA | Result |
|---|---|---|---|
| 1 | "My LTE-M sensor node runs from a single LG INR21700-M50 cell (5 Ah), fully charged, … about 25 °C. Every 10 minutes it wakes for 20 s: 18 s at 120 mA and a 2 s radio burst at 1.2 A; between wakes it sleeps at 50 uA. … how long it runs before the cell reaches 3.0 V, and the lowest voltage during the bursts near the end." (0.1.0) | 15 `cell-sim` calls, 6 refused (BS-3, BS-4), 6 approved PowerShell commands: 4200 × 3 steps (refused, BS-1), re-encoding, then project variants; a probe run ended with `solver-error` (BS-2); final project: one 614 h step at the 7.648 mA average, then 32 explicit cycles | **25.8 days (619 h)**; the crossing burst starts at 3.006 V, the last full burst bottoms at 3.0001 V — 180 s |
| 2 | "I need to keep a 2 kW server rack load running for 30 minutes on our OnLine 3000 UPS with external strings of HR12-9 blocks … 25 °C; … 80 % state of health with a 1.25 design margin. How many strings…?" | Project from the datasheet extract; `estimate-autonomy` refused once for a local path as `sources[].uri`, then ran | **5 strings of 6 blocks, 36.2 min** (4 strings: 27.0 min); 2.175 kW DC, 1.6 A charger share per string, 7.25 A per string at 60 V, float 81.9 V < 84 V — 85 s |
| 3 | "I want to put 12 SunRoof 430 modules on my house roof in Bucharest … tilt 30°, … azimuth 200°, with one GridOne 5K inverter … design minimum temperature is -20 °C. How should I string the modules…, and how much energy…?" (0.1.0) | Question for the PVGIS download (answered yes), `web_download` of the TMY, `validate-site-data`, `simulate-yield` | **2 × 6, one string per MPPT**; Voc 260.3 V at −20 °C; **7015 kWh/a, 1359 kWh/kWp**, open-rack mounting, 8.7 % losses — 133 s (about 60 s of it waiting for the answer) |
| 4 | "A remote weather station … near Sinaia … draws 1.5 W around the clock from a 12 V 40 Ah LiFePO4 battery. … one Mini 50 panel at 60° tilt facing south on the MPPT 75/10 … How much energy … per day in December and over the year, and will it keep the station running through the winter?" (0.1.0) | Two questions (download, design minimum), the controller modelled as an "inverter" proxy; 3 PowerShell commands: copy the download into the workbench, monthly sums of `series.csv` (35 s), an hourly battery balance (PV-2, PV-4) | **121 Wh/day in December, 180 Wh/day over the year** (65.75 kWh) against 36 Wh/day; no outage in the typical year, battery down to 290 of 384 Wh usable — 199 s |
| 5 | Turn 1's prompt (0.2.0) | One refusal (bare numbers), one edit; a 550 h lead-in step at the average current and a group `{repeat: 660, steps: [wake, burst, sleep]}`; ran in the background, 24 s | **618.5 h (25.77 days)**; stops 1.6 s into a burst; the last three full bursts bottom at 3.00286, 3.00146, 3.00006 V — 106 s, no shell command |
| 6 | Turn 4's prompt (0.2.0 before the DC months) | The monthly AC energy was in the result, but the model wanted the panel's DC, not the inverter proxy's AC: 2 PowerShell commands for the DC months and the winter balance | 121 Wh/day December, 180 Wh/day year; largest winter drawdown 84 Wh (145 Wh with 80 % of the DC and 1.7 W) — 142 s |
| 7 | Turn 3's prompt (0.2.0) | Same path as turn 3; the model chose an insulated-back roof mounting this time | **2 × 6**; Vmp **145.5–229.5 V** (hot 91.5 °C to −20 °C) against 90–520 V; **6570 kWh/a, 1274 kWh/kWp**; December 239 kWh, July 831 kWh read from the result — 425 s (up to 170 s of model latency between steps) |
| 8 | Turn 4's prompt (0.2.0) | Reused turn 6's run, found it listed stale (PV-3), and replayed its `series.csv` in PowerShell for daily minima and the winter balance | Same yields; 8 December days below 36 Wh; 108 Wh largest drawdown at 80 % — 76 s |

Checked by hand or against an independent engine:
- **Turns 1 and 5:** average current (18 × 0.12 + 2 × 1.2 + 580 × 0.00005) / 600 = 7.648 mA; 4.7316 Ah / 7.648 mA =
  618.7 h. PyBaMM driven directly (DFN, lumped, the same SOC window) at the constant average current reaches 3.0 V
  at 624.3 h; the bursts' instant drop ends the real profile 5.8 h earlier. `cell-sim` with all ~3700 cycles
  simulated (SPMe and DFN) stops at 37110.33 min = 618.5 h, and the 0.2.0 lead-in-plus-200-cycles project at the
  same 37110.33 min ([references](data/references/)).
- **Turn 2:** 2000 W at 74.1 % load, efficiency 91 % + 1 % × 24.07 / 25 = 91.96 %, 2174.8 W from the battery, 60.41 W
  per cell per string; k = 0.80 / 1.25 = 0.64; 21.8 W/cell at 30 min gives 60.41 / (0.64 × 21.8) = 4.33 → 5
  strings; with 5 strings 12.08 W/cell needs c = 18.88 W/cell, log-log between 30 and 45 min: **36.2 min**; with 4
  strings **27.0 min**.
- **Turn 3:** 6 × 39.0 × (1 + 0.0025 × 45) = 260.3 V. PVGIS PVcalc for the same 5.16 kWp, 30°, aspect 20° with
  14 % loss gives 6600 kWh; scaled to pv-design's 8.68 % losses 7015 × 0.86 / 0.9132 = 6607 kWh (+0.1 %); in-plane
  irradiation 1626 against PVGIS 1640 kWh/m² (−0.8 %).
- **Turn 4:** PVGIS PVcalc for 50 W at 60° south without losses: 64.47 kWh/a and 130 Wh/day in December against
  pv-design's 65.75 kWh (+2.0 %) and 121 Wh/day (−7 %). PVGIS SHScalc with 512 Wh and 36 Wh/day: battery never
  empty (0 % of days), as the session found.
- **Turn 7:** Vmp coefficient −0.34 − 0.045 = −0.385 %/K; 195.6 × (1 − 0.00385 × 66.52) = 145.51 V and
  195.6 × (1 + 0.00385 × 45) = 229.49 V, as reported. With betaVoc (0.1.0) the hot value was 163.1 V.

## Findings

| # | Finding | Fix |
|---|---|---|
| BS-1 | An IoT duty cycle (wake, burst, sleep every 10 min for weeks) could not be written: `steps` took 1–100 entries and nothing repeated them. Turn 1 generated 4200 × 3 steps in PowerShell (refused), then hand-built variants of an average-current lead-in with up to 32 explicit cycles | 0.2.0: an entry of `steps` may be a group `{repeat, steps}` after lead-in steps; at most 2000 steps run in all. A top-level repeat of all ~3700 cycles was tried first: right (618.5 h) but 9.4 GB for DFN, since PyBaMM keeps every step (about 0.7 MB per DFN step, measured). Spec REQ-DATA-d91d48ca, skill. Proven in turn 5 |
| BS-2 | PyBaMM skips a step whose limit already holds at its start (`skip_ok`): the 1.2 A burst at low charge was dropped, the run went on with the sleep step and reported `solver-error` with status completed, a minimum voltage of 3.03 V that hid the failing burst | 0.2.0: the engine matches the solved steps with the planned ones; a skipped step ends the run before it with `voltage-min` (`voltage-max`, `soc-min` or `temperature-max` when those hold), and the diagnostic names the step. The turn 1 probe now gives `voltage-min` at 620.0 h |
| BS-3 | All three plugins refused a JSON file with a UTF-8 byte-order mark, which PowerShell's `Set-Content -Encoding UTF8` writes in Constrained Language Mode (turn 1: a refusal and three shell commands to re-encode, four refusals for an ANSI `°C`) | battery-simulation 0.2.0, battery-ups-sizing 0.1.1, photovoltaic-design 0.2.0 read their project, export, catalog and model JSON as `utf-8-sig`. Specs REQ-DATA-d91d48ca, -1f9962ef, -0bd14a9e |
| BS-4 | The cell-simulation skill did not say that every value is a `{value, unit}` quantity: bare numbers were refused in turns 1 and 5 | Skill sentence |
| PV-1 | `string-vmp-min` and `string-vmp-max` moved the maximum-power voltage with betaVoc. Vmp falls faster with temperature than Voc: the hot check was optimistic (163.1 V instead of 145.5 V for 6 modules at 91.5 °C) and could pass a string too short for the MPPT range | 0.2.0: the Vmp coefficient is gammaPmax − alphaIsc, the usual estimate when a datasheet gives none, conservative for both checks and listed as an assumption. Spec REQ-DATA-0bd14a9e, test values. Proven in turn 7 |
| PV-2 | No monthly energy: "how much in December" needed PowerShell over `series.csv` (turn 4, 35 s for one command) | 0.2.0: the AC energy and the arrays' DC energy per calendar month of the site's local time in `intermediate`, with their means per day in `totals.months`. Turn 7 read December and July from the result; turn 6 still summed the DC itself, hence the DC months |
| PV-3 | A weather file from `web_download` (the path the skill recommends) lies under `.vera/downloads/`, which VERA's path guard ignores: `read` refuses it, and `electrical_model view results` lists every run on it stale with the file "removed" while it exists. Turn 8 told the user "the original weather input is missing" | Not fixed: VERA core (`resultFileChanges` in `core/src/electrical/tools.ts` resolves through the workbench path guard). A follow-up below |
| PV-4 | Off-grid systems have no place: a charge controller has to be modelled as an inverter proxy, and the battery balance (days of autonomy, deepest winter drawdown) was computed in PowerShell in turns 4, 6 and 8 | Not fixed: new functionality, proposal 1 |
| UPS-1 | `sources[].uri` accepts only http(s); the model gave the local datasheet path and got one refusal | Not fixed: one refusal, then a correct run |

## What is not covered

- `sweep-bounded` and `compare-measured` on battery-simulation; the ups-sizing → battery-simulation chain
  (`export-cell-profile` of a lithium UPS); `size-candidates` with an industrial catalog, `compare` and
  `check-constraints` on ups-sizing; `match-load-profile` against an electrical model and `compare-configurations`
  on photovoltaic-design; EPW and CSV weather.
- Charging profiles, temperatures outside ORegan2022's 25–27.5 °C, and any LiFePO4 cell: the only parameter set is
  the LG M50 (NMC811), so turn 4's LiFePO4 battery could not be simulated.
- The results against real hardware: the datasheet extracts are synthetic; no UPS, cell or panel was measured.
- Native Ubuntu.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | Off-grid PV in photovoltaic-design: a DC-coupled charge controller (efficiency, voltage window) instead of an inverter, a battery (usable Wh, charge and discharge efficiency) and a load (constant or 24-hour profile); hourly state of charge over the weather year with the deepest drawdown, days below a threshold, unserved and dumped energy. Turns 4, 6 and 8 each did this in PowerShell | medium |
| 2 | VERA core: let the electrical result freshness check (and `read`) reach `.vera/downloads/`, or let `web_download` save into a workbench folder, so a PV run on a downloaded TMY stays current (PV-3) | small (core, security review) |
| 3 | battery-simulation `runtime` helper: given a duty cycle, simulate the average current to just before the end and the explicit cycles from there, so the model need not estimate the lead-in (turn 5 still guessed 550 h) | small–medium |
| 4 | An LFP parameter set (for example PyBaMM's Prada2013) with a validation against measured LiFePO4 discharges, so the common 12 V LiFePO4 packs of off-grid nodes can be simulated | medium |
| 5 | Accept `design.minimumTemperature: null` as "unknown" in photovoltaic-design (one refusal in turn 6) and a workbench path in ups-sizing `sources[].uri` (UPS-1) | small |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals and questions, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn and turn 3's question card |
| [`data/projects/`](data/projects/) | The datasheet extracts and the projects the sessions wrote: the turn 1 cell projects, the turn 5 project with the repeat group, the UPS project, both PV projects |
| [`data/references/`](data/references/) | PVGIS PVcalc and SHScalc answers; the independent PyBaMM script and its output; cell-sim projects and results for the lead-in-plus-repeat runs (SPMe, DFN), the 5000-cycle DFN run (made with an intermediate top-level `repeat`, not a 0.2.0 format) and the burst probe before and after BS-2 |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Install the three plugins, enable them in a workbench with the two datasheet extracts in `docs/`, allow web
   access for the PVGIS download.
2. In Ask mode send the prompts of turns 1–4, each in a new session; answer the download question with yes.
3. Check: no shell command in turn 1 and a repeat group in its project, about 618.5 h; 5 strings and 36.2 min;
   2 × 6 with the Vmp check on gammaPmax − alphaIsc and monthly energies in the report; about 121 Wh/day in December
   for the 50 W panel. Turn 4's winter balance still needs proposal 1.
