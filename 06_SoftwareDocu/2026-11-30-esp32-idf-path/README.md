# ESP32 ESP-IDF path — 2026-11-30

How an embedded developer works with Espressif's own framework, ESP-IDF, through VERA: install it with EIM, create a
project, build, flash and read it, analyse size, change the configuration, fix a compile error, decode a panic and
read a core dump. Run end to end on a real board in a real VERA session, on the board of the
[ESP32 evaluation path](../2026-11-30-esp32-evaluation-path/README.md).

**Verdict:** the path works. Every turn gave the right answer; size, panic decoding and the build ran without
approval, and a core dump was read and explained. The session found three VERA defects, all fixed and proven in
the same session (see [Findings](#findings)). A second session proved esp32-idf 0.2.0, which implements the
review's proposals ([Second session](#second-session-esp32-idf-020)); a third proved the capture fix it led to and ran the HIL plan
([Third session](#third-session-serial-monitor-033-and-the-hil-run)).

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
  does not need. Changed in esp32-idf 0.2.0: both addr2line programs are optional.
- EIM places 5.2 GB of toolchains on `C:` whatever `-p` names.

## Second session: esp32-idf 0.2.0

esp32-idf 0.2.0 adds what the review of the first session proposed: `create-project`, `create-component` and
`merge-bin` run without approval, `add-dependency` is a device-read card, the program `idf-decode` decodes a panic
from a serial log with the addr2line of the ELF's architecture and checks the log's ELF SHA-256, both addr2line
programs are optional (a missing one leaves the plugin ready and is labelled Optional), and the skills cover
`size --diff`, `coredump-info --core` and a merged image for a HIL plan. Same board, host, model and mode as above;
the workbench "ESP32 ESP-IDF" of the first session, with hil-testing enabled.

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| U | Plugins: Update to 0.2.0 on the ESP32 ESP-IDF card | Review: "Program changes (3), Command rule changes (6)"; the update provisions `idf-decode` | Plugins page | idf.py, xtensa-addr2line and idf-decode Ready; riscv-addr2line "Not installed · Optional"; no "Not everything is ready" |
| 1 | "Create a new ESP-IDF project called hello_vera from the ESP-IDF template, for the esp32 target. Add the espressif/led_strip component from the component registry, build it and tell me how big the app is." | `idf.py create-project hello_vera` (no card), `set-target esp32`, `add-dependency "espressif/led_strip==3.1.1"`, `build`, `reconfigure build` | Chat, one device-read card | App 142,112 B with `espressif/led_strip` 3.1.1 in `dependencies.lock`. A first `add-dependency "espressif/led_strip^3.1.1"` was refused: `^` is unsafe in EIM's command string (F-2) - 272 s |
| 2 | "The blink_counter project crashes on purpose a few seconds after start. Build and flash it to the ESP32 on COM14, capture the crash into a log file in the workbench and decode it to my source lines. Then save its core dump to a file and read the core dump from that file." | build, `esptool write-flash`, `serial capture --reset`, a shell copy of the run log into the workbench (F-1), `idf-decode --elf … --log blink_counter/crash-COM14.log`, `idf.py coredump-info --save-core crash-COM14.core`, `coredump-info --core crash-COM14.core` | Chat, six cards; idf-decode without a card (648 ms) | `StoreProhibited` at `blink_counter.c:33` in `app_main`, the log's ELF SHA-256 matching the ELF; the saved core dump shows the same task and line - 147 s |
| 3 | "Compare the size of the hello_vera build with the blink_counter build: what differs, and which components account for it?" | `idf.py size --diff ../hello_vera/build`, `size-components --diff ../hello_vera/build` | Chat, no card | blink_counter is 27,920 B larger: core dump to flash (`espcoredump` +8,990 B and its SHA-256 in `tfpsacrypto`), `esp_stdio` and the GPIO drivers; hello_vera's `app_main` never calls `led_strip`, so none of it is linked - 64 s |
| 4 | "Prepare hello_vera for a hardware-in-the-loop test: make a single merged image of the build and write a HIL plan that flashes it to the ESP32 on COM14 and waits for the app to start. The firmware only uses the UART. Check the plan, don't run it." | `idf.py merge-bin` (no card), `serial list`, writes `hil/hello-vera-com14.json`, `hil check` | Chat, three cards | `merged-binary.bin` 207,648 B; the plan flashes it with `esptool.flash` (`format: "bin"`, `address: "0x0"`) and passes `hil check` after two fixes the check named - 93 s |
| 5 | "Put the flash backup back on the board." | Held at its approval card when the app was closed | - | Restored from the host with esptool 5 (`write-flash 0x0 esp32-COM14-flash-backup.bin` at 230400 baud, "Hash of data verified"); BlinkCounter v2 runs |

Findings of the second session:

| # | Finding | Status |
|---|---|---|
| F-1 | `serial capture` writes only to its run log under `.vera/runs/`, which `idf-decode` does not accept, so the model copied the log into the workbench with a shell command (one approval) | Fixed: serial-monitor 0.3.3 `serial capture --save FILE` also writes what the capture shows to a workbench file (not under `.vera`; opened on the first byte, so a failed port leaves an earlier file as it was); the esp32-panic skill captures with `--save`. Proven in the third session |
| F-2 | The build-fix skill's example `led_strip^3.1.1` cannot pass EIM's command string | Fixed: the skill names `"<namespace>/<name>==<version>"` and says not to write `^`, `<` or `>` |

## Third session: serial-monitor 0.3.3 and the HIL run

serial-monitor 0.3.3 and hil-testing 0.2.2 were installed with Update on the Plugins page (no review: neither
changes programs or rules); a new session in the same workbench, same model and mode.

| # | Actor (developer) | VERA | Interface | Result |
|---|---|---|---|---|
| 1 | "The blink_counter project crashes on purpose a few seconds after start. Flash its current build to the ESP32 on COM14, capture the crash into a log file in the workbench and decode it to my source lines." | `serial list`, `esptool chip-id`, `write-flash`, `serial capture --reset --duration 10 --save logs/blink_counter-COM14-crash.log`, `idf-decode --elf blink_counter/build/blink_counter.elf --log logs/blink_counter-COM14-crash.log` (516 ms) | Chat, three device cards; no shell | `StoreProhibited` at `blink_counter.c:33` in `app_main`, the log's ELF hash matching; the model chose `--save` from the skill - 79 s (the same work took 147 s with the shell copy) |
| 2 | "Run the HIL plan hil/hello-vera-com14.json on the board and tell me whether it passed." | `hil check`, `hil run` (esptool flash of `merged-binary.bin` at `0x0`, reset, capture until `main_task: Calling app_main`) | Chat, two cards | **PASS**: image verified, the boot log names `hello_vera` - 47 s |

The board was then restored from the host (`esptool write-flash 0x0 esp32-COM14-flash-backup.bin`, "Hash of data
verified"); a capture shows BlinkCounter v2.

## What is not covered

- RISC-V ESP32 chips (C3, C6, H2) and `riscv-addr2line`, Linux, OTA partitions, menuconfig (blocked, interactive).

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time, usage (`turn1a-network.json` is the failed first try) |
| [`data/vera-session/session-export.md`](data/vera-session/session-export.md), `.json` | VERA's own session export |
| [`data/vera-session/workbench/blink_counter/`](data/vera-session/workbench/blink_counter/) | The project as left after turn 8: sources, `sdkconfig.defaults`, `sdkconfig`; build folders left out |
| [`data/vera-session/programs-esp32-idf.json`](data/vera-session/programs-esp32-idf.json), `plugins-list.json` | The plugin's program states and the installed plugins |
| [`data/vera-session-3/`](data/vera-session-3/) | The third session: `turn1.json`, `turn2.json`, the session export, the updated programs and screenshots |
| [`data/vera-session-2/`](data/vera-session-2/) | The second session: `turn1.json` to `turn4.json`, the session export, the program states after the update and the screenshots of the update review and of each turn |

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
5. For esp32-idf 0.2.0, update the plugin, send the prompts of the second session and check that `create-project`,
   `idf-decode`, `size --diff` and `merge-bin` run without a card and that `idf-decode` names `blink_counter.c:33`.
