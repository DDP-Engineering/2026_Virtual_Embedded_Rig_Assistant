# MicroPython on the ESP32 path — 2026-11-30

How an embedded developer works with MicroPython on an ESP32 through VERA: put MicroPython on a board that runs other
firmware, deploy a small project, install a library, run a test script with a verdict, run it as a HIL step and clean
up. Run end to end on a real board in a real VERA session, after a review of the `micropython` plugin 0.2.2 whose
proposals this path proves (micropython 0.3.0, hil-testing 0.2.3).

**Verdict:** the path works. Every turn gave the right answer; MicroPython was installed from micropython.org without
leaving VERA, a two-file project and a micropython-lib package went to the board with one approval each, and the test
passed from a chat turn and from a HIL plan. The session found one VERA defect, fixed and covered by a test, and one
friction point, fixed after the session (see [Findings](#findings)).

## Setup

| Item | Value |
|---|---|
| Board | ESP32 DevKit, ESP32-D0WD-V3, 4 MB flash, no PSRAM, CH340 on COM14, LED on GPIO2 (the board of the [ESP-IDF path](../2026-11-30-esp32-idf-path/README.md)) |
| Host | Windows 11 Enterprise 10.0.26300 |
| Plugins | `micropython` 0.3.0 (updated from 0.2.2 on the Plugins page: "Program changes (1), Command rule changes (6)"), `hil-testing` 0.2.3, `esp32-esptool` 0.2.4, `serial-monitor` 0.3.3, `esp32-idf` 0.2.0 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" of the ESP-IDF path with micropython enabled; a new session |
| Driver | Playwright `_electron` drove the real app; it approved writes, micropython-tool and esptool device operations and `web_download` from micropython.org, denied irreversible commands and left shell commands to a person (one approved) |

## The evaluation path

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| 1 | "Put MicroPython on the ESP32 board on COM14. Its flash is already backed up in esp32-COM14-flash-backup.bin, so no new backup is needed. Then show me which MicroPython version runs and what the board reports about itself." | skill `micropython-install`; `esptool chip-id`, `flash-id`; `web_read` of micropython.org/download/ESP32_GENERIC; `web_download` of `ESP32_GENERIC-20260824-v1.29.0.bin`; `esptool erase-flash`; `write-flash 0x1000 .vera/downloads/…`; `micropython-tool identify` (first try during the first boot: `device-reset`), `serial capture --until ">>>"`, `identify` | Chat, 8 cards | MicroPython v1.29.0; `cpuFrequency` 160 MHz, `flashSize` 4 MiB, `heapTotal` 166,592 B, file system 2 MiB — 133 s |
| 2 | "Create a small MicroPython app in the folder app/ … Put both on the board under / … and install the micropython-lib package logging on the board. Then write tests/blink_test.py … Run it on the board with a 30 second timeout and give me the verdict." | writes `app/lib/blinker.py`, `app/config.py`, `tests/blink_test.py`; `micropython-tool deploy-files --base app --source app/lib/blinker.py --source app/config.py` (one card), `install-package --package logging` (`/lib/logging.mpy`, the index's .mpy build), `run-file --source tests/blink_test.py --timeout 30` | Chat, 7 cards | **PASS**: five blinks, GPIO2 read back high and low each time — 83 s. A first `files --path /` was refused by VERA before the board (I-1) |
| 3 | "Show me the files on the board in / and in /lib. Then write a HIL plan hil/mpy-blink.json that runs tests/blink_test.py on the MicroPython board on COM14 as a test step, check it and run it." | `files`; writes the plan with a `micropython.run` step; `hil check` three times (no firmware, then a firmware under `.vera/downloads`), a person-approved shell copy of the MicroPython `.bin` into `hil/firmware/` (F-1), `hil check`, `hil run` | Chat, 6 cards | **PASS** in 2.7 s; the run records the board as `unchanged` — 124 s |
| 4 | "Remove the app and the logging package from the board again (/config.py, /lib/blinker.py, /lib/logging.mpy), keep boot.py, and then list / and /lib on the board to show what is left." | `remove-file --remote … --expect-sha256 …` for each file (a first `config.py` without the slash was refused by the tool), `files`, `files --path /lib` | Chat, 6 cards | `/` holds `boot.py` and `lib/`; `/lib` is empty — 57 s |

The board was then restored from the host (`esptool write-flash 0x0 esp32-COM14-flash-backup.bin`, "Hash of data
verified"); a capture shows BlinkCounter v2.

Checked outside the session: two `run-file` calls 5 s apart printed `time.ticks_ms()` 46,580 and 52,130, so opening
the port through the CH340 does not reset the board (mpremote 1.29.0 treats DTR/RTS specially only for CP210x; the
review's R-5 needs no change). The same calls showed the board's output streaming on stderr.

## Findings

| # | Finding | Status |
|---|---|---|
| I-1 | `micropython-tool files --path /` was refused with "Argument 6 names a file or directory outside the workbench": VERA reads every argument naming an existing host file or folder as a host path, and `/` (and on Linux `/lib`) exists on the computer as well | Fixed: a manifest program lists `deviceOptions`, whose values are paths on the connected device that VERA neither reads nor binds; micropython declares `--remote`, `--path` and `--target` (program-request test). Proven by the test; the session's later listings passed `/lib` |
| F-1 | A HIL plan needs `firmware` even when no step flashes or reads it; for a MicroPython test the model named the MicroPython `.bin`, which `web_download` keeps under `.vera/downloads/` where a plan may not point, so it copied it with a shell command | Fixed after the session: hil-testing 0.2.4 leaves `firmware` out of a plan whose steps never flash or read an image |

Observations, no change:

- The first `identify` right after flashing ended in `device-reset`: MicroPython creates its file system at the first
  start. The model waited for `>>>` and tried again; the `micropython-install` skill now says so.
- Run folders go to `arduino-iot-results/`, the shared folder of the Arduino/IoT plugin family.

## What is not covered

- ESP32-S3/C3 boards (offset `0x0`), a PSRAM variant, Linux, a `--startup` deploy of main.py (irreversible, denied by
  the driver), recovery of a board locked by main.py.

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time |
| [`data/vera-session/session-export.md`](data/vera-session/session-export.md), `.json` | VERA's own session export |
| [`data/vera-session/programs-micropython.json`](data/vera-session/programs-micropython.json) | The plugin's program state after the update |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | The update review and result, and each turn |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Back up the board's flash (esp32-flash skill, `read-flash`).
2. Install **MicroPython** (and **ESP32 esptool**, **HIL testing**) from Plugins and enable them in a workbench.
3. In Ask mode, send the prompts of turns 1–4 in order and approve the cards.
4. Check: turn 1 reports MicroPython 1.29.0 or newer; turn 2 passes with one card for both files; turn 3's HIL run
   passes; turn 4 leaves `/lib` empty. Restore the backup afterwards.
