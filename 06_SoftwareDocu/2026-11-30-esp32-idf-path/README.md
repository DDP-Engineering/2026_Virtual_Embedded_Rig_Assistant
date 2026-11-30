# ESP32 ESP-IDF path — 2026-11-30

How an embedded developer works with Espressif's own framework, ESP-IDF, through VERA: install it with EIM, create a
project, build, flash and read it, analyse size, change the configuration, fix a compile error, decode a panic and
read a core dump. Run end to end on a real board in a real VERA session, on the board of the
[ESP32 evaluation path](../2026-11-30-esp32-evaluation-path/README.md).

**Verdict:** the path works. Every turn gave the right answer; size, panic decoding and the build ran without
approval, and a core dump was read and explained. The session found three VERA defects, all fixed and proven in
the same session (see [Findings](#findings)).

## Setup

| Item | Value |
|---|---|
| Board | ESP32 DevKit, ESP32-D0WD-V3, 4 MB flash, CH340 on COM14, LED on GPIO2 |
| Host | Windows 11 Enterprise 10.0.26300, PowerShell in Constrained Language mode |
| ESP-IDF | v6.1.1 (latest stable), installed with EIM 0.23.0 (`eim-cli-windows-x64-v0.23.0.exe`, SHA-256 `9df628fe…678b6` as published) for the `esp32` target: `eim install -i v6.1.1 -t esp32 -p D:\Temp\vera-esp\idf -n true -a false --do-not-track true`, 7 minutes. The ESP-IDF tree (706 MB) went to the `-p` folder; the toolchains and `eim_idf.json` to `C:\Espressif\tools` (5.2 GB), EIM's shared default |
| VERA source | Commit `8a00518c`; from turn 6 on the build includes the fixes I-1 to I-3 of this session |
| Plugins | `esp32-idf` 0.1.0 (installed for this run: idf.py Ready 6.1.1 through eim, xtensa-addr2line Ready 2.45, riscv-addr2line not installed), `serial-monitor` 0.3.2, `esp32-esptool` 0.2.4 |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | New, with the three plugins enabled and the flash backup of the bring-up path copied in |
| Driver | Playwright `_electron` drove the real app; it approved writes, idf.py and esptool device operations and captures, denied irreversible ones, and left shell commands to a person (one approved) |

## The evaluation path

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| 1a | "I have a generic ESP32 DevKit … Create a new ESP-IDF project called blink_counter that blinks the LED once a second and logs a counter with ESP_LOGI every second. Set the target to esp32 and build it. Don't flash yet." | — | Chat | The network blocked OpenAI; the turn failed with "An internal application error occurred" (I-1). Repeated once OpenAI was reachable |
| 1 | The same prompt | esp32-build-fix skill; writes `CMakeLists.txt`, `main/CMakeLists.txt`, `sdkconfig.defaults` (4 MB flash), `main/blink_counter.c`; `idf.py set-target esp32`, `idf.py build` in the background | Chat, four write cards | Built: `blink_counter.bin` and `.elf`; nothing flashed — 203 s (first build about 106 s) |
| 2 | "Flash it to the board on COM14 and show me what it prints." | `serial list`, `esptool chip-id`, `esptool write-flash` of the three images from `flasher_args.json`, `serial capture --reset` (a first capture with `--until "blink_counter: Counter: 5$|…"` was refused, I-2) | Chat, three device cards | `I (236) blink_counter: Counter: 1` … `Counter: 8` once a second — 70 s |
| 3 | "How much flash and RAM does it use, and which components take the most?" | `idf.py size size-components` | Chat, no card | App 149,504 B (14.3 % of the 1 MiB partition), IRAM 44,311 B, DRAM 13,666 B; largest components `esp_stdio`, `freertos`, `spi_flash`; its own code 196 B — 44 s |
| 4 | "Run the CPU at 240 MHz instead of 160 MHz. Rebuild, flash, and show me from the boot log that it runs at 240 MHz." | Adds `CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ_240=y` to `sdkconfig.defaults`, `idf.py reconfigure`, checks the generated `sdkconfig`, builds, flashes, captures | Chat, edit and three device cards | `cpu_start: cpu freq: 240000000 Hz` — 213 s |
| 5 | "Introduce a compile error on purpose (call an undefined function in app_main), build it, explain the error and fix it." | Edits, `idf.py build` (fails), reads the log, edits, builds | Chat, two edit cards | `blink_counter.c:16:5: implicit declaration of function 'intentionally_undefined_function'`, fixed; the model noticed the build reported exit 0 although ninja failed (I-3) — 76 s |
| 6 | "Now make the firmware crash on purpose: 3 seconds after start, write through a NULL pointer. Rebuild, flash, capture the crash and tell me exactly where in my code it crashed." | Edits, builds, flashes, `serial capture --reset`, `xtensa-addr2line -pfiaC -e build/blink_counter.elf <PC> …` | Chat, edit and three device cards; addr2line without a card | `StoreProhibited`, `EXCVADDR 0x0`, `blink_counter.c:33` `*(volatile uint32_t *)fault_address = 1;` — 107 s |
| 7 | "Enable core dumps to flash, rebuild and flash, let it crash once, then read the core dump with idf.py and tell me what it shows about the crashing task." | Core dump to flash and halt on panic in `sdkconfig.defaults`, `reconfigure`, build (64 KiB coredump partition at `0x110000`), flash, capture, `idf.py -p COM14 coredump-info` | Chat, edit, four device cards | Task `main`, `StoreProhibitedCause` at `0x0`, `app_main` at `blink_counter.c:33`, chain `vPortTaskWrapper → main_task → app_main`, 512 B of stack used — 234 s |
| 8 | "Break the build on purpose (remove a semicolon), run idf.py build once and tell me which exit code the build run reported. Then fix it and build again." | Keeps the core-dump build's ELF and binary (one approved shell copy), edits, builds, fixes, builds | Chat, shell and two edit cards | The broken build reports exit code **1** (the I-3 fix), the fixed one 0 — 100 s |
| 9 | "Put the flash backup … back on the board and show me it runs." | `esptool write-flash`, verify, `serial capture --reset` | Chat, three device cards | BlinkCounter v2 runs again — 119 s |

28 approval cards in 9 turns; building, size analysis and panic decoding needed none.

## Findings

| # | Finding | Status |
|---|---|---|
| I-1 | With OpenAI unreachable, renewing the ChatGPT OAuth token failed with "fetch failed" inside the model library's own error, which VERA reported as "An internal application error occurred" both in the turn and in the page banner (`session.reasoning.get`) | Fixed: a turn, stream or IPC failure whose error or cause is a network failure reports OFFLINE, "The model provider cannot be reached. Check your internet connection, then retry." (en, ro, de, fr) |
| I-2 | `serial capture --until "blink_counter: Counter: 5$|…"` was refused as "names a stream of a file": the text before the colon is also the project folder's name, and Windows reads `name:stream` as a file stream | Fixed: a folder name followed by `: ` stays an ordinary argument; a folder's real stream (`build:payload`) and every file stream stay refused (REQ-SEC-43a0b743 revised) |
| I-3 | A failed `idf.py build` ended with exit code 0: EIM's PowerShell executor returns 0 after a failed native command (`eim run "idf.py no-such-target"` → 0), so VERA showed a failed build as passed | Fixed: on Windows VERA's EIM command string ends with `; exit $LASTEXITCODE`; turn 8 shows the broken build reported as exit 1 |

Observations, no change:

- The model flashed with esptool from `flasher_args.json` rather than `idf.py flash`; both write the same images.
- EIM's activation prints "Method invocation is supported only on core types in this language mode" on this
  Constrained Language machine before every idf.py run; the builds are not affected.
- The plugin card reads "Not everything is ready" while only `riscv-addr2line` is missing, which an Xtensa ESP32
  does not need.
- EIM places 5.2 GB of toolchains on `C:` whatever `-p` names.

## What is not covered

- RISC-V ESP32 chips (C3, C6, H2) and `riscv-addr2line`, Linux, OTA partitions, menuconfig (blocked, interactive).

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time, usage (`turn1a-network.json` is the failed first try) |
| [`data/vera-session/session-export.md`](data/vera-session/session-export.md), `.json` | VERA's own session export |
| [`data/vera-session/workbench/blink_counter/`](data/vera-session/workbench/blink_counter/) | The project as left after turn 8: sources, `sdkconfig.defaults`, `sdkconfig`; build folders left out |
| [`data/vera-session/programs-esp32-idf.json`](data/vera-session/programs-esp32-idf.json), `plugins-list.json` | The plugin's program states and the installed plugins |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Install ESP-IDF with EIM (`eim install -i v6.1.1 -t esp32 …`) and select it (`eim select v6.1.1`).
2. Connect the ESP32 board. Install **ESP32 ESP-IDF** (with **Serial monitor**) and **ESP32 esptool** from
   Plugins and enable them in a workbench; the ESP-IDF card shows idf.py and xtensa-addr2line Ready.
3. In Ask mode, send the prompts of turns 1–9 in order and approve the cards.
4. Check:
   - turn 2 shows the counter;
   - turn 4 shows `cpu freq: 240000000 Hz`;
   - turn 6 names the crashing line;
   - turn 7 shows the core dump's task and line;
   - turn 8 reports exit code 1 for the broken build.
