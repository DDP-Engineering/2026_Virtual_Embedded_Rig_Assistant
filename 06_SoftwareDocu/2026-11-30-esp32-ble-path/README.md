# ESP32 Bluetooth LE path — 2026-11-30

How an embedded developer builds a Bluetooth LE peripheral on an ESP32 with VERA and talks to it from the PC: write
and upload the firmware, scan, declare the board, write its profile, identify it, read and record its values and
switch its LED. Run end to end on a real board in a real VERA session, on the board of the
[ESP32 evaluation path](../2026-11-30-esp32-evaluation-path/README.md).

**Verdict:** the path works, and found no defect. Every turn gave the right answer with 12 approval cards in 5
turns; VERA asked the user only what it could not know (the LED pin and which address is the board).

## Setup

| Item | Value |
|---|---|
| Board | ESP32 DevKit, ESP32-D0WD-V3, CH340 on COM14; LED on GPIO2, active high |
| Host | Windows 11 Enterprise 10.0.26300 with the laptop's own Bluetooth adapter (WinRT) |
| VERA source | Commit `653d9add`, clean tree ([`data/vera-session/repo-state.txt`](data/vera-session/repo-state.txt)); built with `npm run prepare:plugins` and `npm run build` |
| Plugins | `ble-tools` 0.2.2 (installed for this run), `arduino-cli` 0.3.1 with `esp32:esp32` 4.0.0, `serial-monitor` 0.3.2 |
| Programs | ble-tool 0.2.2 (Bleak 3.1.0), arduino-cli 1.6.0, serial 0.3.2 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | New, with the three plugins enabled |
| Driver | Playwright `_electron` drove the real app; it approved writes in the workbench, uploads, captures, ble-tool reads and the named LED write, and answered the model's question in its question card |

## The evaluation path

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| 1 | "It's a generic ESP32 DevKit (ESP32 Dev Module) on COM14. Make it a BLE peripheral called VERA-ESP32 with a counter that notifies once a second, a writable characteristic that switches the LED on or off, and a readable serial number. Print the board's BLE address on the serial port at start. Build, upload and show me what it prints." | Reads the core's BLE API documentation, asks which GPIO drives the LED (the generic board defines none); writes `VERA_ESP32.ino`, `compile --upload --watch 8` in the background | Chat, a question card, write and upload cards | Answered "GPIO2, active-high". The board prints `BLE address: a4:f0:0f:8f:d2:56`, its serial number and the GATT layout (counter, LED, serial `2A25`) — 190 s of work, 743 s with the time the question waited |
| 2 | "Scan for Bluetooth LE devices and find my board." | ble-devices skill, `ble-tool scan --duration 10 --active` | Chat, one device-read card | `VERA-ESP32` at `A4:F0:0F:8F:D2:56` among 8 advertisers, matching the address the board printed; nothing connected — 40 s |
| 3 | "Yes, A4:F0:0F:8F:D2:56 is my board; it printed that address itself. Declare it and write a profile for it, then check that the board matches the profile." | Writes `lab/resources.json` (alias `vera-esp32`, serial) and `ble/vera-esp32.json` (counter `uint32` little endian, LED writes `led-on`/`led-off` class actuate, serial `2a25` as identity), `ble-tool capabilities --profile` offline, `ble-tool identify` | Chat, two write cards and one device-read card | Profile valid; the board matches it, and the serial read over BLE, `A4F00F8FD254`, matches the startup log — 63 s |
| 4 | "Read the counter, then record its notifications for 5 seconds." | `read-characteristic --characteristic counter`, `subscribe-notifications --duration 5` | Chat, two device-read cards | 179, then 5 notifications 187..191 one second apart, none dropped or invalid — 37 s |
| 5 | "Switch the LED on through Bluetooth, and show me on the serial port that the board saw it." | Adds a serial print for the write and re-uploads; starts `serial capture --until "BLE LED write: ON"` in the background; sends `write-characteristic --write led-on` | Chat, edit, upload, capture and device-write cards | The write is acknowledged and the board prints `BLE LED write: ON (GPIO2 HIGH)` — 162 s |

Screenshots: [`data/vera-session/screenshots/`](data/vera-session/screenshots/) (`turn1-question.png` is the
question card).

## Observations

- VERA kept to the plugin's rules without being told: it never picked the device from its name, asked the user to
  confirm the address, declared `sideEffects: changes-state` and class `actuate` for the LED, and said what the write
  does before sending it once.
- The LED write needed a firmware change to be visible on the serial port; VERA made it and verified the effect from
  the board's own output instead of assuming it.
- ble-tool's run folders sit in `arduino-iot-results/` like the other Arduino and IoT plugins; that shared folder is
  by design.

## What is not covered

- Pairing and encrypted characteristics (the user's step in Windows), a persistent write, BlueZ on Linux.
- Advertising from the PC (ble-tools never advertises) and Bluetooth Classic.

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, the question and its answer, wall time, usage |
| [`data/vera-session/session-export.md`](data/vera-session/session-export.md), `.json` | VERA's own session export |
| [`data/vera-session/workbench/`](data/vera-session/workbench/) | The sketch, `lab/resources.json`, the profile `ble/vera-esp32.json` and the run folders (scan, identify, read, notifications, write; builds without `binary/`) |
| [`data/vera-session/plugins-list.json`](data/vera-session/plugins-list.json) | Installed plugins and versions |

## Repeating the evaluation

1. Connect the ESP32 board and switch the PC's Bluetooth on. Install **BLE tools** and **Arduino CLI** (with
   **Serial monitor**) and enable them in a workbench.
2. In Ask mode, send the five prompts in order; answer the LED question with the board's LED pin, and confirm the
   address the board printed.
3. Check:
   - turn 2 finds the board's address;
   - turn 3's identify passes with the board's serial number;
   - turn 4 shows a growing counter;
   - turn 5 shows the board's own confirmation of the write.
