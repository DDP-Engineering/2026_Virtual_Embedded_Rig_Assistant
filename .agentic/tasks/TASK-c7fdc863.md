# TASK-c7fdc863 - FQA-02 firmware-supply-chain plugin: SBOM with Syft, ESP-IDF components and offline Grype vulnerability scans (#157)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-2cbd294c, REQ-DATA-fdc4b47f, REQ-FUNC-8b055c9e, REQ-SEC-d1d98296, REQ-REL-c4e73e45, REQ-TEST-a7d7a789
parent:
branch: feature/146-firmware-quality
base: c8e378001554a878eb084b7020737c3dc5c62d62
opened: 2026-12-01

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [ ] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [ ] knowledge pages of changed components current with the reviewed code
- [ ] project and environment context reconciled with the candidate
- [ ] requirements re-read: status, prose, verification, paths and links true
- [ ] manual or inspection verification recorded where applicable
- [ ] explicit review approved, when enabled
- [ ] final `check --strict --run` result logged truthfully after the last edit
- [ ] remaining warnings and pre-existing failures explained
- [ ] `report` appended

## Frame

Problem: VERA cannot inventory a firmware project's third-party software or correlate it with published
vulnerabilities. An engineer has no SBOM with versions and provenance, no offline vulnerability scan with an identified
database, and no way to see what changed between two SBOMs. STATED (ticket FQA-02 #157, plan 01-FQA.md); OBSERVED: no
plugin in `05_Software/plugins/` produces an SBOM; Syft 1.57.2 finds 0 components in the real ESP-IDF project
`D:/Temp/vera-esp/idf-wb/hello_vera` although its `dependencies.lock` pins espressif/led_strip 3.1.1 and IDF 6.1.1.

Desired outcome: an official `firmware-supply-chain` plugin whose helper `supply-chain` (standard library) drives pinned
Syft 1.57.2 and Grype 0.122.1 through finite operations: inspect inputs, generate an SBOM (CycloneDX 1.6 JSON and SPDX
2.3 JSON) with every component's version, purl, CPE, licences and the cataloger that found it, plus ESP-IDF component
manager dependencies read by the helper; validate an SBOM; manage the Grype database explicitly (status, update,
import); scan an SBOM offline against an identified database; compare two SBOMs; report. STATED (ticket operations
inspect-inputs, generate-sbom, validate-sbom, scan, compare/report; "Se declară ce cataloger și ecosistem au fost
efectiv analizate"; the user allows new functionality).

Actors: the engineer (keeps the database current, approves an update, triages matches); the agent (runs the helper
through run_program and explains results); VERA's runner (timeout, Stop).

Primary scenario: `supply-chain inspect --source .` lists the manifests and binaries found; `supply-chain generate
--source . --name fw --version 1.2.0` writes `sbom.cdx.json` and `sbom.spdx.json`; `supply-chain db-status` names the
database (schema, build time, checksum, age); `supply-chain scan --sbom <run>/sbom.cdx.json` writes matches with
advisories, fix versions and the match type; `supply-chain compare --base <run> --head <run>` lists added, removed,
version and licence changes.

Examples: a fixture with `conan.lock` (zlib 1.2.11), `requirements.txt` (PyYAML 5.3) and an ESP-IDF `dependencies.lock`
(IDF 4.4.0) gives components with purls and the ESP-IDF CPE; the scan matches PyYAML to GHSA/CVE-2020-14343 by package
(exact) and IDF 4.4.0 to its CVEs by CPE (marked for triage); an MCU ELF without package notes is listed under
`unknown`, with no components invented. OBSERVED probe: Grype 0.122.1 matched zlib 1.2.11 (2) and openssl 1.1.1k (53) by
CPE in 2 s offline; IDF 4.4.0 20 CVEs by CPE, IDF 6.1.1 none.
Counterexamples: a scan without a database is refused `db-missing`, never "0 vulnerabilities"; a database older than
the limit still scans but the verdict cannot be pass; `registry:` or `docker:` sources are impossible (the helper builds
the Syft source itself from a confined path).

In scope: package `05_Software/plugins/firmware-supply-chain/` (manifest with pinned syft and grype downloads, both
blocked for direct use; helper `supply-chain`; skill `sbom-vulnerability-triage`; help en/ro/de/fr; README);
catalog/packs entries (pack `firmware-quality`); tests `tests/plugins/firmware-supply-chain.test.ts` with fixtures in
`tests/fixtures/supply-chain/` and fake programs; knowledge page section. INFERRED from FQA-01 and the placement rules.

Out of scope: installing upgrades or patches (STATED "Nu se instalează upgrade-uri"); uploading sources or binaries
(STATED "nu se trimit automat surse/binare unui serviciu extern"); container images and registries; inferring library
versions from ELF symbols (STATED "fără inventarea versiunilor din nume de simboluri"); exploitability claims (STATED
"un match ... nu dovadă de exploatabilitate").

Constraints: plugin.yaml format 1, helper with finite operations, no shell; persisted VERA documents format 1 while
CycloneDX/SPDX keep their own versions; results in `firmware-quality-results/<run-id>/`; path rules of `workspace.py`;
Windows x64 and Linux x64; the runner passes HOME/USERPROFILE/LOCALAPPDATA but no proxy variables (OBSERVED runner.ts
INHERITED).

Success signals: FQA-02-A..E: SBOM with verifiable versions/provenance and no invented components; a known vulnerable
dependency matched to the right advisory, ambiguous (CPE) matches and missing metadata visible; the same database and
inputs reproduce the scan offline, an absent or stale database distinct; SBOM comparison of added/removed/version/
licence with both hashes; Windows and Ubuntu runs with an invalid archive, limits, refused network and Stop.

Evidence: OBSERVED probes in the scratchpad (Syft/Grype release hashes equal the published checksums; DB v6.1.10 built
2026-11-30, 3.5 GB unpacked, 42 s download); runner env allow-list; FQA-01 conventions.

Assumptions: the Grype database stays downloadable from grype.anchore.io with `grype db update` and importable from an
archive with `grype db import` (OBSERVED `grype db --help`).

Unknowns: Syft's catalogers for embedded package managers beyond its list (PlatformIO, Zephyr west) - not covered and
listed as not inventoried by `inspect`.

Decision-blocking questions: none. Autopilot.

Proposed behaviors: see spec REQ-DATA-fdc4b47f.

## Requirement coverage

| Behavior | Requirement |
|---|---|
| Official package: pinned syft/grype downloads blocked for direct use, helper rules, skill, help, catalog, pack | REQ-FUNC-2cbd294c |
| Operations, options, SBOM outputs, validation, db status/update/import, scan results, compare, states, verdicts, exit codes | REQ-DATA-fdc4b47f |
| ESP-IDF dependencies.lock components with version, source, hash and the IDF CPE | REQ-FUNC-8b055c9e |
| generate/scan never contact the network; db-update and db-import only on explicit request (device-write) | REQ-SEC-d1d98296 |
| Missing database refused; stale database marked and never pass | REQ-REL-c4e73e45 |
| Real Syft/Grype runs on Windows and Linux, fixture with known vulnerable dependencies | REQ-TEST-a7d7a789 |

## Design

**Approach**: a standard-library helper like FQA-01's: it builds every Syft and Grype argument list itself
(source `dir:`/`file:` from a confined path, outputs into the run folder), sets an offline environment (no update or
licence lookups) and parses Syft's JSON and Grype's JSON into VERA documents. Syft and Grype are pinned downloads with
`uses`, and direct runs are blocked (REQ-FUNC-2cbd294c, REQ-SEC-d1d98296). ESP-IDF `dependencies.lock` is read by the
helper (no YAML library: the lock is a small known subset) and merged into the CycloneDX and SPDX documents as
components with `vera:cataloger` properties (REQ-FUNC-8b055c9e). Rejected: letting the agent run syft/grype directly
(registry sources, update checks and output paths would be uncontrolled).

**Interfaces and data**: spec REQ-DATA-fdc4b47f. Database home: `--db-dir`, default a per-user cache
(`%LOCALAPPDATA%/vera/firmware-supply-chain/grype-db`, `~/.cache/vera/firmware-supply-chain/grype-db`); every scan
records schema, build time, checksum and age (REQ-REL-c4e73e45). Run manifests are pre-written `interrupted`.

**Files and test seams**: `plugins/firmware-supply-chain/` (plugin.yaml, README, help x4, skill,
scripts/supply_chain.py, scripts/supply_chain_support/{cli,tools,espidf,sbom,scan,compare,report,errors,workspace}.py);
catalog/packs; `tests/plugins/firmware-supply-chain.test.ts`, `tests/fixtures/supply-chain/`,
`tests/support/fake-syft.py`, `tests/support/fake-grype.py`; real tools through VERA_TEST_SYFT, VERA_TEST_GRYPE and
VERA_TEST_GRYPE_DB (REQ-TEST-a7d7a789).

**Risks and open decisions**: the database is large (3.5 GB) and lives outside the workbench by default; the runner
passes no proxy variables, so `db-update` behind a proxy fails and `db-import` of an archive is the offline path.

**Requirement map**: REQ-FUNC-2cbd294c manifest/rules; REQ-DATA-fdc4b47f cli and documents; REQ-FUNC-8b055c9e espidf.py;
REQ-SEC-d1d98296 tools.py environment and argument building; REQ-REL-c4e73e45 scan.py database checks; REQ-TEST-a7d7a789
fixtures and real-tool block.

## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify - autopilot (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design - autopilot (7 Done checklist item(s) left unticked)
- 2026-12-01 design: completed; next build - autopilot (6 Done checklist item(s) left unticked)
- 2026-12-01 build: DEVIATION build: the helper was written before its tests (probes with the real tools came first); the tests were written right after and run against it - the red-first record is missing for this task
- 2026-12-01 build: green: Windows VERA_TEST_SYFT/GRYPE/GRYPE_DB npx vitest run --project plugins tests/plugins/firmware-supply-chain.test.ts exit 0, 12 passed incl. real Syft 1.57.2 + Grype 0.122.1 + DB v6.1.10 (2026-11-30) with HTTPS/HTTP proxy to 127.0.0.1:9; WSL2 Ubuntu 24.04 (archives sha256-checked, db update in WSL) 12 passed (REQ-FUNC-2cbd294c, REQ-DATA-fdc4b47f, REQ-FUNC-8b055c9e, REQ-SEC-d1d98296, REQ-REL-c4e73e45, REQ-TEST-a7d7a789)
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 1: quality - ESP refs keyed by name only, malformed tool output/SBOM leaves interrupted manifest or traceback, walk skip list, ./ excludes, compare collapses duplicates, nested bom-refs, FIFO/symlink reads, cut JSON output, naive datetime, None related id, no pinned-version check, inherited SYFT_/GRYPE_ variables; spec - db-update untested, git path dropped, inspect walks results, -c missing on version/status, error verdict not in spec, dangling count, compare report naming, SPDX/argv/env/hash assertions, reproducibility on same SBOM, exportyaml change unrecorded
- 2026-12-01 validate: returned to build - review round 1 findings
- 2026-12-01 build: green: round-1 fixes - npx vitest run --project plugins tests/plugins/firmware-supply-chain.test.ts exit 0, 15 passed on Windows incl. real tools (REQ-DATA-fdc4b47f, REQ-FUNC-8b055c9e, REQ-SEC-d1d98296, REQ-REL-c4e73e45, REQ-TEST-a7d7a789)
- 2026-12-01 build: green: WSL2 Ubuntu 24.04 (7a4124f2 + patch) real Syft/Grype/DB: firmware-supply-chain 15 passed, firmware-static-analysis 18 passed, exit 0
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: final: python .agentic/aegis.py check --task TASK-c7fdc863 --strict --run exit 1; typecheck ok, help ok; lint (6 errors) and i18n (errors.providerOffline) fail exactly as on master bb4f4857, none in this task's files (biome check of plugins/firmware-supply-chain and the test is clean); vera catalog check exit 0; focused proof after the last edit: Windows 15 passed incl. real Syft 1.57.2/Grype 0.122.1/DB, WSL2 15 passed; no build anchor exists (code-first deviation) so evolution was not computed
- 2026-12-01 validate: DEVIATION validate: strict proof exits 1 on pre-existing lint/i18n failures shared with master; no anchor/evolution for this task - accepted, the diff was reviewed in two review rounds instead
- 2026-12-01 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=FQA-02 operations are inspect, generate, validate, db-status, db-update, db-import, scan, compare, report; Syft 1.57.2 and Grype 0.122.1 pinned downloads used only through the helper; the helper adds ESP-IDF dependencies.lock components; the Grype database lives in a per-user cache by default with --db-dir for a workbench copy. | reason=User: tickets are not binding, add functionality where useful; Syft finds nothing in ESP-IDF projects; the 3.5 GB database does not belong in a workbench by default. | source=user | supersedes=none
- RULING-002 | date=2026-12-01 | decision=exportyaml.py of firmware-static-analysis changes too: keys may contain '/', keeping the two copies byte-identical | reason=ESP-IDF component names (espressif/led_strip) are keys in dependencies.lock; a clang-tidy export never has such keys, so FQA-01 behavior is unchanged (its 18 tests pass). | source=technical | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-c7fdc863.md
changed:
evidence: check --strict --run exit 1 (pre-existing lint/i18n only); typecheck/help ok; catalog check exit 0; vitest Windows+WSL2 exit 0
issues: pre-existing lint/i18n failures on master; native Ubuntu and a VERA session run open; minor: a failure before the first manifest write in generate leaves no manifest
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/146-firmware-quality
- requirements:
  - REQ-FUNC-2cbd294c - Publish the official firmware-supply-chain plugin package
  - REQ-DATA-fdc4b47f - Define the supply-chain operations, SBOM handling, scan results, comparisons and exit codes
  - REQ-FUNC-8b055c9e - Inventory ESP-IDF component manager dependencies the SBOM tool does not read
  - REQ-SEC-d1d98296 - Keep SBOM generation and scans offline and update the vulnerability database only on request
  - REQ-REL-c4e73e45 - Report a missing or stale vulnerability database distinctly and never pass on it
  - REQ-TEST-a7d7a789 - Prove SBOM and vulnerability scans with real Syft and Grype on Windows and Linux
- deviations: 2 recorded
  - build: the helper was written before its tests (probes with the real tools came first); the tests were written right after and run against it - the red-first record is missing for this task
  - validate: strict proof exits 1 on pre-existing lint/i18n failures shared with master; no anchor/evolution for this task - accepted, the diff was reviewed in two review rounds instead
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base c8e3780: 44 file(s) changed, 3395 line(s) added
- checks: errors=0 warnings=50 notes=45
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
