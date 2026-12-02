# KiCad schematic work in VERA sessions — 2026-12-01

How an embedded developer uses VERA's kicad plugin on a microcontroller board before ordering it: a schematic review,
a pin map header for the firmware, JLCPCB fabrication files, and what changed in a second revision. The board is
KiCad's own `royalblue54L_feather` demo, an nRF54L15 Feather with an nPM1300 PMIC and an nRF52833 debugger, copied
into the workbench. These are the first real VERA sessions of the plugin. It was tested before by running kicad-tool
directly on KiCad's demos.

**Verdict:** the review, the fab export and the diff were right at once. The pin map was right too, but the model
wrote its own header instead of the tool's. That was justified: the tool's header defined each pin as a string, for
example `#define UART_RX_PIN "P1.09"`, which no C code can use. It also defined reset and SWD pins as if they were
GPIO. In the diff turn the model checked the tool's answer with two shell commands, because the diff did not say which
files had changed or that the board had not. With a numeric header and the file comparison in `diff`, both
confirmation turns used the tool output as it was: 30 s for the header, 77 s for the diff, no shell command.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300, KiCad 10.0.8 |
| Plugin | `kicad` 0.4.0 → 0.4.1 |
| Project | `hardware/royalblue54L_feather` (KiCad demo, 8 copper layers, 4 sheets); `royalblue54L_feather_rev2`: a copy with L1 2.2 µH → 4.7 µH and R4 330 kΩ → 270 kΩ in the schematic only |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" with kicad (and electronics-calc) enabled; a new session per turn |
| Driver | Playwright `_electron`; it approved writes in the workbench; a person approved the shell commands the model asked for |

## The evaluation path

| # | Developer | VERA | Result |
|---|---|---|---|
| 1 | "Review the schematic of my board in hardware/royalblue54L_feather before I order it: ERC, the power tree, decoupling and the I2C and debug connections. Tell me what looks wrong." | `review-report` (5.3 s), then about 40 reads and greps of `netlist.net`, `erc.json` and the sheets, Nordic's nPM1300 documents and the board's published firmware pin control | A review with sources: BUCK1 off but VOUT1 tied to VSYS (check against Nordic's unused-buck reference), external I2C pull-ups DNP, UART labels named from the target's side, SWD header J8 programs the debugger and not the nRF54L15 — 247 s |
| 2 | "Write me a C header with the pin map of the nRF54L15 module … for my firmware: every GPIO with the net it is connected to." | `pinmap --ref U1`; the tool's `pinmap_u1.h` set aside, an own header written (KC-1) | 31 GPIOs with port, pin, pad and net — 62 s |
| 3 | "Make the fabrication outputs … for JLCPCB (Gerbers, drill, BOM and placement) so I can upload them." | `export --kind fab --preset jlcpcb` | 22 files checked: 8 copper layers, 269 plated and 9 non-plated holes, 48 placements, 2 DNP left out; J6 has no LCSC number — 36 s |
| 4 | (after KC-1) the pin map prompt for the rev2 copy | `pinmap --ref U1` only | The tool's header used as it is: `UART_RX_PORT 1` / `UART_RX_PIN 9`, reset and SWD in a comment — 30 s |
| 5 | "What changed in hardware/royalblue54L_feather_rev2 compared with hardware/royalblue54L_feather, and does any change matter for the power supply?" | `diff --against`, then a shell script hashing every file and `git diff` of the sheet (KC-2), `review-report` | L1 and R4 found; 4.7 µH is outside Nordic's 2.2 µH inductor guidance, 270 kΩ still selects 3.3 V; the PCB file is unchanged — 93 s |
| 6 | (after KC-2) the prompt of turn 5 | `diff --against` and `review-report` | The same answer from the tool's file list and its warning that the PCB does not have the changes — 77 s, no shell command |

Checked by hand: the diff's two changes are the two planted ones. The header of turn 4 matches the model's own header
of turn 2 pin for pin: P1.09 is UART RX and P1.11 is I2C SDA. In the planted revision the `.kicad_pcb` hash is the same.

## Findings

| # | Finding | Fix |
|---|---|---|
| KC-1 | `pinmap`'s C header defined every signal pin as its name in a string (`#define UART_RX_PIN "P1.09"`, `#define SWD_TRG_RESET_PIN "~{RESET}"`) and named unlabeled nets `NET_U1_P1_01_SLASH_XL2`: nothing firmware can include, so the model wrote its own | 0.4.1: `<NAME>_PORT` and `<NAME>_PIN` numbers for nRF (`P1.09`), STM32/AVR (`PA5`) and RP2040/ESP32 (`GPIO5`) pin names, an unlabeled net named after the pin's other function (`XL2`), and signal pins that are not GPIO listed in a comment. Spec REQ-DATA-c32834e3 §6.8; proven in turn 4 |
| KC-2 | `diff` listed part and net changes but not which project files differed, nor that the board was unchanged while the schematic changed; the model hashed the folders and ran `git diff` in the shell to find out | `diff` adds `fileChanges` (added, removed or changed by SHA-256) and a warning when the schematic changed and the board did not. Spec §6.9; proven in turn 6 |

Not changed: in turn 1 the model never used `kicad-tool query` and read `netlist.net` with grep instead. That was fast
(about 40 ms per read) and gave it what it needed, so it is not counted as a finding.

## What is not covered

- `drc` alone, `bom` with `--fields`, `jobset`, `--against-rev` in a session (covered by the test suite), KiCad 8 and 9
  projects, Linux.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | Pin map headers in the dialect of the firmware: a Zephyr devicetree overlay or nRF `NRF_GPIO_PIN_MAP(port, pin)`, STM32 HAL `GPIOA`/`GPIO_PIN_5`, Pico SDK numbers | small–medium |
| 2 | A datasheet check of a part's pinout: the pin table next to the datasheet's pin list read through read_doc, mismatches listed | medium |
| 3 | `review-report` facts on PMIC configuration pins (VSET, enable, unused outputs), the items this review found by reading the vendor's reference by hand | medium |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn |
| [`data/files/`](data/files/) | The tool's header before and after KC-1, the model's own header of turn 2, the fab and diff reports |

## Repeating the evaluation

1. Copy KiCad 10's `demos/royalblue54L_feather` into `hardware/`; make `_rev2` with L1 4.7uH and R4 270k in
   `sch/nPM1300.kicad_sch`. Install kicad and enable it in a workbench.
2. In Ask mode send the prompts of turns 1, 3, 4 and 5, each in a new session.
3. Check: the tool's header is used as it is; both planted changes and the unchanged board found without a shell
   command; the fab export's checks all pass.
