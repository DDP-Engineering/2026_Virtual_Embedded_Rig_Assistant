# Repository tools and environment

Environment, build and release tooling, kept beside the project and outside product source.
Functional tests live in [05_Software/tests](../05_Software/tests/README.md) and measurement
harnesses in [05_Software/evaluators](../05_Software/evaluators/README.md).

```
02_Tools/
  environment/            setup, pinned toolchain, resource preparation, development launchers
  build/                  compilation and static checks
  release/                packaging, update-feed tooling, release environment launchers
  delivery/               versioned, checksummed deliveries in 07_Delivery
  runtime/                ignored, the locally installed Node.js
  cache/                  ignored, npm/Electron download caches and historical caches
  verification-policy.md  repository verification and handover policy
```

## Setup

Linux source setup also requires `build-essential`: npm builds the pinned node-pty N-API module
for the host. Windows uses the pinned package's x64 N-API prebuild and bundled ConPTY helpers.
`release/package.mjs` stages only the host node-pty runtime outside ASAR and includes app-local
Windows runtime DLLs. `--output-root=<absolute folder>` confines packaging to an owned root;
`--reuse-bundled-plugins` verifies and reads the existing bundled catalog without rebuilding it.
`--bundled-plugins=<absolute folder>` selects an owned catalog destination/source for isolated builds.
`--windows-runtime=<absolute folder>` stages a separate runtime cache with the same committed pins
and Microsoft signature checks; `VERA_VC_REDIST_DIR` names a source DLL folder instead of the download.

Both platforms require Python 3.11.4+ and Git. Setup installs Node.js in `02_Tools/runtime/`
and project dependencies in `05_Software/node_modules/`.

| | Windows | Ubuntu |
|---|---|---|
| Install or repair | `python 02_Tools/environment/setup.py` | `python3 02_Tools/environment/setup.py` |
| Check only | `python 02_Tools/environment/setup.py --check` | `python3 02_Tools/environment/setup.py --check` |

The setup script:
- downloads Node.js (version and SHA-256 pinned in [toolchain.json](environment/toolchain.json))
  into `runtime/`;
- runs `npm ci` in `05_Software` when `node_modules/.package-lock.json` is missing or older than
  `package-lock.json`. The npm and Electron download caches live in `02_Tools/cache/`.
- on Ubuntu, checks the system libraries Electron and headless end-to-end tests need, and prints the
  `sudo apt install …` line for any that are missing. It never installs system packages itself.

`runtime/` and `cache/` are not in Git; running the setup again recreates them.

## Running npm with the local Node.js

From `05_Software`, select the changed test files:

```
python ../02_Tools/environment/npmw.py npx vitest run <test-files>
python ../02_Tools/environment/npmw.py node --version
python ../02_Tools/environment/npmw.py npm run vera -- chat
```

The last command builds the CLI and opens an offline terminal preview. For a profile session,
append `--workbench "<existing workbench path>"`. See [terminal usage](../05_Software/help/en/getting-started.md).

The full `npm run verify:all` and the complete E2E suite run at a milestone or before a release,
not for every change. See the [verification policy](verification-policy.md).

The AEGIS commands in `.agentic/aegis.toml` use the same wrapper, so they do not depend on the
Node.js installed on the system, if any.

## Packages for tools outside 05_Software

Node finds packages by walking up from the importing file, so it never reaches
`05_Software/node_modules/` from here. Every JavaScript tool in this folder imports its packages through
[environment/software.mjs](environment/software.mjs), which resolves them as `05_Software/package.json`
would: one pinned dependency tree, no second install and no global tools. The same module exports the
absolute `05_Software` path that tools use for their inputs and outputs. The development launcher
`dev-renderer.mjs`, like its npm script, runs from `05_Software`.

`npm run lint` and `npm run format` check these folders in a second Biome pass with the
`05_Software` configuration, so `environment/`, `build/`, `release/` and `delivery/` follow the same rules
as the software. `runtime/` and `cache/` are never linted.

## Environment

| File | Purpose | Invocation and result |
|---|---|---|
| `toolchain.json` | Pinned Node.js version, archive hashes, Linux system libraries | Read by `toolchain.py`. |
| `toolchain.py` | Shared paths and environment for the Python tools | Imported by `setup.py` and `npmw.py`. |
| `setup.py` | Checks and installs the toolchain and npm packages | See [Setup](#setup). |
| `npmw.py` | Runs npm, npx or node from the local toolchain in the current folder | `python ../02_Tools/environment/npmw.py npm run <script>` from `05_Software`. |
| `software.mjs` | `05_Software` path and its pinned packages for the JavaScript tools here | Imported; no command of its own. |
| `prepare-model.mjs` | Verifies every registered model's assets against its pinned manifest and downloads missing files when allowed | `npm run prepare:model`; writes `05_Software/src/models/`. `-- --offline` only verifies the existing cache. |
| `prepare-uv.mjs` | Verifies or downloads the pinned uv binary for this platform | `npm run prepare:uv`; writes `05_Software/src/uv/`. `--offline` refuses a missing archive. |
| `prepare-plugins.mjs` | Builds the official plugins into the bundled catalog release with a private CLI build | `npm run prepare:plugins`; replaces `07_Delivery/plugins/` (git-ignored). |
| `prepare-windows-runtime.mjs` | Unpacks the Microsoft VC++ DLLs the manifest names from the pinned Microsoft setup program, checking hashes and the Microsoft signature | `npm run prepare:windows-runtime` on Windows; writes `05_Software/src/windows_runtime/`. `VERA_VC_REDIST_DIR` can name a folder with the DLLs instead of the download. |
| `dev-renderer.mjs` | Starts only the renderer's Vite server from the desktop configuration, without Electron | `npm run dev:renderer`; set `VITE_API=mock` for simulated data. Prints the URL and `VERA_RENDERER_READY`. E2E browser specs start it too. |

`npm run dev` and `npm run build` call `electron-vite` directly and need no tool of their own.

## Build

| File | Purpose | Invocation and result |
|---|---|---|
| `build-cli.mjs` | Bundles the CLI entry and its grep, PDF and embedding workers with esbuild | `npm run build:cli`; writes `05_Software/src/apps/cli/dist/`. `npm run vera -- …` runs it first. |
| `check-i18n.mjs` | Compares the EN/RO/DE/FR catalogs with the translation keys the renderer uses: missing, unused and translation-only keys | `npm run check:i18n`; non-zero exit on errors. `--fixture <json>` checks a negative scenario; its tests are in `05_Software/tests/tooling/i18n.test.ts`. |
| `check-help.mjs` | Checks the app help (`05_Software/help/<lang>/`) and the official plugins' `help/<lang>.md`: the same page set in en/ro/de/fr, relative links naming an app page, no title-only page, and a current generated `shortcuts.md` | `npm run check:help`; non-zero exit on errors; `--fixture <json>` checks a negative scenario; tests in `05_Software/tests/tooling/help.test.ts`. |
| `check-release-notes.mjs` | Checks `05_Software/release-notes/*.yaml`: file names and versions, categories, all four languages, at most 100 characters per text, no file names or ids, at most 10 entries per category; warns when `CHANGELOG.md` changed without release notes | `npm run check:release-notes`, part of `npm run verify`; tests in `05_Software/tests/tooling/release-version.test.ts`. Rules: [01_Documentation/Releases.md](../01_Documentation/Releases.md). |
| `plugin-catalogue.mjs` | Writes the printable plugin catalogue `06_SoftwareDocu/plugin-catalogue.html` from every `05_Software/plugins/<id>/plugin.yaml`, its skills, `catalog.yaml` and `packs.yaml`: overview by pack, then one card per plugin with version, maintainer, platforms, dependencies and dependants, programs and their installation, command risk counts, settings, skills and documentation | `npm run docs:plugins`; `-- --lang ro\|de\|fr` writes `plugin-catalogue.<lang>.html`, `-- --pdf` also prints an A4 PDF with the installed Electron (both ignored by Git); `npm run check:plugin-catalogue`, part of `npm run verify`, fails when the committed page is out of date. |
| `generate-help-shortcuts.mjs` | Writes `help/<lang>/shortcuts.md` from the shared shortcut registry and the interface catalogs | `npm run help:shortcuts`; tested by `05_Software/tests/tooling/help-shortcuts.test.ts`. |

## Release

| File | Purpose | Invocation and result |
|---|---|---|
| `package.mjs` | Prepares resources, builds the desktop, assembles native dependencies and produces the platform installers; checks payload and build separation and reports sizes without a limit | `npm run package` for release, `npm run package:test` for the instrumented build. Staging in `05_Software/release_tmp/`, artifacts and `package-report.json` in `release_tmp/{release,test}/`. Publishes nothing. |
| [Windows CLI console host](../05_Software/src/apps/cli/windows/ConsoleHost.cs) | Windows packaging builds this small console executable with the inbox x64 .NET Framework 4 compiler. It forwards arguments to the packaged Electron runtime and restores the terminal modes after interactive use. | The packaged `vera-cli.cmd` calls the host. |
| `installer.nsh` | Removes the start at sign-in when the Windows uninstaller runs, but not in an update | Included in the NSIS installer by `package.mjs` (`nsis.include`). |
| `package-checks.mjs` | Reusable checks for PDF.js resources, native files, test hooks and payload content | Imported by packaging, the update probe and packaging tests. |
| `embedding-payload.mjs` | The packaged members of the registered embedding models from their source pins, and the check of installed paths against those pins | Imported by `package.mjs` and `delivery/verify-embedding-archive.mjs`. |
| `third-party.mjs` | Every third-party package and native library in the installers with version, license and license text | Imported by the desktop build (Settings → About) and packaging (`THIRD-PARTY-NOTICES.txt`); tests in `05_Software/tests/tooling/third-party.test.ts`. |
| `update-config.mjs` | Validates the update-feed URL and builds the electron-builder publish configuration | Imported by the desktop Vite configuration and `package.mjs`. Release requires HTTPS; the instrumented build also allows loopback HTTP. |
| [catalog-release.md](release/catalog-release.md) | Plugin catalog release per VERA version: channel indexes, Ed25519 index signing, where the private key lives, publishing | Read before publishing a catalog; `catalog-signing-key.pub.pem` is the public key the desktop build pins (`pluginCatalogKey` in `update-config.mjs`). |
| `update-feed.mjs` | Serves a local update feed and records its requests | `startUpdateFeed(directory, port)`, loopback only; used by the update probe and its tests. |
| `set-version.mjs` | Sets the app version in the four workspace packages and the lockfile, rolls `## [Unreleased]` of `CHANGELOG.md` into the release and archives older releases, and turns `release-notes/unreleased.yaml` into `<version>.yaml` | `node ../02_Tools/release/set-version.mjs <x.y.z> [<yyyy-mm-dd>]` from `05_Software`; refuses a version that is not SemVer or not higher. Procedure: [01_Documentation/Releases.md](../01_Documentation/Releases.md). |
| `smoke-live.mjs` | Builds a release build and launches the app's real-provider check | `npm run smoke:live -- --provider openai` or `--provider custom:slug`, optional `--data <userData>`. Uses the app's configuration and credentials and may send real requests to the provider. |
| `probe-windows-offline.ps1` | Verifies the hash of an instrumented Windows ZIP, confirms existing network isolation, extracts it and launches the packaging probe | `-Artifact <zip> -ExpectedSha256 <sha256> -EvidenceDirectory <directory>`. Refuses active non-loopback adapters, interfaces or routes; never disconnects the host itself. Writes metadata, logs, `probe.json` and `completion.json`. |
| `probe-windows-sandbox.ps1` | Prepares the `.wsb` configuration, the guest start script and hashes for the offline Windows probe | `-Artifact <instrumented-zip> -EvidenceDirectory <directory>`, optional `-Launch` to open Windows Sandbox and start the probe in the guest. |
| `probe-linux-offline.sh` | Runs an instrumented AppImage in an offline Linux VM and collects the probe results | `bash 02_Tools/release/probe-linux-offline.sh <AppImage> <existing-evidence-directory> <test-user>`. Needs root, Python 3 and Xvfb; takes active adapters down and restores them. For the test VM, not the development host. |
| [sandbox/](release/sandbox/README.md) | Manual Windows Sandbox template | See its README. |

Packaging needs a native Windows or Linux x64 host. It rebuilds the staging and output folders of the
chosen mode; they are not an archive for deliveries. Model preparation can need the network. Selected,
validated deliveries belong to `07_Delivery`, collected by the [delivery scripts](#delivery). The
package smoke and update probe that check built artifacts are tests, in
[05_Software/tests/packaging](../05_Software/tests/README.md#packaging).

## Delivery

Independent parts, collected with checksums in `07_Delivery/vera-<version>/`: VERA for Windows, VERA
for Linux, the plugins, their offline dependency kits per platform and the offline components
(Chromium and Whisper). All parts of a release come from the same commit. `<version>` is the desktop
package version (`src/apps/desktop/package.json`); while it is `0.0.0` the folder is
`vera-0.0.0-<short commit>`. Run from `05_Software`, each with
`python ../02_Tools/environment/npmw.py npm run …`.

| File | Purpose | Invocation and result |
|---|---|---|
| `delivery-common.mjs` | Version and folder name, host check, SHA-256, `SHA256SUMS`, `delivery.json`, part staging | Imported; tests in `05_Software/tests/tooling/delivery.test.ts`. |
| `build-plugin-packages.mjs` | Runs `prepare:plugins`, signs the channel indexes when a key is given, adds one archive of the whole catalog | `npm run delivery:plugins [-- --signing-key <pem>]`; writes `plugins/`. Without a key `delivery.json` records `signed: false`. Any host. |
| `build-vera-installers.mjs` | Runs `npm run package` (release mode only) with the signed catalog of the `plugins/` part when it comes from the same clean commit, and with the public update feed (`update-config.mjs` `releaseFeed`, the latest GitHub release) and copies the installers and update feed files (`*.yml`, `*.blockmap`) that `package-report.json` names | `npm run delivery:vera -- --platform windows-x64\|linux-x64`; writes `vera-<platform>/` and records `updateFeed` in `delivery.json`. `VERA_UPDATE_URL` names another feed; set empty, the installers have none. On Linux, `VERA_APT_KEY` (a GnuPG secret key) adds the signed apt repository next to the deb (`apt-repository.mjs`) and records its fingerprint as `aptKey`; a key that names no or several secret keys fails before packaging. Only on that platform's host. |
| `apt-repository.mjs` | The flat apt repository of the deb (`deb [signed-by=...] <feed> /`): Packages from `dpkg-deb --field` plus file name, size and SHA-256, Packages.gz, Release, InRelease and Release.gpg signed with SHA-512, the public key `vera-archive-keyring.gpg`; and its check with `gpgv` | Used by `build-vera-installers.mjs` and `verify-delivery.mjs`. Tests in `05_Software/tests/tooling/apt-repository.test.ts`; on Linux with dpkg-deb and apt they run unprivileged `apt-get update`, a simulated upgrade and a download through a GitHub-like redirect. |
| `build-plugin-deps-kit.mjs` | Runs `vera catalog kit` into a temporary folder and zips it | `npm run delivery:plugin-deps -- --platform windows-x64\|linux-x64 [--skip <ids>]`; writes `plugin-deps/vera-plugin-deps-<version>-<platform>.zip`. Needs network (~1.7 GB) and the pinned uv; only on that platform's host. Leaves FreeCAD out on Windows unless `--skip` names others: with it the kit passes GitHub's 2 GiB asset limit. |
| `components.mjs`, `build-components.mjs` | Fetch the Chrome for Testing ZIP of both platforms and the Whisper files from the pins in the Desktop source, zip each model, write `THIRD-PARTY-NOTICES.md` (with `licenses/Apache-2.0.txt`) and `SHA256SUMS` | `npm run delivery:components`; writes `components/`. Needs network (~730 MB). Any host. Tests in `05_Software/tests/tooling/components.test.ts`. |
| `verify-delivery.mjs` | Checks every `SHA256SUMS` and `delivery.json` entry, both model manifests, their pinned assets and notices inside each desktop artifact, one version throughout, the expected files per part, the plugin zips against the indexes, every index signature that is present and the components against the Desktop pins. A missing signature is a mismatch only when `delivery.json` records the plugins as signed; an unsigned catalog, installers with an unsigned plugin catalog, unsigned Windows installers, installers without an update feed, parts built from different commits and parts built from a tree with local changes pass, each with a line under `WARNING`. Each channel file (`latest.yml`, …) must be of its platform, name the desktop version and list only installers of its part with their size and SHA-512. An apt repository in the Linux part must be complete, signed by the `aptKey` of `delivery.json` (gpgv with the part's keyring) and list the part's deb with its size and SHA-256; a Linux part without one warns | `npm run delivery:verify [-- <folder> --7zip <path> --gpgv <path>]`, default the folder of this checkout. Desktop parts require full 7-Zip (`7z` on Windows or `7zz` on Linux, or its path via `--7zip`); the apt check needs `gpgv` (on PATH or from Git for Windows, else `--gpgv`). Lists present and missing parts; exit 1 on a mismatch. Publishes nothing. |
| `verify-embedding-archive.mjs` | Checks the embedding model files inside a desktop archive against the source pins, reading archive members only | Imported by `verify-delivery.mjs`; installers are never launched. |
| `publish-github-release.mjs` | Publishes a verified delivery as the GitHub release `v<version>` of the public repository, whose latest release is the update feed. Refuses a `0.0.0-*` delivery, a missing desktop part, parts from different commits or a dirty tree, and installers built for another feed. Uploads the desktop parts (with the apt repository when the Linux part has one), the plugin catalog zip, dependency kits and offline component archives with their notices when present, `LICENSE.txt` and one combined `SHA256SUMS`. The parts' release notes become the release text with a downloads table | `npm run delivery:release [-- <folder> --7zip <path> --gpgv <path>]` runs `delivery:verify`, then creates or completes a draft (a rerun uploads only missing or changed files) and checks every asset's size and digest. `npm run delivery:release -- --publish` publishes that draft as the latest release and waits until the feed serves it. Needs `gh` signed in with write access; `--repo owner/name` for another repository. Tests in `05_Software/tests/tooling/github-release.test.ts`. |

Every build script refuses an existing part; `--replace` rebuilds only that part. A part is built in
`.staging-<part>` next to it and renamed at the end, so a failure leaves no half-written part. Each script
prints the part folder, its files with sizes and the next step.

```
07_Delivery/
  README.md
  plugins/                   working catalog release (prepare:plugins), bundled into the installer
  vera-<version>/
    vera-windows-x64/        VERA-<v>-win-x64.exe (NSIS), VERA-<v>-win-x64.zip (portable), RELEASE-NOTES.md, SHA256SUMS,
                             update feed files: latest.yml, beta.yml, VERA-<v>-win-x64.exe.blockmap
    vera-linux-x64/          VERA-<v>-linux-*.AppImage, VERA-<v>-linux-*.deb, RELEASE-NOTES.md, SHA256SUMS,
                             update feed files: latest-linux.yml, beta-linux.yml
                             apt repository with VERA_APT_KEY: Packages, Packages.gz, Release, InRelease,
                             Release.gpg, vera-archive-keyring.gpg
    plugins/                 <id>-<version>.zip, index.json, index-stable.json, index-pre-release.json,
                             (*.sig when signed), vera-plugins-<version>.zip, LICENSE.txt, SHA256SUMS
    plugin-deps/             vera-plugin-deps-<version>-windows-x64.zip, …-linux-x64.zip, SHA256SUMS
    components/              chrome-win64.zip, chrome-linux64.zip, whisper-base.zip, whisper-small.zip,
                             THIRD-PARTY-NOTICES.md, SHA256SUMS
    delivery.json            version, commit, host, update feed and apt key per part, files with SHA-256 and size
```

Everything below `07_Delivery/` except `README.md` is git-ignored. Installing from a delivery:
[07_Delivery/README.md](../07_Delivery/README.md).

## Where generated files go

- Desktop build: `05_Software/src/apps/desktop/out/`; CLI build: `05_Software/src/apps/cli/dist/`.
- Prepared models, uv and DLLs: `05_Software/src/models/`, `src/uv/` and `src/windows_runtime/`.
- Packaging: `05_Software/release_tmp/`, staging and output separated by mode.
- Deliveries: `07_Delivery/vera-<version>/`.
- Environment, build and release caches: `02_Tools/cache/`. Evaluator scratch never goes here; see
  [evaluators](../05_Software/evaluators/README.md#where-everything-lives).

This README describes the existing commands; a tool being present does not mean its probe was run or
that a release was validated.
