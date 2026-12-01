# firmware-supply-chain: operations, SBOM, database, scan and comparison formats

Owner requirement: REQ-DATA-fdc4b47f. Plugin `05_Software/plugins/firmware-supply-chain/` (FQA-02, #157). ESP-IDF
components (section 4): REQ-FUNC-8b055c9e. Offline environment (section 2): REQ-SEC-d1d98296. Database states
(section 6): REQ-REL-c4e73e45.

## 1 Programs

| Program | Install | Use |
|---|---|---|
| `syft` | download 1.57.2: `syft_1.57.2_windows_amd64.zip` (SHA-256 and size in the manifest), `syft_1.57.2_linux_amd64.tar.gz` | blocked directly; used by `supply-chain` |
| `grype` | download 0.122.1: `grype_0.122.1_windows_amd64.zip`, `grype_0.122.1_linux_amd64.tar.gz` | blocked directly; used by `supply-chain` |
| `supply-chain` | script `scripts/supply_chain.py`, Python >= 3.11, standard library | every operation |

The helper finds the tools in `VERA_PROGRAM_SYFT` and `VERA_PROGRAM_GRYPE` (a path, or a JSON argv for tests). Rules:
`supply-chain {--version,--help,-h}` and `inspect|generate|validate|db-status|scan|compare|report` safe; `db-update`
device-write (contacts the network); `db-import` device-write (replaces the database scans use); `syft *` and `grype *`
blocked.

## 2 Running the tools

The helper builds every argument list; the source is `dir:<absolute folder>` or `file:<absolute file>` of a path
confined by `workspace.py`, and outputs go into the run folder. Each tool runs with the run folder (or a temporary
folder) as working directory, `-c <generated config>` on every call (version and database status included) and the
runner's environment without any inherited `SYFT_*` or `GRYPE_*` variable, plus: `SYFT_CHECK_FOR_APP_UPDATE`,
`SYFT_GOLANG_SEARCH_REMOTE_LICENSES`, `SYFT_GOLANG_USE_PACKAGES_LIB`, `SYFT_JAVA_USE_NETWORK`,
`SYFT_JAVA_RESOLVE_TRANSITIVE_DEPENDENCIES`, `SYFT_JAVASCRIPT_SEARCH_REMOTE_LICENSES`, `SYFT_PYTHON_SEARCH_REMOTE_LICENSES`,
`SYFT_CPP_VCPKG_ALLOW_GIT_CLONE`, `GRYPE_CHECK_FOR_APP_UPDATE`, `GRYPE_DB_AUTO_UPDATE`, `GRYPE_DB_VALIDATE_AGE`,
`GRYPE_DB_REQUIRE_UPDATE_CHECK`, `GRYPE_EXTERNAL_SOURCES_ENABLE` all `false`, `SYFT_ENRICH` empty and `GRYPE_DB_CACHE_DIR`
the database home. Only `db-update` lets Grype download (`GRYPE_DB_REQUIRE_UPDATE_CHECK` is left unset there) (from its built-in listing URL). Each tool run has a deadline
(`--timeout`, 5-7200 s, default 900).

## 3 Operations and options

Every option is `--name value` (abbreviations off). Writing operations take `--results-dir` (default
`firmware-quality-results`) and `--run-id` (default `<UTC yyyymmddThhmmssZ>-<operation>-<4 hex>`); the run folder is
created exclusively after every input was checked. `--db-dir <dir>` (confined) names the database home; default
`%LOCALAPPDATA%/vera/firmware-supply-chain/grype-db` on Windows, `$HOME/.cache/vera/firmware-supply-chain/grype-db`
elsewhere.

- `inspect --source <dir|file> [--exclude <glob>]...` - walks the source (at most 200000 files, skipping `.git`,
  `.vera`, `node_modules` and the results folder, reading regular files only: no links, no FIFOs) and prints `vera-supply-chain-inspection`: manifests by ecosystem
  (lock and manifest file names Syft reads, ESP-IDF `dependencies.lock`, PlatformIO `platformio.ini` and Zephyr
  `west.yml` as `not-inventoried`), archives, ELF/PE files and counts; runs nothing.
- `generate --source <dir|file> [--name <text>] [--version <text>] [--exclude <glob>]... [--timeout s]` - runs Syft
  once with outputs `syft-json`, `cyclonedx-json` and `spdx-json`, adds ESP-IDF components (section 4) and writes
  `sbom.cdx.json`, `sbom.spdx.json`, `syft.json` and `manifest.json` (section 5).
- `validate --sbom <file>` - checks a CycloneDX JSON (specVersion 1.4-1.7) or SPDX JSON (SPDX-2.2, SPDX-2.3) document and
  prints `vera-supply-chain-validation`: format and version, counts of components, with version, purl, CPE, licence and
  hashes, duplicates (same purl), dangling dependency references (count and list; nested components count), wrong field
  types as issues, and `issues`; exit 0 valid, 1 issues, 2 unreadable or neither format.
- `db-status [--db-dir]` - prints the database identity (schema, build time, checksum, path, age in days, `valid`)
  from `grype db status -o json`; `present: false` when there is none.
- `db-update [--db-dir]` - runs `grype db update` and prints the new identity.
- `db-import --archive <file> [--db-dir]` - runs `grype db import <archive>` (a database archive copied from another
  computer) and prints the identity; the archive is confined by `workspace.py`.
- `scan --sbom <file|run> [--db-dir] [--max-db-age 1-365 days, default 7] [--fail-on low|medium|high|critical, default
  high] [--timeout s]` - section 6.
- `compare --base <file|run> --head <file|run>` - section 7.
- `report --run <ref>` - rewrites the run's `report.md` and prints its summary.

A `<run>` reference is a run id under the results folder or a run folder; for `scan` and `compare` it means that run's
`sbom.cdx.json`.

## 4 ESP-IDF components

Each `dependencies.lock` under the source (component manager lock format, top-level `dependencies` mapping and
`version`) is read by the helper. Each entry `<namespace>/<name>` or `idf` becomes a component with: `name`, exact
`version`, purl `pkg:generic/<namespace>/<name>@<version>` (`pkg:generic/espressif/esp-idf@<version>` for `idf`), the
`component_hash` as a SHA-256 hash, the source (`registry_url` as distribution URL, or `git` and `path` for git
sources), a dependency relation from each entry to the entries it lists, the `idf` CPE
`cpe:2.3:a:espressif:esp-idf:<version>:*:*:*:*:*:*:*`, the git `path` (`vera:esp-idf:git-path`, SPDX comment; SPDX
`downloadLocation` `git+<url>`), and the property `vera:cataloger` =
`vera-esp-idf-dependencies-lock` plus `vera:location` (the lock path). Components are added to `sbom.cdx.json`
(`components`, `dependencies`) and `sbom.spdx.json` (`packages` with `externalRefs` purl and cpe23Type,
`relationships`). A lock that does not have this structure is listed in `coverage.errors` and adds nothing. One component is written per
(name, version): two locks with different versions give two components, and a requirement resolves to the version
locked in the same file. `--exclude` globs (a leading `./` is the source) apply to the locks too. No version
is ever derived from a range, a file name or a symbol.

## 5 Generate run manifest

`manifest.json`: `{format: 1, kind: "vera-supply-chain-run", operation: "generate", runId, createdAt, finishedAt,
state, tools {syft, helper, python, platform}, source {path, type, files, sha256 of the file when type is file},
outputs {cyclonedx {file, sha256, specVersion}, spdx {file, sha256, spdxVersion}, syft {file, sha256}}, components
[{name, version, type, purl, cpes[], licenses[], foundBy, locations[]}], coverage {catalogersUsed[], ecosystems{name:
count}, componentsWithoutVersion, notInventoried [{path, reason}], binaries [{path, format, note}], errors[]},
toolWarnings[]}`. `binaries` lists ELF and PE files without package metadata with the note that statically linked
libraries are not inventoried. States: `completed`, `interrupted` (pre-written before Syft runs), `error` (Syft failed
or timed out, or its output could not be used; its stderr tail or the error is kept). A tool version other than the
pin is recorded under `warnings`. Exit 0 completed, 2 refused, 3 otherwise.

## 6 scan

The SBOM is copied into the run folder (`input.cdx.json` or `input.spdx.json`) with its SHA-256. Before Grype runs the
helper reads `grype db status -o json` for the database home: no database or `valid: false` is refused `db-missing`
(exit 2, nothing written). Age = now - built. Grype runs `grype sbom:<copy> -o json --file <run>/grype.json`.

`scan.json` (`kind: vera-supply-chain-scan`, format 1): `sbom {file, sha256, format}`, `database {schemaVersion, built,
checksum, ageDays, stale, maxAgeDays}`, `tools {grype}`, `matches [{vulnerability {id, severity, cvss[], urls[],
dataSource, namespace, fix {state, versions[]}}, related [{id, urls}], artifact {name, version, type, purl, cpes[]},
matchType (exact-direct-match | exact-indirect-match | cpe-match), confidence (package | cpe-triage), searchedBy}]`,
`notMatchable [{name, version}]` (components with neither purl nor CPE), `summary {matches, bySeverity, byMatchType,
components, notMatchable}`, `state`, `verdict`. Verdict: `fail` when a match has severity at or above `--fail-on`;
otherwise `unknown` when the database is stale, `pass` when it is not. A Grype failure or unusable output ends the run
with state `error` and verdict `not-evaluated`. A match is a finding to triage, never proof of
exploitability. Exit 0 pass, 1 fail, 3 unknown, interrupted or error. The report says so and names the database.

## 7 compare

Both documents are read (CycloneDX or SPDX, either side) and components keyed by purl without version and qualifiers,
else by `type/name`; one key holds the set of its versions and licences. `comparison.json` (`kind: vera-supply-chain-comparison`): `base`/`head` `{file, sha256, format,
specVersion, components}`, `added`, `removed`, `versionChanged [{key, base, head}]` (version lists), `licenseChanged [{key, base, head}]`,
`unchanged` (count). Written with `comparison.md` (the comparison's report); exit 0 no difference, 1 differences.

## 8 Common

`report.md` of each generate and scan run (`comparison.md` of a comparison) states the state, verdict, tools and database, and that an SBOM covers only what the catalogers
read. All VERA JSON is format 1; CycloneDX and SPDX keep their own versions.
