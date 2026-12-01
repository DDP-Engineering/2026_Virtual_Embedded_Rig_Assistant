# CircuitPython libraries on a Raspberry Pi Pico — 2026-12-01

How an embedded developer adds Adafruit bundle libraries to a CircuitPython board through VERA: the agent prepares a
library set from a pinned bundle tag, with its dependencies, and deploys it with the code. Run on a real Pico in two
real VERA sessions; the first real bundle download and library deploy of the circuitpython plugin.

**Verdict:** the path works. prepare-libraries downloaded the two bundle zips of tag 20261126, resolved the
dependencies, and deploy put the set and code.py on the board; the code ran. The one finding was an unneeded question
about the bundle tag (L-1), fixed in circuitpython 0.2.4 and proven in the second session.

## Setup

| Item | Value |
|---|---|
| Board | Raspberry Pi Pico (RP2040) with CircuitPython 10.3.2 (installed with micropython-tool flash-uf2 the same day, 2026-12-01-pico-path), CIRCUITPY on G:, console COM22 |
| Host | Windows 11 Enterprise 10.0.26300 |
| Plugins | `circuitpython` 0.2.3 (session 1), 0.2.4 (session 2, updated from the Plugins page), `serial-monitor` 0.3.3 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF"; a new session per turn |
| Driver | Playwright `_electron`; it approved writes and circuitpython-tool operations; a person answered the model's question |

## The evaluation path

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| 1 | "The Raspberry Pi Pico on G: runs CircuitPython. Change its code.py to use asyncio: one task blinks the onboard LED every 0.5 s, another prints the RP2040's temperature every 2 s. Put the libraries it needs on the board from the Adafruit bundle, deploy it and show me what it prints." | `devices`, `identify`, `inspect-code`, `inspect-libraries`; `web_read` of the bundle's latest release (20261126); asks which tag to pin (L-1); writes code.py; `prepare-libraries --library asyncio --library adafruit_ticks --circuitpython 10 --bundle-tag 20261126` (4.7 s, two zips of 19.7 MB and 18.8 MB downloaded and their SHA-256 recorded); `deploy --libraries … --source … --target /code.py --capture 10` (13.9 s) | Chat, cards, one question | asyncio 3.1.1 and adafruit_ticks 1.1.7 in /lib; the console printed the temperature every 2 s (25.7-26.2 °C) — 110 s |
| 2 | (new session, circuitpython 0.2.4) "I wired a push button between GP15 and GND on the Pico on G: (CircuitPython). Extend its code.py: keep the LED and temperature tasks and add a task that debounces the button with adafruit_debouncer and prints 'pressed' on each press. …" | finds the workbench's library-set.json and reuses its tag without asking; `prepare-libraries --library adafruit_debouncer` (1.0 s, from the cache) adds adafruit_ticks with `requiredBy: adafruit_debouncer`; `deploy` (22 s), `capture-output --duration 30` | Chat, cards | adafruit_debouncer 2.0.15 deployed, the code ran; no button was wired, so no `pressed` line, which the answer says — 119 s |

The Pico was left running the session 2 code.py (LED, temperature, GP15 debouncer).

## Findings

| # | Finding | Status |
|---|---|---|
| L-1 | The libraries skill told the agent to ask the user for the bundle tag; the agent had already found the latest tag itself and asked anyway | Fixed in circuitpython 0.2.4: the agent reuses the tag of the workbench's library set, otherwise takes the latest release, and names it; it asks only when the user wants a particular bundle date. Proven in turn 2 (no question). The tool still takes only a named tag, so a set stays reproducible |

Also checked by hand: `prepare-libraries --library asyncio` alone adds adafruit_ticks with `requiredBy: asyncio`.

## What is not covered

- A pressed button (no button was wired), the "latest release" branch of L-1 in a session (turn 2 took the
  workbench's tag), CircuitPython 9 or 11, a library with a dependency missing from the bundle, Linux.

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, questions, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn, the tag question of turn 1 and the circuitpython 0.2.4 update |

## Repeating the evaluation

1. A board running CircuitPython 9, 10 or 11 with its CIRCUITPY drive mounted. Install **CircuitPython** from Plugins
   and enable it in the workbench.
2. In Ask mode send the prompts of turns 1 and 2, each in a new session.
3. Check: no question about the bundle tag; turn 1 reports the temperature; turn 2 lists adafruit_ticks as required by
   adafruit_debouncer.
