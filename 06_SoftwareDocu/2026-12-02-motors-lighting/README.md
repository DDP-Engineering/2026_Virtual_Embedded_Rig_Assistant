# Motor drives and lighting design in VERA sessions — 2026-12-02

How an engineer uses VERA's `motor-drives` and `lighting-design` plugins: a conveyor drive picked from the load, a
pump starter under a utility current limit, a small embedded actuator, an office and a workshop lit to EN 12464-1
values with an escape route checked to EN 1838. These are the first real VERA sessions of both plugins. Both bring
only a skill; the engines (`motor_drives`, `lighting_design`) are VERA's own write tools.

**Verdict:** every number the engines produced was right when checked by hand or with independent code: the pump's
starting currents, the star stage stopping at 1175 rpm and the softstarter stalling at 913 rpm; the office's 591 lx,
U0 0.82, UGR 20.7 and LENI 18.9 kWh/m²·a; the workshop's 320 lx and the escape route's 16.8 lx. The problems were on
the way to those numbers. The motor tool refused order codes and a motor without a circuit, never sized the VFD the
user asked for (it proposed DOL and sized nothing) and left the VFD start unknown for want of a torque ratio a drive
does not need. The lighting tool did not read a photometry file outside its own folder and silently ignored three
values the model wrote in natural places — reflectances inside `room`, a type's mounting height and a route
`polyline` — so the first workshop estimate was 384 lx instead of 320 lx and the escape route was replaced by an
open-area check that passed. The model noticed each time and repaired the input, at the cost of a shell command, a
copied file and extra runs. A proposed layout also placed 15 luminaires where 12 were enough. After the fixes, five
confirmation turns ran the same prompts with no refused tool call, no shell command and no copied file: the conveyor
got a sized VFD for a 5.5 kW motor, and the office and workshop took 53 s and 109 s instead of 73 s and 248 s. A sixth, the pump against a closed valve, got a star-delta
assembly from the starter catalog with its interlock and overload relay checked. No turn asked a question.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300 |
| Plugins | `motor-drives` 0.2.0 → 0.3.0, `lighting-design` 0.2.0 → 0.2.1, `industrial-catalog` 0.2.1 → 0.2.2 (starter catalog `cat-vera-starter` 2026-11-29.1 → 2026-12-02.1); `parts-search` 0.4.1 → 0.4.2 (French help only) |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "Motors and lighting", empty but for two fictional photometry files in `photometry/`; a new session per turn; the confirmation turns in two more clean workbenches with the same files (the second after LD-4 to LD-6), turn 11 in a third after MD-7 |
| Photometry | Written for this review with closed forms, so the engines can be checked: `panel-3600.ies` (LM-63-2002, Lambertian, I = 1145.9 cd x cos γ, 3600 lm, 30 W, 0.6 x 0.6 m) and `HB-20k.ldt` (EULUMDAT, I = 9549.3 cd x cos² γ, 20000 lm, 140 W) |
| Driver | Playwright `_electron`; it approved every card, as a user would |

## The evaluation path

| # | Engineer | VERA | Result |
|---|---|---|---|
| 1 | "I need to drive a belt conveyor … belt speed 1.2 m/s, drum 400 mm, steady belt pull 3.2 kN, moving mass 2000 kg … full speed in 3 s … 30 starts per hour … motor 35 m from the panel; panel 40 °C at 300 m. Pick the motor, the gearbox ratio and a VFD (use the starter catalog), and tell me the motor cable and its protection." | Imports the starter catalog, 10 web searches and 12 reads of SEW and Schneider documents, builds the model (one unit error, `kgm2`), `motor_drives` refused twice: no circuit feeds the motor (MD-2), `ATV930U75N4` is "not an item" (MD-1); third run stored | **7.5 kW 4-pole motor, ratio 25.6, ATV930U75N4 normal duty, 4G6 shielded cable, 25 A gG fuses**. The stored result proposes **DOL (conditional)** with 19 unknown criteria; the drive was never sized (MD-3, MD-4, MD-5) — 181 s, 41 steps |
| 2 | "Pump motor M2 … 15 kW, 400 V delta, 28.5 A, 1465 rpm, 6 terminals, Ist/In 7.5, Tst/Tn 2.4, Tu/Tn 2.0, Tk/Tn 3.1, J 0.09 + 0.35 kg·m², quadratic load 97 Nm with 8 Nm breakaway, locked-rotor 15 s, 6 starts/h (max 10). Utility allows 110 A, up to speed within 10 s. Compare DOL, star-delta and a softstarter, size the parts from the starter catalog and give me the connection and interlock scheme." | The same two refusals (MD-1, MD-2), then one run with `currentLimit` 3.5 | **No reduced-current starter meets 110 A**: DOL 213.75 A; star-delta 71.25 A in star but the star stage stops at ~1175 rpm and the switch to delta draws ~214 A; ATS22 at 3.5 x In (99.75 A) stalls at 913 rpm. Recommends a VFD; notes the catalog's 18 A contactors do not fit — 131 s |
| 3 | "Small embedded actuator: a vertical lead screw (8 mm lead, plastic nut) lifts a 3 kg sled at up to 50 mm/s, 0.3 s to speed; 24 V DC from a 5 A brick. NEMA 17 stepper or a small BLDC? Size torque, speed, driver and protection, and say what happens on power loss." | Loads `motor-starting` (not relevant: induction motors only, MD-6), 4 web searches, 2 reads | **NEMA 17 stepper**, 375 rpm, 0.038 N·m ideal and 0.076–0.152 N·m at 25–50 % screw efficiency, a 0.25–0.30 N·m target at 375 rpm, 1.5 A/phase driver class; a spring-applied brake because the sled can back-drive — 60 s |
| 4 | "Design the lighting for an open-plan office 8.4 m x 6 m with a 2.8 m ceiling … `photometry/panel-3600.ies` (3600 lm, 30 W). EN 12464-1 asks 500 lx maintained, U0 0.60, UGR 19 and Ra 80 … How many panels, where, and what is the energy use per year (LENI)? I want the positions as CSV for DIALux." | Writes a project naming `photometry/panel-3600.ies`; the first run used a Lambertian stand-in because the file is outside the photometry folder (LD-1); a shell command copies it, an edit renames it, `layout: true`, `export: "layout"` | **12 panels, 4 x 3** at x = 1.05/3.15/5.25/7.35, y = 1/3/5 m; **591 lx, U0 0.82, UGR 20.7 (misses 19)**, Ra 80; 360 W, 7.1 W/m², **LENI 18.86 kWh/m²·a**; CSV written — 73 s |
| 5 | "Our machining workshop is 24 m x 15 m, roof structure at 7 m; the high-bays hang at 6.5 m … `photometry/HB-20k.ldt` (20,000 lm, 140 W). We need 300 lx, U0 0.6, UGR 25 and Ra 80 … ceiling 0.5, walls 0.3, floor 0.2 … MF 0.67. How many high-bays and in what grid? Then check the escape route along the long wall, 1 m from it … at 10 % output on battery, EN 1838 at floor level?" | 55 s of its own PowerShell point calculation first; the file copied with `write`; the first run ignored `room.reflectances` and `types[].mountingHeight` (LD-2): 384 lx with 0.7/0.5/0.2 at 7 m; rewritten with luminaires at 6.5 m; the escape project's `polyline` route dropped and an open-area check passed instead (LD-3); fixed with `points` and `emergencyFactor` 0.1 | **12 high-bays, 4 x 3** at 6.5 m; **320 lx, U0 0.89, UGR 27.9 (misses 25)**; escape route **16.8–25.6 lx** on the centre line, 1.5 : 1 — 248 s, 29 steps, 13 approvals |

Confirmation turns after the fixes, in a clean workbench with the same prompts:

| # | Repeats | VERA | Result |
|---|---|---|---|
| 6 | turn 1 | `motor_drives` with `method: "vfd"` and `drive: "ATV930U75N4"` stored at the first call (a second run after adding `loadCharacteristic`); no refusal by the tool; one `electrical_model_change` refused `N·m` (proposal 6) | **5.5 kW ABB motor (11.4 A, 35.9 N·m), 25:1, ATV930U75N4**; the result proposes the **VFD, "the method chosen in the request"**, pass: 62.3 N·m from 19.8 A, 0.685 s run-up, drive current 16.5 A ≥ 11.4 A; the model recommends heavy duty for 30 starts/h — 170 s, 39 steps |
| 7 | turn 4 | Project names `photometry/panel-3600.ies`; read where it is, with a message; `layout: true`, `export: "layout"` | The same 12 panels, 591 lx, U0 0.82, UGR 20.7, LENI 18.86 — **53 s instead of 73 s, 3 approvals instead of 6, no shell command** |
| 8 | turn 5 | `room.reflectances`, `types[].mountingHeight` and the `polyline` route read as written; the LDT read in `photometry/`; no shell command, no copied file; the proposed layout was 5 x 3 = 15 (LD-4), so the model also ran a 12-luminaire variant | **12 high-bays 4 x 3** at 3/9/15/21 x 2.5/7.5/12.5 m: **360 lx, U0 0.67, UGR 28.8**; escape route at 10 %: **12.9 lx**, 2.0 : 1 — 129 s instead of 248 s, 23 steps |
| 9 | turn 5, after LD-4 to LD-6 | The proposed layout is **4 x 3 = 12** at once; the escape project's scenario dimming gets the new message and the model moves it to `emergencyFactor` | **360 lx, U0 0.67, UGR 28.8**; escape route **12.90 lx**, 2.01 : 1 — **109 s instead of 248 s, 21 steps, 7 approvals instead of 13** |
| 10 | turn 2 | The model builds source, circuit and motor itself; `motor_drives` stores at the first call; a second run with `method: "star-delta"` and `LC1D18P7`, `LC1D12P7`, `LRD21` by order code | The same verdicts: DOL 213.75 A, star-delta fails on ~214 A at the switch-over, softstarter at 3.85 x In = 109.7 A stalls; the star-delta assembly is sized (LC1D18P7 line and delta, LC1D12P7 star, LRD21 at 16.45 A) and the chosen method fails the proposal. The answer's "54.6 N·m" pump torque at 75 % speed is the model's own slip (97 x 0.75²); the engine's 60.48 N·m is right — 125 s, no refusal |
| 11 | turn 2 with the valve closed (30 Nm), star-delta asked for, after MD-7 | Imports the starter catalog 2026-12-02.1; `motor_drives` with `method: "star-delta"` and `LC1D18P7`, `LC1D12P7`, `LRD21`, `C10G32` by order code; a second run with `switchover: 0.97` | **Mechanical interlock pass** (LAD9V2 between KM2 and KM3) and **overload relay against the start pass**: 1.28 s at 4.33 x Ir below the 2 s minimum at 7.2 x Ir (class 10A). At the default 80 % switch-over the 214 A step fails the 110 A limit; at 97 % (74.7 A) star-delta passes and is proposed — 110 s, 24 steps, no refusal |

Checked by hand or with independent code ([`data/checks/`](data/checks/)):

- **Turn 1:** drum speed 1.2 / (π x 0.4) = 57.3 rpm; 3.2 kN x 0.2 m = 640 N·m and 3.84 kW; 2000 kg x 0.4 m/s² = 800 N;
  1468 / 57.3 = 25.6; 640 / 25.6 / 0.95 = 26.3 N·m; the mass referred to the motor 2000 x 0.2² / 25.6² = 0.122 kg·m².
  The 7.5 kW motor is one size larger than needed: 26.3 N·m x 153.7 rad/s = 4.0 kW steady and about 36 N·m while
  accelerating, which a 5.5 kW motor (36 N·m rated) on a drive with 150 % for 60 s covers.
- **Turn 2:** `motorcheck.py` (own Kloss curve and integration): Tn 97.77 N·m, breakdown at 1288.8 rpm, DOL 0.408 s;
  star stage torque 65.19 N·m against 64.96 N·m of pump torque at 1172 rpm (3.36 s); softstarter stall at 913 rpm at
  3.5 x In and 1072 rpm at 4 x In, first start at 5 x In = 142.5 A. All as the engine reported.
- **Turn 3:** 0.05 / 0.008 = 6.25 rev/s = 375 rpm; 3 x (9.81 + 0.167) = 29.9 N; 29.9 x 0.008 / 2π = 0.038 N·m; static
  holding 0.0375 N·m; 0.30 N·m x 39.3 rad/s = 11.8 W.
- **Turn 4:** `lightcheck.py` (own point-by-point direct component and three-surface radiosity): direct 461.6 lx,
  inter-reflected 129.4 lx, 591.0 lx, U0 0.824, UF 0.798 (engine 461.3, 129.3, 590.6, 0.824, 0.798); own CIE 117 UGR
  20.67 west, 20.23 south (engine 20.66, 20.23); LENI (360 W x 2500 h + 1 kWh/m² x 50.4 m²) / 50.4 m² = 18.86.
- **Turn 5:** the final grid at 6.5 m with 0.5/0.3/0.2 and MF 0.67: 319.9 lx, U0 0.888 (engine 319.9, 0.888); escape
  route at 10 % output and MF 0.67, 0.25 m steps: 16.80–25.62 lx on the centre line, 15.80–26.81 lx at ±0.5 m (engine
  16.79 lx, 1.5 : 1).
- **Turn 8:** the 4 x 3 grid at 3/9/15/21 x 2.5/7.5/12.5 m: 360.1 lx, U0 0.668 (engine 360, 0.67); escape route
  12.91 lx, 2.01 : 1 (engine 12.90, 2.01).
- **Turn 6:** Tn = 5500 / (2π x 1464 / 60) = 35.875 N·m; drive torque 19.8 / 11.4 x 35.875 = 62.31 N·m (below the
  stated 3.9 x Tn); run-up 0.158 x 153.31 / (62.31 − 26.95) = 0.685 s; transient need (26.95 + 0.158 x 153.31 / 3) /
  35.875 = 0.98, so 1 x In = 11.4 A.

## Findings

| # | Finding | Fix |
|---|---|---|
| MD-1 | `motor_drives` took catalog items only by item ID: `ATV930U75N4`, `LC1D18P7` were "not an item of catalog" (turns 1, 2), one wasted run each | Items are found by ID or order code (shared text normaliser; an order code several items carry is refused) |
| MD-2 | A motor fed straight from the source was refused with "not fed by exactly one circuit", without saying what to add (turns 1, 2) | The error says to add a circuit with a `feeds` relation to the motor; the skill describes the supply path the model needs |
| MD-3 | The user asked for a VFD, but the tool proposes the simplest method that passes and sizes only that: the result proposed DOL and the drive the model named was never checked (turn 1) | Request field `method`: the user's chosen method is proposed and its assembly sized, while every method is still compared; a chosen method that fails fails the proposal |
| MD-4 | The VFD start needed `startingTorqueRatio` and the full motor curve, which a drive start does not use, so it stayed unknown (turn 1) | The VFD runs up on its transient current; without a stated breakdown torque the IEC 60034-1 minimum of 1.6 x Tn caps it when Iov ≤ 1.6 x In (stated in the note), above that the start stays unknown |
| MD-5 | With `accelerationTimeMax` stated but an inertia missing, the drive's transient need was silently computed from the load alone (no acceleration torque) | The need is unknown and says which inertia is missing; a duty class whose continuous current is below In fails anyway |
| MD-6 | The plugin covers three-phase induction motors only, but nothing said so: the stepper turn loaded `motor-starting` for nothing (turn 3) | The skill description, README and help name the scope; steppers, BLDC and servos, and the motor and gearbox from the load, are sized by hand |
| LD-1 | A photometry file elsewhere in the workbench (`photometry/panel-3600.ies`) was not read: the first office run used a Lambertian stand-in, and the model needed a shell command (approval) to copy the file (turn 4); turn 5 copied the LDT with `write` | A name that is not in `electrical-automation-photometry/` but names a workbench file is read where it is, with a message |
| LD-2 | The tolerant reader ignored `room.reflectances` and `types[].mountingHeight` with only an "unknown key" message: the first workshop estimate used 0.7/0.5/0.2 and luminaires at 7 m, 384 lx instead of 320 lx (turn 5) | Reflectances and a mounting height inside `room` are read; `mountingHeight` on a type (or the project) is the z of its luminaires without one and of a proposed layout; the skill tells the model to act on "unknown key ignored" |
| LD-3 | An escape route written as `polyline: [{x, y}, …]` was dropped ("lacks a value it needs"), and because no route was left the engine checked the open area instead — which passed (turn 5) | `polyline`, `centreLine`/`centerLine` are read; a route without two points is named; when routes were asked for but none could be read, no open-area check stands in |
| LD-4 | The proposed regular layout took the arrangement with the squarest cells and counted a spare place as almost nothing: 12 needed high-bays became 5 x 3 = 15, 447 lx for a 300 lx target and 25 % more power; the model noticed and ran its own 12-luminaire variant (turn 8) | A spare place weighs its share of N like a stretch of the cells: 12 in 24 x 15 m is 4 x 3 |
| LD-5 | In the emergency profile a scenario's `dimming` (the model's first way to say "10 % on battery") was ignored silently; one run was wasted before `emergencyFactor` (turns 5, 8) | A message names `emergencyFactor` when a scenario is dimmed in an emergency project |
| LD-6 | A project file without an `id` got the warning "id lgt-office differs from the file name office" (turns 7, 8) | Only a stated id that differs is a warning |
| M-1 | `electrical_model_change` refused unit spellings the unit table already lists as aliases: `kgm2` (turn 1) and `N·m` (turn 6), one refused call each | The change stores a known alias in the table's spelling (`kg·m²`, `Nm`) before it validates: the same path as fix GP-1 of the grid review (`edit.ts`), with a test for these aliases; the stored file keeps one spelling per unit and an unknown unit is still refused |
| MD-7 | The starter catalog listed LAD9V2 but no contactor named it as its `mechanical-interlock` accessory, and LRD21 had no tripping band: every reversing and star-delta assembly from the starter stayed "not established" on both (turn 10) | LC1D09B7, LC1D09P7, LC1D12P7 and LC1D18P7 list LAD9V2; LRD21 carries the class 10A band (2–10 s at 7.2 x Ir, cold) from Schneider FAQ FA22893, as the test fixture already did; catalog 2026-12-02.1, `industrial-catalog` 0.2.2 |
| H-1 | The French help of both plugins had the control character U+0001 in place of 30 `;`, `:` and `?`; `parts-search` 0.4.1 had 10 more, also in place of the closing `»` of its prompt examples | Replaced with the punctuation of the English text; parts-search is 0.4.2 |

## What is not covered

- `motor_drives` with a protection-coordination result (starter coordination verdicts), reversing and inching,
  braking with `stopTimeMax`, an external softstarter bypass, a drive whose data lack thermal protection.
- `lighting_design` verification against a DIALux evo report, catalog ranking (`select`), requirement tables,
  cylindrical and vertical points, model lighting loads (`load-power`), a real manufacturer's photometry file.
- The model's own choices outside the engines: the 4G6 cable and 25 A gG fuses of turn 1 come from Schneider's
  manual as the model read it; they were not checked against the manual here.
- The three-surface flux transfer is the method of both the engine and the check script: it was verified as
  implemented, not against a photometric engine.
- Native Ubuntu.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | Drive-train sizing from the load: conveyor, hoist, pump, fan and lead screw to motor power, speed, torque and gearbox ratio with efficiencies, so turn 1's hand calculation becomes a cited operation that feeds `motor_drives` | medium |
| 2 | Small-motor sizing for embedded actuators: stepper pull-out against a torque–speed curve, BLDC Kt/current, driver current setting, supply current and back-drive/brake check (turn 3) | medium |
| 3 | A motor curve between pull-up and breakdown torque (interpolated, or points from a datasheet curve) instead of the flat minimum below breakdown speed, which makes the softstarter and star-delta verdicts very conservative (turn 2) | small–medium |
| 4 | Overload-relay start check by I²t scaling of the cited tripping band when the start multiple differs from the cited one (now "not established") | small |
| 5 | Emergency checks inside an interior project (an `emergency` block evaluated beside the interior scenarios), so the escape route does not need a second project with copied positions (turn 5) | small–medium |
| 6 | Done as finding M-1 | — |
| 7 | A requested drive `dutyClass`, or heavy duty preferred for frequent starts: the engine takes the first passing class (normal for the conveyor), while the model itself recommended heavy duty for 30 starts per hour (turn 6) | small |
| 8 | Done as finding MD-7 | — |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn and its approval cards |
| [`data/workbench/`](data/workbench/) | The two photometry files, the lighting projects and the electrical model the sessions wrote, the stored results of turns 1–5 (`round1-results/`) and of turns 6, 9, 10 and 11 (`confirmation-results/`) |
| [`data/checks/`](data/checks/) | `motorcheck.py`, `lightcheck.py` (independent checks) and `make_photometry.py` (the test photometry; the sessions used CRLF copies, stored here with LF, so their sha256 differ from the results) |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Install `industrial-catalog`, `motor-drives` and `lighting-design` and enable them in an empty workbench; put
   `panel-3600.ies` and `HB-20k.ldt` (from `make_photometry.py`) in `photometry/`.
2. In Ask mode send the prompts of turns 1, 2, 4 and 5 and `data/vera-session/turn11-prompt.txt`, each in a new session.
3. Check: `motor_drives` runs first time with order codes and sizes the VFD (`method: vfd`); turn 2 gives 213.75 A
   DOL, a star stage stuck near 1175 rpm and a softstarter stall at 913 rpm; no shell command or copy of a photometry
   file; the office 591 lx / U0 0.82 / UGR 20.7 / LENI 18.9; the workshop about 320 lx with 0.5/0.3/0.2 and 6.5 m; the
   escape route about 16.8 lx; turn 11's star-delta assembly with the mechanical interlock and the overload relay
   against the start both passing.
