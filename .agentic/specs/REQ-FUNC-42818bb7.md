# REQ-FUNC-42818bb7 — serial-monitor script command line

## Behavior

`05_Software/plugins/serial-monitor/scripts/serial_monitor.py` is a PEP 723 script on pyserial 3.5. The
plugin declares it as program `serial` (`install: { script: scripts/serial_monitor.py }`), so VERA runs it
as `uv run --quiet --offline --script <installed plugin>/scripts/serial_monitor.py <arguments>`. Standard
input is closed by the runner; the script never reads it.

| Command | Risk (plugin rules) | Does |
|---|---|---|
| `--version`, `--help`, `-h` | safe | prints `serial-monitor <plugin version>`, or the usage |
| `list` | safe | prints the ports as JSON; never opens a port |
| `capture` | device-read | reads a console; `--reset` restarts the board first |
| `send` | device-write | writes one line or bytes, then reads the reply like `capture` |

Options are parsed by argparse with `allow_abbrev=False`; any other command or option is a usage error. The plugin
declares `subcommandHelp` for `capture` and `send`, so `serial capture --help` and `serial send --help` are safe; the
capture rule carries `timeout: 3600`.

### list

Prints one JSON array (two-space indent) of the ports `serial.tools.list_ports.comports()` reports, in
the order of the port name, leaving out a Linux port whose `/sys/class/tty/<name>/type` reads `0` (a legacy
`/dev/ttyS*` with no UART behind it). Each element:

| Field | Value |
|---|---|
| `port` | the device name: `COM7`, `/dev/ttyACM0` |
| `vid_pid` | `VVVV:PPPP`, four upper-case hex digits each, or `null` when the port has no USB IDs |
| `serial_number` | pyserial's `serial_number`, or `null`; `null` for an FTDI port (VID `0403`) whose reported number is shorter than three characters (Windows derives it from the USB socket) |
| `family` | from the family table, or `null` |
| `description` | pyserial's `description`, or `null` when empty or `n/a` |
| `by_id` | on Linux, the path of the `/dev/serial/by-id/*` link whose target is `port`; else `null` |
| `usb_interface` | only for a USB port whose pyserial `location` ends with `:<config>.<n>`: the interface number `n`, which tells the ports of one multi-port adapter apart |

Family table (`any` matches every product of the vendor; an exact VID:PID wins):

| VID | PID | family |
|---|---|---|
| `303A` | any | `Espressif native USB` |
| `10C4` | `EA60` / `EA70` | `Silicon Labs CP210x` / `Silicon Labs CP2105` |
| `1A86` | `7523` / `5523` / `55D3` / `55D4` | `WCH CH340` / `WCH CH341` / `WCH CH343` / `WCH CH9102` |
| `1A86` | `55D6` / `55DA` | `WCH CH9143 (USB/BLE serial)` / `WCH CH347` |
| `1A86` | `8010` / `8012` | `WCH-Link virtual COM port (RISC-V mode)` / `WCH-Link virtual COM port (ARM mode)` |
| `0403` | `6001` / `6010` / `6011` / `6014` / `6015` | `FTDI FT232R` / `FTDI FT2232H (ESP-Prog)` / `FTDI FT4232H` / `FTDI FT232H` / `FTDI FT231X` |
| `067B` | `2303` | `Prolific PL2303` |
| `2341`, `2A03` | any | `Arduino` |
| `2E8A` | any | `Raspberry Pi Pico` |
| `16C0` | `0483` | `Teensy` |
| `0483` | `374B`, `3752` / `374E`, `374F`, `3753` / `5740` | `ST-Link V2-1 virtual COM port` / `ST-Link V3 virtual COM port` / `STM32 USB CDC` |
| `1366` | any | `SEGGER J-Link virtual COM port` |
| `0D28` | `0204` | `CMSIS-DAP (DAPLink) virtual COM port` |
| `C251` | `F001` | `CMSIS-DAP virtual COM port` |
| `0451` | `BEF3` | `Texas Instruments XDS110` |
| `1915` / `1FC9` / `03EB` / `04D8` | any | `Nordic Semiconductor` / `NXP` / `Microchip (Atmel)` / `Microchip` |

`by_id`: when `/dev/serial/by-id` is a folder, each entry's `os.path.realpath` is compared with the
`os.path.realpath` of the port's device; the first entry in name order that matches is reported as
`/dev/serial/by-id/<entry>`. An unreadable folder gives no links; entries that resolve to no listed
port are ignored.

### Port options (capture and send)

`--port PORT` (a device such as `COM7`, `/dev/ttyUSB0`, `/dev/serial/by-id/...`, a simulator's `/dev/pts/N`, or
`socket://host:port` / `rfc2217://host:port`; opened with `serial.serial_for_url`), `--baud N` (default 115200;
`capture` also takes `auto`), `--bytesize 5|6|7|8` (8), `--parity N|E|O|M|S` (N, case-insensitive), `--stopbits
1|1.5|2` (1), `--duration S` (a finite number above 0, at most 7 days), `--until REGEX` (at most 1024 characters),
`--max-bytes N` (1048576), `--timestamps`, `--dtr auto|on|off` (auto).

### capture

`capture --port PORT [port options] [--reset] [--name NAME] [--hex] [--save FILE]` (`--duration` default 10)

`--save` also writes what is shown to `FILE`, a file of the working directory outside `.vera` (created with the first
byte), and the summary line ends with `; saved to <file>`.

1. Opens `PORT` with a 0.1 s read timeout and, on POSIX for a device, `exclusive=True`, with DTR asserted and RTS
   released (set before opening), then sets DTR to the hold state: held with `--dtr on`, or with `--dtr auto` for a
   device port whose USB vendor (or VID:PID) is in `HOLD_DTR` - Arduino `2341`/`2A03`, Adafruit `239A`, SparkFun
   `1B4F`, Seeed `2886`, Raspberry Pi `2E8A`, Teensy `16C0:0483`, STM32 USB CDC `0483:5740` - whose USB CDC sends only
   while DTR is held; released otherwise (Espressif native USB stays released: its DTR drives IO0). The lines
   therefore never pass through DTR released with RTS asserted, the state that holds an ESP32 in reset: Linux raises
   both lines when a port opens and pyserial then applies DTR before RTS. Without `--reset` the board keeps running.
   A DTR update failing with ENOTTY or EINVAL marks a port without the two lines (a pseudo-terminal); a `socket://`
   port has none either, an `rfc2217://` port has them.
2. With `--reset`: DTR released, RTS asserted, DTR applied again, 200 ms, input buffer cleared (the old firmware's
   output, while the chip is still held in reset), RTS released, DTR set to the hold state. Applying DTR again after
   an RTS change makes Windows usbser.sys send the new line state. On ESP32 boards with the auto-reset circuit this
   pulses EN with IO0 high: the chip restarts into its application; the new boot output is never cleared. A port
   without the lines gives exit 3 with an instruction to restart the simulation instead.
3. With `--baud auto`: for each rate of 115200, 9600, 57600, 74880, 38400, 19200, 230400, 460800, 921600 the port
   is restarted (with `--reset`) or its input cleared, then listened to for at most 0.8 s or 256 bytes; a rate with
   at least 8 bytes is scored by the share of printable ASCII, CR, LF, tab and ESC, and a share of 95 % over at least
   32 bytes ends the search. The best rate is kept and announced on standard error (`[serial-monitor] baud rate N
   detected (P% readable text)`, with a hint to look with `--hex` below 70 %); fewer than 8 bytes at every rate is exit 3, whose
   message names the wiring when `--reset` was given and suggests `--reset` or `--baud` otherwise.
4. The capture announces itself for `send` without `--port` (see Hand-off; a capture that cannot still captures),
   then reads until the first stop condition, writing every byte to standard output as soon as it is read (flushed):
   - `duration`: `--duration` seconds since reading began;
   - `until`: `--until` (Python `re`, searched with `re.search`) matches a line. Bytes are decoded as UTF-8 with
     replacement characters; each complete line (split at `\n`) and the current partial line are searched after
     every read, without a trailing `\r`, so `$` anchors at the line end. The partial line keeps at most its last
     4096 characters. A match in a line that has not ended keeps reading until that line ends or 0.2 s pass without
     bytes (a prompt such as `>>> `), so the matched line is returned whole; the stop reason stays `until`;
   - `max-bytes`: `--max-bytes` bytes were written; the last read is bounded so exactly that many bytes are written.

   `--timestamps` starts every line with `[  SSS.mmm] `, the seconds since reading began; `--hex` writes rows of
   offset, 16 hexadecimal bytes and their printable text, a pause in the data ending a short row (not both).
5. Closes the port and prints to standard error one line:
   `[serial-monitor] <port>: <n> bytes, stopped by <duration|until|max-bytes>`, followed by `; every byte was 0x00:
   ...` when at least 8 bytes arrived and all were zero (an unconnected RX line).

### send

`send (--port PORT | [--capture NAME]) (--text TEXT [--escape] | --hex BYTES) [--eol crlf|lf|cr|none] [port options]`
(`--duration` default 1)

Writes `TEXT` encoded as UTF-8 followed by the line ending (`crlf` default: `\r\n`; `lf`; `cr`; `none`), or with
`--hex` the given bytes (`01 03 00 00`, `0x01,0x03` and `01:03` are the same; no line ending unless `--eol` names
one, and the reply printed as a dump), flushes, then reads the reply with the capture loop. `--escape` replaces `\xNN`, `\r`,
`\n`, `\t`, `\0`, `\e` and `\\` in `--text`; VERA refuses arguments containing NUL, CR or LF before any rule, so
without `--escape` the text is one line. With `--port` it opens the port like `capture` (never resets, never detects
a rate) and prints the same summary line.

### Hand-off

Every capture listens on `127.0.0.1` at a random port with a random 32-hex-digit token, announced in
`<temp>/vera-serial-monitor[-<uid>]/<pid>.json` (`{port, name, tcp, token}`, folder mode 0700, file 0600) and
removed at its end; a stale file is removed by the next capture or send that finds nothing answering. `send`
without `--port` connects to the one running capture (or the one whose `--name` equals `--capture`), sends
`{token, hex}` within 2 s, and reads the copy of the console that capture reads, with its own `--duration`,
`--until` and sink; the capture writes the bytes between reads and notes `[serial-monitor] sent N bytes: ...` on its
standard error between console lines. No running capture, or several without `--capture`, is exit 3 naming them.
The summary is `[serial-monitor] <port> through its running capture: <n> bytes, stopped by <reason>`. A capture
name is 1 to 32 lowercase letters, digits or dashes and not of the form `comN`, so the hand-off form never names a
port and VERA's busy-port rule is not bypassed.

## Exit codes

| Code | When |
|---|---|
| 0 | `--version`, `--help`, `-h`, `list`, or a capture/send that stopped by duration, until or max-bytes, except below |
| 2 | usage error (argparse): unknown command or option, missing `--port` for capture, `--duration` not a finite number > 0 or above 7 days, `--max-bytes` or `--baud` not an integer > 0 (or `auto` for capture), `--until` that does not compile or is longer than 1024 characters, an invalid `--name`, `--capture` or `--hex` value, a `--save` path outside the working directory, inside `.vera` or naming a folder, `--timestamps` with `--hex`, `--escape` with `send --hex`, `--capture` with `--port`; no port is opened |
| 3 | the port could not be opened, or failed while reading or writing: any exception from pyserial (`SerialException`; on Linux also `OSError` or `termios.error`; `ValueError` for an unsupported setting); `--reset` on a port without the lines; `--baud auto` with fewer than 8 bytes at every rate; a hand-off with no or several running captures; the bytes already read stay on standard output |
| 4 | `--until` was given and no line matched before the capture stopped |

## Errors

On exit 3 the script prints to standard error `serial-monitor: <error message>` and then:

- when the error's `errno` is `EACCES` (13; pyserial sets it on POSIX):
  ```
  Permission denied. Add your user to the group that owns serial ports, then log out and in again:
    Debian, Ubuntu, Fedora: sudo usermod -aG dialout $USER
    Arch: sudo usermod -aG uucp $USER
  ```
- for a `socket://` or `rfc2217://` port: nothing answered; start the simulator or serial server first;
- for `ENOENT`: the port does not exist; list the ports again;
- otherwise: `List the ports again with: serial list. A port that another program or a background
  capture holds cannot be opened; close it or stop that run. To write to a board while your capture reads it, use
  send without --port.`

## Examples

```
$ serial list                                               (abridged: the real output puts each field on its own line)
[
  {"port": "COM4", "vid_pid": "10C4:EA60", "serial_number": "0001", "family": "Silicon Labs CP210x", "description": "CP2102 USB to UART", "by_id": null},
  {"port": "COM7", "vid_pid": "303A:1001", "serial_number": "F4:12:FA:00:11:22", "family": "Espressif native USB", "description": "USB JTAG/serial debug unit", "by_id": null}
]
$ serial capture --port COM7 --reset --until "main_task: Calling app_main" --duration 10
ESP-ROM:esp32s3-20210327
...
I (312) main_task: Calling app_main()
[serial-monitor] COM7: 1830 bytes, stopped by until        (stderr; exit 0)
$ serial capture --port /dev/ttyUSB0
serial-monitor: [Errno 13] could not open port /dev/ttyUSB0: [Errno 13] Permission denied: '/dev/ttyUSB0'
Permission denied. Add your user to ...                     (stderr; exit 3)
```

## Acceptance

The integration tests in `05_Software/tests/plugins/serial-monitor.test.ts` run the installed script
under the toolchain's Python with a fake `serial` package and observe standard output, standard error,
the exit code and the fake's recorded port operations.
