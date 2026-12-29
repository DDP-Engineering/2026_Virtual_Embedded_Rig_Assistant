# Plugin catalog release

Each VERA version has one catalog release of the official plugins. It is a flat folder, published as it is
(for example as the assets of one Gitea release). A mirror is a plain copy of that folder. The format and the
client rules are in spec `.agentic/specs/REQ-DATA-b40d3f9b.md` (§3, §3.1, §5).

## What the folder holds

| File | Read by | Signed |
|---|---|---|
| `<id>-<version>.zip` | every channel; one zip per plugin, stored once | through the SHA-256 in the signed index |
| `index.json` | the bundled catalog in the installer (`<resources>/plugins/`), every official plugin | no: the installer is the trust anchor. The app keeps `index-pre-release.json` and its `.sig` as proof of an installed plugin, so the bundled folder must hold them too |
| `index-stable.json` | remote catalog, channel Stable: plugins of version `1.0.0` and higher | `index-stable.json.sig` |
| `index-pre-release.json` | remote catalog, channel Pre-release: every plugin, 0.x included | `index-pre-release.json.sig` |

The user chooses the channel on the Plugins page (Catalog settings, Channel); Stable is the default.
A remote index whose `.sig` is missing (404) is refused as `unsigned`. One whose signature does not verify
with the public key built into VERA, or whose signed `channel` field names another channel, is refused as
`untrusted`. In both cases the page names the problem and shows
the bundled plugins, which also works offline. Update checks read the remote index at start and every 24 h
while a catalog URL is set and updates are not Off. They never install anything. The signature proves the
key and the channel, not the release: a host could still serve an older signed index of the same channel.

## Signing key

- The **public key** is `02_Tools/release/catalog-signing-key.pub.pem` (Ed25519, SPKI PEM). The desktop build
  pins it; the build input `VERA_PLUGIN_CATALOG_KEY` (a PEM file path) replaces it, and the build fails when
  the file is not an Ed25519 public key.
- The **private key** lives outside every repository, on the maintainer's machine:
  `%USERPROFILE%\.vera-release\catalog-signing-key.pem` (Windows) or `~/.vera-release/catalog-signing-key.pem`.
  `.gitignore` refuses a file with that name. Never copy it into a repository, an issue, a log or a chat.
  keygen writes it with mode 0600 on Linux. Windows ignores that mode, and the file takes the ACL of its
  folder; under `%USERPROFILE%` that ACL gives access to the user, SYSTEM and administrators only.
- **Back up the private key** (for example, in a password manager or on an offline medium). Without it, no
  new catalog that existing VERA builds trust can be released. Losing it means a new key pair, a new public
  key in the repository and a new VERA build. Older builds then accept no new remote catalog, but their
  bundled plugins keep working. A build with a new key no longer accepts the proofs kept under the old one, so
  plugins with tools must be updated or reinstalled.
- A new key pair (only to replace a lost or exposed key), from `05_Software`:

  ```
  npm run vera -- catalog keygen --private <outside-the-repo>/catalog-signing-key.pem --public ../02_Tools/release/catalog-signing-key.pub.pem
  ```

  keygen never overwrites an existing file, so move the old public key away first.

## Release procedure

From `05_Software` (`python ../02_Tools/environment/npmw.py run …` uses the local Node.js):

1. Build the release: `npm run prepare:plugins`. It writes `07_Delivery/plugins/`, the zips and the three
   indexes, and replaces the folder as a whole.
2. Sign it with the pinned public key checked against the private key:

   ```
   npm run vera -- catalog sign --release ../07_Delivery/plugins --key <path-to-private-key> --public ../02_Tools/release/catalog-signing-key.pub.pem
   ```

   It prints `signed 2 indexes in …`. With a key that does not match the public key it writes nothing and
   exits 1. Sign after every rebuild: a rebuilt index no longer matches the old signature.
3. Check it locally through a loopback mirror:
   `python -m http.server 8123 --bind 127.0.0.1 --directory ../07_Delivery/plugins`. In VERA, enter
   `http://127.0.0.1:8123/` as the catalog URL (Plugins, Catalog settings). The page lists the stable
   plugins with no problem, and Pre-release lists every plugin.
4. Publish: create one release per VERA version, for example tag `catalog-v<VERA version>`. Upload every file
   of `07_Delivery/plugins/` as its assets: the zips, the three indexes and both `.sig` files. Assets have no
   folders, which is why the release is flat.
5. Point the build at it: set the build input `VERA_PLUGIN_CATALOG_URL` to the release's download folder,
   for example `https://<host>/<owner>/<repo>/releases/download/catalog-v<VERA version>/`. Then build and
   package VERA with the signed folder (`npm run package -- --reuse-bundled-plugins`; without the option the
   folder is rebuilt and the signatures are lost). For a delivery, run `delivery:plugins` with `--signing-key`
   first; `delivery:vera` then packages that signed catalog when both come from the same clean commit. The URL
   must be `https`. Plain `http` is accepted only on this computer (loopback), so a LAN server reached over
   `http://` needs an HTTPS front end first.
6. Mirrors: copy the whole folder, `.sig` files included, and serve it over https. Users enter the mirror's
   folder URL as the catalog URL.

The installer carries the whole release as its bundled catalog, whatever the channel: the signed `plugins/`
part of the delivery with `delivery:vera`, else `07_Delivery/plugins/`.

## Offline dependency kit

A kit per platform lets a bench without network make the official plugins' programs ready. It is built next to
the catalog release, from the same source, and published beside it (for example as more assets of the same
release, zipped per platform).

| Path in `kit-<platform>/` | Content |
|---|---|
| `files/<sha256>/<name>` | each pinned download file of the platform, exactly as the manifests pin it (SHA-256 and size) |
| `wheels/` | the wheels of every pip and script program, resolved for CPython 3.13 on the platform |
| `python/<release>/<archive>` | the CPython 3.13 archive that VERA's pinned uv installs |
| `kit.json` | the index: plugins, files, wheels, CPython, vendor programs and the total size |
| `README.md` | how to use the kit, its size, and the vendor programs with their official download pages |

Vendor (find) programs such as KiCad, LTspice or STM32CubeProgrammer are never in a kit. Their sizes and
licenses do not allow it, and they update on their own. The kit's README lists each one with its download page.

**Build** (needs network and the pinned uv, `npm run prepare:uv`), from `05_Software`:

```
npm run vera -- catalog kit --source plugins --platform windows-x64 --out ../07_Delivery/kit-windows-x64
npm run vera -- catalog kit --source plugins --platform linux-x64 --out ../07_Delivery/kit-linux-x64
```

`--pack <id>,...` builds a smaller kit for chosen packs of `packs.yaml`: the plugins of every group of those
packs and the plugins they require (for example `--pack arduino --out ../07_Delivery/kit-arduino-windows-x64`).
A pack kit holds the same level-1 files as the full kit for those plugins only; what a program downloads later
(Arduino cores, boards and libraries, PlatformIO platforms, the Zephyr SDK, ESP-IDF) is never in any kit. An
unknown pack is refused before anything is fetched, and `kit.json` (`packs`) and the README name the packs.

`--skip <id>,...` leaves official plugins out, for example one whose pinned files this computer cannot reach.
`npm run delivery:plugin-deps` leaves FreeCAD out of the Windows kit, whose 399 MiB archive would push it past
GitHub's 2 GiB asset limit, and refuses a kit at or above that limit.
`kit.json` (`skipped`) and the kit README name them. An id that is not an official
plugin is refused. On Linux, run the CLI with `node src/apps/cli/dist/index.js` after a build on any system,
and put the pinned uv in `src/uv/linux-x64/`.

Each command prints the number of files and the kit size. It refuses
a non-empty `--out`, so move the old kit away first. Any failure exits 1, names the program or file, and leaves
no kit folder; a kit is complete or absent. Failures include a download whose bytes differ from its pin, a
requirement with no wheel for the platform, or a source-only package that is not pure Python.

- Download files are fetched from their pinned URLs and checked against the manifest SHA-256 and size.
- Wheels: `uv pip compile --python-platform` resolves each program's requirement (pip) or PEP 723 block
  (script) with the target's markers. pip 26.1.2, run by the same uv, downloads exactly the resolved files with
  `--require-hashes`. A package published only as source is built into a wheel during the kit build, so a bench
  never builds one. A pure Python wheel is accepted on any build host. A compiled one is accepted only when the
  kit is built on its own platform. Today `uptime` 3.0.1 (can-python) compiles an optional C extension, so build
  `kit-linux-x64` on Linux and `kit-windows-x64` on Windows. Linux wheels are manylinux_2_28 or older, so the
  bench needs glibc 2.28 or newer.
- The same manifests give the same download files and the same `kit.json` entries for them. Pip requirements
  are ranges, so a later build can pick a newer wheel within the range.

**Trust.** A kit is not a trust source.

- On the bench, each download file must match the SHA-256 in the installed plugin's manifest. A changed file is
  refused (problem `sha256`, named in the detail), and nothing is installed or recorded.
- uv checks the CPython archive against the SHA-256 built into the pinned uv.
- Wheels carry no manifest hash: manifests pin pip ranges and script versions only. The kit's `wheels/` folder
  takes the role of the package index the user already sets with `plugins.index`, so its trust is the same as
  for online PyPI installs.

**Use on the bench.** Copy the kit and set `plugins.kit` in VERA's `settings.json` to its absolute folder,
for example `"plugins": { "kit": "D:\\vera-kit" }`, or to a list of up to eight kit folders without commas,
for example one kit per pack. The CLI reads the same setting from its data folder. Then choose Install
dependencies on the plugin page, or run `vera plugin provision`. Download programs install from the first listed
kit that holds their file, through the same verification as Install from dependency archive. No kit with a file
for a program means its pinned URL. pip and script programs install from the kits' `wheels/` folders only
(`UV_OFFLINE`, `UV_FIND_LINKS` lists every kit), and CPython from the `python/` folder of the first kit that has
one (`UV_PYTHON_INSTALL_MIRROR`). Offline uv never downloads CPython
by itself, so VERA runs `uv python install` before the first of these installs. Remove the setting to install
from the network again.
