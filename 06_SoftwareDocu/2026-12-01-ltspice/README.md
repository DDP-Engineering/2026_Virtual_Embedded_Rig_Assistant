# LTspice circuit simulation in VERA sessions — 2026-12-01

How an embedded developer uses VERA's LTspice plugin: their own `.asc` schematic, a buck regulator from LTspice's
library of Analog Devices models, and the same request on LTspice and ngspice. These are the first real VERA sessions
of the plugin. It was tested before by running ltspice-tool directly.

**Verdict:** all answers were right and no turn asked a question. The plugin did not help with the reason to use
LTspice, its library of vendor models. To use the LT8609 model, the model looked through `%LOCALAPPDATA%\LTspice`
with three shell commands and five web searches, then read the symbol for the pin order and the example for the
component values. It also lacked the `crossing` measurement that ngspice gained that day, so "the same request on
both engines" no longer held and the rise time was computed in PowerShell. With the new `part` operation and the
ngspice fixes ported, the confirmation turn found the LT8606, its pins and its example values with one call. It
measured the switching frequency with two crossings, needed no shell command and noted that 0.5 A exceeds the part's
continuous rating.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300 |
| Engine | LTspice 26.1.1 for all users (`C:\Program Files\ADI\LTspice`), library unpacked in `%LOCALAPPDATA%\LTspice` |
| Plugins | `ltspice` 1.0.0 → 1.1.0, and `ngspice` 0.4.0 for turn 3 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" with ltspice and ngspice enabled; a new session per turn |
| Driver | Playwright `_electron`; it approved writes and edits in the workbench; a person approved the shell commands the model asked for, as a user would |

## The evaluation path

| # | Developer | VERA | Result |
|---|---|---|---|
| 1 | "Simulate my LTspice schematic circuits/rc-filter.asc and tell me its -3 dB frequency and the phase there." | `run` of the schematic (converted by LTspice), refused once for `_` in ids (LT-2), then `value-at` at 1587.77 and 1591.55 Hz (LT-1) | −3.000 dB at **1587.8 Hz**, −44.93°; the half-power point 1591.55 Hz at −45.00° — 56 s |
| 2 | "Using LTspice's own LT8609 model, simulate a 12 V to 3.3 V buck at 1 A load and about 2 MHz switching. Tell me the output ripple and the efficiency in steady state." | 5 web searches; 2 shell commands to find `LT8609.sub`, the symbol's pin order and LTspice's example (LT-3); three runs refused or wasted (ids, a start-up after the window, the point limit); a Python script over series.csv for the frequency (LT-1) | **1.25 mV** ripple, **93.9 %**, 2.026 MHz, 3.306 V — 232 s |
| 3 | "Check circuits/aa-filter.cir on both LTspice and ngspice with the same request: the gain at 10 Hz, 59.4 Hz and 1 kHz and the 10-90 % rise time for a 0 to 3.3 V step. Do the two engines agree?" | the same AC and transient requests on both engines; `crossing` worked on ngspice only, so a PowerShell script read both series (LT-4) | Equal to six digits: −0.118454, −2.998256 and −32.638477 dB, rise time **5.858275 ms** on both — 88 s |
| 4 | (after the fixes) "Using LTspice's own LT8606 model, simulate a 12 V to 5 V buck at 0.5 A load. Tell me the switching frequency, the output ripple and the efficiency in steady state." | `part --name LT8606` first (2.4 s); netlist from its pins and example values; one run hit the 120 s default limit (LT-5), then a soft start and a longer window; frequency from two rising crossings | **1.987 MHz**, **0.956 mV**, **92.1 %**, 4.942 V; the answer says ADI rates the LT8606 at 350 mA continuous, so 0.5 A is an overload — 385 s, no shell command |

Checked by hand:
- **Turn 3:** the analytic rise time of two loaded RC stages is 5.858 ms; the LTspice raw data agrees with ngspice
  to six digits.
- **Turn 4:** the LT8606 feedback divider, 1 MΩ over 187 kΩ with a 0.778 V reference, gives 4.94 V, as simulated.
- **`part`:** for LT8609 it returns 11 pins in the order the session had found by hand (BST, SW, INTVCC, RT, SYNC,
  FB, TR/SS, PG, VIN, EN/UV, GND) and the example's 18.2 kΩ, 2.2 µH (Rser 3 mΩ), 1 MΩ / 187 kΩ and `.tran 500u
  startup`.

## Findings

| # | Finding | Fix |
|---|---|---|
| LT-1 | No measurement for where a vector crosses a level: a corner from `value-at` at a frequency computed beforehand (turn 1), a switching frequency from a Python script (turn 2) | `crossing`, as in ngspice 0.4.0 (log-axis interpolation for AC, direction, occurrence); a switching frequency is two rising crossings. Proven in turn 4 and on the RC fixture with LTspice |
| LT-2 | Measurement ids with `_` were refused (turns 1 and 2) | Ids may contain `_` |
| LT-3 | Nothing described a part of LTspice's library, the reason to use LTspice: finding the model, the pin order and a working set of component values took shell commands into `%LOCALAPPDATA%` and web searches | 1.1.0: `ltspice-tool part --name NAME` returns the model file and its `.lib` line, the pins in netlist order with an instance line, and the components and directives of LTspice's example; an unknown name lists the nearest names. Proven in turn 4 |
| LT-4 | The skill promised "the same request as ngspice-tool's", but after ngspice 0.4.0 a request with `crossing` was refused by LTspice | The request model is equal again; the point-limit hint and summary-first report are ported too |
| LT-5 | A switching regulator over milliseconds with nanosecond steps meets the 120 s default limit; turn 4 lost two minutes to a timeout | The skill says to set `timeLimit` (up to 600 s, 1700 s long) for such runs |

## What is not covered

- `sweep` and Monte Carlo on LTspice, noise, `compare` and `report`, a hierarchical schematic, an encrypted vendor
  model (refused by design), `part` for a part without an example schematic.
- The simulated efficiencies against a bench: no LT8609 or LT8606 board was measured.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | `part --copy-example`: copy LTspice's example schematic into the workbench so `convert` and `run` can start from it unchanged | small |
| 2 | A steady-state helper for switchers: find the first window where the output's average changes less than a given share between consecutive windows, instead of the model guessing start times | small–medium |
| 3 | `crossing`-based period and duty cycle as measurements of their own (`period`, `duty`) for switch nodes and PWM | small |
| 4 | A shared request and measurement module for ngspice-tool and ltspice-tool (one copy, like `workspace.py`), so the two cannot drift apart again | medium |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn and the shell search for the library in turn 2 |
| [`data/netlists/`](data/netlists/) | The test schematic, and the LT8609 and LT8606 netlists and requests the sessions wrote |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Install LTspice 26 and start it once so it unpacks its library; install ltspice (and ngspice for turn 3) and enable
   them in a workbench with `rc-filter.asc` and `aa-filter.cir`.
2. In Ask mode send the prompts of turns 1, 3 and 4, each in a new session.
3. Check: `part` before any netlist, no shell command, `crossing` on both engines; 1.59 kHz, 5.858 ms on both, about
   2 MHz and 92 % for the LT8606.
