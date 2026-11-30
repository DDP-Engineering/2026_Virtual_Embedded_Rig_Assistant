# arduino-tool upload: pass

- Run: `20261130T151422Z-upload-776e`
- FQBN: `esp32:esp32:esp32`
- Started: `2026-11-30T15:14:22.824Z`
- Finished: `2026-11-30T15:14:41.538Z`
- Port: `COM14` -> `COM14`, identity `usb:1a86:7523`

## Warnings

- board-unverified: Port COM14 shows a WCH CH340 USB bridge, so the board model was not checked against the build (esp32:esp32:esp32).

## Serial output (COM14, 115200 baud, 7 s)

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
�BlinkCounter v1
count=1
count=2
count=3
count=4
count=5
count=6
```

Full output: `arduino-iot-results/20261130T151422Z-upload-776e/upload.log`.
