# Versions, changelog and release notes

## Versions

- VERA uses Semantic Versioning. Every version below `1.0.0` is a pre-release (`AGENTS.md`,
  "Pre-release policy"): no migration or compatibility with earlier builds. `1.0.0` is the first
  public release.
- While below 1.0.0: MINOR for new capabilities or any breaking change, PATCH for fixes. From 1.0.0:
  MAJOR for breaking changes to stored data, the CLI or the plugin manifest; MINOR for compatible
  capabilities; PATCH for fixes.
- A beta is `x.y.z-beta.n`; the updater's `beta` channel offers it, `latest` does not.
- The app version has one source, `05_Software/src/apps/desktop/package.json`. Never edit it by
  hand: `set-version` writes it to every workspace package and the lockfile.
- Stored format versions (settings, `workbench.yaml` `format`, the database `schema_version`, …) are
  not release versions and stay `1` before 1.0.0.
- Each plugin has its own version in `plugin.yaml`; any change to a plugin's files raises it. A plugin
  ships in the catalog, so a plugin fix needs no new installer.
  Below `1.0.0` a plugin is shown as pre-release.

## CHANGELOG.md

- Keep a Changelog: `## [Unreleased]` first, then the latest release. Sections `Added`, `Changed`,
  `Fixed`, `Removed`, only those that have entries.
- One line per change, at most 120 characters, saying what changed for VERA, not how. Plugin changes
  start with the plugin id and new version: `- kicad 0.3.1: …`.
- A breaking change to stored data adds one line saying what to delete before starting the new build.
- Older releases live in `06_SoftwareDocu/CHANGELOG-archive.md`; `set-version` moves them there.

## Release notes

User-facing notes shown in Settings → About → What's new and written into each delivery as
`RELEASE-NOTES.md`. One file per release in `05_Software/release-notes/`: `unreleased.yaml` for the
work in progress, `<version>.yaml` for each release.

```yaml
version: Unreleased        # or the release, for example 0.2.0
date: null                 # the release date, for example 2026-12-01
entries:
  - category: new          # new | improved | fixed
    topic: { en: Plugins, ro: Plugin-uri, de: Plugins, fr: Plugins }
    text:
      en: Install plugins from a local catalog without network.
      ro: …
      de: …
      fr: …
```

- Add an entry only for a change a user can see: interface, CLI behavior, settings, plugins. Tests,
  tooling, refactoring and internal documents get none.
- `topic` names an area the user knows, in the interface's own words; `text` is plain user language
  of at most 100 characters in all four languages, with no file names, paths, code identifiers, or
  REQ/TASK ids.
- At most 10 entries per category in one release; merge related entries instead.
- `npm run check:release-notes` (part of `npm run verify`) checks all of this and warns when
  `CHANGELOG.md` changed without the release notes.

## Cutting a release

### Review dependencies

Before running `set-version`, review the versions in the lockfile and the pins for separately
distributed components. Cover production dependencies, build dependencies that affect delivery, and
components such as Electron and the Playwright–Chromium pair. Check upstream release notes, security
advisories (including those affecting transitive dependencies), and support status.

For the npm packages, run these read-only commands from `05_Software` after `npm ci`, each through
`python ../02_Tools/environment/npmw.py`:

- `outdated`: the newer versions. For a new Electron, check that Playwright supports its Chromium.
- `audit`: the known vulnerabilities. Never run `audit fix`; it changes the lockfile.
- `ls semver tar node-gyp`: the packages under `overrides` in `package.json`. Propose removing an
  override that the package above it no longer needs.
- `approve-scripts --allow-scripts-pending --loglevel=warn`: install scripts without a decision in
  `allowScripts`. Approve one for its exact version; deny one by name only, so a later version stays denied.

The other components are pinned in these files; compare each with its upstream releases:

| Component | Pinned in |
|---|---|
| Node.js of the toolchain | `02_Tools/environment/toolchain.json` |
| uv | `05_Software/src/uv/uv-manifest.json` |
| Visual C++ runtime | `05_Software/src/windows_runtime/windows-runtime-manifest.json` |
| Embedding models | `05_Software/src/models/Xenova/<model>/model-manifest.json` |
| Browser (Chrome for Testing) | `05_Software/src/apps/desktop/src/main/browser/release.ts` |
| Whisper models | `05_Software/src/apps/desktop/src/main/dictation/catalog.ts` |
| Programs and Python packages of the plugins | `plugin.yaml` and the scripts under `05_Software/plugins/` |

Save the report as `06_SoftwareDocu/dependency-reviews/<x.y.z>.md`, commit it before the release, and
name every component in it, also those without an update. Propose which updates to include in this
release and which to defer. For each candidate, give the current and proposed versions, the reason, any
compatibility or packaging impact, and the checks needed. Prioritize applicable security fixes and
components nearing end of support. If there are no recommended updates, record that outcome.

Keep the review read-only. Apply and validate any updates chosen for the release in separate work
before running `set-version`. For changes to components shipped on Windows and Linux, verify the
affected functionality and packages on both platforms.

### Version, build and publish

From `05_Software`, with a clean working tree:

1. `python ../02_Tools/environment/npmw.py node ../02_Tools/release/set-version.mjs <x.y.z> [<yyyy-mm-dd>]`. Give
   the planned publication date when it is not today; it is built into the installers. The script
   refuses a version that is not SemVer or not higher than the current one, then:
   - writes the version to the four workspace packages and the lockfile;
   - writes it into the version badge and the Status section of `README.md`;
   - turns `## [Unreleased]` into `## [x.y.z] - <date>` with a new empty `[Unreleased]` above it, and
     moves older releases to the archive;
   - renames `release-notes/unreleased.yaml` to `<x.y.z>.yaml` with that date and starts a new
     empty `unreleased.yaml`.
2. `npm run verify`, commit (`release: x.y.z`), tag `vx.y.z`, push both to GitHub.
3. Build the delivery parts from that commit, the signed `plugins/` part first and then each desktop part on
   its own host, with the variables below set
   ([delivery parts](../.agentic/knowledge/delivery-parts.md)); they take the version from the same source.
4. `npm run delivery:release` verifies the delivery and uploads it into the draft GitHub release
   `v<x.y.z>`, which the update feed does not serve. It refuses a commit that is not on GitHub or a tag
   that names another commit, ties the tag to the build commit, and warns when the release date is not today. Review the draft, then
   `npm run delivery:release -- --publish` publishes it as the latest release and waits until the feed
   serves the new `latest.yml` and `latest-linux.yml`; every installed VERA is then offered it.

Signing is chosen by environment variables and command options; without them the part is built unsigned and
`delivery:verify` warns:

| What | Set |
|---|---|
| Plugin catalog | `delivery:plugins -- --signing-key <private-key-file>` |
| Windows installer and `vera.exe` | `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` (certificate file), or `VERA_CERTIFICATE_SHA1` or `VERA_CERTIFICATE_SUBJECT` (certificate in the Windows store) |
| apt repository of the deb | `VERA_APT_KEY=<fingerprint>`, and `GNUPGHOME` when the key is not in the default folder |
