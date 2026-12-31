# Desktop updates

## Routing

Select for update modes/channels, fixed generic feed, update events, restart banner and
turn/approval installation barriers. Start at main/updates.ts and main/update-backend.ts.
[Native packaging](native-packaging.md) owns assets/identity, [app data](app-data.md)
owns preferences and [sessions](sessions.md) owns actual session work.

## Purpose and boundaries

Main owns scheduling/capabilities and payload lifecycle; the backend owns download bytes and main owns
installation timing. ElectronUpdateBackend delegates
metadata, downloads, SHA512/publisher verification and installation to electron-updater.
WorkbenchRuntimes closes admission atomically once every open workbench runtime, background ones included, is quiescent. Main drains persistence before
installation. Renderer presents strict snapshots, plain text notes and the confirmed download link of portable and deb installs. The native confirmation closes on disposal and restores its connected opener.
The update mode also gates the plugin catalog's periodic checks ([Plugin catalog](plugins-catalog.md)): mode Off stops them.

## Public interface

Profile terminals request a version notice through `Updates.terminalVersion`. This shares an existing
Desktop check or makes one lookup on a terminal-only host if enabled and configured. The terminal
never requests automatic download. Local highlights and /changelog use the shared release reader.

update.get/check/restart/quitWithoutInstalling use empty strict requests; quitWithoutInstalling is accepted only in phase `deferred`. update.download requires confirmed:true.
update.openRelease requires confirmed:true and the current offer version. Shared updates.ts
defines snapshots; AppEvents update.available/update.changed deliver state.
VERA_UPDATE_URL fixes generic feed at compilation and builder metadata; empty is unconfigured.
Release deliveries set it to the public repository's latest GitHub release (`releaseFeed`); publishing a
release with `delivery:release -- --publish` is what offers a version to installed builds. With `VERA_APT_KEY`
the Linux part also carries a signed flat apt repository (`apt-repository.mjs`), so the same feed folder is
the apt source `deb [signed-by=...] <feed> /` of deb installs.

The feed is an electron-updater generic folder: `latest.yml`, `beta.yml`, `latest-linux.yml`, `beta-linux.yml`,
the installers and their `.blockmap` files (`updateFilePattern`). Windows channel files list the NSIS installer
first and the portable ZIP alongside it. `latest-linux.yml` lists the AppImage and the deb.
`package.mjs` deletes the `alpha*.yml` that electron-builder also writes, since VERA never reads it. GitHub serves `releases/latest/download/`
from the newest published release not marked pre-release, so a version with a pre-release part
(`1.3.0-beta.1`), published as a GitHub pre-release, reaches no installed build through the release feed.
A build without a feed schedules no check, and Check now reports "This build has no update feed configured."

| Distribution | Behaviour |
|---|---|
| installed (NSIS, AppImage) | check, download (on click in Notify, at once in Download automatically), install |
| portable (Windows ZIP) | check only; "Open download link" opens the feed's `.zip` after confirmation |
| managed (deb, or Linux not started as an AppImage) | check only; the confirmed link is the feed's `.deb` |

Installation of a downloaded update starts on Restart to update or when the main window closes or the app
quits: VERA defers it while a turn runs or an approval waits, retries every 100 ms, drains session,
workbench, settings and log persistence, and then calls electron-updater's `quitAndInstall`. While the installation is deferred, Quit without installing
(`update.quitWithoutInstalling`) quits and leaves the update for the next start. Release notes
come from the feed, cut at 65,536 characters. An unreachable feed shows "The update feed could not be
reached. Check again to retry." and changes nothing else. Without network, the newer NSIS installer run by
hand upgrades in place and keeps app data; an older installer rolls back the same way.

## Invariants

- Release feeds require HTTPS without credentials/query/fragment. Instrumented builds also
  permit compile-time loopback HTTP. Runtime settings/environment cannot replace the feed.
- Off disables scheduling; Check now works. Turning updates on or changing the channel checks at once. Enabled checks run at startup and every resolved Update check
  interval (application Advanced, 1-168 h, default 6; `preferences().intervalHours`). A saved interval change
  restarts the wait without a check (REQ-FUNC-a16121c6); unchanged preferences preserve the scheduled deadline
  through other settings writes.
- Latest excludes prereleases; beta chooses the greatest compatible newer stable/beta.
  Downgrade, implicit download and implicit on-quit installation are disabled.
- Notify/Off download after consent; automatic mode downloads installable offers.
- electron-updater verifies SHA512 and the configured Windows publisher; signed Windows
  requires nonempty publisher configuration before download. Candidate metadata requires
  canonical SHA512; SHA256-only feeds are refused.
- Portable/managed reject download/install and open only a confirmed feed-derived link of the current offer:
  the `.zip` for portable, the `.deb` for managed Linux (DebUpdater metadata), whose text
  names apt upgrade from the VERA repository and installing the downloaded .deb. A missing or untrusted ZIP
  entry leaves the version notice with no download link.
- `updateDistribution` counts Linux as an AppImage only when VERA runs from the one in APPIMAGE (`ownAppImage` in
  main/app-image.ts): a terminal in another AppImage passes the variables of that one on, and AppImageUpdater
  replaces the file that APPIMAGE names.
- The apt repository is complete, signed by the key `delivery.json` records as `aptKey`, and lists exactly the
  part's deb by name, size and SHA-256; `delivery:verify` checks it with gpgv and warns when a Linux part has none.
- An update gives the AppImage the file name of its version. `appimage-filename-updated` then changes the
  [start at sign-in](desktop-shell.md) to the new file, only while that start is on (REQ-PLAT-6827133d).
- Downloaded metadata/backend stay pinned. Deferred requests keep windows and turns alive.
  Core activity includes active promises and pending approvals, independently of UI subscriptions.
- WorkbenchRuntimes synchronously checks pending lifecycle changes and each runtime SessionsHost's queued
  operations/core activity, then locks new admission on all of them.
  Main drains session/workbench/settings/log persistence before explicit quitAndInstall.
- electron-updater reports a failed installation only with its `error` event and then does not quit.
  `ElectronUpdateBackend.install` turns that event into an exception, so main logs it and quits without the update;
  the next start offers it again.
- Errors/logs expose bounded categories. Notes are bounded React text.

## Change map

| Change | Start | Focused proof |
|---|---|---|
| modes/safety | main/updates.ts | updates.test.ts |
| Terminal notice and highlights | main/profile-terminal.ts, main/updates.ts, shared/release-notes.ts | updates.test.ts, terminal-preview.test.ts, release-notes.test.ts |
| channels/integrity | main/update-backend.ts | update-backend.test.ts, tests/packaging/probe-upgrade.mjs |
| admission | core sessions/service.ts, main/sessions.ts/index.ts | approvals.test.ts, sessions.test.ts |
| UI/IPC | shared updates/ipc/events, renderer updates.tsx | shared/UI tests, tests/e2e/updates.spec.ts |
| build/feed | update-config.mjs, package.mjs, update-feed.mjs | tests/packaging/updates.test.ts, packaging.test.ts |
| release feed/publishing | update-config.mjs releaseFeed, delivery/build-vera-installers.mjs, delivery/publish-github-release.mjs | tooling/github-release.test.ts, delivery.test.ts |
| deb apt repository | delivery/apt-repository.mjs, build-vera-installers.mjs, verify-delivery.mjs | tooling/apt-repository.test.ts (apt end to end on Linux) |

## Key behaviors

REQ-FUNC-a16121c6 discovery; REQ-FUNC-d11a1f5c downloads; REQ-REL-61e5471c safe install;
REQ-PLAT-f905ba1a distribution limits; REQ-UX-a809496e controls/events; REQ-PLAT-b4057998 apt repository;
REQ-PLAT-be9e76a2 apt repository verification.
[Exact contract](../specs/REQ-FUNC-a16121c6.md).

## Files

Paths relative to05_Software:

- src/libraries/shared/src/{updates,settings,ipc,events}.ts — state/actions/preferences.
- src/apps/desktop/src/main/{updates,update-backend,index,sessions}.ts — lifecycle/adapters.
- src/libraries/core/src/sessions/service.ts — actual activity.
- renderer components/updates.tsx/settings.tsx, App.tsx, mocks/mockApi.ts/locales — presentation.
- 02_Tools/release/{update-config,package,update-feed}.mjs — build/feed.
- 02_Tools/delivery/{apt-repository,build-vera-installers,verify-delivery,publish-github-release}.mjs — release
  feed, deb apt repository and publishing.
- tests/packaging/probe-upgrade.mjs — actual artifact updater probe: a managed (deb) build gets metadata only,
  SHA-512 is required and a corrupt hash is refused, install waits for a pending approval and then
  really installs, and a portable build gets the ZIP link after confirmation. It does not check data migration;
  it does not check upgrade data safety.
- shared updates.test.ts, main updates/update-backend.test.ts, core approvals.test.ts,
  renderer updates.test.ts, tests/packaging/updates.test.ts and tests/e2e/updates.spec.ts — proof seams.
