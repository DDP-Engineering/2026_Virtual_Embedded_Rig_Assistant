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
| `login --target T --build D` | device-read | device name, application state and identity; no download |
| `download --target T --build D` | device-write | full download of that build; the application stays stopped |
| `start` / `stop --target T --build D` | device-write | start only the build's application; stop |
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

## Proof status

- Engineering on a real CODESYS 3.5.22.50 (profile `CODESYS V3.5 SP22 Patch 5`, ScriptEngine 4.2.0.0, 2026-12-01),
  on a scratch project with a CODESYS Control Win V3 x64 device: discover, inspect, build with boot application
  (`.app` and `.crc`), export (CODESYS writes PLCopen TC6 2.00), import of plc-engineering's `plcopen.xml` (its POUs,
  data types and the configuration's global variables as `GVL_Resource` are imported, every earlier object kept, the
  task reported as `task-not-imported`) and a build of the imported copy without diagnostics, name conflicts and
  `--replace`.
- Runtime operations (login, download, start, stop) are proven only against the stand-in
  (`05_Software/tests/support/fake-codesys/`). On CODESYS 3.5.22.50 they refuse `api-incompatible` before connecting:
  its scripting has no device name and no application identity for the binding, `online.gateways` is empty without a
  configured gateway, and CODESYS Control 3.5.22 wants a device user that this plugin cannot supply.
