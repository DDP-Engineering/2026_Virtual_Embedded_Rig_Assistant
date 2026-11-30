# Is there a MicroPython board connected? Check it with the Mi

Session: ses_01M8PRV3Y4017HW9Q9JBJ800QM
Created: 2026-11-30T17:43:01.828Z
Updated: 2026-11-30T17:43:53.278Z
Status: idle

## Transcript

### User

```text
Is there a MicroPython board connected? Check it with the MicroPython tools.
```

### Tool: load\_skill (ok)

```text
{"name":"micropython-deploy","text":"# micropython-deploy\n\nEvery board operation interrupts the program the board runs (Ctrl-C into the raw REPL). Say so before you start, and\npass `--restart` when the user wants the board's program to run again afterwards.\n\n## Choose the board\n\n1. `micropython-tool ports`: each port has an `identity` (`usb:<vid>:<pid>:<serial>` is stable, the others are not)\n   and, for a common USB-to-serial bridge, `bridge`. A bridge says nothing about the board behind it: ask the user.\n2. Pass both on every device operation: `--port COM5 --identity usb:2e8a:0005:E661`. A missing port or another\n   identity is refused (`port-missing`, `identity-mismatch`); list the ports again, never guess another port.\n3. `micropython-tool identify --port ... --identity ...` reports implementation, version, machine, unique id, memory and\n   file-system space. Anything but MicroPython 1.22 or newer is refused (`incompatible-firmware`): installing firmware\n   is a separate task for the vendor's tool, never part of a deploy.\n\n## Look before you write\n\n- `micropython-tool files --port ... --identity ... --path /lib` lists files with sizes and free space.\n- `micropython-tool read-file ... --remote /main.py` copies a file into the run folder with its SHA-256.\n\n## Deploy\n\n`micropython-tool deploy-file --port ... --identity ... --source app/sensor.py --remote /lib/sensor.py`\n\n- The approval binds the workbench file's hash; a file changed after approval is refused with CONFLICT.\n- Pass `--expect-sha256 <hash from read-file>` (or `--expect-absent`) when you replace a file you inspected: a different\n  current file is refused (`conflict`), and a change during the transfer fails without replacing.\n- `--mkdir` creates missing parent folders; otherwise a missing folder is `remote-missing`.\n- `boot.py` and `main.py` need `--startup` and an irreversible approval: a faulty one can lock out the REPL until the\n  firmware is reinstalled. Prefer a module in `/lib` that main.py imports.\n- Read the result: `mechanism` is `rename` (atomic where the file system supports it) or `remove-then-rename` (the\n  target was briefly absent); `verified: true` means the board's hash matched.\n- `no-space` means nothing was replaced. `disconnected`, `device-reset` or `no-response` mean the board was lost\n  during the transfer: the target is unchanged while `phase` is `transfer`, unknown when it is `replace` - check with\n  `files` or `read-file` before anything else. There is no backup or restore of the board.\n\nA port that another VERA run uses (desktop app or CLI) is BUSY: wait for that run or stop it, never retry in a loop.\n"}
```

### Tool: help (ok)

```text
{"ref":"help:plugin/micropython#lang=en","title":"MicroPython","language":"en","text":"# MicroPython\n\nThis plugin lets the agent work with a board that already runs MicroPython 1.22 or newer. It lists serial ports, identifies the board's firmware, lists and reads its files, deploys a workbench file through a verified temporary copy, runs a workbench script from RAM with a deadline and a pass/fail verdict, captures the console and resets the board. There is no interactive REPL and no firmware installation. Results go to `arduino-iot-results/`.\n\n## What it needs\n\n- **micropython-tool**, a Python script in the plugin with a pinned mpremote, which VERA installs itself with **Install dependencies**.\n- A board connected over USB serial that already runs MicroPython 1.22 or newer. Other firmware, CircuitPython included, is refused. To install MicroPython, use the board vendor's tool first (for example esptool for an ESP32).\n- No other plugins and no configuration.\n\n## How to use it\n\nThe agent uses the `micropython-deploy` and `micropython-test-script` skills. It names the board by its port and the identity that the port listing shows, and asks you which board is behind a USB-to-serial bridge.\n\n- \"List the serial ports and identify the MicroPython board on COM5.\"\n- \"Show the files in /lib on the board and free space.\"\n- \"Deploy app/sensor.py to /lib/sensor.py on the board, then restart it.\"\n- \"Write a script that scans the I2C bus, run it on the board with a 30 second timeout and tell me the verdict.\"\n- \"Capture the board's console for 10 seconds after a restart.\"\n\n## Risk and approvals\n\nAlmost every board operation interrupts the program the board runs (Ctrl-C), so the agent says so first; with `--restart` the program starts again afterwards.\n\n- **Safe** (runs without asking): listing ports without opening them and summarizing run folders.\n- **Device read** (asks in **Ask** mode, runs on its own in **Auto-edit**): identifying the board, listing and reading files, capturing the console and resetting the board, which starts the stored program again.\n- **Device write** (asks in **Ask** and **Auto-edit**): deploying a file and running a script from RAM. The approval binds the file's hash. A script may drive the board's pins and whatever is wired to them.\n- **Irreversible** (asks, and you type the confirmation word shown on the card): replacing boot.py or main.py, which run at every start; a faulty one can lock out the REPL until the firmware is reinstalled. In **Bypass — full access** this runs without asking.\n\n## Limits\n\n- Windows x64 and Linux x64.\n- There is no backup or restore of the board's files.\n- Stop ends the helper on your computer only; code already running on the board keeps running.\n- VERA reserves the serial port for the run.\n"}
```

### Assistant

```text
I can’t confirm yet whether a MicroPython board is connected. The MicroPython plugin is enabled, but `micropython-tool` isn’t installed, so I couldn’t run the check.

In VERA, open **Plugins → MicroPython → Check dependencies → Install dependencies**. [[help:plugin/micropython#lang=en]]

Once it’s installed, I can list the ports without interrupting the board, then ask for approval to identify its firmware. Firmware identification interrupts any program running on the board. [[help:plugin/micropython#lang=en]]
```

Citations:
- ` help:plugin/micropython#lang=en ` (verified)

### User

```text
Done, I installed the dependencies. Check again.
```

### Tool: run\_program (ok)

```text
{"exitCode":0,"durationMs":211,"risk":"safe","output":"{\r\n  \"format\": 1,\r\n  \"kind\": \"micropython-tool-result\",\r\n  \"tool\": \"micropython-tool 0.2.2\",\r\n  \"operation\": \"ports\",\r\n  \"startedAt\": \"2026-11-30T17:43:49.274Z\",\r\n  \"status\": \"pass\",\r\n  \"errors\": [],\r\n  \"warnings\": [],\r\n  \"ports\": [\r\n    {\r\n      \"address\": \"COM3\",\r\n      \"identity\": \"serial:COM3\",\r\n      \"stable\": false,\r\n      \"vid\": null,\r\n      \"pid\": null,\r\n      \"serialNumber\": null,\r\n      \"description\": \"Standard Serial over Bluetooth link (COM3)\",\r\n      \"manufacturer\": \"Microsoft\"\r\n    },\r\n    {\r\n      \"address\": \"COM4\",\r\n      \"identity\": \"serial:COM4\",\r\n      \"stable\": false,\r\n      \"vid\": null,\r\n      \"pid\": null,\r\n      \"serialNumber\": null,\r\n      \"description\": \"Standard Serial over Bluetooth link (COM4)\",\r\n      \"manufacturer\": \"Microsoft\"\r\n    },\r\n    {\r\n      \"address\": \"COM14\",\r\n      \"identity\": \"usb:1a86:7523\",\r\n      \"stable\": false,\r\n      \"vid\": \"1a86\",\r\n      \"pid\": \"7523\",\r\n      \"serialNumber\": null,\r\n      \"description\": \"USB-SERIAL CH340 (COM14)\",\r\n      \"manufacturer\": \"wch.cn\",\r\n      \"bridge\": \"WCH CH340\"\r\n    }\r\n  ],\r\n  \"finishedAt\": \"2026-11-30T17:43:49.313Z\"\r\n}\r\n","truncated":false,"log":".vera/runs/01M8PRWJ3VFM2YS8BPYA1P3GK0.log"}
```

### Assistant

```text
`micropython-tool` is working now. It found a **CH340 USB-to-serial bridge on COM14** and two Bluetooth serial ports (COM3 and COM4). The CH340 listing doesn’t identify the board behind it or confirm that it’s running MicroPython.

Is **COM14** the board you want me to check? Firmware identification will interrupt any program running on it and require your approval.
```

## Changes
