# Delivery

Three independent deliverables: VERA for Windows, VERA for Linux, and the plugins with their offline
dependency kits. A fixed plugin can be installed from its zip without a new installer. Everything here except this README is git-ignored.

```
07_Delivery/
  plugins/                   working catalog release, built by npm run prepare:plugins
  vera-<version>/
    vera-windows-x64/        VERA-<v>-win-x64.exe (installer), VERA-<v>-win-x64.zip (portable), RELEASE-NOTES.md, SHA256SUMS,
                             update feed files (latest.yml, beta.yml, alpha.yml, VERA-<v>-win-x64.exe.blockmap)
    vera-linux-x64/          VERA-<v>-linux-*.AppImage, VERA-<v>-linux-*.deb, RELEASE-NOTES.md, SHA256SUMS,
                             update feed files (latest-linux.yml, beta-linux.yml, alpha-linux.yml)
                             apt repository with VERA_APT_KEY (Packages, Packages.gz, Release, InRelease,
                             Release.gpg, vera-archive-keyring.gpg)
    plugins/                 <id>-<version>.zip, index.json, index-stable.json, index-pre-release.json,
                             (*.sig when signed), vera-plugins-<version>.zip, LICENSE.txt, SHA256SUMS
    plugin-deps/             vera-plugin-deps-<version>-windows-x64.zip, …-linux-x64.zip, SHA256SUMS
    components/              chrome-win64.zip, chrome-linux64.zip, whisper-base.zip, whisper-small.zip,
                             THIRD-PARTY-NOTICES.md, SHA256SUMS
    delivery.json            version, commit, host, update feed and apt key per part, files with SHA-256 and size
```

`<version>` is the desktop package version; while it is `0.0.0` the folder is `vera-0.0.0-<short commit>`.

## Building a delivery

From `05_Software`, each with `python ../02_Tools/environment/npmw.py npm run …`:

| Part | Command | Host |
|---|---|---|
| `plugins/` | `npm run delivery:plugins [-- --signing-key <private-key-file>]` | any |
| `vera-windows-x64/` | `npm run delivery:vera -- --platform windows-x64` | Windows x64 |
| `vera-linux-x64/` | `npm run delivery:vera -- --platform linux-x64` | Linux x64 |
| `plugin-deps/` | `npm run delivery:plugin-deps -- --platform windows-x64` or `linux-x64` (1.6 to 1.8 GB download) | that platform |
| `components/` | `npm run delivery:components` (~730 MB download: the browser runtime of both platforms and both dictation models) | any |
| check | `npm run delivery:verify [-- <folder>]` | any |
| GitHub release | `npm run delivery:release [-- <folder>]`, then `npm run delivery:release -- --publish` | any, with `gh` signed in |

Build `plugins/` first, with the signing key: `delivery:vera` puts that signed catalog into the installers when it
comes from the same commit without local changes, else it builds an unsigned one. Plugins installed from an
unsigned catalog lose their tools after an app update that brings newer versions.

A part that exists is refused; `--replace` rebuilds only that part. `delivery:verify` checks the checksums,
`delivery.json`, the version, the expected files, the plugin zips against the indexes and the index
signatures, the components against the pins in the Desktop source, lists the missing parts, and exits 1 on a
mismatch. It publishes nothing. The scripts are
described in [02_Tools/README.md](../02_Tools/README.md#delivery); signing and publishing the catalog in
[catalog-release.md](../02_Tools/release/catalog-release.md).

The installer already contains the model, uv, the VC++ runtime (Windows) and the official plugin catalog
(manifests, skills and scripts). It needs no network to install or start. The plugins' programs are not in the
installer or the plugin zips; the dependency kit carries them.

The desktop packages also contain the headless CLI. Run `vera-cli.cmd --help` from the Windows
installation folder or the extracted ZIP. The deb installs `/usr/bin/vera-cli`. Extract the AppImage
with `--appimage-extract` and run `./squashfs-root/vera-cli --help`.

`plugins/` at the top is the working catalog release that development runs read and `npm run package` ships
as `<resources>/plugins/`.

## Publishing a release

The installers check for updates in the public GitHub repository: their feed is
`https://github.com/DDP-Engineering/2026_Virtual_Embedded_Rig_Assistant/releases/latest/download/`, which GitHub
redirects to the files of the newest published release that is not marked pre-release. Publishing a release
therefore offers it to every installed VERA.

1. Give the desktop package its version and commit. From that commit, build `plugins/` with the signing key
   first, then both desktop parts, which take their catalog from it. A build host with its own checkout needs
   `vera-<version>/plugins/` and `vera-<version>/delivery.json` there before `delivery:vera`. Build
   `plugin-deps/` when it belongs to the release. Use `npm run delivery:components` to include the offline
   Chromium and Whisper downloads.
2. `npm run delivery:release` checks the delivery, refuses a dirty tree, mixed commits or installers built for
   another feed, and uploads the assets into a **draft** `v<version>`. When `components/` is present, the
   draft includes both Chromium ZIPs, both Whisper ZIPs and their licence notices. Their checksums appear in
   the combined `SHA256SUMS`. A draft is invisible to the update feed.
3. Review the draft on GitHub and edit its text if needed.
4. `npm run delivery:release -- --publish` publishes the draft as the latest release and waits until the feed
   serves the new `latest.yml` and `latest-linux.yml`.

A version with a pre-release part (`1.3.0-beta.1`) is published as a GitHub pre-release, which the feed does not
serve, so the Beta channel gets no updates yet.

### The apt repository of the deb

The same feed folder is a flat apt repository for the deb: users add
`deb [signed-by=/usr/share/keyrings/vera-archive-keyring.gpg] <feed> /` and its key, as the help page
Settings > Updates shows, and `apt upgrade` installs each published release. The Linux part carries the
repository only when `VERA_APT_KEY` names the signing key while `delivery:vera -- --platform linux-x64` runs;
without it `delivery:verify` warns that deb installs only get the download link.

- Create the key once on the Linux build host and keep the secret key safe; every release must be signed by it:
  `gpg --quick-gen-key "VERA archive <address>" ed25519 sign never`, then
  `export VERA_APT_KEY=<fingerprint>` before `delivery:vera`.
- `delivery:verify` checks the signature with `gpgv` (on PATH, Git for Windows' `usr/bin/gpgv.exe`, or
  `--gpgv <path>`), that it is by the key recorded in `delivery.json`, and the Packages and Release hashes
  against the deb.
- Changing the key breaks `apt update` for every user who installed the old one; they must install the new key.

## INSTALL on a bench without network

Copy the parts you need: `vera-<platform>/`, for plugin programs `plugin-deps/` (the zip of your
platform), and for the Interactive Browser and dictation `components/`. `plugins/` is needed only for plugins
newer than the installer.

1. **Check the files.** Linux: `sha256sum -c SHA256SUMS` in each folder. Windows (PowerShell):
   `Get-FileHash <file> -Algorithm SHA256` and compare with the line in `SHA256SUMS`.
2. **Install VERA.**
   - Windows: run `VERA-<v>-win-x64.exe` (per user, no administrator rights). Portable: extract
     `VERA-<v>-win-x64.zip` and start `vera.exe`; its data stays in `data\` beside it.
   - Linux: `sudo apt install ./VERA-<v>-linux-amd64.deb`, or `chmod +x` the AppImage and run it. The
     AppImage needs FUSE 2 (`libfuse2`, on Ubuntu 24.04 `libfuse2t64`); without it, start it with
     `--appimage-extract-and-run`. VERA needs glibc 2.34 or newer (Ubuntu 22.04, Debian 12, RHEL 9). On
     Ubuntu 24.04, which restricts user namespaces, use the deb.
3. **Install plugins.** The Plugins page lists the official plugins of this version from the catalog inside
   the installer; install them from there. For a newer plugin from this delivery, choose
   **Install from zip…** and pick `plugins/<id>-<version>.zip`.
4. **Make their programs ready offline.** Extract `vera-plugin-deps-<version>-<platform>.zip`. Close VERA
   and set `plugins.kit` in its `settings.json` to the extracted folder (the one with `kit.json`), for example
   `"plugins": { "kit": "D:\\vera-plugin-deps-<version>-windows-x64" }`. `settings.json` is in
   `%APPDATA%\VERA\` (Windows), `~/.config/VERA/` (Linux) or `data\` of the portable folder. Then start
   VERA and choose **Install dependencies** on the plugin page, or run
   `vera-cli plugin provision --id <id> --workbench <folder> --data <folder of settings.json>`; without
   `--data` the command uses a temporary folder and installs nothing into VERA. The Windows kit leaves out
   FreeCAD, which is downloaded from the network.
5. **Vendor programs** such as KiCad, LTspice or STM32CubeProgrammer are never in the kit; the kit's
   `README.md` lists each one with its download page. Install them separately.

Every file from the kit is checked against the SHA-256 in the installed plugin's manifest; a changed file is
refused. Remove `plugins.kit` to install from the network again.

6. **Browser runtime and dictation models.** In VERA, open Settings > Web access and choose
   **Install from file…**, then pick `components/chrome-win64.zip` (Windows) or `chrome-linux64.zip` (Linux).
   In Settings > Dictation choose **Install from file…** on a model and pick `whisper-base.zip` or
   `whisper-small.zip`. VERA checks each file against the SHA-256 it pins and refuses a changed or other file;
   it makes no network request. `THIRD-PARTY-NOTICES.md` lists their sources and licences.
