# Environment guide

## Toolchain

[02_Tools/environment/toolchain.json](../../02_Tools/environment/toolchain.json) defines the repository toolchain. [02_Tools/README.md](../../02_Tools/README.md) documents every tool script.

- The machine supplies Python 3.11.4 or newer and Git. Everything else installs inside the repository.
- Node.js 24.24.0 is pinned by version and SHA-256 and lives in `02_Tools/runtime/` (git-ignored). `05_Software/package.json` requires Node `>=24 <25`.
- npm dependencies are pinned exactly in `05_Software/package.json` and its lockfile. Among them: Electron 45.8.3, electron-builder 26.18.1, electron-vite 6.0.0, TypeScript 7.1.2 (native compiler; tooling parses through `typescript/sync`), Vitest 5.1.2, Playwright 1.66.1, Biome 2.5.15, esbuild 0.28.2, better-sqlite3 13.2.0 and node-pty 1.1.0. Chat image preparation uses sharp 0.35.6 with the host-native image libraries already staged for the desktop.
- The packaging dependency chain uses a scoped `tar` 8.2.3 override. Electron rebuild uses
  `node-gyp` 13.2.0, which supports the `tar` 8 extraction API.
- Managed plugin Python uses the pinned uv 0.13.17 (`05_Software/src/uv/uv-manifest.json`). `npm run prepare:uv` fetches and verifies it.
- Local embedding assets are pinned in `src/models/<model-id>/model-manifest.json`. `npm run prepare:model` verifies BGE and E5 and fetches missing assets. `-- --offline` verifies the cache without downloading. Both models and their MIT notices ship in every Windows/Linux package. Installed model inference reads each manifest and its assets from the same directory under `resources/models/`. Delivery verification reads archive members with full 7-Zip.

## Setup

Run the setup script from the repository root: `python 02_Tools/environment/setup.py` (Ubuntu: `python3`). It downloads the verified pinned Node.js, runs `npm ci` in `05_Software` with the npm and Electron caches in `02_Tools/cache/` and checks the Ubuntu system libraries (Electron runtime libraries, native build tools, `xvfb`). It never installs system packages; it prints the `sudo apt install` line for missing ones. Linux source setup also needs `build-essential`, because npm compiles the pinned node-pty module there.

`npm ci` installs the pinned Electron binary through `install-electron`. `allowScripts` in `05_Software/package.json` permits the install scripts of the pinned esbuild and node-pty and denies those of better-sqlite3, onnxruntime-node, protobufjs and electron-winstaller, which use their platform prebuilds.

Desktop browser runtime acceptance uses the official Chrome for Testing archive pinned by
`main/browser/release.ts`. Provide the absolute archive path as `VERA_TEST_BROWSER_ARCHIVE`
and run `npm run test:e2e -- browser-runtime.spec.ts` on the host. Use
`VERA_BROWSER_PACKAGED_APP` to exercise the unpacked executable of an instrumented package
and `VERA_BROWSER_EVIDENCE` for an optional JSON receipt in owned scratch. On Ubuntu the
Chromium process requires a graphical session, system libraries and a working OS sandbox.
The instrumented build uses controlled upstream responses through the same
browser proxy and settings gates as production.

Native `browser-agent.spec.ts` exercises the Desktop replay gateway and browser tools using the same
archive, isolated Chromium and granted-origin proxy. The browser fixture grants the test origin through
Desktop main. `VERA_BROWSER_AGENT_EVIDENCE` optionally writes the focused acceptance receipt.

Native `browser-controls.spec.ts` drives the real Web access settings and Chat
controls with replay. It reuses `VERA_TEST_BROWSER_ARCHIVE`,
`VERA_BROWSER_PACKAGED_APP` and `VERA_BROWSER_EVIDENCE` from runtime acceptance.
Provisioning, grants and navigation use the instrumented Desktop network fixture.
On WSL2, record the platform and use Xvfb with Chromium sandboxing enabled.

Install the pinned Playwright Chromium once with `npx playwright install chromium` from `05_Software` before browser acceptance.

Profile-backed terminal chat runs the matching packaged or built Electron main process. It can start without a Desktop window and uses headless Ozone on Linux without a display. Desktop safeStorage owns saved provider credentials. Terminal subscription sign-in uses the Desktop system browser and provider callback on port 1455. Native tests use isolated profiles and synthetic provider transport. The console host recognizes an interactive bare invocation; workbench sessions expose slash commands and an F2 decision editor.

## Configuration and services

`05_Software` holds the npm workspaces and the Biome, TypeScript, Vitest and Playwright configuration. [aegis.toml](../aegis.toml) supplies the workflow commands (`test`, `test_impacted`, `lint`, `typecheck`, `i18n`, `help`) with `workdir = "05_Software"`. `check --run` runs lint, typecheck, i18n and help.

Build-time settings, read by the desktop Vite configuration:

| Variable | Effect |
|---|---|
| `VERA_TEST=1` | Instrumented build. It compiles in the test seams: `VERA_TEST_DIALOG_PATH` (folder picker), `VERA_REPLAY_DIR` and `VERA_REPLAY_DELAY_MS` (deterministic replay), `VERA_TEST_ALLOW_WRITES`, `VERA_TEST_CHATGPT`, `VERA_TEST_CATALOG_KEY` (PEM text read at run time, so e2e signs a loopback catalog with a throwaway key) and `VERA_TEST_QUIT_QUESTION=1` (a test build asks before a quit that stops work only with it, because the suites close VERA with work open). Release builds omit every seam. |
| `VERA_SESSION_PERF=1` | With `VERA_TEST=1`, compiles in the session performance probes. |
| `VERA_BUILD_ROOT` | Optional absolute output folder; the default is `src/apps/desktop/out`. |
| `VERA_UPDATE_URL` | Fixed update feed of the build. Release requires HTTPS. |
| `VERA_APT_KEY` | Linux `delivery:vera` only: the GnuPG secret key that signs the apt repository next to the deb. Unset, there is none. |
| `VERA_PLUGIN_CATALOG_URL` | Default remote plugin catalog folder; empty by default. |
| `VERA_PLUGIN_CATALOG_KEY` | PEM path that replaces the pinned public key `02_Tools/release/catalog-signing-key.pub.pem`. |
| `VERA_VC_REDIST_DIR` | Source folder of the Microsoft runtime DLLs for `prepare:windows-runtime`; without it they come from the pinned Microsoft setup program. |

The catalog signing private key lives outside the repository ([catalog release](../../02_Tools/release/catalog-release.md)); tests never use it.

Offline dependency kits: `npm run vera -- catalog kit --source plugins --platform <windows-x64|linux-x64> --out ../07_Delivery/kit-<platform>` needs the network and the pinned uv. Build each kit on its own platform, because source-only packages with compiled code are built during the kit build. `--pack <id>,...` builds a smaller kit for chosen packs. `07_Delivery/kit-*` is git-ignored. The setting `plugins.kit` points provisioning at one kit folder or a list of up to eight.

Stored formats: every format is version 1 during development and any other version is invalid data (root AGENTS.md). Current-format fixtures live in `05_Software/tests/fixtures/app-data/`. Project metadata lives under `<workbench>/.vera`; test workbenches are created in the current form.

Automated tests use loopback fixtures and replay. Starting a model download in Settings > Dictation
reaches fixed Hugging Face artifact hosts. Focused model tests stream local synthetic files.
Live provider checks run through the manual commands marked below. The provider catalog epic's no-account ruling substitutes documented configuration and scripted transport for authenticated smokes on its presets. MiniMax M Plan quota checks use a mocked HTTPS transport and saved credential fixtures; no live plan key is required. Native OpenAI rate-limit checks drive the pinned Responses SSE path with mocked HTTP headers and real host credential transactions.

## Readiness checks

- New machine or new clone: `python 02_Tools/environment/setup.py --check` (Ubuntu: `python3`). It prints missing Ubuntu packages.
- A fresh clone has no built `dist`, no pinned uv and no model assets (all git-ignored). Run `npm run typecheck`, `npm run prepare:uv` and `npm run prepare:model` as the suites you run need them.
- Several suites in `tests/integration` and `tests/plugins` import `@vera/core` and `@vera/shared` through their built `dist`. Run `npm run typecheck` (`tsc -b`) after changing shared or core and before those suites.
- Plugin suites run helper scripts on Python 3.11 or newer: `VERA_TEST_PYTHON` when set, else `python` on Windows and `python3` elsewhere. See Verification for its packages.
- Before browser acceptance, the Playwright Chromium runtime must be installed (Setup).

## Build and run

Run every command from `05_Software`. When Node is not on PATH, prefix it with the wrapper: `python ../02_Tools/environment/npmw.py npm run <script>` (also `npx` and `node`). The wrapper runs the pinned toolchain whatever is on PATH and warns when `05_Software/node_modules` is missing or older than `package-lock.json`.

| Command | Use |
|---|---|
| `npm run dev` | Electron main, sandboxed preload and React renderer with loopback Vite on 127.0.0.1:5173 (strict port); `VERA_RENDERER_PORT` selects another strict port. |
| `VITE_API=mock npm run dev:renderer` | Browser renderer only, with simulated data, through the same Vite configuration. |
| `npm run build` | Emits main ESM, sandboxed preload CommonJS and renderer assets into `src/apps/desktop/out`. Production uses the confined `vera://app` origin. |
| `npm run build:cli` | Bundles the `vera` entry, terminal chat, shared CLI session host and workers with the pinned esbuild. |
| `npm run vera -- <args>` | Builds the CLI, then runs it, for example `vera run`, `vera catalog check`, `vera catalog build`, `vera plugin install`. See [headless CLI](../knowledge/headless-cli.md). |
| `npm run format` | Biome formatting and safe fixes, for `05_Software` and the `02_Tools` script folders. |
| `npm run help:shortcuts` | Regenerates `help/<lang>/shortcuts.md` from the shortcut registry. |
| `npm run prepare:plugins` | Builds the official plugins into the bundled catalog release in `07_Delivery/plugins/` (git-ignored). |
| `npm run prepare:windows-runtime` | Windows only. Copies the pinned Microsoft VC++ DLLs, checking hashes and the Microsoft signature. |
| `npm run package` / `npm run package:test` | Host x64 release or instrumented build: NSIS and portable ZIP on Windows, AppImage and deb on Linux. Needs a native host of that platform. See [native packaging](../knowledge/native-packaging.md). |
| `npm run delivery:vera`, `delivery:plugins`, `delivery:plugin-deps`, `delivery:components`, `delivery:verify`, `delivery:release` | Collect, verify and publish checksummed deliveries in `07_Delivery/vera-<version>/`; the apt repository check needs `gpgv` (Git for Windows ships one). See [delivery parts](../knowledge/delivery-parts.md). |

Clean, offline Windows execution and real VC++ self-containment are required before a final release and are not established on the development host. The offline Windows probe needs network isolation and a machine that permits unsigned executables; a Smart App Control refusal is a failed environment probe. The Linux offline probe runs in an isolated VM.

## Verification

[Verification policy](../../02_Tools/verification-policy.md) rules: a ticket runs the smallest sufficient tests for the changed behavior and its immediate consumers, plus the static checks. Complete suites run once per milestone and before a release, on Windows and Ubuntu 24.04 (WSL2 accepted). Static checks are not test results. Per-component test files are named in each [knowledge page](../knowledge/) and in the [test inventory](../../05_Software/tests/README.md); this section holds only what is common.

- Desktop Files Git fixtures use Git 2.40+ from the system installation. They create disposable local repos and run without network or credentials. The native Git tab scenario uses bundled replay to check a scrollable Chat transcript alongside TXT/PDF, comparison and history tabs. See [Files Git status](../knowledge/files-git-status.md).
- The native `import-chats.spec.ts` uses disposable directories as `CLAUDE_CONFIG_DIR` and `CODEX_HOME`. It covers a separate destination, per-chat failures and a repeat import without accessing real histories or providers.
- Typed Wireshark replay uses an externally discovered TShark and local fixtures. Set
  `VERA_REQUIRE_TSHARK=1` for acceptance to make a missing executable fail the focused check.
  The saved capture comparison case uses independent offline PCAPNG fixtures with planted
  differences, shared stream context and interface drop counters.
  Set `VERA_COMPARISON_EVIDENCE` to an existing folder to retain its JSON and Markdown.
- Capture-file replay also needs Capinfos, Editcap and Mergecap. It compares verified output
  packets and lineage against independent fixtures, including synthetic comments and secrets,
  and exercises both successful publication and cancellation.
- Hexdump replay needs Text2pcap and TShark. Independent firmware and UART fixtures verify native
  readback, exact bytes, timestamp origin, source hashes and grouped provenance publication.
- Native Wireshark replay compares saved synthetic captures against field, statistics and follow
  output. Networking profile replay uses `networking.pcapng` and reports frame references, observed
  limits and the compact rendering. Media profile replay uses the independent `media-*.pcapng` fixtures
  and verifies exact native Desktop launch preparation without starting the viewer. Set
  `VERA_TEST_EVIDENCE_DIR` to a local directory to keep the Windows media replay receipt.
  The focused checks use saved capture files.
- Automotive Ethernet replay covers the independent `automotive.pcapng` and optionally the
  published SOME/IP protocol samples in `VERA_WIRESHARK_AUTOMOTIVE_SAMPLES`. The native
  replay requires TShark on the host and uses saved captures only.
- `wireshark-frame.spec.ts` uses `VERA_WIRESHARK_ACCEPTANCE` with the absolute native Windows Wireshark installation directory. It opens cited saved frames in Wireshark and reads its packet details and display filter through Windows UI Automation.

### Commands

| Command | Use |
|---|---|
| `npm run lint`, `typecheck`, `check:i18n`, `check:help`, `check:release-notes`, `check:plugin-catalogue` | Static checks: Biome, `tsc -b`, the en/ro/de/fr catalog audit, the help page audit, the release notes audit and the comparison of the committed plugin catalogue page with the plugin manifests. Run them for every ticket. |
| `npx vitest run <test files>` | Focused tests; the AEGIS `test_impacted` command. `--project <name>` selects one Vitest project. |
| `npm test` | Every Vitest project except `plugins`: workspace unit and component tests, then `tooling`, `integration` and `packaging`. |
| `npm run test:plugins` | `tests/plugins`, one suite per official plugin. Run it for a change to a plugin or to the plugin system, and before a delivery. |
| `npm run test:coverage` | `npm test` with V8 coverage in `coverage/`. |
| `npm run verify` | lint, typecheck, check:i18n, check:help, check:release-notes, check:plugin-catalogue and `npm test`. Milestone gate. |
| `npm run verify:all` | `verify` plus `test:plugins`. The milestone gate also adds the complete e2e suite, the CLI regressions and strict AEGIS. |
| `npm run test:e2e [-- <spec> <Playwright args>]` | Playwright acceptance: sandboxed native Electron and Chromium against the mock renderer. |
| `npm run eval:retrieval` | Retrieval evaluation on the frozen corpus with the real local CPU worker, persisted search and fixed recall floors. See [document search](../knowledge/document-search.md). |
| `npm run eval:wireshark` | Frozen capture cases with native TShark, deterministic gateway replay and bounded model probes. See [Wireshark evaluation](../../05_Software/evaluators/wireshark/README.md). |
| `npm run eval:performance -- run\|calibrate\|compare` | Saved-session performance on an isolated instrumented build. See [session performance](../../05_Software/evaluators/performance/README.md). |
| `npm run smoke:package -- --artifact <built native release>` | Release smoke on an already built artifact. See [release smoke](../knowledge/release-smoke.md). |
| `npm run smoke:live -- --provider <openai\|custom:slug> [--data <userData>]` | Manual. Builds release and runs the four-step real-provider test through the stored credentials. It may send real requests. It exits non-zero when a required step is incomplete. |
| `node tests/packaging/probe-upgrade.mjs <owned scratch folder>` | Update probe. Builds local instrumented artifacts and installs vN, then vN+1; it checks the SHA-512 refusal of a corrupt hash and turn/approval deferral, and publishes nothing. It does not check that settings, history or recovery survive an update. |
| `npm run make:demo-pdfs`, `node tests/support/make-office-fixtures.mjs` | Regenerate the fictional board PDFs and the committed office fixtures. |

There is no upgrade-safety suite, because every stored format is version 1.

### Test layers

| Layer | Where | Vitest project |
|---|---|---|
| Unit and component | beside the code in `src/libraries/*` and `src/apps/*`; renderer tests use jsdom and the mock API | `@vera/shared`, `core`, `core-resources` (heavy suites), `cli`, `desktop` |
| Tooling | `tests/tooling/` | `tooling` |
| Integration | `tests/integration/` | `integration` |
| Packaging | `tests/packaging/` | `packaging` |
| Plugins | `tests/plugins/<name>.test.ts` | `plugins` |
| End-to-end | `tests/e2e/*.spec.ts` | Playwright |

### Rules and limits common to all suites

- Vitest installs a non-loopback fetch and socket guard (`tests/support/network-setup.ts`) before application modules. It covers the test process only; child processes (Python helpers, uv, Git) get loopback endpoints from their tests. E2e specs install `tests/e2e/network-guard.ts` in the app's main process, block non-loopback traffic (Chromium sessions, also those the app creates later, the main process's `fetch` and Node sockets), keep Chromium sandboxing and use temporary `userData`.
- Fixtures are fictional. Tests copy them and never change them in place.
- A tool-gated case without its program reports a named skip, `skips <suite>: <reason>` (`tests/support/skip-marker.ts`).
- Runtime, session and UI suites use deterministic replay and loopback transports. Focused dictation
  acceptance opts in with VERA_DICTATION_MODEL_ROOT to exercise verified Whisper download responses,
  the local worker, sandboxed capture from fixture audio, draft insertion and cancellation.
  VERA_DICTATION_PACKAGED_APP selects the unpacked executable from the platform package. Real subscription sign-in, live web providers and live
  supplier keys are separate manual checks.
- No test reaches real hardware. Boards, probes, instruments, adapters and meters are simulated by stand-ins; real-device acceptance is pending for every hardware plugin.
- Linux in WSL2 is Linux execution. It is not native Ubuntu acceptance; say which one a result comes from. linux-arm64 execution is not established.
- Some cases run on one platform only: SIGTERM stop branches, the `script` PTY cases of the CLI and POSIX file symlinks run on Linux; junction and case-alias cases and LTspice run on Windows.
- `tests/integration/commands.test.ts` runs its Windows probe only where PowerShell 7 (`pwsh`) is installed; Windows PowerShell 5.1 drops double quotes from native arguments.
- Vitest runs at most four workers. `tooling`, `integration`, `packaging` and `plugins` run one file at a time, because they share CLI and build outputs. Stop the normal app and other builds or suites during `eval:performance` measurements.
- Keep original logs, receipts and screenshots in the git-ignored `05_Software/test-outputs/` or in a task-owned scratch folder, never in the repository.

### E2e

- `test:e2e` runs `tests/support/test-e2e.mjs`. It sets `VERA_TEST=1` unless the variable is already set, builds or reuses the desktop test build, then runs the `@parallel-browser` specs with two workers and the remaining specs with one. Linux runs under `xvfb-run -a`.
- `-- --browser-only` and `-- --serial-only` select one lane. The browser lane needs no desktop build. A failing lane stops the run, so run the lanes apart to see both.
- Native specs need a build made with `VERA_TEST=1`. A build made with another value compiles the seams out, and workbench creation in the specs then waits until its timeout.
- Activity uses focused `background-sessions.spec.ts` and `session-question.spec.ts` replay for keyboard
  access, unread replies with native delivery disabled, guarded navigation and pending owner focus. The
  plan decision case also checks routing across workbenches, a configured-hidden Plan tab and plan clearing.
- Notification preferences use `notification-settings.spec.ts` for keyboard, draft and locale checks.
  The focused `validated settings update survives an application restart` case in `shell.spec.ts`
  exercises confirmed preferences across an Electron process restart.
- The e2e build rewrites `src/apps/desktop/out`, which `npm run dev` also uses. Stop the development app before native e2e. Restart it afterwards with `VERA_TEST=0`.
- Traces, videos and screenshots are off. The output is a temporary system folder that the cleanup reporter removes, also after failures; read errors from the console. Replacing the reporters from the command line can bypass the cleanup.
- Browser mock states are seeded through URL parameters such as `?mock=chat`.
- Native `session-delegation.spec.ts` runs replay launch, reasoning, independent parent work and
  result use, linked transcripts, Stop, missed notification recovery and restart. Set the optional
  `VERA_DELEGATION_PROOF_DIR` to an existing owned folder to keep the two UI captures.
- Optional outputs: `VERA_E2E_EVIDENCE_DIR` (ingest diagnostics on failure), `VERA_NAV_SCREENSHOT` and `VERA_PDF_SCREENSHOT` (screenshot path prefixes), `VERA_COMMAND_PREFIXES_EVIDENCE_DIR`, `VERA_ADDITIONAL_FOLDERS_EVIDENCE_DIR`, `VERA_TERMINAL_EVIDENCE_DIR` and `VERA_PROGRAM_BYPASS_EVIDENCE_DIR` (native receipts). `VERA_TERMINAL_APP` points the terminal spec at an extracted packaged binary.

### Plugin suites

- Default runs need no network, no uv and no hardware. They use fakes and stand-ins under `tests/fixtures/<plugin>/` and `tests/support/`. [Official plugins](../knowledge/official-plugins.md) names each plugin's fixtures.
- The helper Python needs `paho-mqtt==2.1.0`, `cryptography`, `asyncssh==2.24.1`, `flatbuffers==25.12.19`, `PyYAML==6.0.3`, `pymodbus==3.16.2`, `pyserial==3.5` (the modbus suite; its RTU cases replace pyserial with `tests/fixtures/modbus/fake-serial`) and `asyncua==2.1.0` (the opcua suite, which also runs its own test server). On Windows it also needs pip: several suites build `.exe` launchers with pip's vendored distlib. An isolated environment can live at `02_Tools/runtime/test-python`.
- `git` must be on PATH (Git 2.40 or newer for the git suite).
- `VERA_TEST_EVIDENCE_DIR` keeps original argv, output, events and approvals of replay runs. `VERA_CLI_EVIDENCE_DIR` does the same for CLI process tests.
- The raspberry-pi-linux SSH block needs a Linux shell with `/usr/bin/python3`: the host on Linux, the default WSL distribution on Windows. It connects only to 127.0.0.1 and removes its temporary home and user unit. `VERA_TEST_PI_REMOTE=none` skips it.
- Suites that find an installed vendor tool use it and otherwise skip those cases with a console note: KiCad 10, TShark and STM32CubeProgrammer (output texts asserted only on 2.23.0).
- zephyr and platformio run only their package and rule tests unless `VERA_ZEPHYR_PYTHON` or `VERA_PIO_PYTHON` names a Python 3.12 with the helper's pinned PEP 723 dependencies. Zephyr builds need a short `TEMP` path on Windows (MAX_PATH).
- LTspice never runs from a test without `-b`, and never with a fresh `-ini` file, because it then waits on a prompt.

Opt-in variables enable cases that use a real tool. Without them those cases are skipped.

| Variable | Enables |
|---|---|
| `VERA_EFUSE_UV`, `VERA_CAN_UV`, `VERA_SCPI_UV`, `VERA_LABVAL_UV`, `VERA_ELEC_UV`, `VERA_KICAD_UV`, `VERA_PARTS_UV`, `VERA_MCU_UV`, `VERA_NGSPICE_UV` | Provisioning through a real uv. Most reach PyPI or download uv's managed CPython. eFuse burns stay virtual (`--virt`); `VERA_EFUSE_SCRATCH` selects its scratch folder. `VERA_SCPI_PYTHON_SEED` names a uv Python folder to copy in. `VERA_NGSPICE_ARCHIVE` names the official `ngspice-47_64.7z`. |
| `VERA_BINUTILS_ARCHIVES`, `VERA_PROBE_RS_ARCHIVES`, `VERA_SIGROK_ARCHIVES` | Real x64 extraction and probes from locally prepared official archives, with no test network. |
| `VERA_TEST_NGSPICE`, `VERA_TEST_LTSPICE` | Real-engine cases with the named ngspice engine or the user's `LTspice.exe` (26 or newer, Windows). |
| `VERA_TEST_FREECAD`, `VERA_TEST_FREECAD_WINDOW=1` | freecad: the path of a `freecadcmd` (1.1 or 26.3) for the cases with the real FreeCAD; with the second one also the cases that open its window, in a temporary user folder. |
| `VERA_TEST_CODESYS_PROJECT` | The codesys real-install case: a real CODESYS project (Control Win V3 x64 device, a task, PLC_PRG) for the CODESYS 3.5.19+ installed under Program Files (Windows); engineering calls only, nothing goes online. The default codesys cases use the CODESYS.exe stand-in, built with pip's distlib launcher. |
| `VERA_TEST_UV`, `VERA_TEST_KICAD_GUI`, `VERA_TEST_KICAD_CLI` | kicad-layout: the uv to use; PCB editor cases that open real KiCad 10 windows (KiCad's API enabled, no other KiCad window open); the `kicad-cli` path. |
| `VERA_RENODE_REAL`, `VERA_ZEPHYR_REAL`, `VERA_ZEPHYR_REAL_CLI`, `VERA_PIO_REAL`, `VERA_PIO_REAL_GCC` | Real Renode 1.17.0; a prepared west workspace with the Zephyr SDK; the real STM32_Programmer_CLI (no board); a prepared PlatformIO core with libraries; a host gcc for native tests. |
| `VERA_GDB_ORACLE_PYTHON`, `VERA_GDB_REAL_GDB`, `VERA_GDB_REAL_OPENOCD` | A Python with pyelftools 0.32 as oracle; a real arm-none-eabi-gdb 12 or newer against the fake target; a real OpenOCD 0.12 or newer that stops at the missing adapter. |
| `VERA_POWER_REAL_PYTHON`, `VERA_TEST_BLE_PYTHON`, `VERA_TEST_WOKWI_CLI` | A Python with pyjoulescope_driver 2.5.5 (no device); a Python with bleak 3.1.0 for one real scan, never a connection; the real wokwi-cli 0.29.1 for offline checks. |
| `VERA_TSHARK_LIVE_INTERFACE` | A bounded live capture of self-sent UDP on the loopback interface. The default live-capture step is denied. |
| `VERA_DUMPCAP_TEST_BINARY`, `VERA_DUMPCAP_TEST_TSHARK`, `VERA_DUMPCAP_TEST_INTERFACE` | Dumpcap-only enables discovery. All three enable short and rolling PCAPNG with synthetic UDP on an isolated loopback. |

## Platform details

- Target platforms are Windows x64 and Linux x64. Windows and Ubuntu use separate Node distributions and native npm dependencies. Share sources and lockfile; keep a separate `node_modules` per platform.
- Core storage tests run the pinned real better-sqlite3 addon against temporary databases.
- Linux: e2e runs through `xvfb-run`, and so does `tests/integration/system-network.test.ts`, the one Vitest file that starts Electron as an app. Maximize, restore and persisted-position checks need a real window manager on that display; WSLg alone does not provide it. `VERA_E2E_SESSION_WRAPPER` names an executable that starts the manager, runs the argv it receives and cleans up; `test:e2e` invokes it inside `xvfb-run`. Use a short `TMPDIR` for the Electron singleton sockets.
- Linux checks from a Windows host run in a WSL2 Ubuntu 24.04 clone of the repository, prepared with `setup.py` there. Do not copy working files from the NTFS mount without restoring file modes: NTFS reports every file as executable.
- Windows: POSIX file symlink cases need a privilege the development host lacks, so they run on Linux.
- On the development workstation PowerShell runs in Constrained Language Mode: .NET method calls fail in scripts. Edit files with an editor tool or a short Python script.
- The repository enforces LF line endings (`.gitattributes`). Python text-mode writes on Windows produce CRLF; pass `newline="\n"`.
- Portable mode: an executable-adjacent `vera.portable` selects adjacent data before readiness. Installed launches accept `--user-data-dir` for isolation.

## Authoritative references

- [Tools and setup](../../02_Tools/README.md)
- [Toolchain pins](../../02_Tools/environment/toolchain.json)
- [Verification and handover policy](../../02_Tools/verification-policy.md)
- [AEGIS commands and layout](../aegis.toml)
- [Software README](../../05_Software/README.md): commands and source layout
- [Test inventory](../../05_Software/tests/README.md): test folders, execution cost, e2e runner
- [Software tooling](../knowledge/software-tooling.md), [native packaging](../knowledge/native-packaging.md), [delivery parts](../knowledge/delivery-parts.md), [updates](../knowledge/updates.md), [release smoke](../knowledge/release-smoke.md): component detail
- [Releases](../../01_Documentation/Releases.md): versions, changelog, release notes and cutting a release
