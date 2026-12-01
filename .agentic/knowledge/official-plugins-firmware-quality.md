# Official plugins: firmware quality and security

## Routing

Select for `firmware-static-analysis` (clang-tidy and the Clang Static Analyzer over a project's
`compile_commands.json`: `static-analysis inspect|checks|analyze|fixes|compare|report`, run folders in
`firmware-quality-results/`, SARIF, baselines, suppressions, `--query-driver`) and `firmware-supply-chain` (Syft and
Grype through `supply-chain inspect|generate|validate|db-status|db-update|db-import|scan|compare|report`, CycloneDX/SPDX
SBOMs, ESP-IDF `dependencies.lock` components, the Grype database home) and `firmware-fuzzing` (libFuzzer through
`fuzz inspect|build|run|reproduce|minimize|report`, harness and MCU checks, budgets, finding classes) and `firmware-rust-quality` (cargo clippy and cargo-fuzz through `rust-quality
inspect|fetch|clippy|fixes|compare|report|fuzz|reproduce`, lint profiles, Cargo.lock, panics). Start at
`05_Software/plugins/firmware-static-analysis/scripts/static_analysis_support/cli.py`; focused tests in
`05_Software/tests/plugins/firmware-static-analysis.test.ts`, or at
`05_Software/plugins/firmware-supply-chain/scripts/supply_chain_support/cli.py` and
`05_Software/tests/plugins/firmware-supply-chain.test.ts`, or at
`05_Software/plugins/firmware-fuzzing/scripts/fuzz_support/cli.py` and `05_Software/tests/plugins/firmware-fuzzing.test.ts`, or at
`05_Software/plugins/firmware-rust-quality/scripts/rust_quality_support/cli.py` and
`05_Software/tests/plugins/firmware-rust-quality.test.ts`.
ELF size, symbols and crash addresses belong to
`binutils` ([Firmware analysis](official-plugins-analysis.md)); building a project belongs to the build plugins
([Firmware build](official-plugins-firmware-build.md)). Shared plugin conventions: [Official plugins](official-plugins.md).

## Purpose and boundaries

`firmware-static-analysis` 0.2.1 (general pack `firmware-quality`, windows-x64 and linux-x64) analyses C/C++ sources
in the configuration a compile database records. Its script program `static-analysis` (PEP 723, `clang-tidy==23.1.6`,
`cppcheck==1.5.3` for cppcheck 2.22.0, otherwise standard library; `analyze --engine clang-tidy|cppcheck|both`) treats the database as data: it never runs the recorded command, never builds, and never
writes a source file. Fix candidates are applied by the agent through VERA's edit tool.

`firmware-supply-chain` 0.1.1 (same pack, windows-x64 and linux-x64) inventories dependencies and matches them against
a vulnerability database. Its script program `supply-chain` (standard library) `uses` the pinned downloads `syft`
1.57.2 and `grype` 0.122.1, which are blocked for direct runs; it never uploads sources and never upgrades anything.

`firmware-fuzzing` 0.1.1 (same pack, off by default, windows-x64 and linux-x64) fuzzes host-portable modules. Its
script program `fuzz` (standard library) `uses` `clang`: the user's clang on Linux (find), the pinned llvm-mingw
20261117 download on Windows; `clang` is blocked for direct runs.

`firmware-rust-quality` 0.1.1 (same pack, off by default, windows-x64 and linux-x64) checks Rust projects. Its script
program `rust-quality` (standard library, `tomllib`) `uses` `cargo`, a find program (the user's rustup install; `PATH`,
`~/.cargo/bin`) blocked for direct runs. clippy runs on both platforms; cargo-fuzz (nightly) only on Linux.

## Public interface

- Operations and documents: spec `.agentic/specs/REQ-DATA-4dccfd8a.md`. `inspect` (prints
  `vera-static-analysis-inspection`), `checks`, `analyze` (run folder: `manifest.json` kind
  `vera-static-analysis-run`, `results.sarif` SARIF 2.1.0, `report.md`, `clang-tidy.yaml`, `units/<id>.args.json`,
  `units/<id>.export.yaml`, `fixes.json`), `fixes` (candidates `ready|conflict|overlap`), `compare` (`comparison.json`,
  `comparison.md`), `report`.
- Options of `analyze`: `--compile-db`, `--project`, `--include`/`--exclude`, `--profile default|security|strict`,
  `--checks`, `--define`, `--undefine`, `--include-dir`, `--label`, `--query-driver`, `--project-config`,
  `--baseline`, `--suppressions`, `--jobs` 1-16, `--unit-timeout` 10-3600 s, `--max-units` 1-5000, `--results-dir`
  (default `firmware-quality-results`), `--run-id`.
- Exit codes: 0 pass, 1 findings in a completed run, 2 refused before anything was written, 3 incomplete,
  interrupted, error, a fix conflict or a comparison with a run that is not completed.
- Rules: every operation `safe`; `analyze * --query-driver *` `device-write` (runs the database's compiler).
- `STATIC_ANALYSIS_CLANG_TIDY` names another engine (a path or a JSON argv); tests use it.

- `supply-chain` (spec `.agentic/specs/REQ-DATA-fdc4b47f.md`): `inspect` (prints `vera-supply-chain-inspection`),
  `generate` (run folder: `sbom.cdx.json` CycloneDX 1.7, `sbom.spdx.json` SPDX 2.3, `syft.json`, `manifest.json` kind
  `vera-supply-chain-run` with components, coverage and tool warnings), `validate`, `db-status`, `db-update`
  (device-write, network), `db-import --archive` (device-write), `scan` (`scan.json` kind `vera-supply-chain-scan`,
  `grype.json`), `compare` (`comparison.json`), `report`. Database home `--db-dir`, default
  `%LOCALAPPDATA%/vera/firmware-supply-chain/grype-db` or `~/.cache/vera/firmware-supply-chain/grype-db`. Exit codes:
  0 pass or no difference, 1 matches at or above `--fail-on` or differences, 2 refused, 3 stale-database unknown,
  interrupted or error.

- `fuzz` (spec `.agentic/specs/REQ-DATA-19157fe0.md`): `inspect` (`vera-fuzz-inspection`), `build` (run folder with the
  target, runtime DLLs on Windows and `build.json` kind `vera-fuzz-build`), `run` (`fuzz.json` kind `vera-fuzz-run`,
  `artifacts/`, `corpus/` copy, `fuzz.log`), `reproduce` (`reproduce.json`), `minimize` (`minimize.json`, `minimized`),
  `report`. Rules: inspect/build/report safe, run/reproduce/minimize device-write (they run project code). Exit codes: 0
  completed without a finding (minimize: preserved), 1 a finding, 2 refused (also `build-stale`), 3 limit, interrupted
  or error.

- `rust-quality` (spec `.agentic/specs/REQ-DATA-47799708.md`): `inspect` (`vera-rust-inspection` with `problems`),
  `fetch [--fuzz]` (device-write, network), `clippy` (run folder: `manifest.json` kind `vera-rust-clippy-run`,
  `results.sarif`, `report.md`, `clippy.jsonl`, `clippy.log`, `fixes.json`; `--profile default|embedded|pedantic`,
  `--lint warn|deny|allow:<lint>`, `--target`, `--package`, `--features`, `--baseline`, `--suppressions` kind
  `vera-rust-clippy-suppressions`), `fixes`, `compare`, `report`, `fuzz` (`fuzz.json` kind `vera-rust-fuzz-run`) and
  `reproduce` (`reproduce.json`). Rules: inspect/fixes/compare/report safe; clippy/fetch/fuzz/reproduce device-write.
  `VERA_PROGRAM_CARGO` may be a JSON argv (tests: `tests/support/fake-cargo.py`).

## Invariants

- Each unit's clang arguments are rebuilt from an allow-list (defines, include folders, forced includes, `-std`,
  `-x`, target/sysroot, `-O`, a few language flags, the family's target flags); `-fplugin*`, `-fpass-plugin*`, the
  `-X*` pass-throughs, `-Wl, -Wp, -Wa,`, `-load`, `--config`, `-B`, `-specs`, `-wrapper` and response files outside
  the entry folder, build folder and project are refused and listed; everything else is dropped and listed.
- The only programs started are clang-tidy (once per unit, argument list, no shell) and, with a matching
  `--query-driver` glob, a gcc-like `.exe`/executable compiler as `-E -v -x c|c++ -` on empty input.
- Units outside the project, excluded or not C/C++ are `skipped`; an in-scope unit that is `failed`, `timeout`,
  `unsupported` (MSVC, unknown compiler) or `limit` makes the run `incomplete`, whose verdict is never `pass`.
- `manifest.json` is written with state `interrupted` before the first unit and after every unit, then replaced.
- cppcheck runs once over `cppcheck-project.json`, written from the queued units' rebuilt arguments, with one platform
  per run; its findings are `cppcheck:<id>` with CWE; a missing project header or parser error makes its unit `failed`;
  a unit is analysed only when every selected engine analysed it; SARIF has one run per engine.
- Findings are deduplicated across units and fingerprinted on check, file, trimmed line and message; diagnostics
  outside the project are counted only; suppressed findings stay listed; a baseline finding is `fixed` only when every
  unit that saw it was analysed again.

- Syft and Grype run only with argument lists `supply-chain` builds (sources `dir:`/`file:` of a confined path,
  outputs in the run folder), an explicit `-c` config, the run folder as working directory and update checks,
  automatic database updates, Go package tooling and remote lookups switched off; only `db-update` downloads.
- A scan without a valid database is refused `db-missing`; a database older than `--max-db-age` (default 7 days)
  scans with `stale: true` and never gives `pass`. Every scan records the database schema, build time and checksum.
- ESP-IDF components come only from exact versions in `dependencies.lock`; `idf` carries the CPE
  `cpe:2.3:a:espressif:esp-idf:<version>`; ELF/PE files without package metadata are listed, never inventoried.

- `fuzz` refuses, before any compiler runs, a harness without exactly one `LLVMFuzzerTestOneInput` or with `main`,
  MCU-dependent files (device/RTOS headers, numeric-address pointer casts, inline assembly) and defines starting with
  `-`; the compiler gets only the helper's flags. Windows builds use SanitizerCoverage plus the libFuzzer runtime archive
  (llvm-mingw refuses `-fsanitize=fuzzer`); Linux uses `-fsanitize=fuzzer`.
- A run stops at its time budget, per-input timeout, memory limit or corpus-file limit; `fuzz.json` is pre-written
  `interrupted`; the target stays in the helper's process group or tree so VERA's Stop ends it. Findings: crash, timeout,
  oom, leak with class application, harness, resource or unknown; no crash gives verdict `unknown`, never pass.
- run, reproduce and minimize refuse `build-stale` when the harness, a source or the target changed since the build.

- cargo runs only with argument lists `rust-quality` builds: `--locked`, `--offline` and `CARGO_NET_OFFLINE=true` (all
  but `fetch`), `--manifest-path`, `--target-dir <results>/rust-target-cache` (shared by runs), the project folder as
  working directory; a missing `Cargo.lock` (or `fuzz/Cargo.lock`) is refused `lock-missing`, except by `fetch`, which
  creates it with `cargo generate-lockfile` (`lockCreated`); the helper writes no other project file. Build scripts, proc macros and `.cargo/config.toml` are project code: hence device-write. An alias for
  the subcommand run is refused `alias`; `inspect` probes the toolchain from the temporary folder; offline runs set
  `RUSTUP_AUTO_INSTALL=0`. cargo-fuzz has no `--locked`: `cargo +nightly metadata --locked --offline` checks
  `fuzz/Cargo.lock` first (`lock-stale`), a lock changed by the run is state `error`, and the empty folders cargo-fuzz
  creates in `fuzz/` are removed. A timed-out clippy run is `interrupted`, its process tree killed (`/proc` on Linux).
- Packages are the units: `analyzed` after an artifact or a lint, `failed` with `compile-error` (a rustc error without a
  lint code) or `not-built`; any failed package makes the run `incomplete`. Fix candidates come only from
  `MachineApplicable` suggestions. A baseline finding is `fixed` only when its packages were analysed again with the
  same target, package and features, every reported lint still reported and no new lint allowed.
- `fuzz`/`reproduce` are refused `unsupported-platform` on Windows; a panic is a `crash` of class `application`
  (project file), `harness` (fuzz folder) or `unknown`; timeout and out-of-memory are `resource`.

## Key behaviors

- `REQ-FUNC-d96e60f8` — official package, pinned engine, rules, skill, help, catalog and pack.
- `REQ-DATA-4dccfd8a` — operations, documents, states, verdicts and exit codes (spec).
- `REQ-SEC-f86a5a3f` — allow-listed arguments; the recorded command never runs.
- `REQ-SEC-9b988a2f` — sources never written; fix candidates with base hashes and conflicts.
- `REQ-REL-74f8a330` — an unanalysed in-scope unit makes the run incomplete.
- `REQ-REL-448053cb` — Stop or timeout leaves an interrupted manifest.
- `REQ-TEST-f6d2b58d` — planted-defect fixture and the real engine on Windows and Linux.
- `REQ-FUNC-76515f2b` / `REQ-REL-f1c81d16` / `REQ-TEST-70883bfc` — the cppcheck engine, its incomplete units and its proofs.

- `REQ-FUNC-2cbd294c` — official supply-chain package, pinned blocked tools, rules, skill, help, catalog and pack.
- `REQ-DATA-fdc4b47f` — supply-chain operations and documents (spec).
- `REQ-FUNC-8b055c9e` — ESP-IDF dependencies.lock components.
- `REQ-SEC-d1d98296` — offline tool runs; only db-update downloads.
- `REQ-REL-c4e73e45` — missing database refused, stale database never passes.
- `REQ-TEST-a7d7a789` — fixture and real Syft/Grype on Windows and Linux.

- `REQ-FUNC-dd58f0c1` — official fuzzing package, blocked clang, device-write runs, skill, help, catalog and pack.
- `REQ-DATA-19157fe0` — fuzz operations and documents (spec).
- `REQ-SEC-5e56602d` — harness, MCU, path and define checks before compiling.
- `REQ-REL-2003a12d` — budgets, endings and interrupted records.
- `REQ-REL-c3ebe790` — stale builds refused; minimization preserved.
- `REQ-TEST-97d56160` — planted-defect fixtures and real clang on Windows and Linux.

- `REQ-FUNC-ffec65c3` — official Rust package, blocked cargo, device-write building operations, skill, help, catalog and pack.
- `REQ-DATA-47799708` — rust-quality operations and documents (spec).
- `REQ-SEC-e53aaec1` — locked, offline cargo; lock-missing refusal; only fetch writes the project (a missing lock).
- `REQ-FUNC-8900483a` — cargo-fuzz on Linux, refused on Windows.
- `REQ-TEST-8e31a6bf` — planted-lint fixture with a fuzz target; real cargo on Windows and Linux.

## Files

- `05_Software/plugins/firmware-static-analysis/` — manifest, README (engine source, licence, rules), help in four
  languages, skill `static-analysis-triage`, helper and support package.
- `05_Software/tests/plugins/firmware-static-analysis.test.ts`, `tests/fixtures/static-analysis/` (README lists the
  expected checks), `tests/support/fake-clang-tidy.py`.
- `05_Software/plugins/firmware-supply-chain/`, `05_Software/tests/plugins/firmware-supply-chain.test.ts`,
  `tests/fixtures/supply-chain/` (README lists the expected matches), `tests/support/fake-supply-chain-tool.py`.
- `05_Software/plugins/firmware-fuzzing/`, `05_Software/tests/plugins/firmware-fuzzing.test.ts`, `tests/fixtures/fuzzing/`
  (README lists the expected endings), `tests/support/fuzz-units.py`.
- `05_Software/plugins/firmware-rust-quality/`, `05_Software/tests/plugins/firmware-rust-quality.test.ts`,
  `tests/fixtures/rust/` (README lists the expected lints and the planted panic), `tests/support/fake-cargo.py`.
