# Official plugins

## Routing

Select for the plugin packages VERA maintainers ship in `05_Software/plugins/<id>/`: their `plugin.yaml` programs and
rules, helper scripts, Agent Skills and README. This page holds what all of them share; each plugin's interface,
invariants, change map, requirements and files are on the page the table names. Start at
`05_Software/plugins/<id>/plugin.yaml`.

| Plugin id | Page |
|---|---|
| `analysis-skills` | [Firmware analysis, Git and analysis skills](official-plugins-analysis.md) |
| `arduino-cli` | [Arduino, MicroPython and CircuitPython](official-plugins-arduino.md) |
| `battery-simulation` | [Electrical power and distribution](official-plugins-electrical.md) |
| `battery-ups-sizing` | [Electrical power and distribution](official-plugins-electrical.md) |
| `binutils` | [Firmware analysis, Git and analysis skills](official-plugins-analysis.md) |
| `ble-tools` | [MQTT, BLE and Raspberry Pi Linux](official-plugins-iot.md) |
| `bus-tools` | [CAN, network capture and bus transactions](official-plugins-communication.md) |
| `can-dbc` | [CAN, network capture and bus transactions](official-plugins-communication.md) |
| `can-python` | [CAN, network capture and bus transactions](official-plugins-communication.md) |
| `circuitpython` | [Arduino, MicroPython and CircuitPython](official-plugins-arduino.md) |
| `codesys` | [PLC engineering and CODESYS](official-plugins-plc.md) |
| `commissioning` | [Industrial communications and commissioning](official-plugins-industrial.md) |
| `electrical-model` | [Electrical model](electrical-model.md) |
| `electrical-network` | [Electrical power and distribution](official-plugins-electrical.md) |
| `electronics-calc` | [Electronics calculation, parts and SPICE simulation](official-plugins-electronics.md) |
| `esp32-efuse` | [ESP32 and serial console](official-plugins-esp32-serial.md) |
| `esp32-esptool` | [ESP32 and serial console](official-plugins-esp32-serial.md) |
| `esp32-idf` | [ESP32 and serial console](official-plugins-esp32-serial.md) |
| `firmware-fuzzing` | [Firmware quality and security](official-plugins-firmware-quality.md) |
| `firmware-rust-quality` | [Firmware quality and security](official-plugins-firmware-quality.md) |
| `firmware-static-analysis` | [Firmware quality and security](official-plugins-firmware-quality.md) |
| `firmware-supply-chain` | [Firmware quality and security](official-plugins-firmware-quality.md) |
| `freecad` | [Mechanical design (FreeCAD)](official-plugins-mechanical.md) |
| `freerouting` | [KiCad review, PCB layout and autorouting](official-plugins-pcb.md) |
| `gdb-debug` | [Flashing and debug](official-plugins-flash-debug.md) |
| `git` | [Firmware analysis, Git and analysis skills](official-plugins-analysis.md) |
| `hil-testing` | [Lab instruments, validation and HIL](official-plugins-lab.md) |
| `industrial-catalog` | [Electrical power and distribution](official-plugins-electrical.md) |
| `kicad` | [KiCad review, PCB layout and autorouting](official-plugins-pcb.md) |
| `kicad-layout` | [KiCad review, PCB layout and autorouting](official-plugins-pcb.md) |
| `lab-validation` | [Lab instruments, validation and HIL](official-plugins-lab.md) |
| `lighting-design` | [Electrical power and distribution](official-plugins-electrical.md) |
| `ltspice` | [Electronics calculation, parts and SPICE simulation](official-plugins-electronics.md) |
| `microchip-pymcuprog` | [Flashing and debug](official-plugins-flash-debug.md) |
| `modbus` | [Industrial communications and commissioning](official-plugins-industrial.md) |
| `micropython` | [Arduino, MicroPython and CircuitPython](official-plugins-arduino.md) |
| `motor-drives` | [Electrical power and distribution](official-plugins-electrical.md) |
| `mqtt-tools` | [MQTT, BLE and Raspberry Pi Linux](official-plugins-iot.md) |
| `ngspice` | [Electronics calculation, parts and SPICE simulation](official-plugins-electronics.md) |
| `opcua` | [Industrial communications and commissioning](official-plugins-industrial.md) |
| `parts-search` | [Electronics calculation, parts and SPICE simulation](official-plugins-electronics.md) |
| `photovoltaic-design` | [Electrical power and distribution](official-plugins-electrical.md) |
| `platformio` | [Zephyr and PlatformIO builds](official-plugins-firmware-build.md) |
| `plc-engineering` | [PLC engineering and CODESYS](official-plugins-plc.md) |
| `plc-testing` | [PLC engineering and CODESYS](official-plugins-plc.md) |
| `power-profiler` | [Lab instruments, validation and HIL](official-plugins-lab.md) |
| `power-quality-pfc` | [Electrical power and distribution](official-plugins-electrical.md) |
| `probe-rs` | [Flashing and debug](official-plugins-flash-debug.md) |
| `protection-coordination` | [Electrical power and distribution](official-plugins-electrical.md) |
| `raspberry-pi-linux` | [MQTT, BLE and Raspberry Pi Linux](official-plugins-iot.md) |
| `renode` | [Virtual boards (Renode and Wokwi)](official-plugins-virtual-boards.md) |
| `scpi-instruments` | [Lab instruments, validation and HIL](official-plugins-lab.md) |
| `serial-monitor` | [ESP32 and serial console](official-plugins-esp32-serial.md) |
| `sigrok` | [Lab instruments, validation and HIL](official-plugins-lab.md) |
| `stm32-cubeprog` | [Flashing and debug](official-plugins-flash-debug.md) |
| `vision-camera` | [Industrial vision](official-plugins-vision.md) |
| `vision-inspection` | [Industrial vision](official-plugins-vision.md) |
| `edge-inference` | [Industrial vision](official-plugins-vision.md) |
| `wireshark-dumpcap` | [CAN, network capture and bus transactions](official-plugins-communication.md) |
| `wireshark-tshark` | [CAN, network capture and bus transactions](official-plugins-communication.md) |
| `wokwi` | [Virtual boards (Renode and Wokwi)](official-plugins-virtual-boards.md) |
| `zephyr` | [Zephyr and PlatformIO builds](official-plugins-firmware-build.md) |

The platform that installs, classifies, approves and runs these programs (store, provisioner, rules, gate, runner,
serial-port guard, run_program) is [Plugins](plugins.md); plugin skill discovery is [Skills](skills.md).

## Purpose and boundaries

Each folder is an ordinary plugin package in format 1 that the user installs from the folder (`vera plugin
install --path`, IPC `plugins.install`) or from the catalog, and enables per workbench. The folder is also a catalog
source: `packs.yaml` (ESP32, Firmware analysis, Firmware quality and security, Wireshark, CAN, Microchip, STM32, Electronics design, Embedded lab, Arduino, Electrical power and distribution, Industrial vision, Mechanical design, Industrial communications and PLC and HMI groups, including optional Security and Wireshark Local capture), `catalog.yaml` (all packaged plugins
`official`, reviewed low-risk rules for esp32-efuse and stm32-cubeprog and exact help forms of can-python and serial-monitor, discovery metadata), `CONTRIBUTING.md` and the hosted repository's CI template `.ci/catalog.yml`; `vera
catalog check --source 05_Software/plugins` finds no issue. `npm run prepare:plugins` builds it into the bundled
catalog release `07_Delivery/plugins/` (git-ignored), which packaging ships as `<resources>/plugins/` for
an offline first install. Nothing installs them automatically. A package holds a manifest, PEP 723
scripts that the provisioner runs with the bundled uv, Markdown skills and help pages, and, when the manifest declares
`tools`, the module `dist/tools.mjs` that `prepare:plugins` bundles from the folder's `src/`; a pip program such as esptool comes from
PyPI at install time and is not part of the folder. `requires` is set by arduino-cli, esp32-esptool and esp32-idf (`serial-monitor`), freerouting (`kicad-layout`), and electrical-network,
industrial-catalog, lighting-design, motor-drives, power-quality-pfc and protection-coordination (`electrical-model` and, for the last three, `industrial-catalog`; protection-coordination also `electrical-network`); `vera catalog check`
reports a `requires` that names no catalog plugin, and catalog installs review required plugins first, while installs
from a folder or zip ignore it. Platform behaviour such as risk
policy, approvals, timeouts and the serial-port guard is not repeated in the packages.

Each manifest's version is a semantic version raised whenever the package changes; a 0.x version is pre-release
(`pluginMaturity`), and 1.0.0 or above is declared only with every real-tool and real-hardware proof on each declared
platform (today only the Windows-only ltspice). The proof state of each plugin is the evidence table below, not the
version number (REQ-DATA-6351c39b). Each bundled helper's `VERSION` (its `--version`, result and state records) equals its plugin's manifest version.
Every manifest carries a one-line `summary` (at most 160 characters) for the catalog card, written from its
description; the description keeps the details for the install review.

Catalog discovery metadata for every official package lives in the maintainers' catalog.yaml map,
not plugin manifests. It lists factual activity/keyword classifications. Publication dates remain
absent without catalog release evidence; no commit/build/install timestamps are substituted.
Shared/source tests validate bounds/references; prepare-plugins and focused CLI acceptance prove
that source metadata reaches the deterministic bundled index unchanged.

The helper scripts' `workspace.py` path rules are byte-identical copies of one file; each plugin's page names
its copy and the plugins' tests compare the copies.

## Files

- `05_Software/plugins/packs.yaml`, `catalog.yaml` — packs and the maintainers' file of the catalog source.
- `05_Software/plugins/CONTRIBUTING.md`, `.ci/catalog.yml` — contribution guide and CI template for `vera-plugins`.
- `02_Tools/environment/prepare-plugins.mjs` — builds and checks the bundled catalog release.

## Evidence per plugin

The version of each official plugin and the evidence behind it. A row changes with the manifest version; when the evidence was gathered on an earlier version, the row names that version.

| Plugin | Version | Evidence and what is open |
|---|---|---|
| `ltspice` | 1.2.0 | evidence recorded at 1.1.0 (offline and real-LTspice suites rerun at 1.2.0): Windows-only by scope; real LTspice 26.1.1 on Windows 11; on 2026-12-01 VERA sessions: an .asc schematic, LT8609 and LT8606 bucks from LTspice's library (part), the same request on both engines (45ee27c3:06_SoftwareDocu/2026-12-01-ltspice) |
| `analysis-skills` | 0.4.2 | evidence recorded at 0.3.0: skills only, no programs or hardware; folder/catalog install and CLI replay on Windows |
| `binutils` | 0.3.0 | real xPack toolchains and genuine fixture ELFs on Windows; no hardware |
| `can-dbc` | 0.3.1 | real cantools decoding on Windows; no hardware |
| `firmware-fuzzing` | 0.1.1 | real llvm-mingw 20261117 (clang 23.1.6) on Windows 11 and Ubuntu clang 18.1.3 in WSL2 Ubuntu 24.04: planted overflow found, reproduced and minimized, hang, out-of-memory and harness defect classified, Stop proven; on 2026-12-01 a VERA session wrote a parser, harness and seeds and built them (inspect, build), then the ChatGPT model's provider refused to go on (flagged as a cybersecurity risk); the session's build fuzzed for 61 s by hand (27.3 M executions, no crash) (45ee27c3:06_SoftwareDocu/2026-12-01-firmware-quality); native Ubuntu open |
| `firmware-rust-quality` | 0.1.2 | evidence recorded at 0.1.1: real cargo 1.100.1 with clippy on Windows 11 and in WSL2 Ubuntu 24.04: planted lints of the default and embedded profiles, baseline and fix candidate; cargo-fuzz with nightly in WSL2 found and reproduced the planted panic; on 2026-12-01 VERA sessions on Windows 11 (rustup x86_64-pc-windows-gnu): a new no_std crate, fetch creating its Cargo.lock, clippy --profile embedded (45ee27c3:06_SoftwareDocu/2026-12-01-firmware-quality); native Ubuntu open |
| `firmware-static-analysis` | 0.2.2 | evidence recorded at 0.2.1: real clang-tidy 23.1.6 and cppcheck 2.22.0 (PyPI wheels) on Windows 11 and WSL2 Ubuntu 24.04 on the planted-defect fixture; real ESP-IDF 6.1.1 project with `--query-driver` and both engines on Windows (both found the deliberate NULL write); on 2026-12-01 a VERA session: both engines on the ESP-IDF project, triage, a real fix and a baseline rerun (45ee27c3:06_SoftwareDocu/2026-12-01-firmware-quality); native Ubuntu open |
| `firmware-supply-chain` | 0.1.1 | real Syft 1.57.2, Grype 0.122.1 and database v6.1.10 on Windows 11 and WSL2 Ubuntu 24.04, offline with proxies pointed at a closed port; real ESP-IDF lock read; on 2026-12-01 a VERA session: SBOMs of an ESP-IDF project, db-update (210 MB download, 3.5 GB on disk) and scan, and by hand an ESP-IDF 4.4.0 lock matched 20 CVEs by CPE (45ee27c3:06_SoftwareDocu/2026-12-01-firmware-quality); native Ubuntu open |
| `electronics-calc` | 0.4.0 | real uv provisioner run on Windows 11; new models checked against hand calculations; on 2026-12-01 VERA sessions: ADC divider with tolerances, I2C pull-ups, LDO thermal limit, battery life (45ee27c3:06_SoftwareDocu/2026-12-01-electronics-calc); no hardware |
| `freecad` | 0.12.1 | the plugin tests with real FreeCAD 1.1.4 and 26.3.0 on Windows 11: script, inspect, validate, modify, export, compare, clearance, linked files, the open document in a real window (VERA Link), freshness, FEM (CalculiX 2.22/2.23, Gmsh 4.15: cantilever and conduction benchmarks), time limit; at 0.3.1 also on the 1.1.4 AppImage (extracted) on Ubuntu 24.04 WSL2 and the pinned 7z installed through the VERA CLI provisioner; open: a session with a real AI model on this version, VERA Link and the script operation on Ubuntu, native Ubuntu |
| `freerouting` | 0.3.2 | real Freerouting 2.5.0 + KiCad 10.0.8 on Windows 11; on 2026-12-01 a VERA session routed KiCad's interf_u demo (403 tracks, 49 vias, board with its own layer names) (45ee27c3:06_SoftwareDocu/2026-12-01-kicad-layout-freerouting); no hardware |
| `git` | 0.4.0 | evidence recorded at 0.3.0: real Git for Windows (and WSL2) fixture receipts; no hardware |
| `kicad` | 0.4.2 | real KiCad 10.0.8 on Windows 11 and 11 copied KiCad demos; on 2026-12-01 VERA sessions on the RoyalBlue54L Feather demo: review report, pin map header, JLCPCB fab export, diff of a changed revision (45ee27c3:06_SoftwareDocu/2026-12-01-kicad); Linux clone without KiCad; native Ubuntu, Flatpak and no hardware |
| `kicad-layout` | 0.4.1 | evidence recorded at 0.3.2: real KiCad 10.0.8 PCB editor on Windows 11; on 2026-12-01 VERA sessions: open, edit with Freerouting's routes and DRC on KiCad's interf_u demo, a stale candidate window closed by the next open (45ee27c3:06_SoftwareDocu/2026-12-01-kicad-layout-freerouting); no hardware |
| `ngspice` | 0.4.0 | real ngspice-47 on Windows 11; on 2026-12-01 VERA sessions: RC and two-stage RC corners, an LED on a GPIO, a buck output filter's ripple and DCR loss, a 200-run Monte Carlo divider and a netlist's `1M` found (45ee27c3:06_SoftwareDocu/2026-12-01-ngspice); no hardware |
| `parts-search` | 0.5.1 | evidence recorded at 0.4.2: real uv run on Windows 11 (0.3.1); supplier mappings on mocked HTTP only; on 2026-12-01 VERA sessions offline: a KiCad BOM import and a datasheet-only LDO comparison (45ee27c3:06_SoftwareDocu/2026-12-01-parts-search); no supplier key, no hardware |
| `renode` | 0.3.3 | evidence recorded at 0.3.1: real Renode 1.17.0 on Windows 11; virtual boards, no hardware |
| `wireshark-tshark` | 0.13.1 | evidence recorded at 0.12.1: native Windows offline inspection, traffic statistics, follow, Automotive Ethernet and general networking profiles; earlier live loopback on Windows/Npcap; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-wireshark) |
| `wireshark-dumpcap` | 0.3.2 | evidence recorded at 0.3.1: native Windows discovery and isolated WSL2 loopback with offline readback. Native Windows and Ubuntu live acceptance are milestone checks; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-wireshark) |
| `arduino-cli` | 0.4.1 | evidence recorded at 0.3.3: real installs, compiles, examples, symbols and the passthrough with arduino-cli 1.6.0; serial upload, `--watch` readback and port tracking on an Arduino Leonardo and an ESP32-D0WD-V3 DevKit (CH340; `esp32:esp32` index and core installed from the chat), both in real VERA sessions; network upload and native Ubuntu open |
| `ble-tools` | 0.2.3 | real Bleak 3.1.0; scan, discovery, notify and write on a real CH9143 bridge on Windows 11; on 2026-11-30 a real VERA session on an ESP32 peripheral: scan, profile written by the agent, identify with serial, read, notifications and an actuate write; pairing, BlueZ open |
| `can-python` | 0.2.2 | real python-can on a udp_multicast bus on Windows; a real slcan adapter opened listen-only by hand, no bus; frames on a real bus and vcan0 open |
| `circuitpython` | 0.3.0 | evidence recorded at 0.2.4: real circup 3.1.0 on simulated volumes; on 2026-12-01 a Raspberry Pi Pico with CircuitPython 10.3.2 (installed with micropython-tool flash-uf2): devices, inspect-code, deploy of code.py with the console captured (45ee27c3:06_SoftwareDocu/2026-12-01-pico-path); a real bundle download (tag 20261126), prepare-libraries with dependencies (asyncio, adafruit_debouncer, adafruit_ticks) and their deploy in VERA sessions (45ee27c3:06_SoftwareDocu/2026-12-01-circuitpython-libraries) |
| `esp32-efuse` | 0.2.3 | evidence recorded at 0.2.2: real esptool 5.6.0 against virtual eFuses; real ESP32-D0WD-V3 summary read in a VERA session (2026-11-30), a burn request denied at its irreversible card; never burnt |
| `esp32-esptool` | 0.2.4 | real esptool 5.7.0 on an ESP32-D0WD-V3 DevKit (CH340) in a VERA session (2026-11-30): chip-id, flash-id, a 4 MB read-flash backup, erase-flash, write-flash restore and verify-flash; read-flash through the CH340 works at 230400 baud, not 460800 or 921600 |
| `gdb-debug` | 0.3.0 | real xPack GDB and OpenOCD without a probe, all six profiles accepted by OpenOCD; a real probe of each kind and a board open |
| `hil-testing` | 0.2.6 | evidence recorded at 0.2.4: real helper processes and runner; a `micropython.run` step passed on an ESP32 running MicroPython (2026-11-30); on 2026-11-30 a real VERA session on an ESP32 DevKit (esptool flash/verify, serial capture and send, cleanup): pass, a planted regression caught, JUnit and HTML reports; probe and instruments open |
| `lab-validation` | 0.3.2 | real runner and uv provisioning; on 2026-12-01 a VERA session validated a real ATK-DL16 capture of a Raspberry Pi Pico against a timing requirement (sigrok-csv; 45ee27c3:06_SoftwareDocu/2026-12-01-lab-validation) |
| `microchip-pymcuprog` | 0.2.0 | real pymcuprog: hex conversion, failed ping on a missing port; UPDI board open |
| `micropython` | 0.4.1 | real mpremote 1.29.0 against a simulated board; on 2026-12-01 a Raspberry Pi Pico (RP2040): flash-uf2 of MicroPython 1.29.0, identify, run-file; on 2026-11-30 a real VERA session on an ESP32 DevKit (CH340): MicroPython 1.29.0 installed with esptool, deploy-files, install-package, run-file, a `micropython.run` HIL step and remove-file (45ee27c3:06_SoftwareDocu/2026-11-30-micropython-path); other chips and Linux open |
| `mqtt-tools` | 0.2.6 | evidence recorded at 0.2.3: real paho-mqtt 2.1.0 against the local TLS test broker; product broker and device open |
| `platformio` | 0.3.1 | real PlatformIO 6.2.0 builds, host tests, Renode device tests; on 2026-12-01 a VERA session on an ESP32 DevKit (espressif32 6.13.0, Arduino): prepare-packages, build, esptool upload over COM14 and the boot log, a Unity suite on the board (test-device --port), boards and size --against (45ee27c3:06_SoftwareDocu/2026-12-01-platformio-esp32-path); an STM32 board upload open |
| `edge-inference` | 0.1.0 | real ONNX Runtime 1.32 on the CPU with a classifier trained on rendered plates: outputs equal a numpy forward pass, identical on WSL2 Ubuntu 24.04; a real VERA session (GPT-6.2-Sol) checked, validated, inferred, benchmarked and quantized; customer models and target-device latency open |
| `vision-inspection` | 0.1.0 | real OpenCV 5.1 on rendered plates of known geometry (diameters within 0.05 mm, pitch within 0.02 mm), reproduced in WSL2 Ubuntu 24.04, and in a real VERA session (GPT-6.2-Sol) evaluating tune/test splits and the test-reuse flag; real parts on a real fixture open |
| `vision-camera` | 0.1.0 | real OpenCV 5.1 with DirectShow on Windows 11: list, inspect and capture on a USB UVC webcam (1d6c:0103) and in a real VERA session (GPT-6.2-Sol); calibration and validation on rendered views of a known camera model, reproduced exactly in WSL2 Ubuntu 24.04; native Ubuntu live capture and a printed-target calibration open |
| `power-profiler` | 0.3.0 | real pyjoulescope_driver 2.5.5 without a meter; synthetic exports of other instruments; JS220, board and real exports open |
| `probe-rs` | 0.3.0 | real probe-rs CLI; three CMSIS-DAP probes and an ST-LINK/V2 listed and opened on Windows 11, FT232H and WCH-Link need WinUSB; any target, RTT open |
| `raspberry-pi-linux` | 0.3.0 | real asyncssh 2.24.1 against an SSH test server in WSL; a Raspberry Pi and a real OpenSSH server open |
| `scpi-instruments` | 0.2.1 | real PyVISA 1.16.2 + pyvisa-py against simulated servers; real instruments open |
| `serial-monitor` | 0.3.3 | real pyserial through the real provisioner and runner; real ports of ten adapters listed, bytes captured and sent through a CH9143; an Arduino Leonardo's console captured with DTR held; an ESP32 panic captured with `--save` into the workbench and decoded (2026-11-30) |
| `sigrok` | 0.2.2 | real pinned sigrok-cli 0.8.0 installed from the verified archive, downloaded from the public GitHub release v0.5.0; ATK-DL16 with a Raspberry Pi Pico in VERA sessions: UART, I2C, PWM and two-pin timing measured (`45ee27c3:06_SoftwareDocu/2026-12-01-sigrok-pico`); Hantek captures open |
| `stm32-cubeprog` | 0.2.1 | real STM32CubeProgrammer 2.23.0 CLI; an ST-LINK/V2 listed with serial and firmware, no target; Nucleo open |
| `wokwi` | 0.3.1 | evidence recorded at 0.2.1: real wokwi-cli 0.29.1 offline; a cloud run open (no token) |
| `zephyr` | 0.2.3 | evidence recorded at 0.2.2: real Zephyr 4.4.2 + SDK builds, Twister, ztest on Renode; board flash open |
| `bus-tools` | 0.2.0 | only a simulated BPIO2 adapter; real Bus Pirate, I2C/SPI fixtures open |
| `modbus` | 0.1.1 | real pymodbus 3.16.2 TCP and RTU clients against an independent simulator (RTU through a serial stand-in); a real device, a real RTU adapter and native Ubuntu open |
| `opcua` | 0.1.0 | real asyncua 2.1.0 client against a local asyncua server behind an independent fault proxy (None and Basic256Sha256 SignAndEncrypt, throwaway certificates); a real server, a softPLC, user-name identity and native Ubuntu open |
| `commissioning` | 0.1.0 | standard-library helper under a socket/process guard with real modbus-tool results from the local Modbus simulator (planted defect, dropped write response, read timeout, Stop); opcua evidence only through the same binding code; CAD-03/PLC-05/PLC-06 inputs are fixture contracts; the cross-category demonstration, a real plant and native Ubuntu open |
| `codesys` | 0.1.2 | evidence recorded at 0.1.0: real CODESYS 3.5.22.50 (profile SP22 Patch 5, Windows) on a scratch project with a Control Win V3 x64 device: discover, inspect, build with boot application, export (TC6 2.00), import of plc-engineering's plcopen.xml (POUs, DUTs and the configuration's global variables imported in CODESYS's form, the task reported) and a clean build of the imported copy, name conflict and replace; runtime login/download/start/stop against a stand-in modelled on the probed 3.5.22.50 online API (scan identity, boot CRC via upload_file, device user from the codesys credential scope); on the real install login refuses gateway-unknown until the user's one-time CODESYS setup; the real soft PLC cycle (opt-in test) and OEM distributions open |
| `plc-engineering` | 0.1.1 | standard-library helper under a socket/process guard on the fictional two-pump example (placeholder catalog): reconciliation, selection, planted ST errors, scaling table, PLCopen export/import and approval; acceptance by TIA Portal, CODESYS or TwinCAT, a soft-PLC run, a real catalog and native Ubuntu open; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-plc-industrial) |
| `plc-testing` | 0.1.1 | standard-library helper under a socket/process guard on plc-tool's two-pump design: 11 example scenarios pass on the scan simulator, planted defects (alternation, feedback time, broken-loop handling, interlocks) fail their scenarios, staleness, Stop and timeout; codesys-tool test against the stand-in (pass, fail, refusals, stop, timeout); on the real CODESYS 3.5.22.50 the test members exist and the call ended at the gateway scan; a real soft-PLC test run, TIA/TwinCAT backends, real HIL and native Ubuntu open; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-plc-industrial) |
| `esp32-idf` | 0.2.0 | real ESP-IDF v6.1.1 through EIM 0.23.0 on an ESP32-D0WD-V3 DevKit in two VERA sessions (2026-11-30): set-target, build, size and `size --diff`, sdkconfig.defaults + reconfigure, create-project, add-dependency, merge-bin for a HIL plan, xtensa-addr2line and `idf-decode` panic decode, coredump-info from the board and from a saved file; RISC-V targets and Linux open |
| `battery-simulation` | 0.2.0 | real PyBaMM 26.11.0.1 on Windows and WSL2 Ubuntu 24.04; ORegan2022 against the measured LG M50 discharges of Chen et al. 2020: C/10 36-38 mV, C/2 52-54 mV and -3.0 % (one cell -3.05 % accepted), domain up to C/2; real projects and native Ubuntu open; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-battery-pv) |
| `battery-ups-sizing` | 0.1.1 | offline engine tests against independent log-log and sectional references, mutation probe, catalog sizing and Stop on Windows and WSL2 Ubuntu 24.04; Liebert GXT4-1500 runtime table vs CSB HR1234W table -16.5..+3.7 % (cut-off and efficiency assumed); a real VERA session sized, estimated and listed the runs stale after a load change; real projects and native Ubuntu open; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-battery-pv) |
| `electrical-model` | 0.2.0 | evidence recorded at 0.1.0: tool module only (`electrical_model`, `electrical_model_change`), no programs or hardware; offline tests in `plugins/electrical-model/src` (model, edits, results, reports, cable table, lighting physics, input guard) |
| `electrical-network` | 0.3.2 | evidence recorded at 0.3.1: offline engine and fixture tests, a 44-circuit network, new models checked by hand; real projects and native Ubuntu open; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-grid-protection-pq) |
| `industrial-catalog` | 0.3.0 | evidence recorded at 0.2.2: offline engine and fixture tests, 600-item paging through the runtime; real projects, manufacturer exports and native Ubuntu open; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-plc-industrial) |
| `lighting-design` | 0.2.2 | evidence recorded at 0.2.1: offline engine and fixture tests, minimal project and 60 x 40 m hall through the runtime; real projects, DIALux reports and native Ubuntu open; road lighting (EN 13201) not built; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-motors-lighting) |
| `motor-drives` | 0.3.1 | evidence recorded at 0.3.0: offline engine and fixture tests only; real projects and native Ubuntu open; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-motors-lighting) |
| `photovoltaic-design` | 0.2.0 | offline engine and closed-form tests; WSL2 Ubuntu 24.04 suite; PVGIS PVcalc comparison for Bucharest (AC +2.8 %, POA -0.4 %); a real VERA session sized the strings, simulated and matched the electrical model loads; real projects and native Ubuntu open; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-battery-pv) |
| `power-quality-pfc` | 0.3.0 | evidence recorded at 0.2.1: offline engine and fixture tests only; real exports, real projects and native Ubuntu open; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-grid-protection-pq) |
| `protection-coordination` | 0.2.1 | evidence recorded at 0.2.0: offline engine and fixture tests only; real projects and native Ubuntu open; on 2026-12-02 real VERA sessions with fixes proven by repeated turns (45ee27c3:06_SoftwareDocu/2026-12-02-grid-protection-pq) |
