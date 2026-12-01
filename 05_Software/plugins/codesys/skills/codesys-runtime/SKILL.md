---
name: codesys-runtime
description: How to use codesys-tool's runtime operations on a lab CODESYS Control soft PLC - declare the codesys-runtime target, then login, download, start and stop a passing build as separate approved calls, and read faults such as target-identity-mismatch, application-mismatch, runtime-running, licence-missing, runtime-unavailable or BUSY. Use when the user asks to download, run, start, stop or check an application on a CODESYS soft PLC.
---
# codesys-runtime

Runtime calls act on a CODESYS Control soft PLC in the lab only. Each is its own call with its own risk and
approval; never chain them on your own initiative, and never call download or start because a build passed.

## 1 Declare the target with the user

In `lab/resources.json` (an example is `examples/lab-resources.json` of the plugin):
`{"alias": "softplc", "kind": "codesys-runtime", "gateway": "Gateway-1", "address": "0000.0001",
"runtime": "control-win", "deviceName": "<node name the runtime reports>"}`. Take gateway, address and device
name from the user's CODESYS; there are no credentials in this file. Runtimes that need a user login are refused
(`access-denied`).

## 2 Calls

All take `--target <alias> --build <build run folder>` (from `codesys-tool build`).

- `login` (device-read): `runtime.applicationState`, `applicationIdentity` and `matchesBuild`; never downloads.
- `download` (device-write): only when `build.json` still matches its files (else `build-changed`), the device
  name matches (else `target-identity-mismatch`) and the application is not running (else `runtime-running`; ask
  the user whether to `stop` first). The application stays stopped.
- `start` (device-write): only when the runtime holds the build's application (else `application-mismatch`; the
  user decides about a download). Tell the user the soft PLC's outputs change.
- `stop` (device-write): stops the application.

## 3 Faults

- `licence-missing`, `access-denied`: blocked; the user fixes the runtime. `runtime-unavailable`: the runtime or
  gateway did not answer; nothing is retried. A BUSY refusal means another run holds the target.
- `stopped` or `timeout`: CODESYS and its child processes were ended. After an interrupted download, start or stop
  the state is unknown: run `login` before anything else.
