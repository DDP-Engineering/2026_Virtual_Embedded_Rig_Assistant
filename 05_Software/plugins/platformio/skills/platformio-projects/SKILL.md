---
name: platformio-projects
description: Build, test and upload existing PlatformIO projects through checked operations - write the explicit request (project folder, environment, core folder, owned build folder), inspect platformio.ini and the effective environments offline, prepare packages once as a network step, build offline with hashed artifacts and versions, run native Unity tests on the host, build device tests only and take their verdict from a real Renode or HIL run of the same ELF, and upload through the verified ST-Link protocol with a reserved probe or with esptool over a serial port (ESP32). Use for any PlatformIO project in the workbench.
---

Use `run_program` with programs `platformio` and `platformio-upload`. Never ask for `pio` or `platformio` directly:
it is not offered. Never edit platformio.ini, a script or the code to make a build pass; report the diagnostics and
let the user decide.

## 1. The request

Write a JSON file in the workbench, for example `platformio/disco.json`:

```json
{"format": 1, "kind": "platformio-request",
 "project": "firmware/board demo", "environment": "disco",
 "core": "D:/pio-core", "buildDir": "build/pio/disco"}
```

- `environment` is required for every operation on an environment; never pick one yourself from `default_envs` -
  ask the user when the project has several.
- `core` is the PlatformIO core folder the user chose; `buildDir` a workbench-relative folder of its own (one per
  environment). Add `"tests": ["test_lines"]` for test-host/test-device and `"hostToolchain": "<folder with gcc>"`
  for a `native` environment.

## 2. Inspect first

`platformio inspect-project --request R` lists the parsed files with hashes, the environments and the findings;
`platformio inspect-environments --request R` shows each environment's effective options with the section they come
from, the resolved platform/board/framework/upload protocol and what is missing in the core folder. A finding such as
`extra-script` or `library-script` names a file and its SHA-256: show it to the user; only they decide to approve it,
by adding `{"file": ..., "sha256": ..., "reason": ...}` to `hooks`. Findings like `shell-flag`, `platform-packages`,
`upload-command`, `library-link`, `scons-variable` or `targets` are never approvable: the project must change.
Unity itself ships an SCons build script: after prepare-packages, every operation of a project with test suites
reports it as a `library-script` finding in `buildDir/libdeps/<env>/Unity/` (PlatformIO adds Unity to every build of
such a project); show it to the user and ask for that approval too.

## 3. Packages, build, size

- `platformio prepare-packages --request R` is the only network step (separate approval). Run it once per
  environment, with `"upload": true` in the request when the user wants to upload (it adds every uploader); afterwards builds and tests are offline and report `packages-missing` instead of downloading.
- `platformio build --request R` builds with explicit targets; the run folder holds firmware.elf/.bin with SHA-256,
  the effective options, the platform, package and library versions, the input hashes and build.log. A failed build
  cites the log lines; report them, do not fix the project yourself.
- `platformio artifacts --request R` reports the last build's outputs and memory use without building.
- `platformio size --build <build run>` shows flash and RAM use, the ELF sections and the bytes each library or object
  file adds (from the build's linker map); `--against <other build run>` lists what grew or shrank between two builds.
- `platformio boards --request R [--platform espressif32] [--filter s3]` lists the boards of the platforms installed in
  the core folder (id, MCU, clock, flash, RAM, frameworks, upload protocol): take the `board` id from it instead of
  guessing; the platform must have been prepared once.
- `platformio clean --request R` deletes only VERA's build folders inside buildDir.

## 4. Tests

- `platformio test-host --request R` (a native environment, named suites) runs the tests on this computer: pass only
  when every case passed; a skipped (IGNORE) case is `incomplete`, never a pass.
- A board that uploads with esptool (an ESP32): `platformio test-device --request R --port COM5` builds each suite,
  uploads it over the port and reads Unity's output there; the verdict is per case, as with test-host. The board keeps
  the last suite's firmware: say so, and upload the application again afterwards if the user wants it back.
- `platformio test-device --request R` (no port) only builds each suite's firmware (`incomplete`, `build-only`). Run that ELF on
  the renode plugin's profile (`renode-sim capture-uart`/`test`) or in a HIL plan (flash + serial capture), then
  `platformio test-run --test-device <run> --suite S --evidence <renode or HIL run>`: the verdict comes from that
  execution's Unity output, and virtual evidence is never presented as hardware evidence.

## 5. Upload

`platformio-upload upload --request R --build <build run> --probe <alias> --firmware-effect none|actuates` uploads
the owned build (protocol `stlink`) through the probe declared in `lab/resources.json`; VERA reserves the probe, so a
serial monitor, GDB session or HIL plan using it is BUSY.

An ESP32 environment (`upload_protocol` esptool, the espressif32 default) uploads over its serial port instead:
`platformio-upload upload --request R --build <build run> --port COM5 --firmware-effect none|actuates`. PlatformIO's
esptool writes the bootloader, partition table and firmware at the board's offsets; stop a capture holding the port
first (BUSY otherwise). Take the port from `serial list` (serial-monitor) and capture the boot log afterwards.
Leave `upload_protocol` unset for an ESP32: esptool is the platform's default, and setting it (even to esptool) makes
the platform require its OpenOCD package too. After any change to platformio.ini run prepare-packages again: a build
that needs a package it lacks ends with `packages-missing` naming it.

Ask the user for `--firmware-effect` and the probe or port; never guess one. Run prepare-packages once with
`"upload": true` before the first upload. After an upload the target's state is `unknown` until something checks it.
PlatformIO needs an exact platform release in platformio.ini (`platform = platformio/espressif32@6.13.0`, not
`espressif32`): inspect-project reports a bare name.
