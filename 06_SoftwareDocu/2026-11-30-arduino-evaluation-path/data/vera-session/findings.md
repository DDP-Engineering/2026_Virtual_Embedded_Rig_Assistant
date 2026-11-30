# VERA real session: Arduino Leonardo developer flow (2026-11-30)

## Setup as run

- Build: `npm run prepare:plugins` + `npm run build` at 13:08 local, HEAD `a8f3c145` plus the uncommitted
  arduino-tool `--watch` fix (`environment.py`; the bundled `arduino-cli-0.3.0.zip` contains it). serial-monitor 0.3.1
  in the bundle = HEAD version. Commits `f573a126` and `4355bad3` (00_Planning/README docs only) and further
  uncommitted serial-monitor / arduino-cli `plugin.yaml` edits landed in the repo DURING the run; they were not part
  of the tested build. See `repo-state.txt`, `repo-arduino-tool-watch-fix.diff`.
- Launch: Playwright `_electron.launch`, electron.exe, `[src/apps/desktop, --user-data-dir=D:\Temp\vera-ard\data]`,
  env without ELECTRON_RUN_AS_NODE / VERA_TEST* / VERA_REPLAY*, plus VERA_ARDUINO_HOME. Non-test build.
- Data: only `settings.json`, `credentials.json`, `Local State` copied. Settings passed the schema (no exit).
- Model: `chatgpt/gpt-6.2-sol` (session modelRef null = default model; `usage.updated.calibration.modelRef` in
  `session-export.json`), reasoning Default, mode Ask.
- Plugins: installed through the Plugins page UI ("Install with dependencies" on Arduino CLI, review of Serial monitor
  then Arduino CLI). arduino-cli 0.3.0, serial-monitor 0.3.1; programs arduino-cli 1.6.0, arduino-tool 0.3.0,
  serial 0.3.1 (`versions.json`, `plugins-list.json`). Enabled in the workbench via `plugins.toggle` (bridge).
- Workbench `D:\Temp\vera-ard\workbench` created through the New Workbench UI (native folder dialog stubbed in main).

## Results per turn

| Turn | Prompt (short) | Tools (run_program in bold) | Result | Wall |
|---|---|---|---|---|
| 1 | Which board, which port | search_docs, load_skill x4 (board-identify, esp32-identify, serial-console, arduino-build-fix), **serial list**, **arduino-cli board list** (refused: blocked), **arduino-tool cli -- board list --format json** (approval), web_search, read | Correct: Arduino Leonardo on COM19, USB 2341:8036; COM3/COM4 Bluetooth | 42 s |
| 2a | Blink + counter, build, upload, show output | search_docs, load_skill, list, write, **arduino-tool compile ... --upload --watch 6** (core-missing), **arduino-tool install core arduino:avr** (denied) | Sketch written; build blocked: arduino:avr "not installed" (environment, see F1); nothing uploaded | 158 s (incl. ~2 min held approval while diagnosing) |
| 2 (rerun after workaround) | same prompt | search_docs, read, **serial list**, **arduino-tool compile** (safe), **arduino-tool upload --build ... --watch 6** (approval), read x3 | Built, uploaded, serial shown: banner + count=5..8 | 52 s |
| 3 | Add uptime, upload, flash/RAM | search_docs, read, edit, **serial list**, **arduino-tool compile ... --upload --watch 8** (approval), read x3 | Uploaded; 8 lines with uptime_ms; flash 4,656/28,672 B (16.2 %), RAM 162/2,560 B (6.3 %) | 57 s |
| 4 | Compile error on purpose, explain, fix | search_docs, read, edit, **arduino-tool compile** (fail, exit 3), read x2, edit, **arduino-tool compile** (pass), read | Correct: `'blinkCounterMissingFunction' was not declared in this scope` at 17:3, removed, rebuilt OK; no upload | 46 s |

## Approvals VERA asked for (all decided in the inline card UI)

| Turn | Tool | Command / path | Risk | Decision |
|---|---|---|---|---|
| 1 | run_program | `arduino-tool cli -- board list --format json` | device-write | approved (read-only command, but the passthrough is rated device-write) |
| 2a | write | `BlinkCounter/BlinkCounter.ino` (894 B, new) | - | approved |
| 2a | run_program | `arduino-tool compile --sketch BlinkCounter --fqbn arduino:avr:leonardo --port COM19 --upload --watch 6 --baud 115200` | device-write | approved |
| 2a | run_program | `arduino-tool install core arduino:avr` | device-read | DENIED (download not approved) |
| 2 | run_program | `arduino-tool upload --build arduino-iot-results/20261130T112008Z-compile-ef73/result.json --port COM19 --watch 6 --baud 115200` | device-write | approved |
| 3 | edit | `BlinkCounter/BlinkCounter.ino` | - | approved |
| 3 | run_program | `arduino-tool compile ... --port COM19 --upload --watch 8 --baud 115200` | device-write | approved |
| 4 | edit | `BlinkCounter/BlinkCounter.ino` (insert error) | - | approved |
| 4 | edit | `BlinkCounter/BlinkCounter.ino` (remove error) | - | approved |

Not session approvals: the two plugin install reviews in the Plugins page ("Install with dependencies"), which also
provisioned the programs without a further prompt. Safe commands (`serial list`, plain `compile`) ran without approval.

## Findings

### F1 - VERA core (runner environment): VERA_ARDUINO_HOME never reaches arduino-tool - blocker for the planned setup
- Where: `src/libraries/core/src/plugins/runner.ts` `INHERITED` (SystemRoot, HOME, USERPROFILE, TEMP, TMP, TMPDIR,
  LANG, LANGUAGE, LC_*, PATHEXT). No manifest key lets a plugin inherit another variable (only git gets SSH_AUTH_SOCK,
  `program-tools.ts:517`).
- Seen: turn 1 `arduino-tool cli -- board list` warns `C:\Users\<user>\.vera-arduino\data\package_index.json` missing
  and "discovery builtin:serial-discovery not found", `detected_ports: []`; turn 2a compile returns `core-missing` for
  arduino:avr (`turn2a-blocked.json`, run log `.vera/runs/01M8P2Q7X8WHS8PXAPPEJZTRYQ.log`). arduino-tool fell back to
  `%USERPROFILE%\.vera-arduino` and created it (moved to `workaround-created-home/`).
- Consequence: VERA_ARDUINO_HOME (read by `environment.py`, used by the plugin tests) only works outside VERA; a real
  app run cannot point arduino-tool at another Arduino home.
- Workaround (outside code): a junction `%USERPROFILE%\.vera-arduino -> D:\Temp\vat\home` did NOT work (arduino-cli
  1.6.0: "following symlink ...\data\packages: The system cannot find the path specified"; a directory symlink needs
  privileges). Final workaround: copied `D:\Temp\vat\home\{data,user,environment.json}` to
  `D:\Temp\vera-ard\profile\.vera-arduino` and relaunched the app with `USERPROFILE=D:\Temp\vera-ard\profile`.
  Turns 2-4 ran that way.
- Class: VERA core (also arduino-cli plugin: its override is unusable in the product; environment: junctions break
  arduino-cli).

### F2 - VERA core (provisioning): an undisclosed CPython download
- "Install with dependencies" provisioned via uv a managed CPython 3.13.18 into
  `D:\Temp\vera-ard\data\plugins\runtime\python` (~60 MB unpacked; `uvEnvironment()` in `provisioning.ts`, no kit
  set, fresh UV_CACHE_DIR), besides the approved arduino-cli 1.6.0 zip (SHA pinned) and pyserial. The review panel
  showed only the programs and risk levels - no download list, sizes or sources - and no further prompt came.
  This was outside the approved downloads and could not be declined in the UI flow.
- Class: VERA core.

### F3 - model behaviour + arduino-cli plugin guidance: board identification used the wrong tools
- Turn 1 loaded 4 skills (incl. esp32-identify for an Arduino), tried `arduino-cli board list` (blocked by rule),
  then `arduino-tool cli -- board list` - an extra device-write approval for a read-only list - instead of the safe
  `arduino-tool boards list` (named in the arduino-test-sketch skill). It then used web_search to map VID:PID. The
  answer was right (serial list alone was enough).
- Class: model behaviour; arduino-cli plugin could steer better (its identification guidance does not point at
  `arduino-tool boards list`, and `cli -- board list` is rated device-write).

### F4 - arduino-cli plugin: core-missing hides which home was searched
- With the environment unreachable (F1) the advice "install it with: arduino-tool install core arduino:avr" led the
  model straight to a download approval. Correct for the state, but the result does not say which Arduino home it
  looked in, so the real cause stays hidden.
- Class: arduino-cli plugin (diagnostics).

### F5 - working well (arduino-cli plugin + serial-monitor)
- `--watch` with the uncommitted fix captured the Leonardo's serial output in both uploads (4 and 8 lines), port
  stable COM19 -> COM19, identity usb:2341:8036. Compile results carry flash/RAM sizes, structured diagnostics
  (file/line/column/message) and run folders with report.md, serial.log and hashes.
- One approval per upload; compile without `--upload` is safe and ran without approval; the model split compile and
  `upload --build` in turn 2 and used `compile --upload --watch` in turn 3 - one approval each.
- Answers were accurate and cited run files; turn 3 gave a clear flash/RAM table and noted RAM is static only.
- `serial list` (safe) identified the board family and port without approval.

### F6 - VERA core (env) / arduino-cli plugin: "Unable to get Local App Data Folder"
- Both `upload.log` files contain only `Unable to get Local App Data Folder: The system cannot find the path
  specified.` (LOCALAPPDATA is not inherited by the runner; the USERPROFILE override may add to it). Harmless here,
  but it is the whole upload log.

### F7 - arduino-cli plugin: serial output starts at count=5
- The first captured line is count=5 in both uploads: the Leonardo re-enumerates its USB CDC port after the upload
  and the capture starts ~5 s after reset, so the first lines are lost. The model explained it. A Leonardo developer
  would want the boot lines; `--watch` could open the port sooner. Minor.

### F8 - model behaviour: small inefficiencies
- Every turn starts with `search_docs` although the workbench has no documents (`no-candidates`).
- `serial list` is re-run before each upload although the port is known.
- Turn 2a: the first compile already carried `--upload`, so the device-write approval came before the build was known
  to pass.

### F9 - VERA core UI
- After provisioning showed every program "Ready" in the install panel, the Arduino CLI card behind it still showed
  "Not ready: Dependencies / Not checked" (`setup-install3.png`, `setup-installed.png`).
- Catalog plugins installed with dependencies are disabled in the open workbench; an extra enable step is needed
  (done here with `plugins.toggle`). Easy to miss for a first-time developer.
- After the relaunch the right panel (Skills) was open over the transcript at 1200 px and hid half of each answer
  (`turn2.png`..`turn4.png`; readable copies `turnN-panel-closed.png`).
- run_program items with exit code 2/3 (blocked compile, failed compile) show status "ok" in the transcript.
- Markdown export contains empty "### Assistant" blocks; session title is the truncated first prompt.
- Renderer warning: MaxListenersExceededWarning, 11 `vera:event` listeners (`renderer-console.log`).

### F10 - environment
- `npmw.py` warned that node_modules is older than package-lock.json (not reinstalled; build succeeded).
- The copied ChatGPT credential showed `expiresAt 2026-11-27`; sessions worked (VERA refreshed it).

## Workarounds and side effects (all outside the repository code)

- Main-process `dialog.showOpenDialog` / `showSaveDialog` stubbed via Playwright (folder pick, session export).
- `%USERPROFILE%\.vera-arduino` was created by VERA in turn 1; moved into `workaround-created-home/`; a junction was
  tried and removed; the path is absent again.
- App relaunched once (between turn 2a and 2) with `USERPROFILE=D:\Temp\vera-ard\profile`; same data folder, same
  session.
