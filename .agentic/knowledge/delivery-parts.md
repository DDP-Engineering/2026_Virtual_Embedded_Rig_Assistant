# Delivery parts

## Routing

Select for `delivery:vera`, `delivery:plugins`, `delivery:plugin-deps`, `delivery:verify`,
`delivery:release`, `07_Delivery/vera-<version>/`, `delivery.json`, `SHA256SUMS`, `RELEASE-NOTES.md`,
delivery warnings and GitHub release publishing. Start at `02_Tools/delivery/delivery-common.mjs`; focused
tests are `05_Software/tests/tooling/delivery.test.ts` and `tests/tooling/github-release.test.ts`.
Building the installers themselves belongs to [native packaging](native-packaging.md) (also the
`components/` part); the update feed and the apt repository belong to [updates](updates.md); the catalog
format and signing to [plugin catalog](plugins-catalog.md). Version numbers and the release procedure are in
[Releases](../../01_Documentation/Releases.md).

## Purpose and boundaries

The delivery scripts collect independently built, checksummed parts into one folder per desktop version:
VERA for Windows, VERA for Linux, the plugin catalog, the offline dependency kits and the offline components.
A plugin ships in the catalog with its own version, so its fix can be installed from the zip without a new
installer; no default catalog address is compiled in (`VERA_PLUGIN_CATALOG_URL` sets one at build time). Everything in
`07_Delivery/` except `README.md` is git-ignored.

## Public interface

npm scripts from `05_Software`:

| Script | Writes |
|---|---|
| `delivery:vera -- --platform windows-x64\|linux-x64` | `vera-<platform>/`: runs `npm run package` (never `--test`) with the catalog of the `plugins/` part when `delivery.json` records it from the same commit and both trees are clean, else with a rebuilt unsigned one, and with the public GitHub release feed, another feed from `VERA_UPDATE_URL` or none when it is empty, then copies the installers and the update feed files named by `package-report.json` |
| `delivery:plugins [-- --signing-key <pem>]` | `plugins/`: runs `prepare:plugins`, signs the channel indexes when a key is given, adds `vera-plugins-<version>.zip` |
| `delivery:plugin-deps -- --platform … [--skip <ids>]` | `plugin-deps/vera-plugin-deps-<version>-<platform>.zip` from `vera catalog kit` (default `--skip freecad` on Windows, nothing on Linux; a kit of 2 GiB or more fails before it is written); needs network |
| `delivery:components` | `components/` ([native packaging](native-packaging.md)) |
| `delivery:verify [-- <folder> --7zip <path> --gpgv <path>]` | nothing; checks the delivery |
| `delivery:release [-- <folder>] [--publish]` | the GitHub draft release `v<version>`; `--publish` publishes it as the latest release |

```
07_Delivery/
  plugins/               working catalog release (prepare:plugins), packaged as <resources>/plugins/
  vera-<version>/
    vera-windows-x64/    VERA-<v>-win-x64.exe, VERA-<v>-win-x64.zip, feed files, RELEASE-NOTES.md, SHA256SUMS
    vera-linux-x64/      VERA-<v>-linux-*.AppImage, VERA-<v>-linux-*.deb, feed files, apt repository
                         with VERA_APT_KEY, RELEASE-NOTES.md, SHA256SUMS
    plugins/             <id>-<version>.zip, index*.json, *.sig when signed, vera-plugins-<version>.zip,
                         LICENSE.txt, SHA256SUMS
    plugin-deps/         vera-plugin-deps-<version>-<platform>.zip, SHA256SUMS
    components/          browser runtime and dictation model ZIPs, THIRD-PARTY-NOTICES.md, SHA256SUMS
    delivery.json        per part: version, commit, dirty flag, host, build time, signing, signed
                         plugin catalog (`pluginCatalogSigned`), update feed, apt key; files with SHA-256 and size
```

`<version>` is the desktop package version; while it is `0.0.0` the folder is `vera-0.0.0-<short commit>`.
`RELEASE-NOTES.md` is the English text of that version's release-notes file.

## Invariants

- A desktop part and a dependency kit are built only on their own platform's host.
- A build script refuses an existing part; `--replace` rebuilds only that part. A part is written in a
  staging folder and renamed into place at the end, so a failure leaves no half-written part.
- `delivery.json` belongs to one version; recording a part of another version fails. A lock file
  (`delivery.json.lock`) lets two part builds record their parts at the same time.
- `delivery:verify` checks every `SHA256SUMS` and `delivery.json` entry, one version throughout, the expected
  files per part, the model members inside each desktop artifact, the channel files, the plugin zips against
  the indexes, every present index signature, the apt repository and the components. It lists present and
  missing parts and exits 1 on a mismatch; it publishes nothing.
- Each Windows update channel lists both the installer and portable ZIP with matching sizes and SHA-512 hashes.
- Warnings do not fail `delivery:verify`; they mark the delivery as not ready to release: unsigned Windows
  installers, a catalog without `.sig` files, a desktop part whose bundled plugin catalog is not signed, a Linux part without an apt repository, a desktop part without
  an update feed, parts from different commits, and parts built from a tree with local changes.
- `delivery:release` runs `delivery:verify` first and refuses a `0.0.0-*` delivery, a missing desktop part,
  mixed commits, a dirty tree, installers built for another feed, desktop parts with different release notes and
  an asset of 2 GiB or more. Assets: the desktop files, `vera-plugins-<version>.zip`, the dependency kit zips and
  the components when present, `LICENSE.txt` and one combined `SHA256SUMS`; the release text comes from the
  release notes. The release is created with the full commit of the parts as its target, so the commit must
  already be on GitHub, and a tag `v<version>` that names another commit is refused. A release-notes date other
  than today is a warning. A draft is invisible to the feed. `--publish` needs a complete draft, marks it latest and waits
  until the feed serves the version; a version with a pre-release part (`1.2.0-beta.1`) is published as a
  GitHub pre-release, which the feed never serves.
- Plugin programs are never in the installer or the plugin zips; the dependency kit carries them
  ([plugin provisioning](plugins-provisioning.md) owns the kit layout).

## Key behaviors

- `REQ-FUNC-102c1232` — the `components` part.
- `REQ-SEC-3122193c` — the installers carry the signed plugin catalog.
- `REQ-REL-70db8095` — verification refuses missing or changed model members.
- `REQ-PLAT-be9e76a2` — apt repository verification.
- Parts, staging, `--replace` and `delivery.json` (no req).
- Delivery warnings and GitHub release publishing (no req).

## Files

- `02_Tools/delivery/delivery-common.mjs` — version and folder, host check, `SHA256SUMS`, `delivery.json`,
  staging, warnings.
- `02_Tools/delivery/build-vera-installers.mjs`, `build-plugin-packages.mjs`, `build-plugin-deps-kit.mjs` —
  part builders.
- `02_Tools/delivery/verify-delivery.mjs`, `verify-embedding-archive.mjs` — delivery check.
- `02_Tools/delivery/publish-github-release.mjs` — draft and published GitHub release.
- `05_Software/tests/tooling/delivery.test.ts`, `github-release.test.ts` — part and publishing seams.
- `07_Delivery/README.md` — offline installation on a bench ("INSTALL").
