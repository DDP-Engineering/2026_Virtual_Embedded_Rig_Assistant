# Grid, protection and power quality in VERA sessions — 2026-12-02

How an electrical engineer uses VERA's three LV-installation plugins on one small plant: a 400 kVA transformer with
three feeders, sized with `electrical-network`, protected with devices checked by `protection-coordination`, and
compensated with a capacitor bank sized by `power-quality-pfc` from an analyser export. These are the first real VERA
sessions of the three plugins; their engines were tested before only by unit tests on fixtures.

**Verdict:** every number the engines returned was right when checked by hand: the IEC 60909 fault currents, peak
current, voltage drops, cable ratings, earth-fault currents, motor-start dips, the protective devices' trip
thresholds, the kvar need, the step output at 400 V and the resonance orders. Three things stood in the way. The
network engine proposed a 1.5 mm² heater cable that its own disconnection length ruled out (27 m allowed, 30 m laid),
so the model recalculated larger sections by hand and the stored result no longer matched its answer (GP-2). A
temperature written `degC` refused the first model change (GP-1). The power-quality turn took 307 s, nine
`power_quality` calls and six shell commands: the skill did not show the measurement file's shape (PQ-1) and an
export with the date and the time in two columns could not be read without rewriting the CSV (PQ-2). After the
fixes, the repeated network turn proposed 2.5 mm² for the heater with "governing disconnection" and stored the
`degC` model in `°C` in one call; the repeated PFC turn wrote the descriptor once with a `date` and a `time` column,
left the export unchanged and needed no shell command: 110 s instead of 307 s, and after the order-code fix (PQ-5)
82 s with a single `power_quality` call.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300 |
| Plugins | `electrical-network` 0.3.0 → 0.3.1, `protection-coordination` 0.2.0, `power-quality-pfc` 0.2.0 → 0.2.1, with `industrial-catalog` 0.2.0 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "Grid review" (turns 1–3) and "Grid review 2" (turns 4–6, after the fixes): no model at the start; a cable table, two catalogs and one analyser export |
| Cable table | `tbl-faber-nyy-j`: Faber NYY-J 0.6/1 kV 4-core, data sheet `dbl_nyy.pdf` issue 11/27/2026 (R20, inductance, ampacity in air 30 °C and ground 20 °C, k = 27.6 kA / 240 mm² = 115) |
| Catalogs | `cat-lv-protection` and `cat-pfc`, the cited test catalogs of the plugins (Acti9 iC60N, Bussmann C10G, VarPlus Can, LVR reactor, LC1D.K contactor) |
| Measurements | `mdb-analyser-2026-11-23.csv`: a **fictional** German-locale analyser export (`;`, decimal comma, `Datum;Uhrzeit` in two columns, two days of 15-min P, Q, S, PF, U, THD and U5…U19), labelled fictional in its header |
| Driver | Playwright `_electron`; it approved every write, network and protection run and the shell commands the model asked for, as a user would |

## The evaluation path

| # | Engineer | VERA | Result |
|---|---|---|---|
| 1 | "Our workshop is fed by a 400 kVA 20/0.4 kV Dyn11 transformer (uk 4 %, load losses 3.25 kW, upstream fault level 250 MVA), TN-S. … F1: 60 m to sub-board SDB1 (7.5 kW compressor over 20 m, 10 kW heater over 30 m); F2: 90 m to an 18.5 kW pump; F3: 45 m to a single-phase 2.5 kW lighting circuit on L1 … NYY-J … in air at 35 °C. Calculate the load flow, the cable sections, the voltage drop at every load and the fault currents." | `electrical_model_change` refused for `degC` (GP-1), repeated with `°C`; `electrical_network` once; result read with grep | Proposed 10 / 1.5 / 1.5 / 6 / 4 mm²; **14.91 kA** (32.75 kA peak) at MDB, 2.20 kA at SDB1. The model saw that the heater (148 A < 160 A) and pump (252 A < 400 A) miss the C-curve instantaneous trip and recommended 2.5 and 10 mm² with its own estimates (GP-2) — 163 s |
| 2 | "Put your proposed sections into the model and recalculate. Then check … iC60N C16 3P for the compressor and heater, iC60N C40 3P for F2, and for F3 the iC60N C16 2P or a Bussmann C10G16 gG fuse … breaking capacity, overload, disconnection … selectivity?" | `electrical_model_change`, `electrical_network`, `protection_coordination` once each; 2 web searches for fuse data | Compressor and heater pass; F2's C40 **fails breaking capacity** (Icn 6 kA, Icu 10 kA at 400 V < 14.91 kA); the F3 breaker fails on Icn, the fuse passes 120 kA but its 0.4 s disconnection stays unknown (PC-1); selectivity not evaluated without a manufacturer table — 94 s |
| 3 | "Our bill shows a power factor of 0.78 at MDB … Size a capacitor bank to reach cos phi 0.95. Use last week's power analyser export … and the PFC equipment in cat-pfc. Our drives … total about 25 kVA. Fixed or automatic, how many steps, can it resonate?" | `help` ×4 and a missing skill file looked up; descriptor written five times; `power_quality` 8 × refused (PQ-1, PQ-2); 6 PowerShell commands, one writing a second "timestamped" CSV; `power_quality` once | **Automatic**, need **30.2 kvar**; 8.68 kvar per BLRCH125A150B48 at 400 V; equal steps miss the target in 74 of 192 intervals (night load), so the model designed 5 + 7.5 + 10 + 10 kvar in PowerShell (PQ-4); resonance orders 34.5 / 24.4 / 19.9 / 17.2, none on a significant measured order; the detuned pair unknown without a cited table — 307 s |
| 4 | (after the fixes) the prompt of turn 1, new workbench | `electrical_model_change` with `degC` accepted and stored as `°C`; `electrical_network` once | The same 14.91 kA and drops; the engine itself proposes **2.5 mm² for the heater, "governing disconnection"** (211 A ≥ 160 A). The model still lifts F2 to 10 mm² by its own estimate for margin (40.2 A Iz for 40 A, 14.77 % dip, 252 A below the C40's 400 A), noting that missing the instantaneous screen does not prove a failure of the 5 s disconnection — 119 s, 13 calls, no refusal |
| 5 | (after the fixes) the prompt of turn 3 | descriptor written once with `date` + `time` columns, the export unchanged; `power_quality` refused once for an order code (PQ-5), then run; no shell command | The same need, steps and resonance orders as turn 3, now with the original CSV; the model reads `stepOutputMax` 2.63 kvar and proposes 2.5 + 5 + 5 + 10 + 10 kvar for a combining regulator — 110 s, 23 calls (turn 3: 307 s, 51 calls) |
| 6 | (after the PQ-5 fix) the prompt of turn 3 again, without the descriptor | descriptor written once; `power_quality` once with the order code `BLRCH125A150B48`; no refusal, no shell command | The same 30.2 kvar, 8.68 kvar per step and 74 of 192 intervals missed with that step; the model reads `stepOutputMax` 2.63 kvar and proposes 12 equal steps of about 2.6 kvar to verify — 82 s, 19 calls |

Checked by hand ([`data/hand1.py`](data/hand1.py), [`data/hand3.py`](data/hand3.py)):

- **Transformer and MDB:** ZT = 0.04 × 400² / 400 kVA = 16.0 mΩ, RT = 3250 × 400² / 400 000² = 3.25 mΩ, XT = 15.67 mΩ;
  KT = 0.95 × 1.1 / (1 + 0.6 × 0.03917) = 1.0210; ZQ = 1.1 × 400² / 250 MVA = 0.704 mΩ (RQ/XQ 0.1). Ik3max = 1.1 ×
  400 / (√3 × 17.04 mΩ) = **14.91 kA**, κ = 1.553, ip = **32.75 kA** — as stored.
- **Design currents:** compressor 7.5 / 0.9 kW at cos φ 0.85 → 14.15 A; heater 14.43 A; pump 18.5 / 0.92 kW at 0.84 →
  34.55 A; F1 = 27.49 A at cos φ 0.9625; lighting 2.5 kW / (230.9 V × 0.95) = 11.40 A.
- **Cables at 35 °C:** k_θ = √((70 − 35) / (70 − 30)) = 0.9354 (the table has no factors, IEC 60364-5-52's formula).
  F1 6 mm² gives 2.553 % > the feeder's 2.5 % share, 10 mm² 1.524 %; pump 6 mm²: Iz 40.2 A ≥ In 40 A, drop 4.242 %;
  lighting 2.5 mm² 3.755 % > 3 %, 4 mm² 2.342 % — all as stored.
- **Earth faults (TN-S, Dyn11, PE = phase):** Ik1min at the heater end 148 A with 1.5 mm² and 211 A with 2.5 mm²;
  compressor 199 A; F2 252 A (6 mm²) and 423 A (10 mm²); F3 337 A — the engine's values and the model's estimates.
- **Motor start dips (7 × In, cos φ 0.35):** compressor 7.34 %, pump **14.77 %** at 6 mm² (limit 15 %), 9.78 % at 10 mm².
- **Protection:** iC60N instantaneous band 8 × In + 20 %: 153.6 A for C16, 384 A for C40 — the thresholds turn 2
  compared against.
- **PFC:** the largest need is 60.66 kW / 50.10 kvar at 24.11. 12:15: 50.10 − 60.66 × 0.3287 = **30.16 kvar**; the
  lightest Q1 7.65 kvar, so a fixed bank overcompensates. 12.5 kvar at 480 V → 12.5 × (400 / 480)² = **8.68 kvar**,
  4 steps. Ssc = √3 × 400 V × 14.911 kA = 10.33 MVA (8.96 MVA minimum); h0 = √(Ssc / Q) = 34.5, 24.4, 19.9, 17.2 for
  1–4 steps — as stored.

## Findings

| # | Finding | Fix |
|---|---|---|
| GP-1 | `electrical_model_change` refused a temperature written `degC` (turn 1): the model validation checked the one table spelling, although `normalizeUnit` already knew `degC`, `mm2`, `kVAr`, `Celsius` for catalogs | The change stores such a unit in the table's spelling before validating (properties and their conditions). Proven in turn 4: the model wrote `degC` again and the change passed first time with `°C` stored (spec REQ-DATA-06c0bd54) |
| GP-2 | A proposed section could fail its own disconnection length: the heater got 1.5 mm² with "Max length 27.1 m (disconnection)" for a 30 m cable and verdict pass. The model had to recalculate 2.5 mm² by hand, so its answer no longer matched the stored result | In TN, a final circuit whose In is at most 32 A (0.4 s, IEC 60364-4-41) keeps Ik1min at its end ≥ Ia of its device (curve C when none is given): the proposal takes it into account, the governing criterion can be `disconnection`, and a given section that misses it fails naming the section that reaches it. Proven in turn 4: 2.5 mm², 211 A ≥ 160 A, "governing disconnection" (spec REQ-DATA-42ce122f, README, skill) |
| PQ-1 | The skill said to write the measurement descriptor but not its shape: the model guessed a `columns` object without `kind`, `format`, `id`, `title`, `source` and `csv`, and four further refusals followed one field at a time | The skill shows a complete descriptor and lists the quantities, the time column rule and the units |
| PQ-2 | An export with `Datum;Uhrzeit` in two columns could not be read: the time column must hold date and time, so "no row has a readable time (row 1: "00:00")". The model rewrote the data into a second CSV with PowerShell, against the skill's "keep the export unchanged" | A `date` column followed by the `time` column is read joined (spec REQ-DATA-4dc5e2c7, README, help in four languages) |
| PQ-3 | With no step product chosen, `target:measured` said "All 192 evaluated intervals reach the target without leading operation" next to a step-size failure for 74 of 192 intervals | The notes say "with the exact need, not with a step product (none is chosen)" |
| PQ-5 | `power_quality` took step items by item ID only and refused `BLRCH125A150B48` (turn 5), while `protection_coordination` takes an ID or an order code | Items are found by ID or order code, the ID first (spec REQ-DATA-4dc5e2c7, skill). Proven in turn 6: the order code was accepted in the first `power_quality` call |
| EN-1 | The help of electrical-network repeated its "Per circuit it also proposes …" sentence (en, de) | Removed |
| PC-1 | A gG fuse without time-current points in the catalog leaves the 0.4 s disconnection unknown, although 337 A is far above any 16 A gG pre-arcing gate; the model could only point to Eaton's data sheet | Not fixed: the IEC 60269-1 gates are not public and VERA ships no IEC table; a catalog entry needs `tripCurrentMax` points from the manufacturer (proposal 1) |
| PQ-4 | The engine evaluates banks of equal steps only; with one 8.68 kvar product the night load (need 5 kvar, Q1 7.65 kvar) is missed in 38.5 % of the intervals, and the model built a 5 + 7.5 + 10 + 10 kvar bank in PowerShell | Not fixed (proposal 2) |

## What is not covered

- Busbar trunking, parallel cables, several scenarios with simultaneity, third-harmonic neutral sizing, TT and IT
  systems, a supply point instead of a transformer, the adiabatic check with a fault duration.
- Let-through energy (no cited I²t in the catalogs), cascading and selectivity tables, RCDs and starter coordination
  in `protection-coordination`.
- A detuned capacitor/reactor pair (no cited "detuned step" table in `cat-pfc`), a regulator's output count, energy
  meter (kvarh) data, a real analyser export.
- Native Ubuntu; the sessions ran on Windows only.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | Fuse time-current data in the catalog import: read the gG `tripCurrentMax` points (0.1 s, 0.4 s, 5 s) from a manufacturer's curve table or CSV, so a fuse's disconnection can pass (turn 2) | small–medium |
| 2 | Banks of unequal steps (for example 1 : 2 : 2 or a small first step) in `power_quality`, with the regulator choosing combinations, so a plant with a light night load gets a bank the engine can check (turn 3) | medium |
| 3 | `protection_coordination` takes the line-to-neutral fault level and the device's rating at 230 V for single-phase circuits instead of Ik3max and the 400 V kind, as the model suggested for F3 | small–medium |
| 4 | A `maximumLength` check in the summary for circuits above 32 A: show the length against the cable (90 m > 56.7 m for F2) and say that the 5 s disconnection needs the device's thermal curve | small |
| 5 | A starter cable table in the plugin's examples (a public manufacturer data sheet like the one used here) so a first session has something to size with | small |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn |
| [`data/workbench/`](data/workbench/) | The cable table, the fictional analyser export with the descriptor of turn 6, the models the sessions wrote and the stored results of both rounds |
| [`data/hand1.py`](data/hand1.py), [`data/hand3.py`](data/hand3.py) | The independent hand calculations of the network and the bank |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Install `industrial-catalog`, `electrical-network`, `protection-coordination` and `power-quality-pfc` and enable
   them in an empty workbench; copy `tbl-faber-nyy-j.json` to `electrical-automation-tables/`, the two catalogs of
   `05_Software/tests/fixtures/{protection-coordination,power-quality-pfc}` to `electrical-automation-catalogs/` and the
   CSV to `electrical-automation-measurements/`.
2. In Ask mode send the prompts of turns 1, 2 and 3, each in a new session, approving the writes.
3. Check: 14.91 kA at MDB; 2.5 mm² for the heater with "governing disconnection"; F2's C40 fails breaking capacity;
   an automatic bank of about 30 kvar with 8.68 kvar per step and resonance orders 34.5 … 17.2; no shell command in the
   PFC turn.
