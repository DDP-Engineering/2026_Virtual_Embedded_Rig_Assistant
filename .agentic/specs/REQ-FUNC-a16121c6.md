# Auto-update contract

Applies to REQ-FUNC-a16121c6, REQ-FUNC-d11a1f5c, REQ-REL-61e5471c,
REQ-PLAT-f905ba1a and REQ-UX-a809496e.

## Behavior inventory

| Trigger/state | Response | Positive oracle | Boundary/failure |
|---|---|---|---|
| enabled startup / every Update check interval (application Advanced `updateInterval`, 1-168 h, default 6) | generic metadata check | offer or current | Off no scheduled check; offline error |
| Check now / Off | explicit metadata check | available | no automatic artifact request in Off |
| beta | greatest newer beta or stable | stable selected when greater | no downgrade; latest excludes prerelease |
| consent / automatic | verified download | progress then ready | checksum/publisher failure not ready |
| restart / next quit | safety gate then persisted shutdown/install | newer installed executable | active turns/approval preserved |
| portable / deb | announce | notes and confirmed link to the portable ZIP / the .deb, deb text names apt upgrade | no in-app download/install |
| settings/events | strict snapshot and localized controls | live banner/release notes | unsafe feed text treated as text |

## Feed and distribution

VERA_UPDATE_URL is compiled into main and supplied to builder generic publish metadata;
runtime environment and renderer requests cannot change it. Empty means unconfigured
and creates no requests. URLs require HTTPS, no credentials/fragment. Instrumented
local test builds additionally accept HTTP on127.0.0.1/localhost/[::1], fixed at build.
Release builds exclude that allowance.

Latest checks stable metadata only. Beta checks beta and latest, compares valid semver,
and selects the greatest compatible version newer than app.getVersion. No downgrades.
Each channel has an independent electron-updater instance with autoDownload=false
and autoInstallOnAppQuit=false. The selected instance owns download and install.
Signed Windows builds retain builder publisherName; digest verification is updater-owned.
Every candidate file requires a canonical SHA512 digest; SHA256-only metadata is refused
before an offer/download. Managed Linux uses DebUpdater for metadata with artifact actions
gated off; it can check without APPIMAGE.
Windows channel metadata lists the NSIS installer and portable ZIP, each with its size and SHA512.
The legacy primary entry still names the installer. Windows portable uses the same metadata path
with in-app artifact actions prohibited. An offer without a safe ZIP entry has no download link.
Linux APPIMAGE selects AppImage when VERA runs from that AppImage; other Linux distributions are
manager-owned, also when a terminal in another AppImage passes its APPIMAGE on. The offer link is the
feed file of the running distribution: `.exe` for NSIS, `.zip` for Windows portable, `.AppImage` for
AppImage and `.deb` for deb.

## IPC/state

update.get({}), update.check({}), update.download({confirmed:true}),
update.restart({}), update.openRelease({confirmed:true,version}) return strict snapshots.
Download requires an available installable offer. OpenRelease requires the current
portable or deb offer/version; the main-derived link stays on the fixed feed origin.
Invalid states produce standard VeraError, never raw updater errors/paths/URLs.

Snapshot: distribution, configured, phase(idle/checking/current/available/downloading/
ready/deferred/error), offer(version,notes,link), progress0..100 or null, errorCode (NETWORK/INTEGRITY/UNCONFIGURED/INSTALL) or null.
AppEvents: update.available {version,notes}, update.changed {snapshot}.
Notes are bounded plain text. Update preferences live in settings schemaVersion 1.

## Ordering and recovery

Checks/downloads serialize; repeated calls reuse pending operations or return BUSY.
Settings changes affect the next check and scheduling; a downloaded offer stays tied
to its verified selected backend and is not replaced by another check.
Unrelated settings notifications preserve the existing deadline; a saved interval change restarts the wait
without an extra check.
Automatic mode downloads after discovery; Off and Notify require explicit consent.
Quit/restart requests during live work are deferred without closing windows, aborting
turns or disposing services. Core activity includes actual active promises and unresolved
approvals independently of UI subscription. After quiescence the host atomically closes
new-session-operation admission, drains owned services/logs, then calls quitAndInstall once.
Failure to drain prevents installation and remains diagnosable. Install cannot run from
updater's implicit quit hook. Portable/deb never enter this path.

## Verification

Focused service/adapter/schema/UI and immediate-consumer tests on Windows/native Ubuntu,
plus exact-artifact installed vN->vN+1 local-feed upgrade and deferred real-turn acceptance,
and packaged portable metadata-only acceptance (`tests/packaging/probe-upgrade.mjs`).
Raw logs/exit codes and SHA256/SHA512 bind evidence to source and package bytes.
Upgrade data-migration safety is not verified; clean/offline/CRT/kernel checks are separate.
