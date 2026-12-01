MicroPython: finite file, package and run operations on a board that runs MicroPython 1.22 or newer. Skills:
`micropython-install` (MicroPython on an ESP32 with esptool or on a Raspberry Pi Pico with flash-uf2, and recovery), `micropython-deploy`,
`micropython-test-script`.

Program:

- `micropython-tool`: a PEP 723 Python script with pinned dependencies `mpremote==1.29.0` (MIT, by the MicroPython
  project), `pyserial==3.5` and `platformdirs==4.14.0`, which VERA installs from PyPI with its uv. It uses mpremote's
  serial transport and sends the board only its own fixed snippets.

Operations: `ports`, `identify`, `files`, `read-file`, `deploy-file`, `deploy-files`, `remove-file`,
`install-package`, `run-file`, `capture-output`, `reset` and `report`. Device operations take `--port` and `--identity` (the identity key `ports` lists) and refuse a missing port
or another identity before the port opens. Entering MicroPython's raw REPL sends Ctrl-C, so every operation except
`ports`, `report` and a plain `capture-output` interrupts the program the board runs; `--restart` soft-resets the board
afterwards so boot.py and main.py run again. Firmware other than MicroPython 1.22 or newer (CircuitPython included)
is refused before anything else.

`deploy-file` records the current target's hash, writes the workbench file to `<target>.vera-part`, compares the hash
the board computes, checks that the target did not change meanwhile, then renames the copy over the target (or, where
the file system refuses with EEXIST, removes the target and renames - reported as `remove-then-rename`) and verifies the result.
`deploy-files` does the same for several `--source` files, each placed below `--remote` as it lies below `--base`,
in one run and one approval; a file the board already holds with the same bytes is left alone (`unchanged`).
`install-package` resolves a micropython-lib package and its dependencies in the mip index
(`https://micropython.org/pi/v2`, `--index` for another), downloads every file on this computer and checks it
against the index hash before the board is touched, then writes them below `/lib` like `deploy-files`.
`remove-file` removes one file or an empty folder (`--expect-sha256` guards the file).
`boot.py` and `main.py` (in any letter case) are replaced only with `--startup`. `run-file` runs a workbench script from RAM after a soft
reset, with a deadline (Ctrl-C after `--timeout`) and a verdict from its traceback; nothing is stored on the board.
`run-file` and `capture-output` also stream the board's console on stderr while they run. `identify` adds
`cpuFrequency`, `flashSize` (ESP boards) and `heapTotal` (megabytes on an ESP32 mean PSRAM). The hil-testing step
`micropython.run` runs `run-file` as a step of a HIL plan.

Results (`format: 1`) go to `arduino-iot-results/<run-id>/` in the workbench: `result.json`, `report.md`, copies of the
source and read files, and the captured output. Exit codes: 0 pass, 1 fail, 2 refused before the board's files or code
were touched, 3 incomplete or error (`disconnected`, `device-reset`, `no-response`, `timeout`, `port-lost`).

VERA reserves the named serial port for the run, across the desktop app and the CLI: another VERA run on that port is
BUSY. Stop ends the helper; code already running on the board keeps running.

`flash-uf2 --source FILE [--port P --identity K]` puts a UF2 firmware (MicroPython, CircuitPython, a Pico SDK program)
on an RP2040/RP2350 board: it checks the UF2 blocks and that their family matches the bootloader's INFO_UF2.TXT,
restarts the board into BOOTSEL without its button (`machine.bootloader()` under MicroPython, the 1200-baud touch
otherwise; a board already in BOOTSEL is used as it is), finds the bootloader drive itself, copies the file and
waits for the new port (`after`, `firmwareKind`). An ESP32 gets MicroPython through esptool (skill
micropython-install); micropython-tool never backs up firmware.
