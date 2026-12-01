# ngspice circuit simulation in VERA sessions — 2026-12-01

How an embedded developer uses VERA's ngspice plugin for the small circuits around a microcontroller: an ADC
anti-alias filter, an LED on a GPIO, the output filter of a buck converter, a battery divider with tolerances, and
their own netlist with a mistake in it. The first real VERA sessions of the plugin (it was tested before by running
ngspice-tool directly against analytic references).

**Verdict:** every answer was right and no turn asked a question. The turns were short: 40–76 s, with no approval
for the simulations. The plugin could not say where a signal crosses a level, though. For a filter's corner the
model checked a frequency it had computed by hand (turn 1) or searched the series file with grep (turn 5). It also
lost a run to underscores in its measurement ids and to a point limit it was not told how to meet. With the new
`crossing` measurement and three small fixes, turn 6 got the corner and the rise time of a two-stage filter in one
request each. Both values match the analytic solution.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300 |
| Plugin | `ngspice` 0.3.1 → 0.4.0, installed with Install with dependencies: the pinned official ngspice-47 (13.8 MB 7z from SourceForge, 7.7 s) |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" with ngspice enabled; a new session per turn |
| Driver | Playwright `_electron`; it approved writes and edits in the workbench (ngspice-tool is safe and asks nothing) |

## The evaluation path

| # | Developer | VERA | Result |
|---|---|---|---|
| 1 | "I want an RC low-pass in front of the Pico's ADC input: 10 kOhm in series and 10 nF to ground. Simulate it and tell me the -3 dB frequency and how much a 50 kHz signal is attenuated." | netlist, request, `validate`, `run` (AC 10 Hz–100 kHz) with `value-at` at 1591 and 1592 Hz (NG-1) | fc **1.59 kHz**, **−29.95 dB** at 50 kHz — 40 s |
| 2 | "A red LED (about 1.9 V at 10 mA) hangs on a Pico GPIO at 3.3 V through 100 Ohm … what series resistor would bring the current to 8 mA? The GPIO pin itself has an output resistance of roughly 40 Ohm." | netlist with the LED as a fixed 1.9 V source (NG-5), operating point of both cases | **10 mA**, **10 mW** in the resistor, **135 Ω** for 8 mA, named as a fixed-drop approximation — 41 s |
| 3 | "… 12 V to 5 V synchronous buck at 500 kHz for a 1 A load: 10 uH (50 mOhm DCR) and 22 uF ceramic (5 mOhm ESR) … output ripple, inductor ripple current, DCR losses, ripple under 20 mV p-p?" | ideal switch node, a 0 V sense source, transient over the last 40 µs of 6 ms; first run refused (NG-2, NG-3); `ripple`, `average`, `average-power` and a criterion | **Pass**: 6.98 mV p-p, 0.585 A p-p, 51.4 mW in the DCR; the answer names DC bias and ringing as not modelled — 76 s |
| 4 | "My battery monitor divides a Li-ion cell (4.2 V full) with 100 kOhm on top and 47 kOhm … The resistors are 1%. Run a Monte Carlo with 200 runs …" | `.param` netlist, `sweep` with `monteCarlo` (seed 42, uniform ±1 %), report read twice (NG-4) | **1.3267–1.3598 V**, 33 mV ≈ 41 counts; the tolerance corner 1.3612 V named as the worst case — 67 s |
| 5 | "circuits/aa-filter.cir is my two-stage RC anti-alias filter, meant to be 1 megaohm and 1 nF per stage. Simulate it and tell me its -3 dB frequency and its attenuation at 1 kHz." (the file has `1M`) | `validate` warned about `1M` (milli); the model simulated a copy with `1MEG` and left the file alone; corner found with `grep ",-3\.00"` in series.csv (NG-1) | **59.4 Hz**, **−32.6 dB** at 1 kHz; the `1M` mistake explained — 40 s |
| 6 | (after the fixes) "Fix circuits/aa-filter.cir so each stage really is 1 megaohm and 1 nF, then tell me the filter's -3 dB frequency and the 10-90 % rise time of its response to a 0 to 3.3 V step." | `edit` of the netlist, AC `run` with a `crossing` at −3 dB, a step netlist and a transient with two `crossing`s | **59.42 Hz** and **5.858 ms** (0.584 → 6.442 ms); no grep, no hand calculation — 46 s |

Checked by hand:
- **Turn 4:** 4.2 V × 47.47 k / 146.47 k = 1.3612 V.
- **Turn 6:** the step response of two loaded RC stages gives 0.583 ms, 6.441 ms and 5.858 ms analytically. The
  −3.000 dB point is 59.42 Hz; the half-power point (−3.01 dB) is 59.56 Hz.
- **The crossing on ngspice-47:** a 10 k / 100 n step gives t10 = 0.10537 ms against RC·ln(10/9) = 0.10536 ms, and
  t90 = 2.3026 ms against RC·ln 10.

## Findings

| # | Finding | Fix |
|---|---|---|
| NG-1 | No measurement said where a vector crosses a level, the usual question for a filter (corner frequency), a step (rise time) or a threshold. The model checked a corner it already knew (turn 1) or searched series.csv with grep (turn 5); a circuit without a closed form had no supported answer | 0.4.0: `crossing` {vector, level in V, A or dB, direction rising/falling/either, occurrence, window}: the time, frequency or swept source value, interpolated on a logarithmic axis for AC; fewer crossings give `unknown` with their count. Skill example for −3 dB and 10–90 %. Proven in turn 6 and against the README's RC fixture |
| NG-2 | Measurement ids with `_` (`output_ripple`) were refused; the model's first buck run failed on six ids | Ids may contain `_` |
| NG-3 | A transient over the point limit was refused without a way out; points count from 0 also with `start`, which the model did not expect | The refusal names a larger step, a shorter stop or the long profile; the skill says that points count from 0 |
| NG-4 | A sweep report listed all 200 points before its summary, so the model read the report twice to find min and max | The summary comes before the points |
| NG-5 | Nothing told the model when a part needs its own model: the LED became a fixed 1.9 V source, so the 8 mA resistor was arithmetic. With one V–I point given this is defensible, and the answer said so | The skill asks for a `.model` or subcircuit when the answer depends on the part's curve, and to name a fixed-source stand-in as an approximation |

## What is not covered

- DC sweeps, noise, temperature sweeps, `compare` and `report` over several runs, a KiCad-exported netlist, vendor
  models (`.lib` with subcircuits), native Ubuntu.
- A comparison with hardware: the ADC filter or an RC step on the Pico measured with the ATK-DL16 (threshold 1.6 V:
  t = RC·ln(3.3 / 1.7)).
- LTspice has its own copy of the measurement code: no `crossing` and the same id rule (proposal 1).

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | The same `crossing` and id rule in ltspice-tool, which keeps its own copy of the request and measurement code | small |
| 2 | A `corners` sweep: every combination of each tolerance's minimum and maximum, so a worst case comes from the tool and not from a formula in the answer (turn 4) | small–medium |
| 3 | Simulation against hardware: an RC on a Pico pin captured with sigrok, and ngspice's crossing compared with the measured threshold time in one report | medium |
| 4 | A component-model step: fetch a part's SPICE model from the vendor (parts-search already finds datasheets) into the workbench and check it with `validate` | medium |
| 5 | A Bode summary for AC runs: DC gain, −3 dB corner, the gain at chosen frequencies and the roll-off per decade in one measurement | small |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn |
| [`data/netlists/`](data/netlists/) | The netlists and requests the sessions wrote, and the planted `aa-filter-as-given.cir` |
| [`data/by-hand/rc-step.cir`](data/by-hand/rc-step.cir) | The 10 k / 100 n step used to check the crossing on ngspice-47 |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Install ngspice with Install with dependencies and enable it in a workbench; copy `aa-filter-as-given.cir` to
   `circuits/aa-filter.cir`.
2. In Ask mode send the prompts of turns 1–6, each in a new session.
3. Check: no question; no grep or hand-computed corner; fc 1.59 kHz, 10 mA, 6.98 mV ripple, 1.327–1.360 V, the `1M`
   warning, 59.4 Hz and 5.86 ms.
