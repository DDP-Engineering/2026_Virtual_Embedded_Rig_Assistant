# Electronics calculations in VERA sessions — 2026-12-01

How an embedded developer uses VERA's electronics-calc plugin for the everyday sizing questions around a
microcontroller board: an ADC divider for a supply rail, I2C pull-ups, a linear regulator's temperature and a battery
node's life. These are the first real VERA sessions of the plugin. It was tested before by running elec-calc
directly.

**Verdict:** the plugin works as intended. Every number was right when checked by hand. No turn asked a question, used
a shell command or was refused, and each took 23–53 s. The model ran each operation's `--help` once, then the
operation, and named its assumptions: the unloaded divider, an estimated bus capacitance, Iq left out, and which
current the user's 85 mA included. The one finding was not in this plugin: a local plugin package carried the
plugin folder's `.ruff_cache`.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300 |
| Plugin | `electronics-calc` 0.4.0 (elec-calc, standard-library Python) |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" with electronics-calc enabled; a new session per turn |
| Driver | Playwright `_electron`; elec-calc is safe and asks nothing |

## The evaluation path

| # | Developer | VERA | Result |
|---|---|---|---|
| 1 | "I want to read a 12 V supply rail (it can rise to 14.4 V) on the Pico's ADC … E96 values … at least 10 % headroom at 14.4 V and draws under 100 uA. What will the ADC see at 12 V and at 14.4 V with 1 % resistors in the worst case?" | `divider` solving rBottom on E96, then `tolerance` corners at 12 V and 14.4 V | **121 k / 30.1 k**; 2.352–2.429 V at 12 V, 2.823–2.915 V at 14.4 V (11.7 % headroom), at most 96.26 µA; notes the 24 kΩ source impedance against the RP2040's sampling input — 53 s |
| 2 | "My board has an I2C bus at 3.3 V running at 400 kHz with about 150 pF of bus capacitance … Which pull-up resistors should I fit, from the E12 series?" | `i2c` pull-up in fast mode, `tolerance` on the chosen value | **1.8 kΩ** inside 967 Ω–2.36 kΩ, rise time 229 ns (≤ 241 ns with ±5 %); count the modules' own pull-ups in parallel — 41 s |
| 3 | "An AMS1117-3.3 LDO on my board takes 12 V and supplies 250 mA. It is a SOT-223 with thetaJA 90 K/W … maximum junction 125 C … the box can reach 50 C inside. Will it survive, and what is the most current it can deliver there?" | `losses` linear-regulator, `thermal` junction-ambient solving power and at 2.175 W, `dc` for the current | **No**: 2.175 W gives 246 °C; the limit is 0.833 W, about **96 mA** (82 mA with a 10 mA Iq); suggests a buck — 44 s |
| 4 | "An ESP32 sensor node runs from a 2000 mAh Li-ion cell. It sleeps at 12 uA, wakes every 5 minutes for 3 s at 85 mA average with a 0.4 s Wi-Fi burst at 240 mA in that window. How long does the battery last with 80 % usable capacity?" | `battery` life twice, for the two readings of "85 mA average" | **77.4 days** if 85 mA includes the burst, 62.4 days if not — 23 s |

Checked by hand:
- **Turn 1:** 14.4 × 30.1 / 151.1 = 2.869 V; the corner 14.4 × 30.401 / 150.19 = 2.915 V; 14.4 V / 149.59 kΩ =
  96.26 µA.
- **Turn 2:** 0.8473 × 1.8 kΩ × 150 pF = 228.8 ns.
- **Turn 3:** (125 − 50) / 90 / 8.7 V = 95.8 mA.
- **Turn 4:** (297 × 0.012 + 3 × 85) / 300 = 0.862 mA, and 1600 mAh / 0.862 mA = 77.4 days.

## Findings

| # | Finding | Fix |
|---|---|---|
| EC-1 | A plugin package read from a folder left out `__pycache__` but not the caches of Python's linters and test runners: the installed electronics-calc and the local catalog zip carried `scripts/.ruff_cache` (parts-search has one too) | `.ruff_cache`, `.pytest_cache` and `.mypy_cache` are left out like `__pycache__`, with the same "left-out" warning (REQ-FUNC-6dd00f25, spec REQ-DATA-4d4471f9) |

## What is not covered

- `rc`, `losses` for MOSFETs, diodes and passives, `converter`, Foster transients, `report` with references between
  results.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | A linear regulator's maximum current at a junction limit in one call (`losses` linear-regulator with `thermal` and `solveFor: iout`), so the model does not chain three operations (turn 3) | small |
| 2 | An ADC input model: divider plus the ADC's sampling capacitance and sample time, giving the settling error, which the model could only mention in turn 1 | small–medium |
| 3 | I2C pull-ups with the modules' own pull-ups as an input, so the parallel value and the resistor to add come out directly (turn 2's advice) | small |
| 4 | Battery life with self-discharge and a temperature derating of the capacity | small |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn |

## Repeating the evaluation

1. Install electronics-calc and enable it in a workbench.
2. In Ask mode send the prompts of turns 1–4, each in a new session.
3. Check: no question and no shell command; 121 k / 30.1 k with 2.915 V worst case, 1.8 kΩ, about 96 mA, 77 days.
