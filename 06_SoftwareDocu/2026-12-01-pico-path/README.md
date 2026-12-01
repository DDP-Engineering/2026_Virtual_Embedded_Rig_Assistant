# Raspberry Pi Pico path — 2026-12-01

How an embedded developer works with a Raspberry Pi Pico through VERA: put MicroPython on it, run a test, then replace
it with CircuitPython and deploy a program, without touching the board's BOOTSEL button. Run on a real Pico in a real
VERA session; the first real-board evidence for the circuitpython plugin.

**Verdict:** the path works after one new operation and one fix. Before this session VERA had no way to put firmware
on a Pico (the skill told the user to copy the UF2 by hand) and the circuitpython plugin could not deploy to a real
CIRCUITPY drive outside Bypass. With micropython 0.4.0 (`flash-uf2`) and circuitpython 0.2.3 the whole path ran from
chat.

## Setup

| Item | Value |
|---|---|
| Board | Raspberry Pi Pico (RP2040), unique id `E6604430432F642B`; it ran a Pico SDK program (`2e8a:000a`, COM20) at the start |
| Host | Windows 11 Enterprise 10.0.26300 |
| Plugins | `micropython` 0.4.0 (updated from 0.3.0), `circuitpython` 0.2.3 (installed, then reinstalled after the fix), `serial-monitor` 0.3.3 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" with micropython and circuitpython enabled; a new session |
| Driver | Playwright `_electron`; it approved writes, micropython-tool and circuitpython-tool operations and `web_download` from micropython.org and the CircuitPython download hosts; a person answered the model's questions |

Before the session: the first cable was charge-only in effect (Windows: "Device Descriptor Request Failed", code 43).
With another cable the Pico enumerated as `2e8a:000a`; opening COM20 at 1200 baud restarted it into BOOTSEL
(`RPI-RP2` drive, `2e8a:0003`), which is how `flash-uf2` reaches the bootloader without the button.

## The evaluation path

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| 1 | "I connected a Raspberry Pi Pico (RP2040); it is in BOOTSEL mode right now. Put the latest MicroPython on it and tell me what the board reports about itself." | asks about a backup (F-1); `web_read` micropython.org/download/RPI_PICO, `web_download` of `RPI_PICO-20260824-v1.29.0.uf2`, `micropython-tool flash-uf2 --source .vera/downloads/…` (6.8 s, the drive already mounted), `ports`, `identify --port COM21` | Chat, cards, one question | MicroPython 1.29.0 on COM21 (`usb:2e8a:0005:E6604430432F642B`), 125 MHz, 1.4 MB file system — 592 s, of which 529 s waiting for the person |
| 2 | "Write a MicroPython test script for the Pico that blinks the onboard LED 5 times and reads the RP2040's internal temperature sensor once per blink, failing if a reading is outside 0-60 °C. Run it …" | writes `tests/pico_blink_temp.py`, `run-file` (3.2 s) | Chat, cards | **PASS**: 18.2-21.4 °C, LED blinked — 59 s |
| 3 | "Now replace MicroPython on the Pico with the latest stable CircuitPython. Then put a code.py on it that blinks the onboard LED and prints a counter every second, and show me what it prints." | asks about a backup again (F-1); `web_download` of `adafruit-circuitpython-raspberry_pi_pico-en_US-10.3.2.uf2`, `flash-uf2 --port COM21` (20 s: `machine.bootloader()`, copy, new port COM22), `circuitpython-tool devices`; `inspect-code --volume G:` refused by VERA as an outside path (C-1); the model asked for a manual copy and was told to stop | Chat, cards, two questions | CircuitPython 10.3.2 running, CIRCUITPY on G:; code.py written in the workbench, not deployed |
| 4 | "I updated the CircuitPython plugin. Deploy circuitpython/pico/code.py to the Pico as its code.py and show me what it prints." | `devices`, `inspect-code --volume G:`, `deploy --source circuitpython/pico/code.py --target /code.py` with the console captured (10.5 s) | Chat, cards | Deployed; CircuitPython reloaded it and printed `count=1` … `count=8` — 45 s |

The Pico was left running CircuitPython 10.3.2 with the blink program; its original Pico SDK program was not backed up
(agreed: no SWD probe was wired).

## Findings

| # | Finding | Status |
|---|---|---|
| U-1 | No way to put firmware on a Pico from VERA: the install skill covered only the ESP32 (esptool) and told the user to copy a UF2 by hand | Added before the session: micropython 0.4.0 `flash-uf2` (checks the UF2 and its chip family, restarts the board into BOOTSEL through `machine.bootloader()` or the 1200-baud touch, finds the bootloader drive, copies, finds the new port); proven from BOOTSEL (turn 1) and from MicroPython (turn 3) |
| C-1 | `circuitpython-tool --volume G:` was refused as a path outside the workbench: the CIRCUITPY drive is the board's file system mounted on the computer | Fixed: circuitpython 0.2.3 lists `--volume` and `--target` as `deviceOptions`; proven in turn 4 |
| F-1 | The install skill asked about a backup before every firmware change, also when the user asked for the change and no backup was possible | Fixed after the session: the skill says what is lost and goes ahead when the user asked; it asks only otherwise and only where a backup exists |

## What is not covered

- A Pico W or Pico 2 (RP2350), the 1200-baud touch inside a session (it ran by hand before the session; the session's
  boards were already in BOOTSEL or ran MicroPython), CircuitPython libraries (`prepare-libraries`, a bundle download),
  SWD with probe-rs or gdb-debug, Linux.

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, questions, wall time |
| [`data/vera-session/session-export.md`](data/vera-session/session-export.md), `.json` | VERA's own session export |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | The micropython update review and each turn |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Connect a Pico with a data cable. Install **MicroPython** and **CircuitPython** from Plugins and enable them.
2. In Ask mode send the prompts of turns 1-4 (turn 1 works the same from a running Pico SDK program: name its port).
3. Check: turn 1 reports MicroPython on a new port; turn 2 passes; turn 3 ends with CircuitPython; turn 4 prints the
   counter.
