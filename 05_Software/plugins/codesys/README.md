# codesys (official plugin)

Drives an installed CODESYS Development System 3.5 (SP19 up to below 3.6, standard distribution, Windows) for VERA.
Program: `codesys-tool` (`scripts/codesys_tool.py`, PEP 723, standard library only). Contract: spec
`.agentic/specs/REQ-DATA-8443e166.md`.

## Operations

| Operation | Risk | What it does |
|---|---|---|
| `capabilities` | safe | operations, risks, limits, the adapter script's SHA-256 |
| `discover` | safe | CODESYS installs under Program Files, the selected version and profile; starts nothing |
| `inspect --project F` | safe | objects, devices with device descriptions, libraries, applications of a copy |
| `import --project F --xml X [--replace]` | safe | PLCopen XML into a copy; every earlier object must remain |
| `export --project F` | safe | `export.xml` of the application; `notExported` lists what is missing |
| `build --project F [--application A]` | safe | build, diagnostics, boot application, `build.json` with hashes |
| `login --target T --build D --credential R` | device-read | scanned device, application state, boot CRC match; no download |
| `download --target T --build D --credential R` | device-write | full download of that build; the application stays stopped |
| `start` / `stop --target T --build D` | device-write | start only the build's application; stop |
| `test --target T --build D --plan P [--gvl G]` | device-write | a plc-testing prepared plan: per scenario cold reset and start, write inputs (never force), wait, read; `observations.json` |
| `release --target T` | safe | VERA's cleanup: state unknown, starts nothing |

Exit codes: 0 pass, 1 fail, 2 blocked, 3 incomplete or error. One JSON document on stdout; `result.json` and
`report.md` in the run folder.

## How CODESYS is driven

- Discovery reads `%ProgramFiles%/CODESYS <a.b.c.d>/CODESYS/` (`Common/CODESYS.exe`, `Profiles/*.profile.xml`,
  `ScriptLib`) without starting anything. `codesys/environment.json` pins `{format: 1, kind:
  "vera-codesys-environment", version, profile}`.
- Every call starts CODESYS once: `CODESYS.exe --profile="<profile>" --noUI --runscript="<run>/.work/vera_codesys.py"`.
  The script is `scripts/codesys_scripts/vera_codesys.py`; its SHA-256 is pinned in `codesys_support/__init__.py`
  and checked before every launch. The operation travels as JSON (`VERA_CODESYS_REQUEST`), never as code.
- The script first checks the scripting names it needs and refuses `api-incompatible` when one is missing.
- A CODESYS that has not finished its own installation is refused `installation-incomplete`.

## Runtime setup (the user, once)

1. In CODESYS: Device > Communication Settings > Add gateway (`Gateway-1`, localhost:1217), Scan Network, connect to
   the runtime once, trust its certificate and create the device user.
2. In VERA: the codesys plugin's Configuration, CODESYS device users: reference, username, password (CLI:
   `VERA_CODESYS_USERNAME_<REF>`, `VERA_CODESYS_PASSWORD_<REF>`). codesys-tool receives it on its input when a call
   names `--credential <ref>`; the agent can read it with `credential_get` when a task needs it.
3. `lab/resources.json`: a `codesys-runtime` entry with gateway, host, port and the scanned device name.

VERA never adds gateways (CODESYS would keep them in the user's settings), never creates device users and never
trusts certificates. Until step 1 is done, a runtime call ends at its deadline (`timeout`) because CODESYS 3.5.22.50
waits for the GUI on a first connection.

## Test runs for plc-testing

`test` runs only on a registry entry with `"injection": "simulated-io"` (a soft PLC without field I/O, declared by
the user) and refuses `injection-not-reserved` otherwise. It re-checks the prepared plan itself: `plan-stale` when an
application file it lists changed, `output-write` when a set tag is not a DI/AI/SW tag with an `%I`/`%M` address in
the application's own plc-tags.json (the plan's labels are not trusted). The observations name the build that ran;
that the build came from the prepared application is not checked. Tags are read and written
as `<gvl>.<tag>` (default `GVL_Resource`, the GVL that `import` makes from plc-engineering's resource globals).
Per scenario the script calls `reset` (cold) and `start`; a set uses `set_prepared_value` and
`write_prepared_values`, never `force_prepared_values`; a restart writes the last `%I` inputs again. Each finished
step goes to `progress.jsonl` first, so a stop or deadline keeps what was observed (`stopped`/`timeout`, the
running scenario `aborted`). The verdict is `plc-test-tool evaluate`'s; `test` ends with status `executed` (exit 0) when the plan ran. Polling
follows the sample timestamps as evaluate counts them.

## Proof status

- Engineering on a real CODESYS 3.5.22.50 (profile `CODESYS V3.5 SP22 Patch 5`, ScriptEngine 4.2.0.0, 2026-12-01):
  discover, inspect, build with boot application and `.crc`, export (TC6 2.00), import of plc-engineering's
  `plcopen.xml` with its configuration in CODESYS's own form, name conflicts and `--replace`.
- Runtime operations against the stand-in, which answers like the 3.5.22.50 online API (gateway by name, network scan,
  `upload_file` of the boot CRC, device user management). On the real install: the probes confirmed those members;
  `login` refuses `gateway-unknown` cleanly while no gateway is configured. The real cycle (login, download, start,
  stop) needs the setup above and runs in the opt-in test with `VERA_TEST_CODESYS_PROJECT`,
  `VERA_TEST_CODESYS_DEVICE`, `VERA_TEST_CODESYS_USER` and `VERA_TEST_CODESYS_PASSWORD`.
- `test` against the stand-in only. On the real 3.5.22.50 install the script's member check passed (`read_value`,
  `set_prepared_value`, `write_prepared_values`, `reset`, `ResetOption`) and the call ended at the gateway's network
  scan without a responding device; a real test cycle on a runtime is still open.
