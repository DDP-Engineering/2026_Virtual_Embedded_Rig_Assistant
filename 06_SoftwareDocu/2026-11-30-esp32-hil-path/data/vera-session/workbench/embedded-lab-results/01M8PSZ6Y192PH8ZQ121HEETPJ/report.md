# HIL run 01M8PSZ6Y192PH8ZQ121HEETPJ: ESP32 Dev Module UART and LED smoke test

- Plan: `esp32-uart-led` (hil/esp32-uart-led.json, sha256 487c6cfb28eff13df064da22eb5b508334db7d695ec9f4efbe0a6ef930bc8501)
- Status: **fail**; physical state: **confirmed**; risk device-write
- Board: ESP32 Dev Module (generic DevKit) revision unknown; firmware effect device-read
- Firmware: arduino-iot-results/20261130T180154Z-compile-ef49/binary/Esp32HilTest.ino.merged.bin (bin) sha256 f0e923437ad6b9b325c59e91b8cb9c377e403eadcf625a25dcb95c14d5db8335
- Started 2026-11-30T18:02:45.581Z, ended 2026-11-30T18:03:36.211Z

| Group | Step | Phase | Use | Status | Attempts |
|---|---|---|---|---|---|
| steps | identify | setup | esptool.identify | pass | 1.1 pass (exit 0) |
| steps | flash | setup | esptool.flash | pass | 1.1 pass (exit 0) |
| steps | verify | setup | esptool.verify | pass | 1.1 pass (exit 0) |
| steps | reset-ready-count | test | serial.capture | pass | 1.1 pass (exit 0) |
| steps | led-on | test | serial.send | fail | 1.1 fail (exit 4) |
| steps | led-off | test | serial.send | pass | 1.1 pass (exit 0) |
| cleanup | leave-led-off | cleanup | serial.send | pass | 1.1 pass (exit 0) |

_Times t are milliseconds on VERA's monotonic clock since compilation; an event inside a step is known only within that attempt's [startT, endT] window. Instrument and target clocks are not synchronized with the host clock; deviceTimes are copied from the step's own result._
