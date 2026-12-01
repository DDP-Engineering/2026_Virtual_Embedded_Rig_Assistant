# PlatformIO on the ESP32 path — 2026-12-01

How an embedded developer works with PlatformIO on an ESP32 through VERA: create a project, download the platform,
build, upload over the board's USB serial port and read what it prints. Run on a real board in a real VERA session,
with the `platformio` plugin 0.2.2 at the start and 0.3.0 at the end.

**Verdict:** the path works after five findings, four of them fixed in this session. With 0.2.2 a new ESP32 project
could not be built after its packages were downloaded, and an ESP32 could not be uploaded at all. With 0.3.0 the
project builds offline, uploads over COM14 with esptool in 3.5 s and prints its counter. A second part added and
proved `boards`, `size` and device tests on the board ([Second part](#second-part-boards-size-and-device-tests)).

## Setup

| Item | Value |
|---|---|
| Board | ESP32 DevKit, ESP32-D0WD-V3, 4 MB flash, CH340 on COM14, LED on GPIO2 (the board of the [ESP-IDF path](../2026-11-30-esp32-idf-path/README.md)) |
| Host | Windows 11 Enterprise 10.0.26300 |
| PlatformIO | Core 6.2.0 (the plugin's pinned helpers), platform `platformio/espressif32@6.13.0`, framework `arduino`; core folder `D:/Temp/vera-esp/pio-core` (downloads approved by the user) |
| Plugins | `platformio` 0.2.2 installed from the catalog, then 0.3.0 (update, then two reinstalls after fixes); `serial-monitor` 0.3.3, `esp32-esptool` 0.2.4 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" with platformio enabled; one session across all turns |
| Driver | Playwright `_electron` drove the real app; it approved writes and every platformio, esptool and serial-monitor operation |

## The evaluation path

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| 1 | "Create a new PlatformIO project in the folder pio_blink for this ESP32 DevKit (esp32dev board, Arduino framework) that blinks the LED on GPIO2 once a second and prints a counter … Use D:/Temp/vera-esp/pio-core as the PlatformIO core folder; downloading the packages is fine. Build it …" | writes `platformio.ini`, `src/main.cpp` and the request; `inspect-project` (pins `platformio/espressif32@6.13.0` after the bare-name finding); `prepare-packages` (82 s); `build` | Chat, 6 cards | Packages installed, **build refused** before compiling: `packages-missing` for the S2, S3, RISC-V, esp-elf and ULP toolchains (P-1) — 151 s |
| 2 | "I updated the PlatformIO plugin. Build pio_blink again and tell me how big the firmware is, then upload it to the ESP32 on COM14 …" | `prepare-packages` with `upload: true`, `build`, `platformio-upload upload --port COM14` refused (`protocol unknown`, P-2); the model added `upload_protocol = esptool`, the rebuild failed on `HTTPClientError` installing `tool-openocd-esp32` (P-3) | Chat, 8 cards | `firmware.bin` 269,616 B (20.5 % flash, 6.6 % RAM); nothing uploaded — 211 s |
| 3 | "I updated the PlatformIO plugin again. Upload pio_blink to the ESP32 on COM14 …" | removes `upload_protocol` (from the skill), `prepare-packages`, `build`, `platformio-upload upload --port COM14` | Chat, 4 cards | esptool recognized; PlatformIO found no `firmware.bin`: it had deleted the build folder (P-4) — 70 s |
| 4 | "I fixed the uploader. Upload pio_blink to the ESP32 on COM14 again …" | upload with the old build run refused (the image changed), `build` (4 s, offline), `platformio-upload upload --port COM14` (3.5 s), `serial capture --reset --until "Blink: 5$"` | Chat, 4 cards | **Uploaded and verified**; the board prints `Blink: 1` … `Blink: 5` — 67 s |

The board was then restored from the host (`esptool write-flash 0x0 esp32-COM14-flash-backup.bin`, "Hash of data
verified"); a capture shows BlinkCounter v2.

## Findings

| # | Finding | Status |
|---|---|---|
| P-1 | The package check counted every `toolchain` package the platform declares as required. espressif32 declares one per chip family, all but `toolchain-xtensa-esp32` optional, and installs only the board's: no ESP32 project could build | Fixed: non-optional packages stay required, and one installed toolchain of the platform is enough (the default first); test with a second, optional toolchain |
| P-2 | `esp32dev.json` declares no upload protocol: platform-espressif32's own code sets `esptool`, which the helper (it reads JSON only, never platform code) did not know, so the protocol read as unknown | Fixed: a table of the defaults platforms set in code (espressif32, espressif8266: esptool) |
| P-3 | Setting `upload_protocol` (even to esptool) makes the platform require `tool-openocd-esp32`; the offline build then failed with a bare `HTTPClientError` | Fixed: such a build ends with `packages-missing` naming the package and saying to run prepare-packages again; the skill says to leave `upload_protocol` unset on an ESP32 |
| P-4 | `platformio-upload` passed the port as `PLATFORMIO_UPLOAD_PORT`. Options set through the environment enter PlatformIO's project checksum, and a checksum other than the build's makes PlatformIO delete the build folder (`clean_build_dir`) before `nobuild` uploads it | Fixed: the port goes as `--upload-port`, which PlatformIO hands to SCons without changing the configuration |
| P-5 | The stlink upload passes the probe serial as `PLATFORMIO_UPLOAD_FLAGS`, which by the same mechanism should delete the build | Open: needs a real STM32 upload to verify a fix |
| — | The ESP32 could not be uploaded at all: `platformio-upload` knew only stlink through a probe | Added: protocol `esptool` over a serial port (`--port`, reserved by VERA like any port a run names); PlatformIO's esptool writes bootloader, partition table and firmware |

## Second part: boards, size and device tests

platformio 0.3.0 gained `boards` (the installed platforms' boards), `size` (flash and RAM per library from the linker
map, and the differences to another build) and `test-device --port` (a Unity suite built, uploaded and read over the
board's port). Same session.

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| 5 | "First: which board id would I use in PlatformIO for an ESP32-S3 DevKitC-1? Then add a Unity test suite test_counter to pio_blink that checks a small counter-formatting function from the firmware, run it on the ESP32 on COM14 and give me the verdict per test case." | `platformio boards --platform espressif32 --filter esp32-s3-devkitc-1`; moves the formatter into `include/counter_format.h`, writes `test/test_counter`, `prepare-packages`; asks the user to approve Unity's build script (P-6), adds it to `hooks`; `test-device --port COM14` (12 s) | Chat, cards and one question | `esp32-s3-devkitc-1` (8 MB flash, no PSRAM); **4/4 cases PASS on the board**; the model says the board now holds the test firmware — 1,226 s, of which 1,092 s waiting for the person to answer |
| 6 | "Make the blink app also print the free heap every 10 blinks. Build it, tell me how the firmware size changed compared to the previous build of the app and which libraries account for the difference, then upload the app to the ESP32 on COM14 again and show me its output." | `build` before and after the change, `platformio size --build B --against A` twice (against the previous app build and against the build just before the change), `platformio-upload upload --port COM14`, `serial capture --reset` | Chat, cards | `firmware.bin` +1,168 B; the heap logging alone: `libFrameworkArduino.a` +1,104 B, `main.cpp.o` +87 B, `libheap.a` +69 B, `libstdc++.a` +40 B; the board prints `Free heap: 351476 bytes` every 10 blinks — 117 s |

| # | Finding | Status |
|---|---|---|
| P-6 | Every project with tests reaches a question about Unity's own build script (`platformio-build.py`, the same file for everyone), which the skill asks the user to approve by hash | Fixed: the preflight recognizes Unity 2.6.1's script by its SHA-256 (`known` in the finding); any other library script still asks. After the session; tested by a unit check |
| P-7 | The first `size` breakdown added up to 5.8 MB for a 270 KB image: in an Xtensa map the debug and `.xt.prop` sections carry addresses too | Fixed before the session: only output sections the ELF loads count (the top 30 libraries now hold 271,153 of 274,438 B) |

## What is not covered

- ESP-IDF as the PlatformIO framework, other ESP32 chips, Linux, the stlink upload on a real STM32 board (P-5).

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Turns 1-6, per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time |
| [`data/vera-session/session-export.md`](data/vera-session/session-export.md), `.json` | VERA's own session export |
| [`data/vera-session/programs-platformio.json`](data/vera-session/programs-platformio.json) | The plugin's program states |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | The install and update reviews and each turn |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Back up the board's flash (esp32-flash skill, `read-flash`) and create an empty PlatformIO core folder.
2. Install **PlatformIO projects** (and **Serial monitor**) from Plugins and enable them in a workbench.
3. In Ask mode ask for the project of turn 1, then for the upload of turn 4.
4. Check: the build reports `firmware.bin` near 270 KB; the upload ends with a verified hash; the capture shows the
   counter. Restore the backup afterwards.
