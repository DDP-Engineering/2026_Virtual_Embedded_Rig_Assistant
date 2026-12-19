# Rust firmware quality (clippy, cargo-fuzz)

Plugin `firmware-rust-quality`: clippy lint runs on embedded Rust projects with results VERA can compare over time,
and cargo-fuzz runs of `no_std` crates on Linux. Program `rust-quality` (`scripts/rust_quality.py`, standard library,
Python 3.11+) builds every cargo command itself; `cargo` is a found program and blocked for the agent.

## Requirements

- Rust installed with rustup (<https://rustup.rs>). VERA finds `cargo` on `PATH` or in `~/.cargo/bin`.
- clippy: `rustup component add clippy`.
- The project's target, for example `rustup target add thumbv7em-none-eabihf`.
- For fuzzing (Linux only): `rustup toolchain install nightly` and `cargo install cargo-fuzz`, and a fuzz folder made by
  `cargo fuzz init` with its own `Cargo.lock`.
- A committed `Cargo.lock`. cargo runs with `--locked`, so a project without one is refused (`lock-missing`): `fetch`
  creates it (`cargo generate-lockfile`, network) and downloads the dependencies. cargo-fuzz has no `--locked`; the helper first checks `fuzz/Cargo.lock` with `cargo
  metadata --locked --offline` and refuses a stale lock (`lock-stale`).
- No `[alias]` in `.cargo/config.toml` for `clippy`, `fetch`, `fuzz` or `metadata` (refused `alias`).

## Operations

| Operation | Risk | What it does |
|---|---|---|
| `inspect --manifest <Cargo.toml or folder>` | safe | Packages, lock file, `no_std`, build scripts, configured target, fuzz targets, toolchain, installed targets. |
| `fetch --manifest ... [--fuzz]` | device-write | Creates a missing `Cargo.lock` (`cargo generate-lockfile`), then `cargo fetch --locked` downloads the locked dependencies into cargo's cache; the only network step. |
| `clippy --manifest ... [--target] [--package] [--features] [--profile default\|embedded\|pedantic] [--lint deny:clippy::x]... [--baseline <run>] [--suppressions <file>]` | device-write | `cargo clippy --locked --offline --message-format=json`; writes a run folder. |
| `fixes --run <run>` | safe | clippy's machine-applicable suggestions as whole-line edits, `ready` or `conflict`. |
| `compare --base <run> --head <run>` | safe | New, fixed, unknown and unchanged findings. |
| `report --run <run>` | safe | Rewrites `report.md` and prints the summary. |
| `fuzz --manifest ... --target <fuzz target> [--corpus <dir>] [--seconds 60]` | device-write | `cargo +nightly fuzz run` within a time and memory budget (Linux). |
| `reproduce --manifest ... --target ... --input <file>` | device-write | Runs one input once (Linux). |

Profiles: `default` warns on `clippy::all`; `embedded` adds `indexing_slicing`, `unwrap_used`, `expect_used`, `panic`,
`arithmetic_side_effects`, `missing_safety_doc`, `undocumented_unsafe_blocks` and `cast_possible_truncation`;
`pedantic` adds `clippy::pedantic` on top.

## What a run writes

Run folders go to `firmware-quality-results/<run-id>/` (`--results-dir`, `--run-id`):

- `manifest.json` (kind `vera-rust-clippy-run`), with each package `analyzed` or `failed` (`compile-error`,
  `not-built`), findings with fingerprints and source hashes, and the tool versions;
- `results.sarif`, `report.md`, `clippy.jsonl` (cargo's messages), `clippy.log`, and `fixes.json` when clippy
  suggested machine-applicable fixes;
- `fuzz.json` (kind `vera-rust-fuzz-run`) or `reproduce.json`, with the panic message, file, line and the input that
  causes it.

cargo's build output goes to `firmware-quality-results/rust-target-cache/`, shared by runs. The helper never writes a
project file; the empty `fuzz/artifacts/<target>` folder cargo-fuzz creates is removed after the run. Exit codes: 0 completed without
findings, 1 findings, 2 refused before anything was written, 3 incomplete, interrupted or error.

## Risk

Building a Rust project runs its build scripts (`build.rs`) and procedural macros on this computer, and the project's
`.cargo/config.toml` applies. clippy, fetch, fuzz and reproduce therefore need approval. No findings is never a claim that
the firmware is free of defects.
