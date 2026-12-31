# Desktop shell

## Routing

Select for Electron launch, VERA window, sandbox, CSP, `vera://app`, permissions,
single instance, window geometry, React foundation shell and desktop Vite configuration.
Start at `05_Software/src/apps/desktop/src/main/index.ts`; focused acceptance is
`05_Software/tests/e2e/shell.spec.ts`. Workspace/compiler commands belong to
[software-tooling](software-tooling.md).

## Purpose and boundaries

Main owns the native window, instance lock, local asset protocol and window-state file.
The window uses hidden native title chrome with a40px native-control overlay and renderer
menu/drag row. window-chrome.ts supplies fixed native role popups, theme-matched overlay
colors and outer-bounds restoration that compensates host DPI frame insets.
Main also wires [application data](app-data.md): portable paths, core settings, atomic filesystem and logs.
Main composes [updates](updates.md), defers downloaded-update close/quit while turns or approvals
remain active, then drains persistence before explicit installation.
Main asks before a window close or a quit (File menu, tray menu, a termination signal on Linux) that would
stop a running turn, a waiting approval or a program (`quit-question.ts`).
Main composes [ChatGPT authentication](providers.md), confirmed system-browser opening and the
subscription credential host; shutdown drains OAuth cancellation before closing the credential store.
Main supplies the [workbench](workbench.md) lifecycle host and native folder picker.
Workbench replacement and shutdown drain the [browser runtime](browser-runtime.md) host.
Main composes [file-tool](file-tools.md) worker capacity and drains it during shutdown; grep-worker is a separate production entry.
The sandboxed preload exposes the typed invoke/subscribe bridge; React displays the New Workbench, workbench editor, overview and chat, Settings, Plugins, Scheduled tasks and Help views and application metadata
through its API. [IPC boundary](ipc-boundary.md) owns shared contracts, dispatch and event behavior.

## Public interface

- Open in browser on a scoped HTML chat link shows the canonical file in a native confirmation on every activation, with Open as the default button and Cancel as the Escape/close response (no remembered approval). Main resolves the approved path again before handing it to the OS HTML file association.

- Settings > Import chats asynchronously lists plain Claude Code project and Codex session and archive JSONL metadata from local roots. Source selection can open a native folder dialog. The page uses a typed batch import, retains selected rows across pager pages, offers a recent workbench as destination, and shows imported, duplicate and failed outcomes. Codex uses completed display messages and applies rollback markers; a detected Claude rewind imports the parent chain of the last linked record (the branch Claude Code resumes) and fails with reason `rewound` when that chain has a missing or repeated link or a visible unlinked message. An unparsable final record fails with reason `in-progress` (the source tool is still writing); one earlier fails without a reason. The page shows each reason. The native `import-chats.spec.ts` verifies the main window stays on its original workbench while a background destination receives the new sessions.

Desktop main requests silent generic localized notifications for eligible ordinary completions, pending
approvals and pending questions. Dispatch reads saved preferences and the native window state.
On the first native show callback, an enabled sound ID is sent through the app subscription. The
renderer plays the bundled or imported WAV locally even when the window is hidden, using the same
player as the Settings preview (REQ-FUNC-709c34b5). The selector defaults to Off and offers 16 bundled
Classic samples. Cinema appears when the profile has imported sounds. The native picker accepts
multiple local PCM WAV files, each 0.3–5 seconds inclusive and at most 4 MiB. Main stores the clips
in the desktop profile, deduplicates identical files by SHA-256 and reports rejected selections
(REQ-UX-d2b88914, REQ-FUNC-287209e2).
A failed run of a [scheduled task](scheduled-tasks.md) is announced once, without its name or error, under the
preference for finished replies. A click opens its session, or the Scheduled tasks page when it has none
(REQ-FUNC-f4b22a31, REQ-UX-264c30ae).
Questions notify once per live request while VERA is in the background; a question or decision about a plan also notifies while VERA is in the foreground and shows another session. Settlement cancels queued
delivery, invalidates a matching click token and dismisses the native alert when supported. Only an alert click
restores and focuses the window. Packaged Windows uses the NSIS production or test AppUserModelID and
an opaque toast launch tag for Electron's current-process click callback. OS delivery and dismissal are
best effort. Windows portable mode uses in-app Activity, session indicators and request cards. It bypasses the
Electron presenter and its Start Menu and COM registration (REQ-PLAT-99eec2f1); Settings learns this from
`app.info` (win32 and `portable`) and shows a note above disabled Notifications controls. The Linux desktop needs
a notification service. Approval and question responses stay in the chat. Closing the last window
follows the saved tray preference when that capability is available.

Settings > Data & privacy offers **Start VERA at sign-in** in the installed Windows build, the deb and the AppImage
(REQ-PLAT-0cd60061). `signInEntry` gives the entry of this system: a login item on Windows, named by the application
id, and `<configuration folder>/autostart/<executable>.desktop` on Linux, which names the
file in `APPIMAGE` when VERA itself runs from that AppImage. The entry starts the program with `--background`. `startAtSignIn` serves `app.settings.startAtSignIn.get` and
`.set` and reads the entry again after each change, because Windows reports no failure (REQ-REL-96566028).

With `--background`, `showDesktop` creates the window hidden and `startInTray` shows the tray icon, or the window when
the desktop shows no tray or the icon fails (REQ-UX-47f1e01a, REQ-REL-9a1b9e68). Everything else is as in any other start, so the
scheduler, the updates and the notifications have no second path.

The title-bar Activity dialog shows running sessions, pending approvals and questions, and up to 100
unread successful replies across workbenches. The main process captures completion markers before
native delivery, keeps them across renderer reloads, and starts empty on application restart.

`npm run dev` starts the loopback development renderer and Electron. `npm run build`
emits main ESM, preload CommonJS and renderer assets under `src/apps/desktop/out/`.
`--user-data-dir=<path>` selects the isolated Electron userData directory.
`window-state.json` uses schema version 1 and integer normal bounds; its format is
specified in [REQ-DATA-6c54a48f](../specs/REQ-DATA-6c54a48f.md).
Compiled instrumented packages accept `--packaging-probe=<absolute JSON path>` after readiness,
run [native packaging](native-packaging.md) probes and exit before creating a renderer window.
Release compilation eliminates this hook and its worker entry.
Instrumented folder selection accepts VERA_TEST_DIALOG_PATH; release emission eliminates the
override and uses Electron dialog. Shutdown first stops the [scheduled tasks](scheduled-tasks.md), closes the sessions of every open workbench runtime, then releases each owned workbench lock, and terminates file workers before settings/log drain. Instrumented file-tool acceptance exposes a probe for host abort/responsiveness; release compilation eliminates the probe.

window.menu accepts only file/edit/view/help plus bounded integer window-local popup
coordinates through the authorized main-frame router. Native menus use fixed role templates;
coordinates clamp to content bounds. Browser mock acknowledges the native-only operation.
File and Edit are the native fileMenu and editMenu roles. A packaged View menu offers only Reset zoom,
Zoom in, Zoom out and Toggle full screen; a development build uses the full viewMenu role.

The first launch (no valid window state) opens centred at 1280 by 800, bounded by the primary display
and never below the 1024 by 640 minimum.

## Invariants

- A close or quit that would stop running work asks first (REQ-UX-bdac6bee). Each window owns one `QuitGate`,
  which holds only "a question is open"; it ends with the window, so no answer outlives the window it was
  given on. `quitStops()` decides: a program (`ProgramRunner.hasRuns()`: plugin programs, command runs, holds)
  always counts; work of the sessions (`WorkbenchRuntimes.working()`: a turn, an undecided approval or a session
  operation in flight, in any open workbench) counts only while no update is downloaded, because the update's
  quit waits for it and not for a program. A compaction, an index build, a plugin installation and a user
  terminal are not counted. The window's `close` handler asks after the tray branch, and not while a terminal
  client is attached and no update is downloaded; `before-quit` asks while a window exists. Neither asks once
  an update's shutdown is admitted (Restart to update, Quit without installing) (REQ-UX-a555897f). Cancel and
  Escape leave everything and the next request asks again (REQ-REL-a83ec11d). Quit VERA runs the held request:
  the close handler's own continuation, or `app.quit()` with `confirmedQuit` set for the one `before-quit`
  that follows (REQ-REL-7d5db8d6). A question that cannot be shown is logged as `app.quit.question.failed` and
  the quit goes on (REQ-REL-5bd7a356). The quit after the last terminal client's end, without a window, asks
  nothing. Test builds ask only with `VERA_TEST_QUIT_QUESTION=1`, because the app-level suites close VERA with
  work open. A program that a turn starts while an update's quit is already deferred is stopped at the
  admission without a question. Not run: Linux, where a termination signal with work running now waits on
  the question.
- There is no native application menu bar (`Menu.setApplicationMenu(null)`); File, Edit and View are
  title-bar popups from window-chrome.ts. Its `help` template (About role) is reachable through the channel
  only; the title bar's Help (?) button opens Help in the renderer.
- `vera://app` answers only GET and HEAD, serves only allowlisted file types with their MIME type and sends
  the production CSP and `X-Content-Type-Options: nosniff` (security.ts).
- A `preload-error` destroys the window (security.ts).
- `main/index.ts` imports `main/inference-telemetry.ts` first; through core's `disableOnnxRuntimeTelemetry`
  it sets ORT_DISABLE_TELEMETRY=1, and on Windows ORT_RUNNING_UNIT_TESTS=1 (the only switch Windows'
  onnxruntime.dll reads; without it ORT registers its Microsoft-telemetry ETW provider), while the main
  module loads (after the hoisted chunk imports and @vera/core's modules, none of which starts a worker), before any
  inference host or worker exists, so embedding and Whisper workers never start ONNX Runtime telemetry (REQ-SEC-b4170ade).
- The entry of the system is the only state of the start at sign-in: `settings.json` holds no copy, because the user can
  remove or disable the entry outside VERA. No start of VERA writes the entry; only the option, turning off the tray
  option, and an update that renames the AppImage do (REQ-UX-c78f961e, REQ-PLAT-6827133d).
- The start at sign-in needs the tray option (REQ-UX-01ab6f5d, REQ-UX-e1595b69). Turning it on stores the tray option
  first, which stays on when the system then refuses the entry. Turning the tray option off removes the entry first;
  when that is refused, the settings are not stored.
- `BrowserWindow.maximize()` shows a hidden window. After a hidden start the saved maximized state is applied at the
  first `show`, and is kept when the window is never shown (REQ-UX-67095201).
- Linux accepts a tray icon also when nothing shows it. `waitForTray` asks the StatusNotifierWatcher through `busctl`,
  once a second for 20 seconds, because at sign-in the desktop can show its tray later than it starts VERA.
  A window close asks once (`hasTray`); without a tray it is an ordinary close, with the question about running work.
- A second start with `--background` leaves the running window as it is, and asks for no restart while VERA closes. A
  restart leaves `--background` out, because the user asked for the window (REQ-FUNC-9db06c04, REQ-FUNC-96eca699).
- Identity and userData precede the instance lock; the losing process exits before creating a window.
- Portable/explicit override directories are created before Electron setPath, readiness and the
  instance lock; real creation failures propagate. At ready, the credential load starts and settings and the
  saved window state load concurrently; the window is created after settings and window state, without waiting
  for credentials. A failed credential load logs `credentials.load.failed` and does not stop startup. A quit drains accepted
  workbench ownership and settings before the window closes. When closing the window ends VERA, the window closes
  first and the quit then drains them. JSON logs are flushed last.
- Window creation keeps context isolation, Chromium sandbox and web security enabled,
  Node integration disabled, and a minimum size of 1024 by 640.
- Session-created protection routes dictionary initialization to local vera://app resources and disables automatic spellchecking synchronously; default-session protection precedes startup awaits and window spellcheck=false prevents renderer use of remote Hunspell dictionaries.
- Navigation, new windows and webviews are denied before content loads. Permission checks and
  requests default to denial. The focused VERA main frame can request audio-only access during one
  [dictation](dictation.md) capture grant opened by a trusted user input.
- Production CSP is identical in meta and response headers; protocol assets stay inside the real renderer root. Images allow only self and Blob sources for the workbench preview; scripts/styles/connect/workers/fonts/object/base/frame/form restrictions are preserved. SVG preview remains img-only, with external loads/scripts/navigation inert.
- Development origin is exactly `http://127.0.0.1:5173`; its inline-script allowances are content hashes.
- The window state is saved when the window closes, hides in the tray, is maximized or restored. Signing out of Windows
  ends VERA without a `close`, so saving only there forgot it. On Linux `getNormalBounds()` gives the size of a maximized
  window, also in the `unmaximize` event, so the last size before maximizing is kept.
- Valid visible normal bounds persist atomically in window-state.json version 1. Corrupt, other-version
  or off-screen state uses centered defaults and is overwritten on close.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Launch/instance behavior | `src/main/index.ts` | built shell acceptance |
| Start at sign-in, start in the tray | `src/main/sign-in-entry.ts`, `background-start.ts`, `showDesktop` in `index.ts` | sign-in-entry.test.ts, background-start.test.ts, tray-on-close.spec.ts |
| Asset/security policy | `src/main/security.ts`, `content-policy.ts` | content-policy.test.ts; built image-preview.spec.ts security assertions |
| Native session notifications | `src/main/session-notifications.ts`, `session-notification-copy.ts` | session-notifications.test.ts, background-sessions.spec.ts and session-question.spec.ts |
| In-app Activity | `src/main/unread-completions.ts`, `renderer/components/activity-view.tsx` | unread-completions.test.ts, background-sessions.spec.ts and session-question.spec.ts |
| Geometry/storage format | `src/main/window-state.ts` | `window-state.test.ts`, geometry acceptance |
| Question before a quit that stops work | `src/main/quit-question.ts`, the `close` and `before-quit` handlers in `index.ts` | quit-question.test.ts, tests/e2e/quit-question.spec.ts |
| Metadata/API/events | [ipc-boundary](ipc-boundary.md) | shell and browser mock acceptance |
| Renderer styles | `src/renderer/styles.css` | shell screenshot and development acceptance |
| Dev/preload/build environment | `electron.vite.config.ts`, `src/preload/index.ts` | development acceptance, build-mode test, typecheck |

## Key behaviors

- `REQ-UX-6ccae258` — one native window and visible VERA identity.
- `REQ-UX-4a040003` — nativeTheme follows initial and confirmed updated settings.
- [Renderer foundation](renderer-foundation.md) owns UI routes, panels, preferences and translations.
- `REQ-SEC-bba4d0dd` — page-world Node primitives are inaccessible.
- `REQ-SEC-11244926` — restrictive production CSP blocks injected inline scripts.
- `REQ-SEC-1aba9c7c` — attempted renderer navigation retains the app.
- `REQ-SEC-d6fdde98` — window.open is denied.
- REQ-SEC-250c645c and REQ-SEC-dc8304bd govern default permission denial and the dictation grant.
- `REQ-REL-9e5c0e0e` — a second process reuses the first instance.
- `REQ-FUNC-f483a5f6`, `REQ-FUNC-fca04f24` — one entry for the current user, written and removed by the option.
- `REQ-DATA-6c54a48f` — safe normal bounds survive restart.
- `REQ-TEST-2308561a` — build-time test identity is fixed in emitted code.
- `REQ-NFR-54822de2` — concurrent startup loads; the window does not wait for credentials.
- `REQ-REL-ff1b5e56` — a credential file that fails to load still opens the window.
- `REQ-UX-86acd705` — the window background is the theme's `--background` (#101316 dark, #f5f5f3 light, its own color for each other named theme) from creation
  and on theme change (`window-chrome.ts` `windowBackground`).
- `REQ-NFR-9b03e401` — the production renderer is minified (`build.minify: true`; electron-vite defaults it off).
- `REQ-NFR-f3e0377c` — the first `session.send` of an open workbench with vectors of the current model embeds one
  short text in the indexer to load the model (`embedding-warmup.ts`); workbench create/open/close cancels it.

## Files

Paths below are relative to `05_Software/src/apps/desktop/` unless qualified.

- `package.json`, `tsconfig*.json`, `vitest.config.ts` — package identity and process-specific compilation/tests.
- `electron.vite.config.ts`, `components.json` — build/dev CSP and shadcn configuration.
- `src/main/index.ts` — lifecycle, lock, window creation and close ordering.
- `src/main/security.ts`, `content-policy.ts` and its test — confined asset responses, image-only Blob policy and denial handlers.
- `src/main/window-state.ts`, `window-state.test.ts` — storage and recovery semantics.
- `src/main/sign-in-entry.ts`, `sign-in-entry.test.ts` — entry of each system and the channels of the option.
- `src/main/app-image.ts` — whether VERA runs from the AppImage in `APPIMAGE`; the updater uses it too.
- `src/main/background-start.ts`, `background-start.test.ts` — `--background`, the instance data and the wait for a tray.
- `src/main/desktop-tray.ts` — tray icon and its menu.
- `src/main/quit-question.ts`, `quit-question.test.ts` — the question's text in four languages and the gate that
  holds a quit; `05_Software/tests/e2e/quit-question.spec.ts` covers its wiring.
- `src/renderer/components/start-at-sign-in-setting.tsx` — the option on the page Data & privacy.
- `05_Software/tests/e2e/tray-on-close.spec.ts` — tray option and starts in the background, with a stub for `busctl`.
- `src/main/window-chrome.ts` — title bar overlay, window background and native role menus.
- `src/main/embedding-warmup.ts`, `embedding-warmup.test.ts` — first-message embedding warm-up.
- `05_Software/tests/e2e/startup.spec.ts` — failed credential load, dark background and opt-in startup timing
  (`VERA_STARTUP_TIMING=1`).
- `src/main/build-mode.ts` — compile-time identity export.
- `src/preload/index.ts`, `bridge.ts` — sandbox assertion and validated page-world bridge.
- `src/renderer/index.html`, `main.tsx`, `App.tsx`, `styles.css` — document, React entry and foundation shell; [renderer foundation](renderer-foundation.md) routes view files.

- `05_Software/tests/e2e/shell.spec.ts`, `network-guard.ts` — real Electron acceptance and egress guard.
- `05_Software/tests/tooling/build-mode.test.ts` — emitted identity execution in both build modes.

Desktop main registers the exact-pinned pi-ai public standalone OAuth entrypoint before composing authentication and gateway services, so login, refresh and token conversion are available in compiled Electron bundles. Core remains platform-independent. Focused native acceptance starts the actual bundled OAuth callback/prompt and cancels without opening a browser or exchanging tokens; scripted persistence and real personal acceptance remain separate.
