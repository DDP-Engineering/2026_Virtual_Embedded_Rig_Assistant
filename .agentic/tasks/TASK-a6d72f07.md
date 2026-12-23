# TASK-a6d72f07 - Start VERA at sign-in, in the tray (#456)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-f483a5f6, REQ-FUNC-fca04f24, REQ-UX-01ab6f5d, REQ-UX-e1595b69, REQ-UX-c78f961e, REQ-PLAT-0cd60061, REQ-REL-96566028, REQ-UX-47f1e01a, REQ-REL-9a1b9e68, REQ-UX-67095201, REQ-FUNC-9db06c04, REQ-FUNC-96eca699, REQ-PLAT-accfc34e, REQ-PLAT-6827133d
parent:
branch: develop
base: e8522090b7fdb9bf8b32120947970bf4c89be293
opened: 2026-12-23

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [x] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [x] knowledge pages of changed components current with the reviewed code
- [x] project and environment context reconciled with the candidate
- [x] requirements re-read: status, prose, verification, paths and links true
- [x] manual or inspection verification recorded where applicable
- [x] explicit review approved, when enabled
- [x] final `check --strict --run` result logged truthfully after the last edit
- [x] remaining warnings and pre-existing failures explained
- [x] `report` appended

## Frame

Problem: OBSERVED: `TaskScheduler` starts in `showDesktop`, so scheduled tasks run only after the user opened VERA; `main/index.ts` has no start without a window. STATED (#456): "There is no option to start VERA at sign-in."
Desired outcome: STATED (#456): "Tasks also run after the computer restarts, without the user opening VERA."
Actors: The desktop user; the operating system at sign-in; the installer, the deb and the updater, which change or remove the program that the entry names.
Primary scenario: The user turns on **Start VERA at sign-in**. At the next sign-in the system starts VERA with `--background`. VERA shows its tray icon, keeps the window hidden and runs the tasks that are due. **Open VERA** shows the window.
Examples: STATED (#456, Done when): after turning it on and signing in again, VERA is in the tray, no window appeared, and a due task ran. Turning it off removes the entry. On a desktop without a tray, the window opens.
Counterexamples: A development build and the portable ZIP do not offer the option. A second start with `--background` does not show the window of the VERA that runs. An update does not turn the option off.
In scope: STATED (#456): the option, its link with **Minimize to tray on close**, the entry on Windows and Linux, the start with `--background`, the removal at uninstall, help, requirement and component text, one CHANGELOG line and one release note.
Out of scope: STATED (coordinating session): the check with a real sign-in and the complete suites (#457), commit, push, version. STATED (#456): no change of the workbench database.
Constraints: STATED: branch `develop`; no real sign-in entry or autostart file on this computer; focused tests only; no explanatory text under controls; texts in four languages. OBSERVED: `check:i18n`, `check:help` and `check:release-notes` guard the texts.
Success signals: the unit tests of the entry for each system and the extended test of the tray option pass; static checks pass; both reviews approve.
Evidence: OBSERVED: Electron 45.8.2 `browser_win.cc` (source of that tag) quotes the program path, names the login item by the application id, reports no failure, and marks an entry that the user disabled in `launchItems[].enabled`. OBSERVED: Electron `win.maximize()` shows a hidden window, and `createWindow` calls it for a maximized saved state. OBSERVED: `tray_icon_linux.cc` gives no error when no desktop shows the icon; Chromium asks `IsStatusNotifierHostRegistered` of `org.kde.StatusNotifierWatcher`. OBSERVED: the NSIS template runs the old uninstaller with `--updated` on every reinstall. OBSERVED: `AppImageUpdater.doInstall` gives the AppImage the name of the new version and emits `appimage-filename-updated`. OBSERVED: `AppRun` of electron-builder decides about `--no-sandbox` by itself, so the entry needs no such argument.
Assumptions: INFERRED from the desktop entry specification: an autostart entry whose `TryExec` names a missing file is ignored, so an entry that no uninstaller reaches (a deleted AppImage, another `XDG_CONFIG_HOME`) starts nothing.
Unknowns: the behavior at a real sign-in on Windows and Ubuntu, which #457 checks.
Decision-blocking questions: none.
Proposed behaviors: none beyond the requirements below. Two readings of the ticket are recorded in the Design: the state is not stored in `settings.json`, and `--background` shows the window while the tray option is off.

## Requirement coverage

| Requirement | Behavior | Design | Test |
|---|---|---|---|
| REQ-FUNC-f483a5f6 | entry when turned on | `windowsEntry`, `linuxEntry` | sign-in-entry.test.ts |
| REQ-FUNC-fca04f24 | no entry when turned off | `SignInEntry.set(false)` | sign-in-entry.test.ts |
| REQ-UX-01ab6f5d | start on turns the tray option on | `startAtSignIn`, draft of the page | sign-in-entry.test.ts, privacy-settings.test.ts |
| REQ-UX-e1595b69 | tray option off turns the start off | `updateSettings`, draft of the page | sign-in-entry.test.ts, privacy-settings.test.ts |
| REQ-UX-c78f961e | real state on opening | `SignInEntry.enabled`, query of the page | sign-in-entry.test.ts, privacy-settings.test.ts |
| REQ-PLAT-0cd60061 | installed builds only | `signInEntry` gives nothing elsewhere | sign-in-entry.test.ts, privacy-settings.test.ts |
| REQ-REL-96566028 | refused change | state read again after the change | sign-in-entry.test.ts, privacy-settings.test.ts |
| REQ-UX-47f1e01a | start in the tray | `createWindow(state, hidden)`, `startInTray` | tray-on-close.spec.ts |
| REQ-REL-9a1b9e68 | no tray, window opens | `waitForTray` | background-start.test.ts, tray-on-close.spec.ts |
| REQ-UX-67095201 | maximized state kept | maximize on the first `show` | tray-on-close.spec.ts |
| REQ-FUNC-9db06c04 | second start in the background | data of the instance lock | background-start.test.ts, tray-on-close.spec.ts |
| REQ-FUNC-96eca699 | restart with the window | `restartArguments` | background-start.test.ts |
| REQ-PLAT-accfc34e | uninstall removes, update keeps | `installer.nsh`, `debBeforeRemove` | packaging.test.ts |
| REQ-PLAT-6827133d | renamed AppImage | `appimage-filename-updated`, `SignInEntry.moved` | sign-in-entry.test.ts, update-backend.test.ts |

## Design

**Approach.** The entry of the system is the only state of the option: `settings.json` holds no copy, because the user can remove or disable the entry in the system settings and a copy would then be wrong (REQ-UX-c78f961e). The option therefore has its own channel, as **Allow Full Access for delegated tasks** has, and the page keeps both in one draft with one Save. Rejected: a stored `startAtSignIn` that is compared with the system at each opening; it needs rules for every disagreement and gives nothing.
`sign-in-entry.ts` owns the entry of each system and the handlers of the channel; it imports no Electron, so the system call is replaced in the tests. `background-start.ts` owns what `--background` means: the data for the running VERA, the arguments of a restart and the wait for a tray. `main/index.ts` only connects them.
A start in the background uses `showDesktop` like every start, so the scheduler, the updates and the notifications need no second path (REQ-UX-47f1e01a). `createWindow` gets `hidden`: it registers no `show` for `ready-to-show`, and maximizes at the first `show`, because `maximize()` shows a hidden window (REQ-UX-67095201). `startInTray` then waits for a tray and shows the icon, or shows the window (REQ-REL-9a1b9e68).

**Interfaces and data.**
- `signInEntry(host)` gives a `SignInEntry` with `enabled()`, `set(enabled)` and, for an AppImage, `moved(file)`; it gives `undefined` where the option is not offered (REQ-PLAT-0cd60061).
- Windows: `setLoginItemSettings({openAtLogin, args: ["--background"]})`. The entry has the application id as its name, which the uninstaller knows. It is on when `openAtLogin` is true and its launch item is enabled.
- `APPIMAGE` does not count when the program lies outside `APPDIR`, because a terminal inside another AppImage passes the variables of that one on.
- Linux: `<configuration folder>/autostart/vera.desktop` (`vera-test.desktop` in a test build), with `Exec` quoted by the desktop entry specification and `TryExec`. It is on when it holds exactly this `Exec` line and neither `Hidden=true` nor `X-GNOME-Autostart-enabled=false`.
- `app.settings.startAtSignIn.get` `{}` gives `{available, enabled}`; `app.settings.startAtSignIn.set` `{enabled}` gives the same. Turning on stores the tray option first (REQ-UX-01ab6f5d). `app.settings.update` with the tray option off removes the entry first, so a refused removal leaves both as they were; when storing the settings fails afterwards, the page reads the state of the entry again (REQ-UX-e1595b69).
- After each change the state is read again; another state than the wanted one is the error `DENIED` with `privacy.startAtSignInFailed` (REQ-REL-96566028), because the call of Windows reports nothing.
- The instance lock carries `{background: true}`. The running VERA then only makes sure that it has a window, hidden when it has to create one (REQ-FUNC-9db06c04), and does not restart when it is closing.
- `waitForTray` asks `busctl --user` for `IsStatusNotifierHostRegistered`, once a second for 20 seconds, and gives each question one second: at sign-in VERA can start before the desktop shows its tray. Windows adds the icon by itself when the taskbar appears.
- The updater emits `appimage-filename-updated`; `moved` writes the entry again only when it was on (REQ-PLAT-6827133d).
- NSIS: `installer.nsh` deletes the login item and its approval unless `--updated` is given. deb: a `before-remove` script deletes, as each user, the entry whose `TryExec` is the program of the package, only for `remove` (REQ-PLAT-accfc34e).

**Interpretations of the ticket.** (1) The ticket calls `startAtSignIn` a setting and asks to read the real state; the entry itself is the state, so nothing is added to the settings schema. (2) With `--background` and the tray option off, the window is shown. The option cannot be on without the tray option, so this happens only when `settings.json` was replaced or edited; the first change of a setting would show the window anyway.

**Files and test seams.** New: `main/sign-in-entry.ts`, `main/background-start.ts` with their tests, `renderer/components/start-at-sign-in-setting.tsx`, `02_Tools/release/installer.nsh`. Changed: `main/index.ts`, `main/update-backend.ts`, shared `ipc.ts`, `privacy-settings.tsx`, `error-message.tsx`, `mockApi.ts`, locales, `package.mjs`, help pages; tests `privacy-settings.test.ts`, `update-backend.test.ts`, `packaging.test.ts`, `ipc-router.test.ts`, `bridge.test.ts`, `tray-on-close.spec.ts`.

**Risks and open decisions.** No test covers a real sign-in; #457 does. The tests never reach the system: the unit tests replace the call, and the desktop test runs an unpackaged build, where the option is unavailable. On Linux a desktop with only the older XEmbed tray counts as without a tray, and the window opens.

**Requirement map.** Each row of the table above names its decision and its test; no requirement is without design impact.

Diagrams: [diagram_TASK-a6d72f07.md](diagram_TASK-a6d72f07.md)

## Log

- 2026-12-23 frame: journal opened
- 2026-12-23 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-23 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-23 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-23 build: red: vitest run sign-in-entry.test.ts, background-start.test.ts, update-backend.test.ts exit 1 - the two modules do not exist and the updater does not report the renamed AppImage (REQ-FUNC-f483a5f6, REQ-FUNC-fca04f24, REQ-UX-01ab6f5d, REQ-UX-e1595b69, REQ-UX-c78f961e, REQ-PLAT-0cd60061, REQ-REL-96566028, REQ-REL-9a1b9e68, REQ-FUNC-9db06c04, REQ-FUNC-96eca699, REQ-PLAT-6827133d)
- 2026-12-23 build: red: vitest run privacy-settings.test.ts exit 1 - the switch does not exist (REQ-UX-01ab6f5d, REQ-UX-e1595b69, REQ-UX-c78f961e, REQ-PLAT-0cd60061, REQ-REL-96566028, page part)
- 2026-12-23 build: green: vitest run of sign-in-entry, background-start, update-backend, ipc-router, bridge, privacy-settings, scheduled-tasks-app, mockApi and packaging tests exit 0 - 134 passed, 1 skipped (the deb script runs on Linux only) (REQ-FUNC-f483a5f6, REQ-FUNC-fca04f24, REQ-UX-01ab6f5d, REQ-UX-e1595b69, REQ-UX-c78f961e, REQ-PLAT-0cd60061, REQ-REL-96566028, REQ-REL-9a1b9e68, REQ-FUNC-9db06c04, REQ-FUNC-96eca699, REQ-PLAT-accfc34e, REQ-PLAT-6827133d)
- 2026-12-23 build: green: npm run test:e2e -- tests/e2e/tray-on-close.spec.ts exit 0 on Windows - 3 passed, 1 skipped (no tray, Linux only) (REQ-UX-47f1e01a, REQ-REL-9a1b9e68, REQ-UX-67095201, REQ-FUNC-9db06c04)
- 2026-12-23 build: green: the same spec on Ubuntu 24.04 (WSL2) with the pinned Electron 45.8.2 under Xvfb, D-Bus and openbox: 4 passed, with the desktop without a tray; the version before the step with Open VERA. Without a window manager the maximized check fails, as .agentic/context/environment.md says of every maximize check (REQ-REL-9a1b9e68, REQ-UX-47f1e01a, REQ-UX-67095201)
- 2026-12-23 build: DEVIATION build: the tests of the start in the background and of the uninstall scripts were run after their implementation, not before - in their place each was shown to fail: the packaging test exits 1 with the package.mjs of the base, and four copies of the built app, each with one behavior broken (window shown on ready-to-show, maximized at once, second start reveals, maximized state not kept), each fail the desktop test
- 2026-12-23 build: manual: makensis 3.0.4 compiles installer.nsh in an uninstaller section (compile only, not run); the generated deb script ran in WSL with stubs for getent and runuser and a temporary home: upgrade keeps both entries, remove deletes only the entry of its program, as its user (REQ-PLAT-accfc34e)
- 2026-12-23 build: manual: systemd-xdg-autostart-generator (Ubuntu 24.04, temporary folders) accepts the entry with a space, quotes and a dollar sign in the path and generates the right ExecStart; it generates nothing when TryExec names a missing file. It refuses a path with a percent sign or a backslash, although the entry follows the specification (REQ-FUNC-f483a5f6)
- 2026-12-23 build: green: the final tray-on-close.spec.ts on Ubuntu 24.04 (WSL2, Electron 45.8.2, Xvfb, openbox): 4 passed in two parallel parts (REQ-UX-47f1e01a, REQ-REL-9a1b9e68, REQ-UX-67095201, REQ-FUNC-9db06c04)
- 2026-12-23 build: manual: a small deb built with the cached fpm 1.17.0 and the argument order of FpmTarget.js holds the generated script as prerm, unchanged and executable (REQ-PLAT-accfc34e)
- 2026-12-23 build: manual: Settings > Data & privacy in the browser with the mock: the switch stands beside Minimize to tray on close, and turning it on turns that one on too (REQ-UX-01ab6f5d)
- 2026-12-23 build: completed; next validate
- 2026-12-23 validate: review 1: spec changes_required - (1) desktop-shell.md says that a refused change leaves both options as they were, true only for turning the tray option off; (2) the order entry-then-settings, the tray option kept on a failed removal and the portable rule stand only in main/index.ts, without a test; (3) installer.nsh missing in 02_Tools/README.md; (4) no requirement says off by default and only when the user turned it on. quality approved with remarks: start state not read again when saving the settings fails, inherited APPIMAGE, wait longer than 20 seconds when the bus hangs, desktop test can leave VERA running
- 2026-12-23 validate: returned to build - review round 1: four specification findings and the remarks of the quality review
- 2026-12-23 build: red: vitest run sign-in-entry.test.ts, background-start.test.ts, privacy-settings.test.ts exit 1, 23 failed - packaged and portable are no separate inputs, the settings are not stored through the module, an inherited APPIMAGE names another program, the second starts after its question, the page keeps the old state (REQ-FUNC-f483a5f6, REQ-UX-e1595b69, REQ-UX-c78f961e, REQ-PLAT-0cd60061, REQ-REL-96566028, REQ-REL-9a1b9e68)
- 2026-12-23 build: green: the nine focused vitest files exit 0 - 137 passed, 1 skipped; typecheck, lint, check:i18n, check:help, check:release-notes exit 0, after the fixes of review 1 (all requirements with unit or component tests)
- 2026-12-23 build: green: npm run test:e2e -- tests/e2e/tray-on-close.spec.ts exit 0 on Windows - 4 passed, 1 skipped (no tray, Linux only); on Ubuntu 24.04 (WSL2, Xvfb, openbox) 5 passed (REQ-UX-47f1e01a, REQ-REL-9a1b9e68, REQ-UX-67095201, REQ-FUNC-9db06c04)
- 2026-12-23 build: manual: waitForTray with the real busctl query against a stand-in for org.kde.StatusNotifierWatcher (WSL, private session bus): true at once with a registered host; false after 20.0 s without a host, without a watcher, and with a watcher that does not answer (REQ-REL-9a1b9e68)
- 2026-12-23 build: inspection: main/index.ts second-instance - while VERA drains, only a start without --background sets relaunchRequested (REQ-FUNC-9db06c04); the entry is written only by the channel of the option, updateSettings with the tray option off, and moved (REQ-UX-c78f961e)
- 2026-12-23 build: completed; next validate
- 2026-12-23 validate: review 2: spec approved, quality approved. Remarks left as they are: updateSettings drops the second parameter of SettingsService.update, which no caller of it passes; the clean-up of the desktop test stops at its first failure
- 2026-12-23 validate: DEVIATION validate: the complete suites (npm test, verify, the whole test:e2e, test:plugins) and the package build did not run - standing instruction of the coordinating session; they and the check with a real sign-in belong to #457
- 2026-12-23 validate: final: python .agentic/aegis.py check --task TASK-a6d72f07 --strict --run exit 0; it ran lint, typecheck, check:i18n and check:help; 57 warnings, of which 21 name files of this task (help, release notes, CHANGELOG, locales, tests and the mock lie outside the source globs or no requirement lists them), the others were there before
- 2026-12-23 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-a6d72f07.md
changed: design note, diagram_TASK-a6d72f07.md
evidence: python .agentic/aegis.py check --task TASK-a6d72f07 --strict --run exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-23)

- stage: validate; type: feature; branch: develop
- requirements:
  - REQ-FUNC-f483a5f6 - Register the start at sign-in
  - REQ-FUNC-fca04f24 - Remove the start at sign-in
  - REQ-UX-01ab6f5d - Turn on the tray option with the start at sign-in
  - REQ-UX-e1595b69 - Turn off the start at sign-in with the tray option
  - REQ-UX-c78f961e - Show the real state of the start at sign-in
  - REQ-PLAT-0cd60061 - Offer the start at sign-in only in installed builds
  - REQ-REL-96566028 - Report a refused change of the start at sign-in
  - REQ-UX-47f1e01a - Start in the background, in the tray
  - REQ-REL-9a1b9e68 - Show the window when there is no tray
  - REQ-UX-67095201 - Keep the saved maximized state after a start in the background
  - REQ-FUNC-9db06c04 - Keep the running VERA as it is on a second start in the background
  - REQ-FUNC-96eca699 - Restart with the window
  - REQ-PLAT-accfc34e - Remove the start at sign-in when VERA is uninstalled
  - REQ-PLAT-6827133d - Follow the AppImage that an update renamed
- deviations: 2 recorded
  - build: the tests of the start in the background and of the uninstall scripts were run after their implementation, not before - in their place each was shown to fail: the packaging test exits 1 with the package.mjs of the base, and four copies of the built app, each with one behavior broken (window shown on ready-to-show, maximized at once, second start reveals, maximized state not kept), each fail the desktop test
  - validate: the complete suites (npm test, verify, the whole test:e2e, test:plugins) and the package build did not run - standing instruction of the coordinating session; they and the check with a real sign-in belong to #457
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base e852209: 74 file(s) changed, 4332 line(s) added
- checks: errors=0 warnings=57 notes=39
- checklist: 9/9 done
