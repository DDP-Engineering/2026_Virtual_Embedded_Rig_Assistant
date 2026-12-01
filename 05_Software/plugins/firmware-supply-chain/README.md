# firmware-supply-chain

Software bill of materials (SBOM) and offline vulnerability scans for firmware projects. The helper `supply-chain`
drives the pinned Syft 1.57.2 and Grype 0.122.1 with argument lists it builds itself, adds the ESP-IDF component
manager dependencies Syft does not read, and records every tool, database and input hash. The format contract is
spec `.agentic/specs/REQ-DATA-fdc4b47f.md` of the VERA repository.

## Programs

| Program | Source | Licence |
|---|---|---|
| `syft` | Syft 1.57.2 release archives of anchore/syft (windows_amd64.zip, linux_amd64.tar.gz), SHA-256 from the release's checksums file | Apache-2.0 |
| `grype` | Grype 0.122.1 release archives of anchore/grype, SHA-256 from the release's checksums file | Apache-2.0 |
| `supply-chain` | `scripts/supply_chain.py`, standard-library Python 3.11+ | plugin licence |

Direct `syft` and `grype` commands are blocked: Syft can pull container images from registries and Grype updates its
database and checks for releases over the network. Every run sets `SYFT_CHECK_FOR_APP_UPDATE`,
`SYFT_GOLANG_USE_PACKAGES_LIB` (it would run Go tooling), the remote licence and package lookups,
`GRYPE_DB_AUTO_UPDATE`, `GRYPE_CHECK_FOR_APP_UPDATE`, `GRYPE_DB_VALIDATE_AGE` and `GRYPE_EXTERNAL_SOURCES_ENABLE` to
false, passes an explicit `-c` config (no `.syft.yaml`/`.grype.yaml` of the project or the user applies) and runs in
the run folder.

## Operations

| Operation | Rule | Writes | Purpose |
|---|---|---|---|
| `inspect --source <dir|file>` | safe | nothing | manifests and locks by ecosystem, ESP-IDF locks, archives, ELF/PE binaries, what is not inventoried |
| `generate --source ... [--name] [--version] [--exclude glob]` | safe | run folder | `sbom.cdx.json` (CycloneDX 1.7), `sbom.spdx.json` (SPDX 2.3), `syft.json`, `manifest.json`, `report.md` |
| `validate --sbom <file|run>` | safe | nothing | structure, counts (version, purl, CPE, licence, hashes), duplicates, dangling references |
| `db-status [--db-dir]` | safe | nothing | database schema, build time, checksum, age |
| `db-update [--db-dir]` | device-write | database | downloads the current database (network, about 210 MB, 3.5 GB unpacked) |
| `db-import --archive <file> [--db-dir]` | device-write | database | imports a database archive (offline computers) |
| `scan --sbom <file|run> [--db-dir] [--max-db-age days] [--fail-on severity]` | safe | run folder | `scan.json`, `grype.json`, `report.md` |
| `compare --base <file|run> --head <file|run>` | safe | run folder | added, removed, version and licence changes, both hashes |
| `report --run <id>` | safe | the run's report | rewrites the report |

The database lives in `%LOCALAPPDATA%/vera/firmware-supply-chain/grype-db` (Windows) or
`~/.cache/vera/firmware-supply-chain/grype-db` unless `--db-dir` names another folder. A scan without a valid database
is refused (`db-missing`); a database older than `--max-db-age` days (default 7) still scans, but the verdict is never
`pass`. The runner passes no proxy variables: behind a proxy, copy a database archive and use `db-import`.

Exit codes: 0 pass or no difference, 1 matches at or above `--fail-on` (default high) or differences, 2 refused before
anything was written, 3 stale database without failing matches, interrupted or error.

## ESP-IDF components

Syft reads no ESP-IDF file. `generate` reads every `dependencies.lock` of the IDF component manager in the source and
adds each locked component with its exact version, purl `pkg:generic/<namespace>/<name>@<version>`, component hash,
registry or git source and dependency relations, marked `vera:cataloger=vera-esp-idf-dependencies-lock`. The `idf`
entry becomes `esp-idf` with the CPE `cpe:2.3:a:espressif:esp-idf:<version>`, so Grype can match ESP-IDF advisories
(by CPE: triage needed). A lock without exact versions is reported and adds nothing.

## What is not inventoried

Firmware ELF/PE files without package metadata (statically linked libraries are not identified; no version is derived
from symbol names), PlatformIO `lib_deps` and Zephyr `west.yml` (ranges or revisions, not read), vendored sources.
`inspect` and the run manifest list them. A match by CPE (`confidence: cpe-triage`) was found by product name and
version only; a match is never proof of exploitability and no match is not proof of absence.

## Evidence

- Fixture `tests/fixtures/supply-chain` (README lists the expected matches); tests
  `tests/plugins/firmware-supply-chain.test.ts`; the real block runs with `VERA_TEST_SYFT`, `VERA_TEST_GRYPE` and
  `VERA_TEST_GRYPE_DB`.
