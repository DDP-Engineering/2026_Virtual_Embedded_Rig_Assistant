# Modbus (RTU and TCP)

Modbus lets the agent read and write a PLC, drive, energy meter or sensor over Modbus TCP or Modbus RTU. It identifies the device, reads the points a profile declares, records them over time into a CSV with statistics, compares two runs within tolerances, and writes a writable point within its limits, reading it back. Results go to `electrical-automation-results/<run-id>/` in the workbench.

## What it needs

- **modbus-tool**: a script installed by **Install dependencies** on the plugin page.
- `lab/resources.json` in the workbench (parameter `lab-resources`): a `modbus-device` entry with the alias, the transport (`tcp` with host and port, or `rtu` with serial port, baud rate, parity and stop bits) and the unit; an expected identity (vendor, product, revision) is optional and recommended. The plugin page's **Configuration** section shows whether the file is valid.
- A profile in the workbench that names the device's points: table, address with the documentation's address base, type, byte and word order, scale, unit, and for writable points their limits and physical effect. An example ships with the plugin.

## How to use it

- "Identify the device vfd." (skill `modbus-devices`)
- "Write a Modbus profile for this drive from the register table in docs/vfd-manual.pdf." (skill `modbus-profiles`)
- "Read the output frequency and current of vfd."
- "Record the output power every 500 ms for one minute."
- "Compare this capture with yesterday's."
- "Set the speed reference to 25 Hz and confirm it."

## Risk and approvals

- Safe, runs without asking: describing the backend and a profile, comparing two runs, and VERA's cleanup.
- Device-read: identifying the device, reading and capturing points (read requests only).
- Device-write: writing a point, and reading registers that clear when read. A point with a declared physical effect (it starts a motor, opens a valve) is written only after the agent told you the effect.

In Ask and Auto-edit modes VERA asks before every device-read and device-write command.

## Limits

- Windows x64 and Linux x64. Verified only against a simulated device; no real device yet.
- Function codes 1, 2, 3, 4, 5, 6, 16 and 43/14 only; no broadcast, no address or unit scan, no raw frames. Modbus ASCII, UDP and TLS are not supported.
- A write is sent once: when its answer is lost, it may have been applied and is not repeated. A capture runs for at most 3500 s and 10000 cycles.
- Reference: https://pymodbus.readthedocs.io/en/v3.16.2/
