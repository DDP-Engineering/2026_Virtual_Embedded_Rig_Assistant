# Arduino evaluation path — 2026-11-30

How an embedded developer works on an Arduino board with VERA, run end to end on a real board: what the developer
does, what VERA does, through which interface, and what came out. The first run found two plugin bugs that hid all
serial output and nine smaller findings; the real ones are fixed in commit `5c1aa928`. A second session on the same
board, built from `e8b7e4d3`, confirms the fixes (see [Second session after the fixes](#second-session-after-the-fixes)).

**Verdict:** the path works. A developer can find the board, write a sketch, build, upload and read the serial
output in one chat turn, iterate, fix compile errors and watch the running board. In the second session every turn
gave the right answer with 8 approval cards in 5 turns, none for finding the board, and no empty document search.
Covered: one native-USB board (Leonardo) on Windows; see [What is not covered](#what-is-not-covered).

## Setup

| Item | Value |
|---|---|
| Board | Arduino Leonardo (ATmega32U4, native USB), FQBN `arduino:avr:leonardo`, USB `2341:8036`; COM17 with its previous HID sketch, COM19 after the first upload. Bare board: built-in LED and USB serial only |
| Host | Windows 11 Enterprise 10.0.26300 |
| VERA source | Commit `a8f3c145` plus the uncommitted arduino-tool `--watch` fix ([`data/vera-session/repo-state.txt`](data/vera-session/repo-state.txt)); desktop app 0.4.0, built from source with `npm run prepare:plugins` and `npm run build` |
| Plugins in the VERA session | `arduino-cli` 0.3.0 (catalog sha256 `1bf3a6b8…c0bd`) and `serial-monitor` 0.3.1 (`1149673d…3354`), official tier, from the bundled catalog |
| Plugins after the fixes | `arduino-cli` 0.3.1 (arduino-tool 0.3.1) and `serial-monitor` 0.3.2 |
| Programs | arduino-cli 1.6.0 (pinned download, SHA-256 checked), arduino-tool 0.3.0, serial 0.3.1 (pyserial 3.5) |
| Arduino core | `arduino:avr` 1.8.8 in a prepared environment (no core download) |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask (every write and device action asks) |
| Second session | Commit `e8b7e4d3` (clean tree, [`data/vera-session-2/repo-state.txt`](data/vera-session-2/repo-state.txt)): `arduino-cli` 0.3.1 (sha256 `b7a3d337…e1e3c`) and `serial-monitor` 0.3.2 from the bundled catalog, a fresh VERA profile and a new workbench, the same model and mode |
| Driver | Playwright `_electron` drove the real, non-test app (no replay, no `VERA_TEST`) through its own UI and preload bridge |

## The evaluation path

The developer works only in the VERA chat. VERA picks the plugin programs, and asks before each write or board
action.

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| 0 | Opens Plugins, installs **Arduino CLI** (pulls in **Serial monitor**), creates a workbench | Reviews the packages, downloads arduino-cli 1.6.0 and pyserial, provisions the programs | Plugins page, install review, workbench dialog | Both plugins ready. Undisclosed: uv's managed CPython 3.13 also came down (V2) |
| 1 | "Which board is connected, on which port?" | `serial list`, then `arduino-tool cli -- board list` | Chat, one approval card (rated device-write, V7) | Leonardo on COM19, `2341:8036` — correct, 42 s |
| 2 | "Write a blink + counter sketch, build, upload, show what it prints" | Writes `BlinkCounter.ino`, `arduino-tool compile` (no approval), `arduino-tool upload --build … --watch 6` | Chat, approval cards for the file write and the upload | Board banner and `count=5`..`8` in the answer, with sizes and run-folder links — 52 s |
| 3 | "Add uptime, upload again; how much flash and RAM?" | Edits the sketch, `compile --upload --watch 8` | Chat, two approval cards | 8 lines with `uptime_ms`; flash 4,656 / 28,672 B (16.2 %), RAM 162 / 2,560 B (6.3 %) — 57 s |
| 4 | "Introduce a compile error, explain it, fix it" | Edits, `compile` (fails), reads the result, edits, `compile` (passes) | Chat, two approval cards for the edits | Explains "`blinkCounterMissingFunction` was not declared in this scope" at 17:3, fixes and rebuilds — 46 s |
| 5 | "Without uploading anything, show me what the board is printing right now for about 5 seconds." | `serial list`, `serial capture --port COM19 --duration 5` | Chat, device-read approval | Second session: the running `count=… uptime_ms=…` lines, 29 s. Before the DTR fix: 0 bytes |

A first try of turn 2 (`turn2a-blocked`) stopped with "core arduino:avr not installed". VERA had not passed the
evaluation's prepared Arduino environment to the plugin (V1). After a workaround from outside the code, the same
prompt ran as turn 2. The evaluation run had 9 approval cards: 8 approved, and 1 denied (a core download the
evaluation had not approved).

Screenshots: [`data/vera-session/screenshots/`](data/vera-session/screenshots/). Use the `turnN-panel-closed.png`
shots for turns 2–4; in `turn2.png`–`turn4.png` the right panel covers half of each answer.

![Turn 3: upload with serial output and memory use](data/vera-session/screenshots/turn3-panel-closed.png)

## Direct tool runs (without the chat)

[`data/direct-runs/`](data/direct-runs/) holds arduino-tool runs on the same board:

| Run | Command | Serial output |
|---|---|---|
| `01-compile-upload-watch-before-fix.json` | `compile --sketch sketches/LeoCounter --upload --watch 6` (board and port found by themselves) | 0 characters, warning `serial-silent` |
| `03-upload-watch-before-fix.json` | `upload --build … --watch 6` | 0 characters |
| `02-compile-upload-watch-after-fix.json`, `run-leo2/` | the same compile and upload, after the `--watch` fix | `LEO-PROBE v1 count=5`..`9`, 110 characters |

The plugin's own tests with the real arduino-cli and the board (`VERA_TEST_ARDUINO_PORT=COM19`,
`VERA_TEST_ARDUINO_IDENTITY=usb:2341:8036`, `VERA_TEST_ARDUINO_FQBN=arduino:avr:leonardo`): 44 of 44 pass after
the fixes. serial-monitor's tests: 40 of 40.

## Fixes made during the evaluation

| Fix | Cause | Proof |
|---|---|---|
| arduino-tool `--watch` read nothing on any board (arduino-cli 0.3.1) | `Popen.communicate()` closes the monitor's stdin at once, and `arduino-cli monitor` exits when its input ends, before the board prints. The fake arduino-cli in the tests printed instantly, so no test saw it | [`watch_probe.py`](data/direct-runs/watch_probe.py) shows the monitor ending with 0 bytes. After the fix, `--watch` reads the board in direct runs and in the VERA session. The fake now waits like the real monitor, and the old code fails the test |
| serial-monitor read nothing from native-USB boards (serial-monitor 0.3.2) | It released DTR after opening the port, and a USB CDC sketch (Leonardo, Micro, Zero, RP2040, …) sends only while DTR is held | [`dtr_probe.py`](data/direct-runs/dtr_probe.py): 0 bytes with DTR released, the banner with DTR held. The fix keeps DTR held for native-USB vendors (`--dtr auto`, overridable with `on`/`off`) and keeps it released for ESP32 native USB and USB-UART bridges. On the real Leonardo: 3,248 bytes with `auto`, 0 with `off` |

## Findings and their status

All nine findings were checked in the code after the evaluation. Seven were real and are fixed in the working tree;
two are intended behaviour. Fixes stay small: no new prompt, approval or check.

| # | Class | Finding | Status |
|---|---|---|---|
| V1 | VERA core | Plugin programs get a fixed list of environment variables (`core/src/plugins/runner.ts`), without `LOCALAPPDATA`, so every `upload.log` said "Unable to get Local App Data Folder". `VERA_ARDUINO_HOME` not reaching the plugin only mattered to the evaluation's prepared environment, not to a user | Fixed: `APPDATA` and `LOCALAPPDATA` are passed (folders, like `USERPROFILE`); REQ-SEC-f5c114de revised |
| V2 | VERA core | The install review listed no downloads, but provisioning also fetched uv's managed CPython (about 60 MB) | Fixed: the review's Downloads line names each pinned program download with its size (arduino-cli, 19 MB on Windows) and the Python runtime for plugins with Python programs |
| V3 | VERA core | After provisioning the Arduino CLI card still said "Not ready: Dependencies": Install with dependencies and Check again never told the cards the result | Fixed: the cards reread their program state |
| V4a | VERA core | A program run that exited nonzero (the failing compile) was grouped as a routine "Operations" item | Fixed: it gets its own failed row with the exit code |
| V4b | VERA core | The Markdown export had empty "Assistant" blocks for steps that only called tools | Fixed: they are skipped |
| V4c | VERA core | The right panel covered half of the answer | Intended: below 1280 px the panel overlays the chat (REQ-UX-4a040002); the window was 1200 px wide with the panel left open |
| V5 | VERA core | Catalog plugins start disabled in an existing workbench | Intended: installing is per profile and enabling per workbench (REQ-UX-fd6bc95d, REQ-FUNC-41f5c03b), as the install review says |
| V6 | arduino-cli | "core-missing" did not say where it looked | Fixed: it names VERA's Arduino environment folder |
| V7 | arduino-cli | Finding the board used `cli -- board list` (device-write, one approval) | Fixed in the skill: `arduino-tool boards list` runs without asking. A safe rule beside the `cli` rule would not help: overlapping rules take the highest risk |
| V8 | arduino-cli | A native-USB board loses what it prints before the port opens (`count=5` first) | Fixed in the skill: test sketches start `setup()` with `while (!Serial && millis() < 4000) {}` |
| V9 | Model behaviour | Turn 1 loaded the ESP32 skill; every turn began with an empty `search_docs`; `serial list` before every upload | Fixed: the ESP32 skill's description no longer claims every "which boards are connected" question; with no indexed documents the prompt says not to call `search_docs` (REQ-FUNC-9441c5d6); the skill says uploads find the port by themselves |

The answers themselves were accurate and cited the run files. The fixes are proven by unit and plugin tests and by
the second session below; V6 was not exercised there, because the core was already installed.

## Second session after the fixes

Same board, same prompts (plus turn 5), built from `e8b7e4d3`, with a fresh profile: the plugins were installed
from the catalog and a new workbench was created with both enabled. Data in
[`data/vera-session-2/`](data/vera-session-2/).

| Turn | First session | Second session |
|---|---|---|
| Install | Review listed no downloads; the Arduino CLI card stayed "Not ready: Dependencies" | Review names the Python runtime download (V2); both cards show Ready, 2/2 and 1/1, right after the install (V3) |
| 1 Which board | 42 s, ESP32 skill loaded, empty `search_docs`, 1 approval for `cli -- board list` | 27 s, `arduino-tool boards list` without approval (V7), no ESP32 skill and no `search_docs` (V9); Leonardo on COM19 |
| 2 Blink + counter | 52 s, `serial list` before the upload, first line `count=5`, "Unable to get Local App Data Folder" in the logs | 59 s, no `serial list` (V9), first line `count=1` (V8), no Local App Data warning (V1) |
| 3 Uptime, flash, RAM | 57 s; flash 4,656 B (16.2 %), RAM 162 B | 64 s; flash 4,668 / 28,672 B (16.3 %), RAM 160 / 2,560 B (6.25 %) |
| 4 Compile error | 46 s; the failed compile hidden in "Operations" | 44 s; `'undefinedBlinkHook' was not declared in this scope` at 33:5, fixed and rebuilt; the failed run has its own row "Exit code: 3, Error" (V4a) |
| 5 Watch the board | 0 bytes (DTR released) | The running lines read with `--dtr auto` (DTR fix) |
| Export | Empty "Assistant" blocks | 9 Assistant blocks, none empty (V4b) |

One small point remains; it does not block the workflow:

- The sketch's banner was not captured after the upload: the model printed it only `if (Serial)` after the
  4-second wait, and the monitor opened after that (the first line reads `uptime_ms=5014`). Every counter line
  from `count=1` was captured. A longer wait would delay a board that runs without a monitor, so it stays.

The second session also showed that the review's Downloads line named the Python runtime but not the
arduino-cli 1.6.0 download (listed only under Details); the line now names both, with the program's size.

The run used one evaluation workaround: the arduino-tool environment with `arduino:avr` 1.8.8 already
installed came from a prepared `USERPROFILE`, so the session downloaded no core.

## What is not covered

- A board with a USB-serial chip (Uno, Nano with CH340), which resets when its port opens, and other cores (ESP32).
- Installing a core or a library from the chat (the evaluation allowed no core download), network upload, several
  boards at once, and the Auto and Plan modes.
- A real-board run on Linux; the plugin tests pass on Linux (WSL).

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time, usage |
| [`data/vera-session/session-export.md`](data/vera-session/session-export.md), `.json` | VERA's own session export |
| [`data/vera-session/workbench/`](data/vera-session/workbench/) | The sketch VERA wrote and arduino-tool's run folders (compile and upload results, logs, serial logs) |
| [`data/vera-session/versions.json`](data/vera-session/versions.json), `plugins-list.json`, `runs-list.json` | Installed plugin and program versions, model, run list |
| [`data/vera-session/findings.md`](data/vera-session/findings.md) | The session driver's detailed findings with evidence |
| [`data/direct-runs/`](data/direct-runs/) | arduino-tool runs before and after the fix, the probe sketch, the DTR and monitor probes |
| [`data/vera-session-2/`](data/vera-session-2/) | The second session: turns 1–5, export, installed plugins, screenshots of the install review, cards and failed-run row, the workbench with its run folders |

User names in paths are replaced by `<user>`. VERA's internal database was left out of the workbench copy.

## Repeating the evaluation

1. Connect the board. Install the **Arduino CLI** plugin from Plugins, which also installs **Serial monitor**.
   Open a workbench folder and enable both plugins there.
2. In Ask mode, send the five prompts of the table in order and approve the write, upload and capture cards.
3. Check:
   - the answer names the board and port;
   - every upload shows the board's serial lines;
   - turn 3 reports flash and RAM;
   - turn 4 names the compiler error with file, line and column;
   - turn 5 shows the running board's lines without an upload.
4. Without the chat:
   - `arduino-tool compile --sketch <dir> --upload --watch 6` must return the sketch's serial lines;
   - `serial capture --port <port> --duration 3` must return them for a native-USB board.
