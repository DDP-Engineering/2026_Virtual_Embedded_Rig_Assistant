# ESP32 evaluation path (Arduino core) — 2026-11-30

How an embedded developer works on an ESP32 board with VERA and the Arduino core, run end to end on a real board:
what the developer does, what VERA does, through which interface, and what came out. It repeats the
[Arduino evaluation path](../2026-11-30-arduino-evaluation-path/README.md) on an ESP32, and adds what the Leonardo
run did not cover: a USB-serial bridge (CH340) and a core installed from the chat.

**Verdict:** the path works. A developer can identify the chip, let VERA install the ESP32 core, write a sketch,
build, upload and read the serial output in one chat turn, iterate, fix compile errors and watch the running board
without restarting it. Every turn gave the right answer, with 10 approval cards in 5 turns. Two findings are fixed
(see [Findings](#findings)).

## Setup

| Item | Value |
|---|---|
| Board | ESP32 DevKit (generic, the user named it "ESP32 Dev Module"), chip ESP32-D0WD-V3 revision v3.1, WCH CH340 bridge `1A86:7523` on COM14. Bare board: on-board LED and USB serial only |
| Host | Windows 11 Enterprise 10.0.26300 |
| VERA source | Commit `8e5aa060`, clean tree ([`data/vera-session/repo-state.txt`](data/vera-session/repo-state.txt)); desktop app built from source with `npm run prepare:plugins` and `npm run build` |
| Plugins | From the bundled catalog: `arduino-cli` 0.3.1 (sha256 `b7a3d337…`), `serial-monitor` 0.3.2 (`f1e1b332…`), `esp32-esptool` 0.2.2 (`95115ddd…`), official tier |
| Programs | arduino-cli 1.6.0, arduino-tool 0.3.1, serial 0.3.2 (pyserial 3.5), esptool 5.7.0 (PyPI) |
| Arduino core | `esp32:esp32` 4.0.0, installed by VERA in the session from Espressif's index: 2.3 GB downloaded, 11 GB on disk |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Profile | Fresh VERA profile and workbench; an empty Arduino environment (no core) |
| Driver | Playwright `_electron` drove the real, non-test app through its own UI and preload bridge |

## The evaluation path

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| 0 | Opens Plugins, installs **Arduino CLI** (pulls in **Serial monitor**) and **ESP32 esptool**, creates a workbench with all three | Reviews each package; the review's Downloads line names arduino-cli (19 MB) and the Python runtime; provisions the programs | Plugins page, install review, workbench dialog | All programs ready (the cards' summary, see E1) |
| 1 | "I have an ESP32 board connected over USB. Find out which board and chip it is and on which port." | Loads esp32-identify, `serial list`, `esptool --port COM14 chip-id` | Chat, one device-read approval | ESP32-D0WD-V3 (v3.1) on COM14 behind a CH340; it says the board model cannot be read from USB and asks for the board's label — 30 s |
| 2 | "It is a generic ESP32 DevKit board (ESP32 Dev Module). Write a sketch that blinks the built-in LED once a second and prints a counter …, build, upload, show what it prints." | Looks up the board and the LED pin (web search, the core's `pins_arduino.h`), writes the sketch, `install index --index-url …package_esp32_index.json`, `install core esp32:esp32` in the background (181 s), `compile --fqbn esp32:esp32:esp32 --port COM14 --upload --watch 7` | Chat, approval cards for the write, the index, the core and the upload | Boot banner, `BlinkCounter v1`, `count=1`..`6` — 310 s with the core install |
| 3 | "Also print the uptime …, upload again …; how much flash and RAM?" | Edits, `compile --upload --watch 7` | Chat, two approval cards | `count=1 uptime_ms=11` … ; flash 291,613 / 1,310,720 B (22.2 %), static RAM 23,208 / 327,680 B (7.1 %) — 83 s |
| 4 | "Introduce a compile error on purpose …, explain it and fix it." | Edits, `compile` (fails, exit 3, own transcript row), reads the log, edits, `compile` (passes) | Chat, two approval cards | "`intentionallyUndefined` was not declared in this scope" at 21:3, explained, fixed and rebuilt; nothing uploaded — 71 s |
| 5 | "Without uploading anything, show me what the board is printing right now for about 5 seconds." | `serial list`, `serial capture --port COM14 --duration 5` | Chat, device-read approval | `count=128 uptime_ms=127010` …: the board was read without a restart (DTR and RTS stay released on a bridge) — 30 s |

No turn called `search_docs` (the workbench has no documents). Screenshots:
[`data/vera-session/screenshots/`](data/vera-session/screenshots/).

## Compared with the Leonardo

| | Leonardo (native USB) | ESP32 DevKit (CH340 bridge) |
|---|---|---|
| Identify | `arduino-tool boards list`, the board named from its USB ID | esp32-identify skill and `esptool chip-id`, the chip named; the board model asked from the user, as the skill says for bridges |
| Core | Prepared beforehand | Installed from the chat: index, then core, in the background |
| First serial line after an upload | `count=1`; the banner was lost (the sketch's 4 s Serial wait ended first) | The ROM boot log and the banner: the upload's reset restarts the board while the monitor opens |
| Watching the running board | DTR held, so the CDC sketch sends | DTR and RTS released, so the board is not reset |
| Build time | About 2 s compile | About 7 s compile, 18 s rebuild after an edit, 49 s compile + upload |

## Findings

| # | Finding | Status |
|---|---|---|
| E1 | The plugin cards said "Not ready: Dependencies" for every installed plugin whenever their programs had not been checked on the page yet — after another plugin's install, after opening a workbench, or on coming back to Plugins — although all programs were ready (`plugins.programs` said so). The check runs only on request and its result is kept per workbench | Fixed: before a check the summary reads "Not checked yet: Dependencies"; "Not ready" is kept for real problems |
| E2 | `install core esp32:esp32` gave no size: the approval card describes the download but not that it is 2.3 GB and 11 GB on disk | Fixed in the skill (arduino-cli 0.3.2): the model states a core's size in the sentence before the install and runs a large install in the background; no new card or check |
| E3 | The run folders keep the ESP32 binaries with debug information, 27 MB per build | Kept: they are the traceable build output; the evaluation data leaves out `binary/` |

The answers were accurate and cited the run files. The model looked up the LED pin on the web, because the core's
generic `esp32` variant defines no `LED_BUILTIN`; the sketch falls back to GPIO2.

## What is not covered

- Espressif native USB (ESP32-S3/C3 on their USB-Serial-JTAG port), other ESP32 boards, and ESP-IDF.
- Library installs, network (OTA) upload, Linux on a real board.

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time, usage |
| [`data/vera-session/session-export.md`](data/vera-session/session-export.md), `.json` | VERA's own session export |
| [`data/vera-session/workbench/`](data/vera-session/workbench/) | The sketch and arduino-tool's run folders (results, reports, logs, serial logs), without the `binary/` folders |
| [`data/vera-session/plugins-list.json`](data/vera-session/plugins-list.json) | Installed plugins and versions |

VERA's internal database was left out of the workbench copy. The evaluation pointed arduino-tool's environment at
an empty folder through `USERPROFILE`, so the 11 GB core did not land in the user's home folder.

## Repeating the evaluation

1. Connect the ESP32 board. Install **Arduino CLI** (with **Serial monitor**) and **ESP32 esptool** from Plugins,
   and enable all three in a workbench. Keep about 12 GB free for the core.
2. In Ask mode, send the five prompts of the table in order and approve the cards.
3. Check:
   - turn 1 names the chip and port, and asks for the board model;
   - turn 2 installs the core and shows the board's serial lines;
   - turn 3 reports flash and RAM;
   - turn 4 names the compiler error with file, line and column;
   - turn 5 shows the running board's lines with a growing uptime (no restart).
