---
name: codesys-runtime
description: How to use codesys-tool's runtime operations on a lab CODESYS Control soft PLC - declare the codesys-runtime target, then login, download, start and stop a passing build as separate approved calls, and read faults such as target-identity-mismatch, application-mismatch, runtime-running, licence-missing, runtime-unavailable or BUSY. Use when the user asks to download, run, start, stop or check an application on a CODESYS soft PLC.
---
# codesys-runtime

Runtime calls act on a CODESYS Control soft PLC in the lab only. Each is its own call with its own risk and
approval; never chain them on your own initiative, and never call download or start because a build passed.

## 1 One-time setup the user does (VERA never does it)

1. In CODESYS: Device > Communication Settings > Add gateway (`Gateway-1`, localhost:1217 for a local runtime), Scan
   Network, select the runtime and connect once: trust its certificate and create the device user CODESYS asks for.
2. In VERA: the codesys plugin's Configuration on the Plugins page, "CODESYS device users": a reference (for example
   `lab`), the device user's name and password. For the CLI: `VERA_CODESYS_USERNAME_LAB` and
   `VERA_CODESYS_PASSWORD_LAB`. codesys-tool receives the credential on its input when a call names
   `--credential <reference>`; `credential_get` with scope `codesys` returns it when a task needs the password itself.
   Never ask the user for the password in chat and never write it anywhere.
3. In `lab/resources.json` (example: the plugin's `examples/lab-resources.json`):
   `{"alias": "softplc", "kind": "codesys-runtime", "gateway": "Gateway-1", "host": "127.0.0.1", "port": 11740,
   "runtime": "control-win", "deviceName": "<the name the CODESYS scan shows>"}`. No credential goes into this file.

## 2 Calls

All take `--target <alias> --build <build run folder> --credential <reference>` (build from `codesys-tool build`).
The target is found through the named gateway, its scanned device name and type are checked, and the application is
identified by the runtime's boot application CRC compared with the build's.

- `login` (device-read): `runtime.deviceName`, `typeName`, `address`, `applicationState`, `bootCrc`,
  `matchesBuild`; never downloads.
- `download` (device-write): only when `build.json` still matches its files (else `build-changed`), the scan reports
  the declared device (else `target-identity-mismatch`) and the application is not running (else `runtime-running`;
  ask the user whether to `stop` first). The application stays stopped.
- `start` (device-write): only when the runtime holds the build's application (else `application-mismatch`; the
  user decides about a download). Tell the user the soft PLC's outputs change.
- `stop` (device-write): stops the application.
- `test --plan <plc-testing prepared run> [--gvl GVL_Resource]` (device-write): runs a plc-testing prepared plan
  (skill plc-test-plans). Only on a registry entry with `"injection": "simulated-io"` (a soft PLC without field I/O
  the user declared for tests; else `injection-not-reserved`), and only when the runtime holds the build's
  application (download first). Each scenario cold-resets and starts the application; inputs and software commands
  are written, never forced (`output-write` for anything else). It writes `observations.json`; the verdict comes from
  `plc-test-tool evaluate --prepared <run> --observations <test run>/observations.json`. Its times are the host's
  clock, not the PLC task clock, and not a CPU timing test.

## 3 Faults

- `gateway-unknown`: the user adds the gateway in CODESYS (step 1). VERA never creates gateways.
- `access-denied`: no or a wrong device user; `credential-missing`: the reference is not stored in VERA;
  `credential-mismatch`: the stored entry handed over is not the named reference.
- `timeout` on a runtime call: usually the first connection waiting on the CODESYS GUI - step 1 is not done yet.
- `identity-mismatch` right after a download: the runtime may not create a boot application on download (CODESYS
  device setting); the state is unknown, run `login` and tell the user. `start` checks the boot application file.
- `licence-missing`: blocked; the user fixes the runtime. `runtime-unavailable`: the runtime or gateway did not
  answer; nothing is retried. A BUSY refusal means another run holds the target.
- `stopped` or `timeout` after a download, start or stop began: the state is unknown; run `login` before anything else.
