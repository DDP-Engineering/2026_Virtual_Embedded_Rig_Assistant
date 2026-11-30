Serial monitor: program `serial` lists serial ports with their USB IDs and board family, captures a
board's console (optionally after a DTR/RTS reset, with `--timestamps` or as a `--hex` dump) and sends
one line or bytes. It is a PEP 723 script on pyserial 3.5 that VERA installs with its bundled uv. Skills:
`serial-console`, `board-identify`, `esp32-identify`.

A port is a device name, or a simulator's pseudo-terminal (`/dev/pts/N`), `socket://host:port` or
`rfc2217://host:port`; a terminal and a plain socket have no DTR and RTS, so `--reset` is refused there.
DTR is released after the port opens, except on a native-USB board (Arduino Leonardo/Micro/Zero/MKR/Uno R4,
Adafruit, SparkFun, Seeed, RP2040, Teensy, STM32 CDC), which sends only while the host holds DTR; `--dtr on|off`
overrides the choice. Espressif native USB keeps DTR released, because there it drives IO0.
`--until` returns the whole line it matched: a line that had not ended is read to its line break or until
0.2 seconds pass without bytes. The frame is 8N1 unless `--bytesize`, `--parity` and `--stopbits` say
otherwise; `--baud auto` listens at the usual rates and keeps the one that reads as text. A foreground
capture may run one hour. `--save FILE` also writes what a capture shows to a file of the working
directory (not under `.vera`), opened on the first byte so a port that fails leaves an earlier file as it was.

`serial list` gives each port's `vid_pid`, `serial_number`, `family` and, for a USB port whose interface is
known, `usb_interface`: the two ports of one adapter (CH347, FT2232H) share the IDs and the serial number and
differ only there. An FTDI port without a serial number of its own reports `null`, not the digit Windows derives
from the socket it is plugged into. A capture whose bytes were all `0x00` says so in its last line, because a
floating RX line reads as zero bytes that a console shows as nothing.

A running capture owns its port and leaves its address in the user's temporary folder
(`vera-serial-monitor`). `send` without `--port` hands its bytes to that capture over a local socket: the
capture writes them, notes `[serial-monitor] sent ...` in its own output and copies what it reads back
to the sender. `--name` on a capture and `--capture` on a send tell several captures apart.

On Linux the user must be in the group that owns serial ports: `dialout` (Debian, Ubuntu, Fedora) or
`uucp` (Arch). Legacy ports the kernel lists without hardware (`/dev/ttyS*` of unknown type) are left out.
