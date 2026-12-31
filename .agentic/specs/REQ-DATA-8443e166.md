# REQ-DATA-8443e166 - codesys-tool contract

The official plugin `codesys` (PLC-03 #139) runs one program, `codesys-tool` (`scripts/codesys_tool.py`, PEP 723,
standard library only). It drives an installed CODESYS Development System only through one fixed adapter script and
keeps engineering operations (inspect, import, export, build) apart from runtime operations (login, download, start,
stop) on a declared lab runtime. Everything marked UNKNOWN below is unproven on the real CODESYS 3.5.22.50 and its
soft PLC.

## 1 Operations and exit codes

| Operation | Arguments | Risk | Writes |
|---|---|---|---|
| `capabilities` | - | safe | nothing |
| `discover` | - | safe | nothing |
| `inspect` | `--project FILE` | safe | run folder |
| `import` | `--project FILE --xml FILE [--replace]` | safe | run folder |
| `export` | `--project FILE` | safe | run folder |
| `build` | `--project FILE [--application NAME]` | safe | run folder |
| `login` | `--target ALIAS --build DIR` | device-read | run folder |
| `download` | `--target ALIAS --build DIR` | device-write | run folder |
| `start` | `--target ALIAS --build DIR` | device-write | run folder |
| `stop` | `--target ALIAS --build DIR` | device-write | run folder |
| `test` | `--target ALIAS --build DIR --plan DIR [--gvl NAME]` | device-write | run folder (spec REQ-DATA-1c345177 section 9) |
| `release` | `--target ALIAS` | safe | nothing; VERA's cleanup |

Every operation that writes takes `[--run-id ID] [--results-dir DIR]` (default `electrical-automation-results`) and
`[--timeout SECONDS]` (engineering 10-3000, default 900; runtime 10-600, default 120; test 10-3500, default 600). Exit codes: 0 pass or executed, 1 fail,
2 blocked (refused before CODESYS ran, or CODESYS refused before any effect), 3 incomplete or error. stdout holds one
JSON document `{format: 1, kind: "codesys-tool-result", tool, version, operation, startedAt, finishedAt, status,
errors[{code, message}], warnings[], ...}`, trimmed to 11000 UTF-16 units from the end of its long lists
(`omittedFromOutput`); `result.json` in the run folder keeps it whole, with `report.md` beside it.

## 2 Discovery and the pinned environment

Discovery reads only the file system and never starts CODESYS. Under the Program Files known folder (VERA's runner
passes no `ProgramFiles`; the tests' seam `VERA_CODESYS_PROGRAM_FILES` replaces it and the runner never passes that
variable) it lists folders named
`CODESYS <a>.<b>.<c>.<d>` (INFERRED standard layout). For each: `executable` = `CODESYS/Common/CODESYS.exe` (present or
not), `profiles` = the names of `CODESYS/Profiles/*.profile.xml` (file name without `.profile.xml`), `scripting` =
`CODESYS/ScriptLib` is a folder, `supported` = version within `>=3.5.19.0,<3.6` (RULING-002).

The optional workbench pin `codesys/environment.json` (`$CODESYS_ENVIRONMENT`) is
`{format: 1, kind: "vera-codesys-environment", version: "<a.b.c.d>", profile: "<name>"}`, no other field. Selection:

1. Pin present: the install with exactly that version and that profile; else blocked `environment-not-found`
   (version not installed) or `profile-missing` (pinned profile absent).
2. No pin: the only supported install with exactly one profile; else blocked `environment-ambiguous` (several) or
   the refusal of the closest cause below.

Refusals (blocked, exit 2, before any process): `codesys-absent` (no install folder, or not Windows),
`executable-missing`, `profile-missing` (no profile, or the pinned one absent), `scripting-unavailable`,
`version-unsupported` (outside the range), `environment-format` (invalid pin). `discover` prints every install found,
the selection and its refusal; it exits 0 when an environment is selected and 2 otherwise. Every result that ran
CODESYS records `environment {version, profile, executable, executableSha256, scriptSha256}`.

## 3 Fixed adapter script and request

The package ships one script, `scripts/codesys_scripts/vera_codesys.py` (IronPython 2.7 and Python 3 compatible).
`codesys_support/__init__.py` pins its SHA-256; a different file is refused `script-modified` before CODESYS starts.
No option names a script, an argument for the script, or code.

Per run, the tool writes into `<run>/.work/`: a copy of the script and `request.json`
`{format: 1, kind: "vera-codesys-request", operation, project, response, ...operation fields}`. It starts CODESYS once:
`"CODESYS.exe" --profile="<profile>" --noUI --runscript="<run>/.work/vera_codesys.py"` (on Windows as this exact command line: CODESYS reads `--profile="..."` itself and does not accept the whole argument in quotes) with `VERA_CODESYS_REQUEST` naming
the request, the Windows folder variables VERA's runner leaves out restored from the known folders, stdin closed, stdout/stderr captured into `<run>/codesys.log` (last 64 KiB). The script writes
`response.json` `{format: 1, kind: "vera-codesys-response", operation, status: "ok"|"refused"|"failed", code?,
message?, api, ...}` and exits; `api` lists required scripting names found missing. A missing or malformed response
is `error` `script-no-response`, except that CODESYS output reporting incomplete deferred plug-in installations or missing profile plug-ins is blocked `installation-incomplete`; `.work/` is deleted after the run.

Before acting, the script checks the scripting names its operation needs (`projects.open`; inspect/import/export/
build also `device_repository`; import `ImportReporter`/`ConflictResolve`; build `system.get_message_objects`;
runtime operations: section 7) and answers
`refused` `api-incompatible` naming the missing ones. Confirmed on CODESYS 3.5.22.50 (ScriptEngine 4.2.0.0) on 2026-12-01 for the engineering calls (the online members
are in section 7): `projects.open(path)`,
`project.get_children(True)`, object `get_name()`/`type`/`guid`/`parent`/`is_device`, device
`get_device_identification()` and `device_repository.get_device(identification)`, library manager `get_libraries()`,
`application.import_xml(reporter, path)`, `project.export_xml(objects, path, True)` (writes TC6 2.00),
`application.build()`, `generate_code()`, `create_boot_application(path)` (needs a task; writes `.app` and `.crc`),
`system.get_message_objects(<build category guid>)` (severity Text marks progress lines, skipped; position -1 means
none).

## 4 Project copies

Every operation with `--project` copies the file (`.project`, at most 512 MiB) into `<run>/project/` and opens only
the copy; the user's project is never opened by CODESYS. The result records `project {path, sha256, copy}`. `import`
saves the copy; `build` saves the copy and its boot application under `<run>/build/`.

## 5 Engineering results

- `inspect`: `objects[{name, path, kind, type, guid}]` (kind from the type GUID: pou, dut, gvl, application, device,
  task-configuration, library-manager, folder, other), `devices[{path, type, id, version, available}]`,
  `libraries[{name}]`, `applications[]`. A device whose description is not in the repository is a warning
  `device-description-missing`; the status stays pass.
- `import`: the adapter reads the XML first (DOCTYPE and entities refused `xml-format`, root must be a PLCopen TC6
  2.00 or 2.01 project, at most 8 MiB) and sends the names of its `pou` and `dataType` elements. The script lists the
  copy's objects; names that already exist are refused `import-conflict` (blocked, nothing imported) unless
  `--replace`, which replaces exactly those objects. The script imports and lists the objects again. Every object of
  the first list (by path and name) must exist afterwards, else `fail` `object-lost`; `imported[]`, `replaced[]`,
  `skipped[]` and `preserved` (the number of earlier objects still present, replaced ones included) are reported, CODESYS's import errors end `fail` `import-errors`, plus the XML's unmapped `addData` elements as `unmapped[]` - never
  removed by VERA. CODESYS does not accept a PLCopen `configuration` under an application, so a file with one is sent
  in CODESYS's own form (`<run>/import.xml`, its hash in `xml.adapted.sha256`): every `globalVars` of a configuration
  or resource becomes a global variable list in CODESYS's `addData` (`http://www.3s-software.com/plcopenxml/globalvars`),
  named by its `name` or `GVL_<resource or configuration>` and checked for conflicts like the other names; each task
  is reported as a `task-not-imported` warning naming its interval, priority and programs for the Task
  Configuration, anything else in the configuration as `configuration-not-imported`. The user's XML is not changed.
- `export`: `<run>/export.xml` of the application's objects (TC6 2.00 or 2.01 is read back); POUs, DUTs and GVLs of
  the inspected list missing from it are `notExported[]` with a warning.
- `build`: refused `device-description-missing` when a device's description is absent; otherwise build and generate
  code, collect build messages `diagnostics[{severity: error|warning|info, text, object, position}]` and on success
  create the boot application. `build.json` `{format: 1, kind: "codesys-build", application, projectSha256 (the
  saved copy), bootApplication {path, sha256, crc {path, sha256}}, environment, diagnostics counts}` is written only when no error
  diagnostic exists; errors give `fail` `build-errors`. A build never logs in, downloads or starts.

## 6 Runtime registry kind `codesys-runtime` and the device user

In `lab/resources.json` (`$CODESYS_REGISTRY`): `{alias, kind: "codesys-runtime", gateway, host?, port?, address?,
runtime, deviceName, injection?, note?}`; `gateway` 1-64 of `[A-Za-z0-9 ._-]` (the name of a gateway configured in CODESYS),
`host` a host name or IP address and `port` 1-65535 where the runtime listens (default `127.0.0.1` and `11740`),
`address` optional, 1-16 groups of 1-4 hex digits joined by `.` (it replaces the gateway's lookup), `runtime`
`control-win` or `control-linux`, `deviceName` 1-64 printable ASCII (the node name the gateway's scan reports),
`injection` only `simulated-io` (the user declares a soft PLC without field I/O whose inputs `test` may write). No
credential field exists. Resource key `codesys:<host lower>:<port>`. VERA reserves it for login/download/start/stop/test
(`resources: {option: --target, kinds: [codesys-runtime], grace: 10, cleanup: [release], cleanupTimeout: 30}`); a
registry whose bytes differ from `$VERA_REGISTRY_SHA256` is refused `registry-changed`.

A runtime with user management (CODESYS Control 3.5.22 enforces it) needs a device user the user created in CODESYS.
The manifest declares `credentials: {option: --credential, scope: codesys}` and the secret setting `device-user`; the
host scope `codesys` stores `{username (required), password}` like `mqtt`, and an approved call naming `--credential
REF` receives `{format: 1, scope: "codesys", ref, username, password}` as one stdin line (spec REQ-DATA-96d18686).
codesys-tool reads at most 64 KiB of UTF-8 and refuses `credential-mismatch` for another reference and
`credential-missing` for anything else (no line, not JSON, another scope, an empty username or password); variables of
these names inherited from codesys-tool's own environment are removed, then passes the two values only in the
CODESYS child's environment (`VERA_CODESYS_DEVICE_USER`, `VERA_CODESYS_DEVICE_PASSWORD`); the script calls
`online.set_specific_credentials(device, user, password)` and sets `online.auth_fallback_modes` to None. They never
appear in argv, `request.json`, `codesys.log`, `result.json`, `report.md` or stdout; the result names only
`credential {ref}`. VERA never creates device users or gateways and never trusts certificates.

## 7 Runtime operations

`build.json` is a workbench file the agent could write; the separate approval of each download, start and stop is
what guards the runtime, not the record. Download errors after the downloading login began are `failed` (physical
`unknown`), never `refused`.

All five, `test` included, read `--build DIR` (a run folder with a `codesys-build` `build.json` whose `bootApplication` holds `path`,
`sha256` and `crc {path, sha256}`) and refuse `build-invalid` without it; `build-changed` when the saved project copy,
the boot application or its `.crc` no longer has its recorded SHA-256. The copy is copied into the call's run folder
and opened there. The script (API as CODESYS 3.5.22.50 / ScriptEngine 4.2.0.0 offers it, probed 2026-12-01):

1. checks `online.create_online_device`, `online.create_online_application`, `online.gateways`,
   `online.set_specific_credentials`, the online device's `connect`/`disconnect`/`upload_file` and the online
   application's `login`/`logout`/`start`/`stop`/`application_state` (`api-incompatible` otherwise);
2. finds the gateway with `online.gateways.find_with_name(gateway)` and never adds or removes one (`gateway-unknown`,
   naming Device > Communication Settings in CODESYS);
3. resolves the address with `gateway.find_address_by_ip(host, port)` unless the entry gives one
   (`runtime-unavailable` when none) and runs `gateway.perform_network_scan()`: a target with `device_name` equal to
   `deviceName` and, a `type_name` containing "Control Win" for `control-win` or "Linux" for `control-linux` must exist
   (`target-identity-mismatch`, blocked, before connecting);
4. sets `device.set_gateway_and_address(gateway.guid, address)`, the device user and `SuppressPrompts`, connects the
   online device and logs in without download (`OnlineChangeOption.Keep`);
5. reads the runtime's boot application CRC with `upload_file("PlcLogic/<app>/<app>.crc", <run>/.work/runtime.crc,
   True)` (null when it cannot be read) and compares its bytes with the build's `.crc`.

- `login`: reports `runtime {deviceName, typeName, address, applicationState, bootCrc, matchesBuild}`. Risk
  device-read; physical unchanged.
- `download`: refused `runtime-running` when the application runs; then logout and a full download
  (`OnlineChangeOption.Never`); the application is left stopped. The CRC read afterwards must match, else `fail`
  `identity-mismatch`.
- `start`: refused `application-mismatch` unless `matchesBuild`; then `start()`. Never downloads.
- `stop`: `stop()`.
- `test`: refused `application-mismatch` unless `matchesBuild`; then the prepared plan's scenarios (spec
  REQ-DATA-1c345177 section 9).
- Every call logs out and disconnects at the end.

A first connection to a runtime (device certificate not yet trusted, no device user yet) blocks `connect` under
`--noUI` on 3.5.22.50, also with `SuppressPrompts` and no credential fallback, and `register_trusts_certificate` is no
longer supported; it ends at the call's deadline (section 8) with a hint to connect once in the CODESYS GUI. UNKNOWN until
read on a real runtime: the remote CRC path, whether the `.crc` that `create_boot_application` writes offline equals
the one the runtime writes on download, and whether the runtime creates a boot application on download at all
(implicit boot application setting; without it a successful download ends `identity-mismatch` with physical
`unknown`). `start` checks the boot application file, not the application in memory. The scan's node address and the
routed address of `find_address_by_ip` differ in form (observed `000D` and `030D.1000.2DDC.7F00.0001`), so the device
is matched by name and type, and a second device with the declared name is refused `target-identity-mismatch`. Lifecycle (`$VERA_RUN_CONTROL`, as modbus): `identified`
after the registry and build checks, `acting` with physical `pending` before download/start/stop/test, `released` with
`confirmed` after success; `release` records `unknown` and opens nothing.

## 8 Faults, stop and timeout

The tool starts CODESYS exactly once per call and never repeats it. Script answers map to results: `licence-missing`
(blocked), `access-denied` (blocked; no device user named, or the runtime refused the device user), `runtime-unavailable`
(incomplete), `api-incompatible` (blocked). A stop request (`$VERA_RUN_CONTROL/stop`, polled every 0.1 s, or SIGTERM on
Linux) or the `--timeout` deadline kills the CODESYS process tree (Windows `%SystemRoot%\System32\taskkill.exe /T /F
/PID`; elsewhere the process group) and ends `incomplete` `stopped` or `timeout` (for a runtime call with the first-connection hint); physical becomes `unknown` for a
download/start/stop/test already acting. After the call no process the tool started remains.
