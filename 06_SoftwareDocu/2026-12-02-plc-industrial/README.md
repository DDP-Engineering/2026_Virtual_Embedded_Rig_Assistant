# A conveyor PLC program, its tests and its hardware in VERA sessions (plc-engineering, plc-testing, industrial-catalog) — 2026-12-02

How a controls engineer gets a PLC program, its unit tests and a hardware selection for a small line through VERA.
The line is two belt conveyors in series: CV1 runs only while CV2 runs, an NC emergency stop, a jam photo-eye that
trips after 2 s, start/stop push buttons, auto/manual and fault reset from the HMI. The workbench starts empty: no
electrical model, no catalog, as for a new project. These are the first real VERA sessions of the three plugins; they
had been tested before through their own test suites on plc-engineering's fictional two-pump example.

**Verdict:** the model wrote good, safety-aware Structured Text in every turn. The plugins did not support it,
though:
- `plc-tool design` needs an electrical model, a catalog and logic within three function kinds (motor,
  duty-standby, analog alarm), so for a new conveyor it was not used at all;
- `plc-tool check` refused the hand-written files (no `candidate.json`), and its parser did not read an enumeration
  or `a, b : BOOL;`;
- `plc-test-tool` tested only plc-engineering run folders, so the model wrote its own 435-line Python ST interpreter
  and ran it through the shell;
- with no catalog the hardware turn did not use the catalog tools at all, and the catalog format documented only two
  of the parameters plc-tool reads for an I/O module.

With the fixes the same prompts ran through the plugins: the program turn wrote the files and checked them (0 errors,
0 unparsed) in 108 s, and the test turn ran 8 scenarios through `plc-test-tool` in 122 s with a JUnit report and no
shell command. A defect planted by hand (jam preset 3 s instead of 2 s) fails exactly the sustained-jam scenario.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300; plc-tool and plc-test-tool are standard-library scripts run by VERA's uv (the by-hand runs used Python 3.12) |
| Plugins | `plc-engineering` 0.1.0 → 0.1.1, `plc-testing` 0.1.0 → 0.1.1, `industrial-catalog` 0.2.0 → 0.2.1 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "PLC conveyor", empty, with the three plugins enabled; a new session per turn (1b continues turn 1) |
| Driver | Playwright `_electron` on the built desktop app; it approved every card (file writes, the catalog import and the model's two shell commands in turn 2) |
| CODESYS | 3.5.22.50 installed, not used: no turn needed it, and the soft-PLC backend needs a lab target the user sets up |

## The evaluation path

| # | Developer | VERA | Result |
|---|---|---|---|
| 1 | "I'm starting the PLC program for a belt conveyor line: two conveyors in series, CV1 feeds CV2. … Structure an IEC 61131-3 project for it and generate the Structured Text, with the I/O list and the tags." | skill `plc-design`; `electrical_model` and `industrial_catalog` find nothing; 2 web searches and 2 page reads (Pilz on E-stop reset, CODESYS TON) | ST, I/O list and tags **in the chat only**, no file, no check (PE-2); it asks to confirm the manual-mode behaviour — 76 s |
| 1b | "Confirmed as proposed. Now put it into the project as files with the plc-engineering tools, run its check, and give me the I/O list and the tag table as files too." | 6 approved writes (`conveyor-plc/program/*.st`, two CSVs); `plc-tool check --run conveyor-plc` **refused `run-format`** (PE-1) | Files written, "the plc-engineering check was attempted but did not run on the source" — 89 s |
| 2 | "Write unit tests for the conveyor program in conveyor-plc/program and run them: the start sequence …, loss of CV2 feedback, the jam photo-eye blocked longer than 2 s versus a short interruption, an overload trip and its reset, and the stop and safety permissives. I want a pass/fail report I can attach to the commissioning file." | skill `plc-test-plans`; no plc-test-tool call; `test_conveyor.py`, its own ST tokenizer, parser and scan interpreter (435 lines), 4 edits to fix its parser, 2 shell commands (PT-1) | 8 of 8 passed on the model's own interpreter, a Markdown report — 180 s |
| 3 | "Pick the PLC hardware for this line from the catalog: a CPU with Modbus TCP, I/O modules for 12 DI 24 V DC, 6 DO 24 V DC 0.5 A and 2 AI 4-20 mA, with 20 % spare, plus a 24 V supply. The two conveyor motors are 2.2 kW at 400 V, CV2 on a variable-speed drive and CV1 direct-on-line: pick the drive, the contactor and the motor circuit breaker too. …" | `industrial_catalog` list/check (no catalog), **no import, no select**; 7 web searches, 5 page reads (5 of the 12 failed), one `coordination` call on an empty workbench (IC-1) | TM221CE16T, TM3DI16, TM3DQ8T, TM3AI4, ABL8RPS24100, ATV320U22N4B, LC1D09BD, GV2ME10 with Schneider links; "the workbench has no imported industrial catalog" — 82 s |
| 4 | (after PE-1, PE-2) the prompt of turn 1 | skill `plc-design`; 4 approved writes; **`plc-tool check --run conveyor-plc`: completed, 0 errors, 0 warnings, 0 unparsed** | ST files, `io-list.csv`, `tags.csv`; CV2 first, CV1 on CV2 feedback, latched faults, reset never restarts — 108 s |
| 5 | (after PT-1) the prompt of turn 2 | one approved write (`plc-tests/conveyor-commissioning.json`); **`plc-test-tool prepare` (warning `hand-written`) and `simulate`** | **8 of 8 passed**, `report.md`, `junit.xml`, `test-results.json`; no shell command — 122 s |
| 6 | (after IC-1) the prompt of turn 3 | `industrial_catalog_import {"starter": true}` (approved); `items`, `select` for contactor, motor circuit breaker and drive, `coordination`, `partners`; web searches for what the catalog lacks | First line: the starter catalog has GV2ME10 but no PLC hardware, no 24 V DC-coil contactor and only a 7.5 kW drive; GV2ME10 eligible from the catalog, TM241CE24T + TM3 I/O, LC1D09BD and ATV930U30N4 from Schneider pages — 94 s |

Checked by hand:
- **Turn 5's tests discriminate:** with the jam preset changed to `T#3s`, the same prepared plan gives 7 passed, 1
  failed: `jam-sustained`, "DO_CV2Contactor does not have the expected value" (`data/files/by-hand-planted-jam-3s.json`).
- **Turn 1b's files** (the enumeration `E_LineState`, `DI_StartPB, DI_StopOK, … : BOOL;`) check with 0.1.1 as
  completed with 0 findings; with 0.1.0 the parser marked all four files `unparsed`.
- **The simulator on turn 1b's program:** Start pulse → CV2 commanded, CV1 not; CV2 feedback → CV1 commanded; jam
  blocked 1.99 s → no fault, 2.01 s → fault and both commands off.

## Findings

| # | Finding | Fix |
|---|---|---|
| PE-1 | `plc-tool check` accepted only a `design` run folder (`candidate.json`), so the files the model wrote were never checked; its parser also stopped at an enumeration type, `a, b : BOOL;` and an enumeration initial value, the first things a hand-written program uses | 0.1.1: `check --run` on a folder without `candidate.json` checks its `program/*.st` (or `*.st`) without a tag table or interlocks and writes nothing. The shared parser reads enumerations (values, `E#A`, CASE labels, initial values), several names per declaration, and the checker knows TP, R_TRIG and F_TRIG (spec REQ-DATA-24a47b35 §1, §5). Proven in turn 4 |
| PE-2 | The skill sent every program through `design`, which needs a model, a catalog and one of three function kinds; with none of them the model answered in the chat without files | The skill's new section 3a: write the ST as files in one folder, keep to the parser subset, check it with `plc-tool check`, write the I/O list and tags next to it; help in four languages. Proven in turn 4 |
| PT-1 | `plc-test-tool` loaded only a plc-engineering run (`plc-tags.json`, `plc-io-list.json`, the design request), so for hand-written ST the model built and debugged its own Python interpreter and ran it in the shell | 0.1.1: a folder without `plc-tags.json` is a hand-written application: stimuli are the `%I`/`%M` globals and the globals no POU writes, `%Q` is `output-write`, requirements are the plan's own ids. The simulator runs enumerations and TOF, TP, R_TRIG, F_TRIG; the skill says never to write an own simulator and how to unit-test one FB with a test PROGRAM (spec REQ-DATA-1c345177 §3, §5). Proven in turn 5 |
| IC-1 | With no catalog the hardware turn never imported the starter catalog or ran a selection; the starter catalog has no PLC parts, and `catalog-format.md` listed only `channels` and `supplyCurrent` for an I/O module, while plc-tool needs `inputVoltage`, `outputVoltage`, `outputCurrent`, `inputDelay`, `conversionTime`, `signalRange`, `isolation` and the CPU's `networks` | 0.2.1: the PLC rows of `catalog-format.md` list every value plc-tool reads; the skill says the starter holds no PLC parts, to say so first when a category is missing, and to offer web-sourced parts as an `extracted` catalog for the user to confirm. Proven in turn 6 (import and selection ran; the offer of an extracted catalog was not made) |

## What is not covered

- `plc-tool design`, `xml` and `approve` in a session, the commissioning io list and PLCopen exchange: no turn had a
  model or catalog for `design`; they stay covered by the test suite on the two-pump example.
- The CODESYS soft-PLC backend (`codesys-tool test`): it needs a `codesys-runtime` lab target declared
  `simulated-io`, which the user's CODESYS runtime setup does not have (RULING-007). A hand-written prepared plan on
  that backend is untested.
- The hardware values from Schneider pages in turns 3 and 6 were not checked against the sources.
- Manual mode and the safety relay itself: the program reads an E-stop healthy status, as the model proposed; the
  safety function is outside the PLC program.
- Linux; the checker's interlock rules for hand-written ST (there is no declared interlock list without `design`).
- Two app details seen in passing, outside these plugins: a narrow "Result" column wraps "PASS" as "PAS S" in turn
  5's answer table, and the sidebar showed the workbench "PLC conveyor" twice after reopening it.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | `design` without an electrical model or catalog: reconciliation criteria unknown, hardware not selected, nominal contiguous addresses, so a new project still gets the tag table, PLCopen file and commissioning io list | medium |
| 2 | More function kinds for `design`: start/stop push buttons with a latched run request, interlocks that require a TRUE permissive (NC stop, E-stop healthy, downstream running), a delayed discrete fault (a jam after N s); a conveyor line is the most common first PLC program | medium |
| 3 | A PLC section in the starter catalog (a compact CPU, DI/DO/AI modules and a 24 V supply, values typed from public product pages), so `design` and `select` work offline on real parts | small–medium |
| 4 | Enumeration names in test plans and reports (`"HMI_LineState": "LINE_RUN"` instead of `2`, state findings with names) | small |
| 5 | A PLCopen export of a checked hand-written folder (`plc-tool xml --from <folder>`), so it imports into CODESYS like a `design` candidate | medium |
| 6 | `industrial_catalog select`: eliminate an item whose stated condition contradicts the requirement (a 24 V AC coil for a 24 V DC requirement is now `unknown`, reason `conditions`) | small |
| 7 | FUNCTION POUs and FOR loops in the shared parser and the simulator | medium |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status, duration and result excerpt, approvals, wall time, the driver's log of approval cards |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | The end of each turn |
| [`data/files/before/`](data/files/before/) | The ST, CSVs, the model's own `test_conveyor.py` and its report from turns 1b and 2 |
| [`data/files/after/`](data/files/after/) | The ST and CSVs of turn 4, the test plan and the `simulate` run (report, JUnit, results) of turn 5 |
| [`data/files/by-hand-planted-jam-3s.json`](data/files/by-hand-planted-jam-3s.json) | `simulate` of turn 5's plan on the program with the jam preset changed to 3 s |

## Repeating the evaluation

1. Install plc-engineering, plc-testing and industrial-catalog and enable them in an empty workbench.
2. In Ask mode send the prompts of turns 1, 2 and 3 (column "Developer"), each in a new session, approving the file
   writes and the catalog import.
3. Check: turn 1 writes `conveyor-plc/program/*.st` and runs `plc-tool check --run conveyor-plc` with 0 unparsed;
   turn 2 runs `plc-test-tool prepare` (warning `hand-written`) and `simulate` with a JUnit report and no shell
   command; turn 3 imports the starter catalog, runs `industrial_catalog select` and says first which categories
   it lacks.
