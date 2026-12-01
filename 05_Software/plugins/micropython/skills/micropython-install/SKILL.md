---
name: micropython-install
description: How to put MicroPython firmware on an ESP32-family board with esptool or on a Raspberry Pi Pico (RP2040/RP2350) with micropython-tool flash-uf2, and how to recover a board whose boot.py or main.py locks out the REPL. Use when a board has no MicroPython yet, micropython-tool reports incompatible-firmware or no-repl, or the user asks to install, update or reinstall MicroPython.
---
# micropython-install

Installing firmware replaces the program on the board, and on an ESP32 the erase also removes every file. When the
user asked for the new firmware, say this in your answer and go ahead: do not stop to ask about a backup. Ask first
only when the user did not ask for a firmware change, and only where a backup exists (an ESP32: esp32-flash skill,
`read-flash` of the whole flash; a Pico in BOOTSEL has none: its files can be copied with read-file before the change). An ESP32 needs the
esp32-esptool plugin; a Raspberry Pi Pico needs nothing else (section Raspberry Pi Pico).

## 1. Identify the chip

`esptool --port <port> chip-id` (and `flash-id` for the flash size). Pick the firmware from the result:

| Chip | Firmware page on micropython.org/download | Offset |
|---|---|---|
| ESP32 | `ESP32_GENERIC` (with "Embedded PSRAM" or a WROVER module: its SPIRAM variant) | `0x1000` |
| ESP32-S2 | `ESP32_GENERIC_S2` | `0x1000` |
| ESP32-S3 | `ESP32_GENERIC_S3` (with octal PSRAM: its SPIRAM_OCT variant) | `0x0` |
| ESP32-C3 | `ESP32_GENERIC_C3` | `0x0` |
| ESP32-C6 | `ESP32_GENERIC_C6` | `0x0` |

A board vendor's own page (for example `UM_TINYPICO`, `M5STACK_ATOM`) wins over the generic one.

## 2. Download the firmware

Open `https://micropython.org/download/<page>/` with the web tools and take the latest stable `.bin` (not a preview
build unless the user asks). Download it with `web_download`; it lands in `.vera/downloads/<id>/`. Note its version
for the answer.

## 3. Flash

1. Stop any capture that holds the port.
2. `esptool --chip <chip> --port <port> erase-flash`
3. `esptool --chip <chip> --port <port> --baud 460800 write-flash <offset> .vera/downloads/<id>/<file>.bin`; behind a
   CH340 or a long cable use `--baud 230400` if the write fails. Expect `Hash of data verified.`
4. The first start after flashing creates the file system and takes a few seconds: wait for the `>>>` prompt
   (`micropython-tool capture-output --port ... --identity ... --duration 5`) before the next step; an `identify`
   during it ends with `device-reset`.
5. `micropython-tool ports`, then `micropython-tool identify --port <port> --identity <identity>`: the firmware
   version must match the file, and `flashSize`, `heapTotal` (several MB means PSRAM is in use) and `cpuFrequency`
   confirm the variant.

## Raspberry Pi Pico (RP2040, RP2350)

1. `micropython-tool ports`: a Pico shows `2e8a:0005` under MicroPython, `2e8a:000a` with a Pico SDK program and
   `239a:...` under CircuitPython; a board in BOOTSEL has no port (its drive is RPI-RP2 or RP2350).
2. The firmware page: `RPI_PICO` (Pico), `RPI_PICO_W` (Pico W), `RPI_PICO2` / `RPI_PICO2_W` (Pico 2, RP2350). Take
   the latest stable `.uf2` and download it with `web_download`.
3. `micropython-tool flash-uf2 --source .vera/downloads/<id>/<file>.uf2 --port <port> --identity <identity>`: the
   tool checks the UF2 is for the board's chip, restarts the board into BOOTSEL itself (no button), copies the file
   and reports the new port (`after`) and what it runs (`firmwareKind`). A board already in BOOTSEL: leave out
   `--port` and `--identity`. `no-bootloader` means the program on the board ignores the 1200-baud touch: ask the
   user to hold BOOTSEL while plugging it in, then run flash-uf2 without `--port`.
4. `micropython-tool identify` on the new port. The same flash-uf2 puts CircuitPython (a `.uf2` from
   circuitpython.org) or a Pico SDK program on the board.

## Recover a board that does not answer

`no-repl` or `no-response` after a deploy of boot.py or main.py usually means that file blocks the REPL (a tight
loop, `micropython.kbd_intr(-1)`, a crash at start). Try in this order:

1. `micropython-tool capture-output --port ... --identity ... --duration 5`: read what the board prints.
2. Ask the user to hold the board in reset, release it and run `micropython-tool identify` at once: Ctrl-C at the
   start of boot.py often gets in before the loop.
3. Reinstall the firmware as above (an ESP32: steps 2-3 with the same file; a Pico: hold BOOTSEL while plugging it
   in and run flash-uf2 without `--port`). This erases every file on the board: copy what the
   user needs from the workbench afterwards with `deploy-files`.
