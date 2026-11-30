# arduino-tool upload: pass

- Run: `20261130T160113Z-upload-f68e`
- FQBN: `esp32:esp32:esp32`
- Started: `2026-11-30T16:01:13.316Z`
- Finished: `2026-11-30T16:01:30.954Z`
- Port: `COM14` -> `COM14`, identity `usb:1a86:7523`

## Warnings

- board-unverified: Port COM14 shows a WCH CH340 USB bridge, so the board model was not checked against the build (esp32:esp32:esp32).

## Serial output (COM14, 115200 baud, 6 s)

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
�NullWriteCrash v1: deliberate null write in 3000 ms
Guru Meditation Error: Core  1 panic'ed (StoreProhibited). Exception was unhandled.

Core  1 register dump:
PC      : 0x400d1a25  PS      : 0x00060530  A0      : 0x800d1a84  A1      : 0x3ffb20e0  
A2      : 0x00000bd6  A3      : 0x00000033  A4      : 0x00000078  A5      : 0x00000003  
A6      : 0x0001c200  A7      : 0x00000078  A8      : 0x00000000  A9      : 0x12345678  
A10     : 0x00000bd6  A11     : 0x00000000  A12     : 0x00000bd6  A13     : 0x00007b80  
A14     : 0x00000000  A15     : 0x3ffc211c  SAR     : 0x0000000a  EXCCAUSE: 0x0000001d  
EXCVADDR: 0x00000000  LBEG    : 0x4008310d  LEND    : 0x40083115  LCOUNT  : 0x00000027  


Backtrace: 0x400d1a22:0x3ffb20e0 0x400d1a81:0x3ffb2100 0x400d42d6:0x3ffb2130 0x400f4721:0x3ffb2150




ELF file SHA256: 928ce4166

Rebooting...
ets Jul 29 2019 12:21:46

rst:0xc (SW_CPU_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)
configsip: 0, SPIWP:0xee
clk_drv:0x00,q_drv:0x00,d_drv:0x00,cs0_drv:0x00,hd_drv:0x00,wp_drv:0x00
mode:DIO, clock div:1
load:0x3fff0040,len:4868
load:0x40078000,len:16516
load:0x40080400,len:3580
entry 0x400805b4
�NullWriteCrash v1: deliberate null write in 3000 ms
```

Full output: `arduino-iot-results/20261130T160113Z-upload-f68e/upload.log`.
