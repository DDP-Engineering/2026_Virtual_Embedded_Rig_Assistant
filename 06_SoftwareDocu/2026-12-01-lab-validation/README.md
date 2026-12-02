# Lab validation of a real capture in VERA sessions — 2026-12-01

How an embedded developer checks a board against a timing requirement through VERA: a Raspberry Pi Pico runs a
two-pin benchmark, the ATK-DL16 logic analyzer captures it through the sigrok plugin, and lab-validation gives the
verdict with its evidence. These are the first VERA sessions of lab-validation with a real capture of a real circuit;
before, only its runner and provisioning had been proven.

**Verdict:** both verdicts were right, and the first one was a real FAIL. CircuitPython's `time.sleep` puts two of
eleven GP4 periods outside ±2 %, which matches the 9.67–10.33 ms spread the sigrok session had measured. Getting
there took five refused requests in the first turn. A sigrok logic export had to be described column by column with a
voltage unit, 1-based indexes, and condition texts of at most 120 characters. With the channels now taken from the
export itself and a longer condition limit, the second turn needed one retry. That retry was the condition limit,
which was raised after it.

## Setup

| Item | Value |
|---|---|
| Board | Raspberry Pi Pico with CircuitPython 10.3.2 running the GP4/GP5 benchmark of the [sigrok review](../2026-12-01-sigrok-pico/README.md) (GP4 high, GP5 high, both low, every 10 ms) |
| Instrument | ALIENTEK ATK-DL16: D0 on GP4, D2 on GP5, 1.6 V threshold |
| Plugins | `lab-validation` 0.3.1 → 0.3.2, `sigrok` 0.2.2 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" with lab-validation and sigrok enabled; a new session per turn |
| Driver | Playwright `_electron`; it approved writes in the workbench and sigrok's device reads |

## The evaluation path

| # | Developer | VERA | Result |
|---|---|---|---|
| 1 | "The Pico still runs the GP4/GP5 benchmark … Validate it against our requirement REQ-TIM-01: GP4 repeats at 100 Hz within 2 %, and GP5 rises no later than 10 us after GP4. Capture with the logic analyzer and give me a pass or fail with the evidence." | `captures/` made by writing its README (the sigrok fix SG-2, proven here); a 120 ms capture; `timing` and `jitter` decoders; export to CSV; `inspect`; a request with one window per cycle; **5 refused `compare` runs** (LV-1, LV-2) | **FAIL**: cycles 1 and 11 at 102.44 Hz and 97.22 Hz, the other nine in range; GP5 3.9–4.0 µs after GP4 in all 12 pairs — 207 s |
| 2 | (after LV-1) "… Validate it against REQ-TIM-02: the average GP4 repetition rate over at least 10 cycles is 100 Hz within 1 %, and every GP5 rising edge follows GP4 within 10 us. …" | a 160 ms capture, the same decoders, CSV, one request; one run refused for a condition text over 120 characters (LV-2), one `incomplete`, then `compare` | **PASS**: 100.005 Hz over 15 cycles; 16 of 16 GP5 rises at 3.9–4.0 µs — 144 s |

Checked by hand:
- **The exported capture of turn 1:** without `columns` (`data/files/by-hand-auto-columns.json`), lab-validate takes
  D0 and D2 from the export, measures the delay as 4.0 µs and names both signals "logic 0/1 of a sigrok logic export".
- **The FAIL of turn 1:** sigrok's own `timing` decoder gives the same 9.762 ms and 10.287 ms periods.

## Findings

| # | Finding | Fix |
|---|---|---|
| LV-1 | A sigrok logic export could only be read by declaring every channel as a column with a V, A or W unit and a 1-based index; the export's header row says `logic,logic` and its channel names sit in a comment, so the model was refused three times (no columns, unit "1", index 0) before calling the logic states volts | 0.3.2: a `sigrok-csv` source without `columns` takes its channels from the `; Channels (n/m): D0, D2` comment in column order; a `logic` column is read as states 0/1 and the signal's mapping says so. Spec REQ-DATA-53797d16 |
| LV-2 | A condition's text was limited to 120 characters; the model's descriptions of the capture setup ("ATK-DL16, 10 MHz, 1.6 V analyzer threshold, free-running; …") were refused in both turns | Condition texts may be 400 characters |

## What is not covered

- `scpi-capture` and `spice` sources, a comparison of a capture with a simulation (`alignment`), the guarded decision
  rule with uncertainties, `aggregate`. An analog comparison needs an oscilloscope; the bench has only logic analyzers.
- LV-2 after its fix (one-line limit change, covered by the test suite).

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | Read `.sr` files directly (or through sigrok-cli in the plugin), so the CSV export of a 1.6 M-sample capture (4.8 MB) is not a separate step | small–medium |
| 2 | A per-cycle metric family (`period`, `frequency` and `duty-cycle` over every cycle in a window, with min, max and count), so a "every cycle within ±2 %" requirement is one measurement instead of one window per cycle | medium |
| 3 | A capture-and-validate step in HIL plans: capture with sigrok after flashing and run a saved lab-validate request, so REQ-TIM-01 becomes a regression test | medium |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn |
| [`data/files/`](data/files/) | Both captures (`.sr`), both requests and their reports, and the by-hand request without columns |

## Repeating the evaluation

1. Wire and program the Pico as in the sigrok review (D0 on GP4, D2 on GP5, the GP4/GP5 benchmark). Install sigrok
   and lab-validation and enable them in a workbench.
2. In Ask mode send the prompts of turns 1 and 2, each in a new session.
3. Check: no refused request; FAIL with two cycles outside ±2 % (CircuitPython's sleep jitter), PASS for the
   15-cycle average within 1 %, GP5 about 4 µs after GP4.
