# sigrok with an ATK-DL16 and a Raspberry Pi Pico — 2026-12-01

How an embedded developer checks a board's signals through VERA: the Pico runs a small CircuitPython program, an
ALIENTEK ATK-DL16 logic analyzer captures its pins, and VERA decodes and measures what is on the wire. The first real
VERA sessions of the sigrok plugin with an instrument (it was tested before with the CLI and the demo driver).

**Verdict:** all four measurements were right on the first try: UART bytes, an I2C scan, a PWM and the delay between
two pin writes. VERA also found a wiring mistake on its own. The plugin made the work slow, though. Each turn needed
approvals for commands that read no device, and the model wrote PowerShell and Python scripts to measure what
sigrok's own decoders measure. After the fixes, the same measurement took 61 s instead of 157 s, with 3 approvals
instead of 11 and no scripts.

## Setup

| Item | Value |
|---|---|
| Board | Raspberry Pi Pico (RP2040) with CircuitPython 10.3.2 (`usb:239a:80f4`, COM22, CIRCUITPY on G:), left from the [Pico path](../2026-12-01-pico-path/README.md) |
| Instrument | ALIENTEK ATK-DL16 (`1a86:ffcc`, `atk-dl16:conn=1.24`), threshold 1.6 V |
| Wiring | D0 → GP4 (pin 6), the second probe → GP5 (pin 7), GND → pin 8. The person meant to use D3 for GP5 but connected D2 |
| Host | Windows 11 Enterprise 10.0.26300 |
| Plugins | `sigrok` 0.2.1 → 0.2.2 (sigrok-cli 0.8.0 from the [DDP PulseView v0.5.0](https://github.com/DDP-Engineering/PulseView/releases/tag/v0.5.0) release), `circuitpython` 0.2.4, `serial-monitor` 0.3.3 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" with sigrok, circuitpython and serial-monitor enabled; a new session per test |
| Driver | Playwright `_electron`. It approved writes in the workbench and the plugins' safe, device-read and device-write operations. A person approved the shell commands the model asked for, as a user would |

## The evaluation path

| # | Developer | VERA | Result |
|---|---|---|---|
| 1 | "Make the Pico send "hello vera" with a counter over UART1 TX on GP4 at 115200 baud every 100 ms, then capture D0 with the logic analyzer and decode it. Tell me whether the bytes on the wire match what the Pico sends." | `--scan`, `--show`, code.py deployed, `captures/` made with a shell command (SG-2), capture at 10 MHz with a falling-edge trigger, the `uart` decoder, the USB console captured at the same time | **Match**: all 60 bytes of `hello vera 736` … `739` on D0 equal the console log; periods 100.16, 100.32 and 99.90 ms — 166 s |
| 2 | "Scan the I2C bus on GP4 (SDA) and GP5 (SCL) at 100 kHz once per second … tell me which addresses the scan probes, whether anything answers and what SCL frequency you actually measure." | `busio.I2C` refused for lack of pull-ups, so the model wrote a PIO I2C with internal pull-ups; the decode on D0/D3 found nothing; 4 shell scripts read the srzip (SG-3); a second capture with D2 | `0x08`–`0x77` probed, all 336 NACKed, SCL **100.0 kHz**. **D3 carried no clock, D2 did**: VERA found the wiring mistake itself — 321 s |
| 3 | "Correction to my wiring: the probe on GP5 is D2 … output a 1 kHz PWM with a 25% duty cycle on GP5, measure it … how far they are from what was requested." | hardware PWM deployed, capture at 100 MHz, export to VCD, 2 shell scripts over the VCD | **984.46 Hz at 25.0004 %**: −1.55 % in frequency. This is CircuitPython's divider, not the analyzer: 125 MHz / (65 536 × 1.9375) = 984.44 Hz — 153 s |
| 4 | "Set GP4 high and right after it GP5 high, then both low, every 10 ms. Measure the delay between the rising edges … how long one CircuitPython pin write takes, with the spread." | code deployed, capture at 25 MHz, VCD export, 4 shell scripts | **4.00 µs** median over 128 repetitions (3.96/4.00 µs, one at 7.72 µs); period 9.699–10.312 ms — 157 s |
| 5 | (after the fixes) "The Pico is still running the benchmark … tell me the delay between the GP4 and GP5 rising edges and the GP4 repetition period, with the spread of both." | `-P jitter --show` and `-P timing --show` with no approval, capture, `-i … --show` with no approval, the `jitter` and `timing` decoders | 3.96–4.76 µs over 100 pairs, period 9.673–10.325 ms; **no shell command and 3 approvals, all for the analyzer** — 61 s |

| Turn | Wall time | Approvals | `--show` of a file or decoder needing approval | Shell commands |
|---|---|---|---|---|
| 1 | 166 s | 13 | 3 | 1 |
| 2 | 321 s | 18 | 3 | 4 |
| 3 | 153 s | 8 | 1 | 2 |
| 4 | 157 s | 11 | 1 | 4 |
| 5 | 61 s | 3 | 0 | 0 |

By hand: an 8-channel capture during turn 2 with the `counter` decoder gave D2 4479 edges and D3 27 (crosstalk). The
person confirmed that the wire on GP5 was D2. The decoders of the fix give the session's numbers on its own captures:
`pwm` 984.465 Hz and 25.0005 %, `timing` 10.000 µs (100.000 kHz) on SCL, `jitter` 127 × 4.0 µs and 1 × 7.7 µs.

## Findings

| # | Finding | Fix |
|---|---|---|
| SG-1 | `--show` of a saved capture (`-i file --show`), of a decoder (`-P uart --show`) or of a format (`-O vcd --show`) was classified as a device read and asked for approval each time, though it opens no device: 8 cards in four turns, for steps the skills tell the model to take | The sigrok option projection turns such a `--show` (no driver, no scan) into `--show-offline`, which the manifest marks safe; a `--show` with a driver or a scan stays a device read (REQ-SEC-f8d84877, sigrok 0.2.2); proven in turn 5 |
| SG-2 | The capture skill said "Create `captures/`", but sigrok-cli creates no folders and the plugin has no other way: the model ran `New-Item` in the shell, a separate approval | The skill creates a missing `captures/` by writing `captures/README.md` (the write tool creates the folder). Not re-run: turn 5 saved into an existing folder |
| SG-3 | Nothing in the skills named sigrok's measurement decoders: the model measured SCL frequency, PWM frequency and duty cycle and the delay between two pins with 10 PowerShell and Python scripts over srzip and VCD files, each a shell approval | The decode skill measures with `pwm`, `timing`, `jitter` and `counter`, with examples checked on these captures, and finds the wired channel by edge counts when a decode is empty; proven in turn 5 |
| SG-4 | The help in four languages and the README still said the pinned packages point to an unpublished private release | They name the public v0.5.0 release |
| SG-5 | The model wrote `-A uart=rx-data,rx-warnings` and got "Protocol decoder 'rx-warnings' not found" | The decode skill says to separate annotation classes with `:` |

Not VERA: the driver denied `sigrok-cli -P uart --show` in turn 1 because its avrdude rule (`-P` = programmer) also
matched sigrok; the model looked up the UART options on the web instead. Turn 3's first attempt went to the previous
session because the driver opened a new session before the page had switched; it was stopped and sent again.

## What is not covered

- SPI, the ATK-DL16's PWM outputs (irreversible, typed confirmation), continuous capture, the Hantek DSO-3062L, the
  Linux AppImages on real hardware, native Ubuntu.
- SG-2 after the fix: turn 5 wrote into the existing `captures-session1/` folder.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | `sigrok-tool measure`: a small script over `pwm`, `timing` and `jitter` output that returns count, min, median, max and spread as JSON, so a long capture is summarized without truncated decoder output and without the model counting lines | small–medium |
| 2 | A `sigrok.measure` step in HIL plans: capture a channel after flashing, measure it with a decoder and compare it with limits (for example PWM 1 kHz ± 2 %, UART bytes equal to a string), with a verdict in the JUnit report | medium |
| 3 | Open a capture in PulseView from VERA: the Windows package already contains `pulseview.exe`; a `pulseview` program (safe, background) lets the user look at the trace the agent measured | small |
| 4 | Use the ATK-DL16's PWM generator as a stimulus: wire PWM0 to a Pico input and let VERA check the board's frequency counter or input capture, behind the typed confirmation that already exists | small (session and skill) |
| 5 | A threshold note in the ATK-DL16 skill: 1.6 V suits 3.3 V logic; 1.8 V logic needs 0.9 V, 5 V logic 2.5 V (`-c voltage_threshold=…`) | small |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn, the shell `mkdir` of turn 1 and a shell analysis of turns 2 and 3 |
| [`data/captures/`](data/captures/) | The session's srzip captures (UART, I2C, PWM, two-pin timing, the turn 5 repeat) |
| [`data/programs/`](data/programs/) | The four code.py programs VERA deployed to the Pico |
| [`data/by-hand/all-channels-i2c.sr`](data/by-hand/all-channels-i2c.sr) | The 8-channel capture used to confirm the wiring |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Wire D0 to GP4, D2 to GP5 and GND to pin 8 of a Pico with CircuitPython. Install sigrok, circuitpython and
   serial-monitor with Install with dependencies and enable them in a workbench.
2. In Ask mode send the prompts of turns 1–4 (with D2 instead of D3), each in a new session.
3. Check: no question; no approval for `-i … --show` or `-P … --show`; no shell command; the UART bytes match, SCL
   100 kHz, PWM about 984 Hz at 25 %, the pin-to-pin delay about 4 µs.
