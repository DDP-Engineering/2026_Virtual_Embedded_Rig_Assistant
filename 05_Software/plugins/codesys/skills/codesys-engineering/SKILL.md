---
name: codesys-engineering
description: How to use codesys-tool for CODESYS engineering - discover the installed CODESYS and its profile, inspect a project (objects, devices, device descriptions, libraries), import a PLCopen XML file such as plc-engineering's plcopen.xml, export to PLCopen XML and build with diagnostics. Use when the user asks to open, check, import into, export or compile a CODESYS project.
---
# codesys-engineering

codesys-tool starts the user's CODESYS without UI and only with the plugin's fixed adapter script. You never write
CODESYS or IronPython scripts; no option takes one. Every engineering call opens a copy of the project inside a new
run folder (`electrical-automation-results/<run-id>/project/`), so the user's `.project` file is never changed.

## 1 Find the environment first

- Run `codesys-tool discover`. It lists installs (`version`, `profiles`, `scripting`, `supported`) and the selected
  one; it starts nothing.
- `environment-ambiguous`: write `codesys/environment.json` with the user:
  `{"format": 1, "kind": "vera-codesys-environment", "version": "3.5.22.50", "profile": "CODESYS V3.5 SP22 Patch 5"}`
  (take both values from discover, never guess).
- `codesys-absent`, `version-unsupported` (outside 3.5.19 up to below 3.6), `scripting-unavailable`,
  `profile-missing`: tell the user; do not try other folders or OEM editions.
- `installation-incomplete` (or a `deferred-installation` warning): CODESYS has not finished installing; ask the
  user to start CODESYS once as administrator. Do not retry in a loop.

## 2 Engineering calls

- `inspect --project <file>.project`: objects with kind and path, devices with their device description
  (`type`, `id`, `version`, `available`), libraries, applications. A `device-description-missing` warning means build
  will refuse; the user installs that description in CODESYS.
- `import --project P --xml <run>/plcopen.xml`: adds the file's POUs, data types and global variable lists (a PLCopen
  configuration's global variables; its tasks come back as `task-not-imported` to set up in the Task Configuration) to
  the active application of a copy. `import-conflict` names objects that exist already; repeat with `--replace` only
  when the user agrees to replace exactly those. `object-lost` means CODESYS removed an earlier object: report it, never work around it.
  `unmapped` lists vendor data VERA leaves to CODESYS. The imported copy is `project.copy`; adopting it is the
  user's decision.
- `export --project P`: writes `export.xml`; `notExported` lists objects that are not in it.
- `build --project P [--application NAME]`: `diagnostics` with severity, object and position; on success
  `build.json` binds the saved copy and the boot application by SHA-256. Errors end `fail` `build-errors`.
  Quote diagnostics with their object and position.

## 3 What a build is not

A build is not a download, a test or a safety validation. To go online use the `codesys-runtime` skill, as separate
calls the user approves.
