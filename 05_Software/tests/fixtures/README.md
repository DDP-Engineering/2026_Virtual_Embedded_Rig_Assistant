# Verification fixtures

These inputs, fictional unless [Provenance](#provenance) says otherwise, support tests, retrieval evaluation and
package smoke checks. They are not application resources and are not included in installers. The retrieval questions
live with their evaluator in `evaluators/retrieval/cases/`. Existing user workbenches and profiles are never part of
this directory. [Folders](#folders) lists every folder.

The WAV files in dictation/ contain fictional utterances synthesized offline and resampled to mono
signed 16-bit PCM at 16 kHz. English uses eSpeak NG 1.51 at 145 words per minute. German, French
and Romanian use Piper 2023.11.14-2 with the v1.0.0 Thorsten, SIWIS and Mihai voices, respectively.
The runtime tests read the WAV files directly. Electron derives stereo 32 kHz microphone input
from the English clip.

Voice provenance: [German Thorsten](https://huggingface.co/rhasspy/piper-voices/blob/v1.0.0/de/de_DE/thorsten/medium/MODEL_CARD),
[French SIWIS](https://huggingface.co/rhasspy/piper-voices/blob/v1.0.0/fr/fr_FR/siwis/medium/MODEL_CARD),
[Romanian Mihai](https://huggingface.co/rhasspy/piper-voices/blob/v1.0.0/ro/ro_RO/mihai/medium/MODEL_CARD).

`workbenches/demo-board/` is the fictional VERA-DEMO-01 verification project, including
PDF/Markdown documents, notes, pinout, boot log and replay input. Tests copy it
into isolated workspaces before opening or modifying it.
`workbenches/demo-board.json` records its identity and the complete fixture file inventory.

`npm run make:demo-pdfs`, run from `05_Software`, regenerates the three fixture PDFs
from `workbenches/demo-board/sources/`.

`echo-program/echo.mjs` is the program the plugin runner tests start through each compiled
ProcessHost; `ECHO_MODE` selects echoing its arguments and working directory, its environment,
reading stdin, flooding output, ANSI output, or starting a grandchild that runs until killed.

`plugins/echo-tools/` is an installable plugin for the agent's program tools: program `echo` runs
`echo.mjs` (prefix `${pluginDir}/echo.mjs`), its rules cover every risk level, and it ships the skill
`echo-guide`. Core session tests, the CLI integration test and the native e2e install it.

`electrical-model/two-pump-panel.json` is a fictional electrical project model (format 1): one LV
source, the main board, two pump feeders and a lighting circuit with their breakers, cables, contactors,
the PLC I/O, the level transmitter and tags. Its values cite a made-up brief, not a product datasheet.

`electrical-network/network-a.json` is a fictional radial LV network (630 kVA Dyn11 transformer, main and
sub-board, a motor, lighting and a socket circuit) for the electrical-network engine; `tbl-test-cu-pvc.json`
is a fictional cable table with values chosen for the tests. `tbl-nexans-nym-j.json` holds real values typed from
the public Nexans NYM-J product page (read 2026-11-15, cited in the file): DC resistance and the 30 °C current
ratings of each cross-section; it has no correction factors, reactance or k because the page gives none.

`protection-coordination/cat-lv-protection.json` is an industrial catalog typed from public pages read 2026-11-15
(cited per value): Schneider Electric Acti9 iC60N A9F74316, A9F74216 and A9F74340 (se.com UAE product pages: Icu,
Ics, Icn, Ue, In, magnetic band 8 x In +/- 20 %), Eaton Bussmann C10G16, C10G20 and C10G32 gG fuses (eaton.com UK
pages: In, rated voltage, 120 kA), TeSys GV2ME14, LC1D09P7 and LC1D18P7 with their gG fuse coordination tables copied
from the industrial-catalog fixture, and conventional tripping ratios from Schneider Electric's public Electrical
Installation Guide. It holds no time-current points, I2t values or selectivity tables because the pages give none.

`motor-drives/plant-m.json` is a fictional plant (the network A transformer, a main board and three motor circuits:
a 2.2 kW fan, an 11 kW pump with a 400 V delta winding and a 5.5 kW conveyor with a 230/400 V winding) whose motor
and load values come from a made-up brief. `motor-drives/cat-motor-drives.json` is an industrial catalog typed from
public pages read 2026-11-15 (cited per value): TeSys GV2ME10, LC1D09P7/LC1D18P7 with their gG fuse tables and the
Bussmann C10G20/C10G32 fuses copied from the fixtures above, TeSys LRD21 and LAD9V2, Altistart 22 ATS22D32Q and
Altivar Process ATV930U75N4 (se.com UK product pages), and the class 10A tripping band from se.com FAQ FA22893. It
holds no softstarter starts per hour, drive EMC category or motor cable length because the pages give none.

`power-quality-pfc/plant-q.json` is a fictional plant (the network A transformer and a main board with three motor
groups, a drive group and lighting). `power-quality-pfc/meas-fictional-mdb-day.json` + `.csv` is a FICTIONAL
measurement day at that board (declared `origin: fictional`, CC0), generated from a made-up brief: 96 x 15 min of
P, Q1, S, PF, U, THD and harmonic orders up to 25. `power-quality-pfc/cat-pfc.json` is typed from public se.com UK
product pages read 2026-11-15 (cited per value): VarPlus Can HDuty BLRCH125A150B48, detuned reactor LVR07125A40T,
capacitor contactor LC1DFKP7, plus the Bussmann C10G20/C10G32 fuses copied from the protection fixture. It holds no
capacitor/reactor pairing table because no public one was found; the tests add a fictional one in memory.
`power-quality-pfc/meas-hipe-main-terminal-2017-10-24.json` + `.csv` is REAL data: an excerpt of the HIPE data set
1.0.1 (Bischof, Trittenbach, Vollmer, Werle, Blank, Boehm, KIT; ACM e-Energy 2018, doi 10.1145/3208903.3210278;
https://www.energystatusdata.kit.edu/hipe.php), licensed CC BY 4.0. Changed: main terminal only, 2017-10-24 only,
the first raw reading of each minute (1440 rows, no averaging), 31 of 362 columns renamed, float32 values written with
at most 3 decimals; HIPE does not document whether Q is fundamental, so the file declares `reactive: undeclared`.

`lighting-design/` holds only FICTIONAL data written for the tests by a generator kept outside the repository (no real
product, room or report): `fict-downlight.ies`
(IES LM-63-2002, absolute, Lambertian I0 = 1000 cd, 30 W) and `fict-panel.ldt` (EULUMDAT symmetry 4, I(C, g) =
I0 cos g (1 + 0.3 cos 2C), lamp flux 4800 lm, LORL 90 %, 36 W) are analytic distributions with known flux;
`lgt-office-a.json` is an 8 x 6 x 3 m office with 12 panels, two scenarios, user-entered fictional requirements and a
fictional UF table; `rep-office-a.json` is a fictional DIALux report record (`origin: fictional`, no engine was run);
`model-office-a.json` is a minimal electrical model with the lighting load; `cat-lighting.json` a fictional luminaire
catalog item. Real-file reading cases, same generator: `fict-panel-2sets.ldt` and `fict-panel-3sets.ldt` (the panel
with 2 and 3 lamp sets in the field-grouped EULUMDAT layout, set 1 unchanged), `fict-panel-cr.ldt` (the panel with
CR-only line ends, kept binary by `.gitattributes`), `fict-sym3.ldt` (EULUMDAT symmetry 3, (1000 / pi) cos g (1 + 0.4
sin C) cd/klm, 3000 lm), `fict-90-270.ies` (horizontal angles 90..270, 1000 cos g (1 + 0.4 sin C) cd),
`fict-355.ies` (full distribution ending at 355 degrees, 1000 cos g (1 + 0.2 cos C) cd) and `fict-tilt-include.ies`
(the Lambertian downlight with a TILT=INCLUDE table, factor 0.9 at 0 degrees).

`app-data/` holds current-format application data: `credentials.json`, `workbench.yaml`
and `interrupted-sessions.json`, the crash-recovery fixture with interrupted sessions.
Every stored format is version 1 during development, so there are no previous-version
or newer-version fixtures.

## Folders

| Folder | Content |
|---|---|
| `app-data/` | Current-format application data and the crash-recovery fixture (below). |
| `arduino-cli/` | [README](arduino-cli/README.md): sketches and libraries for the arduino-cli suite. |
| `ble-tools/` | `fake-bleak/`, a scripted bleak 3.1.0 for the ble-tools suite. |
| `bus-tools/` | `fake-serial/` with a scripted Bus Pirate for the bus-tools suite. |
| `can/` | [README](can/README.md): a DBC, a frame log and a scripted python-can. |
| `circuitpython/` | Scripted circup (`fake-circup/`) and a scripted CircuitPython board on a fake serial port. |
| `dictation/` | Synthesized WAV utterances in four languages (below). |
| `documents/` | Document extraction samples: PDF, HTML, Markdown and the Office formats in `office/`. |
| `echo-program/` | The program the plugin runner tests start (below). |
| `electrical-model/` | A fictional electrical project model (below). |
| `electrical-network/` | A fictional LV network and cable tables (below). |
| `electronics-calc/` | [README](electronics-calc/README.md): the request cases of the electronics-calc suite. |
| `elf/` | [README](elf/README.md): small real ELF files built from `firmware.c`. |
| `esp32-efuse/` | Recorded help of espefuse and espsecure 5.6.0. |
| `esp32-esptool/` | A stand-in esptool 5, flasher arguments and the recorded help of esptool 5.6.0. |
| `esp32-idf/` | A deterministic ESP-IDF stand-in and the script that makes its entry points. |
| `freecad/` | [README](freecad/README.md): a script that makes a model of two parts, and documents for the document rules and FEM. |
| `fuzzing/` | [README](fuzzing/README.md): harnesses, sources and seeds for the fuzzing suite. |
| `gdb-debug/` | Stand-in GDB and OpenOCD plus fault firmware built by `firmware/build.py`. |
| `help/` | A help page fixture with a broken link for the help checker. |
| `i18n/` | A catalog fixture with a missing key for the translation checker. |
| `industrial-catalog/` | A TeSys catalog typed from public se.com pages, used by the core electrical tests. |
| `kicad/` | [README](kicad/README.md): fictional KiCad 10 projects written by `make_fixtures.py`. |
| `kicad-layout/` | [README](kicad-layout/README.md): a fictional board for the layout suite. |
| `lab-validation/` | [README](lab-validation/README.md): the closed forms of the synthetic signals. |
| `lighting-design/` | Fictional photometry, rooms and reports (below). |
| `llm-scripts/` | Replay model scripts (`replay/<name>`) for the integration and e2e sessions. |
| `logman/` | A recorded `logman query providers` output for the Windows egress test. |
| `ltspice/` | [README](ltspice/README.md): fictional circuits with hand-derived results. |
| `microchip/` | An Intel HEX byte pattern for the pymcuprog suite. |
| `micropython/` | Scripted mpremote (`fake-mpremote/`) and a scripted MicroPython board on a fake serial port. |
| `motor-drives/` | A fictional plant and a catalog typed from public pages (below). |
| `ngspice/` | [README](ngspice/README.md): fictional circuits with hand-derived results. |
| `parts-search/` | [README](parts-search/README.md): fictional parts for `parts-compare`. |
| `pktmon/` | A recorded pktmon kernel trace for the Windows egress test. |
| `platformio/` | A demo project and PlatformIO stand-ins (core, packages, map files). |
| `plugin-builder/` | A CLI documented only by `--help`, for the plugin builder. |
| `plugins/` | The installable `echo-tools` test plugin (below). |
| `power-profiler/` | [README](power-profiler/README.md): offline evidence and a fake driver. |
| `power-quality-pfc/` | A fictional plant, fictional and real measurements and a catalog (below). |
| `probe-rs/` | A deterministic probe-rs stand-in and the recorded help of probe-rs 0.32.0. |
| `protection-coordination/` | A protection catalog typed from public pages (below). |
| `raspberry-pi-linux/` | A small Pi project to deploy over SSH. |
| `renode/` | A Renode engine stand-in, its platform files and a stock script (see Provenance). |
| `rust/` | [README](rust/README.md): a `no_std` crate with a cargo-fuzz folder. |
| `scpi-instruments/` | A scripted pyvisa and a lease holder that plays a second VERA process. |
| `serial-monitor/` | A scripted pyserial, a by-id helper and an ESP32-S3 boot log. |
| `static-analysis/` | [README](static-analysis/README.md): a project for clang-tidy and cppcheck. |
| `stm32/` | An Intel HEX byte pattern and the recorded help of STM32CubeProgrammer 2.23.0. |
| `supply-chain/` | [README](supply-chain/README.md): a firmware project for SBOM and vulnerability scans. |
| `vision-camera/` | A scripted `cv2_enumerate_cameras` for the vision suites. |
| `wireshark-tshark/` | [README](wireshark-tshark/README.md): generated captures and their builders. |
| `workbenches/` | The fictional VERA-DEMO-01 workbench and its inventory (below). |
| `zephyr/` | A demo app, a ztest suite, a west workspace and Zephyr stand-ins. |

## Provenance

`REUSE.toml` declares one license for the whole repository and has no entry for a single fixture.
This section records what the repository itself says about fixtures that are not, or may not be,
written for VERA. It does not settle their licensing.

Origin recorded in the repository:

- `power-quality-pfc/meas-hipe-main-terminal-2017-10-24.json` + `.csv`: an excerpt of the HIPE data set 1.0.1
  (KIT), CC BY 4.0. The source, the license and the changes are in the `source` field of the JSON file and in
  the paragraph above. `REUSE.toml` still gives it the repository license.
- `stm32/STM32_Programmer_CLI-2.23.0-help.txt`: the recorded help output of STM32CubeProgrammer 2.23.0, named in
  `plugins/stm32-cubeprog/README.md`. The text is STMicroelectronics'; no license is recorded for it.
- `esp32-esptool/esptool-5.6.0-help.txt`, `esp32-efuse/espefuse-5.6.0-help.txt` and
  `esp32-efuse/espsecure-5.6.0-help.txt`: the recorded help output of Espressif's esptool 5.6.0 tools. No license is
  recorded for the text.
- `probe-rs/probe-rs-0.32.0-help.txt`: the recorded help output of probe-rs 0.32.0. No license is recorded for the
  text.
- `pktmon/kernel-events.xml`: recorded on Windows 11 with pktmon and tracerpt (Gitea #371), as its header comment
  states, and reduced to the events the test needs. `logman/providers-onnxruntime.txt` is a `logman query providers`
  listing from Windows; no note records when it was taken.
- `industrial-catalog/cat-schneider-tesys.json`: values typed from public Schneider Electric product pages read
  2026-11-15, cited per value in its `sources`, like the protection, motor and PFC catalogs described above.
- `renode/engine/platforms/boards/stm32f4_discovery.repl` and `renode/engine/platforms/cpus/stm32f4.repl`:
  unchanged platform descriptions of Renode 1.17.0, MIT license, (c) Antmicro. `renode/make_engine.py` states
  this, and the SHA-256 of each file equals the upstream hash recorded in
  `plugins/renode/profiles/stm32f4-discovery/`. The files carry no notice of their own.
- `kicad/*/fixture.pretty/` and `kicad-layout/board/fixture.pretty/`: footprints that the `make_fixtures.py`
  scripts write from the `FOOTPRINTS` table in `kicad/make_fixtures.py`. They share short names such as `R_0603`
  and `SOT-23` with the official KiCad library; their geometry comes from that table, not from the library.

Origin not recorded:

- `renode/stock/stm32f4_discovery.resc`: `tests/plugins/renode.test.ts` calls it the stock Renode script. The
  Renode release it was copied from and its license are not recorded.
- `stm32/blink.hex` and `microchip/app.hex`: Intel HEX files that hold a counting byte pattern, not firmware.
  No generator or note says how they were made.
- `documents/pages.pdf` and `documents/scanned.pdf`: no generator, no note and no producer metadata in the files.
