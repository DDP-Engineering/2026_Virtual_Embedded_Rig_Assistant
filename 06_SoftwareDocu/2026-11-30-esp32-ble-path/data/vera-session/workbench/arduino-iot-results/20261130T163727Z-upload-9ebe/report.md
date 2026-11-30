# arduino-tool upload: pass

- Run: `20261130T163727Z-upload-9ebe`
- FQBN: `esp32:esp32:esp32`
- Started: `2026-11-30T16:37:27.026Z`
- Finished: `2026-11-30T16:37:56.846Z`
- Port: `COM14` -> `COM14`, identity `usb:1a86:7523`

## Warnings

- board-unverified: Port COM14 shows a WCH CH340 USB bridge, so the board model was not checked against the build (esp32:esp32:esp32).

## Serial output (COM14, 115200 baud, 8 s)

```text
ets Jul 29 2019 12:21:46

rst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)
configsip: 0, SPIWP:0xee
clk_drv:0x00,q_drv:0x00,d_drv:0x00,cs0_drv:0x00,hd_drv:0x00,wp_drv:0x00
mode:DIO, clock div:1
load:0x3fff0040,len:4868
load:0x40078000,len:16516
load:0x40080400,len:3580
entry 0x400805b4
�VERA-ESP32 firmware 1.0
BLE address: a4:f0:0f:8f:d2:56
Serial number: A4F00F8FD254
Advertising as VERA-ESP32
Counter: 1 Hz; LED: GPIO2 active-high (off)
```

Full output: `arduino-iot-results/20261130T163727Z-upload-9ebe/upload.log`.
