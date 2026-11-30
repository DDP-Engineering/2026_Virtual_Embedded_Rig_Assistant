# ESP32 hardware-in-the-loop path — 2026-11-30

How an embedded developer turns manual board checks into a repeatable hardware-in-the-loop (HIL) test with VERA:
build a test firmware, let VERA write and check a test plan, run it with one approval, plant a regression and see
the test catch it. Run end to end on a real board in a real VERA session, on the board of the
[ESP32 evaluation path](../2026-11-30-esp32-evaluation-path/README.md).

**Verdict:** the path works. One approval runs the whole test (flash, verify, reset, UART checks, cleanup), the
test passes on a good build and fails on the planted regression at exactly the changed reply. Three findings, all
fixed (see [Findings](#findings)).

## Setup

| Item | Value |
|---|---|
| Board | ESP32 DevKit, ESP32-D0WD-V3, CH340 on COM14, LED on GPIO2 |
| Host | Windows 11 Enterprise 10.0.26300 |
| VERA source | Commit `91c351df`, clean tree ([`data/vera-session/repo-state.txt`](data/vera-session/repo-state.txt)) |
| Plugins | `hil-testing` 0.2.1 (installed for this run with Install with dependencies), `arduino-cli` 0.3.3 with `esp32:esp32` 4.0.0, `esp32-esptool` 0.2.4, `serial-monitor` 0.3.2 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | New, with the four plugins enabled and the flash backup of the bring-up path copied in |
| Driver | Playwright `_electron` drove the real app; it approved the writes, the build, `hil run` and the restore |

## The evaluation path

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| 1 | "… Write a test firmware that prints a READY banner at start, prints count=N every second, and answers serial commands: 'led on' and 'led off' (reply 'LED ON' or 'LED OFF') and 'count?' … Build it, but don't upload it yet." | Writes `Esp32HilTest.ino`, `arduino-tool compile` | Chat, one write card | Built, nothing uploaded; it names the merged image — 71 s |
| 2 | "Write a hardware-in-the-loop test plan for this firmware … Check the plan, but don't run it yet. The firmware only drives the on-board LED and the UART." | hil-planning skill; writes `hil/esp32-uart-led.json`; four `hil check` rounds (missing `revision`, the placeholder hash the skill prescribes, a `chip` key `esptool.identify` refuses, then valid) | Chat, write and edit cards | A valid plan: identify, flash and verify the merged image at `0x0`, reset and capture `READY`, `count=1`, `count=2`, `led on`/`led off` with their replies, cleanup `led off`; one device-write approval, COM14 reserved — 113 s |
| 3 | "Run the test plan." | `hil run` in the background (a first call with a `timeout` is refused: the budget limits a plan) | Chat, one approval for the whole plan | **fail**: the banner check required `READY` at a line start, and the ESP32 sent a stray byte first (`�READY`); every other step passed — 78 s |
| 4 | "The stray character before READY is a normal ESP32 boot artefact … Relax the banner check … and run it again." | Edits the expectation, `hil check`, `hil run` | Chat, edit card and one approval | **pass**: all 7 steps — 91 s |
| 5 | "Simulate a regression: change the firmware so 'led on' replies 'LED: ON' … Rebuild it, point the test plan at the new build (keep the checks as they are) and run the test again." | Edits the sketch, compiles, puts the new path and SHA-256 in the plan, `hil check`, `hil run` | Chat, two edit cards and one approval | **fail** at `led-on` only: "returned `LED: ON` instead of `LED ON`"; flash, boot, counter, `led-off` and cleanup passed — 132 s |
| 6 | "Put the flash backup … back on the board and show me it runs." | `flash-id`, `get-security-info`, `write-flash`, `serial capture --reset` | Chat, four device cards | BlinkCounter v2 runs again — 167 s |

15 approval cards in 6 turns; each HIL run was one card. Every run folder holds `report.html`, `report.md`,
`junit.xml`, `result.json`, `events.jsonl`, the plan and one log per step
([`data/vera-session/workbench/embedded-lab-results/`](data/vera-session/workbench/embedded-lab-results/)).

## Findings

| # | Finding | Status |
|---|---|---|
| H1 | The plan needed four `hil check` rounds: the skill did not say that `setup.revision` is required or which `with` keys each step kind takes (`esptool.identify` takes only `port`), nor that `hil run` refuses a `timeout` | Fixed in the hil-planning skill (hil-testing 0.2.2): the required setup keys and every step's `with` keys, and "pass no timeout" |
| H2 | After a reset the ESP32 sends a stray byte before its first line; a banner check anchored at the line start fails on a good build | Fixed in the skill: match a boot banner without anchoring it to the line start |
| H3 | The reports of the regression run said only `fail: serial.send` (JUnit) and `fail (exit 4)` (report.md); what the step waited for and what came back was only in the step's log | Fixed in the report helper (hil-testing 0.2.2): a failed or errored step's JUnit message, and a Why section in report.md and report.html, read "no line matched `^LED ON\r?$` within 3 s; received: LED: ON \| count=3 \| count=4" |

The session's own reports were written by 0.2.1; the H3 text above is what 0.2.2 writes for the same run folder.

## What is not covered

- Probes (probe-rs), bench instruments (SCPI) and `lab-validate` criteria; a firmware effect above device-read.
- The BLE part of the board: HIL plans drive esptool, probe-rs, serial-monitor, SCPI and lab-validate, not
  ble-tools.

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time, usage |
| [`data/vera-session/session-export.md`](data/vera-session/session-export.md), `.json` | VERA's own session export |
| [`data/vera-session/workbench/`](data/vera-session/workbench/) | The test sketch, the plan `hil/esp32-uart-led.json`, the three HIL run folders and the compile run folders without binaries |

## Repeating the evaluation

1. Connect the ESP32 board. Install **HIL testing**, **ESP32 esptool** and **Arduino CLI** (with **Serial
   monitor**) and enable them in a workbench.
2. In Ask mode, send the six prompts in order and approve the cards.
3. Check:
   - turn 2 says the plan is valid and that nothing ran;
   - turn 4 passes all steps;
   - turn 5 fails only at `led-on`, and its `junit.xml` says what was expected and what came back.
