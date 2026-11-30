# HIL run 01M8PSQ28JFF8D902CFVCR7Z6Q: ESP32 Dev Module UART and LED smoke test

- Plan: `esp32-uart-led` (hil/esp32-uart-led.json, sha256 25c93aa10c9f89b1624122cfb2a17755a7ad87768930137b7420e54190c1d4db)
- Status: **fail**; physical state: **confirmed**; risk device-write
- Board: ESP32 Dev Module (generic DevKit) revision unknown; firmware effect device-read
- Firmware: arduino-iot-results/20261130T175409Z-compile-4968/binary/Esp32HilTest.ino.merged.bin (bin) sha256 8b49cf82470dec768344e914a1b34b2182759772506a1be09fff6a89f411a855
- Started 2026-11-30T17:58:18.488Z, ended 2026-11-30T17:59:06.163Z

| Group | Step | Phase | Use | Status | Attempts |
|---|---|---|---|---|---|
| steps | identify | setup | esptool.identify | pass | 1.1 pass (exit 0) |
| steps | flash | setup | esptool.flash | pass | 1.1 pass (exit 0) |
| steps | verify | setup | esptool.verify | pass | 1.1 pass (exit 0) |
| steps | reset-ready-count | test | serial.capture | fail | 1.1 fail (exit 0) |
| steps | led-on | test | serial.send | pass | 1.1 pass (exit 0) |
| steps | led-off | test | serial.send | pass | 1.1 pass (exit 0) |
| cleanup | leave-led-off | cleanup | serial.send | pass | 1.1 pass (exit 0) |

_Times t are milliseconds on VERA's monotonic clock since compilation; an event inside a step is known only within that attempt's [startT, endT] window. Instrument and target clocks are not synchronized with the host clock; deviceTimes are copied from the step's own result._
