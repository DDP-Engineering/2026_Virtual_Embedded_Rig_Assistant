---
name: rust-embedded-quality
description: Check embedded Rust firmware with clippy lint profiles (default, embedded, pedantic) on the locked project offline, compare runs, apply clippy's machine-applicable fixes, and fuzz no_std crates with cargo-fuzz on Linux. Use when asked to lint, review or harden Rust firmware, find panics in a Rust parser, or check what a change fixed.
---

Use `run_program` with program `rust-quality`; `cargo` is blocked. Runs go to `firmware-quality-results/`.

## 1. Inspect first

```text
rust-quality inspect --manifest .
```

Report the packages (`noStd`, `buildScript`), the configured target and the installed targets. Act on `problems`:
`lock-missing` (run `rust-quality fetch --manifest <crate>`: it creates the lock and downloads the dependencies;
never ask the user to run cargo; tell them to commit the new `Cargo.lock`),
`clippy-missing`, `target-missing` (give the `rustup` command). If dependencies are not in cargo's cache, a clippy run
fails offline: propose `rust-quality fetch --manifest .` (network, needs approval).

## 2. Run clippy

Use the project's target (`configuredTarget` or the board's, such as `thumbv7em-none-eabihf`) and the `embedded`
profile for firmware:

```text
rust-quality clippy --manifest . --target thumbv7em-none-eabihf --profile embedded
```

Read `units` first: a package `failed` with `compile-error` was not linted (show `compileErrors`). Then group the
findings by lint and explain the risky ones on a microcontroller: `indexing_slicing` and `unwrap_used` are panics, which
on `no_std` reach the panic handler and usually reset or halt the device; `arithmetic_side_effects` is an overflow that
panics in debug builds and wraps in release. Treat the `embedded` lints as review prompts, not all as defects.

## 3. Fixes, baselines and comparisons

- `rust-quality fixes --run <run>` lists clippy's machine-applicable suggestions as `oldText` -> `newText` edits. Apply a
  `ready` one with the edit tool after the user approves; `conflict` means the file changed since the run.
- After changes, run clippy again with `--baseline <earlier run>`, or `rust-quality compare --base <a> --head <b>`, and
  report new, fixed and unknown findings.
- Suppress only with a reason, in a suppressions file (`{format: 1, kind: vera-rust-clippy-suppressions, entries:
  [{check, path, reason}]}`) passed with `--suppressions`; in code the user owns prefer `#[allow(...)]` with a comment.

## 4. Fuzz on Linux

The project needs a `fuzz/` folder from `cargo fuzz init` with a target and its own `Cargo.lock`. Fetch its
dependencies once, then run within a budget:

```text
rust-quality fetch --manifest . --fuzz
rust-quality fuzz --manifest . --target checksum --corpus fuzz/seeds --seconds 120
rust-quality reproduce --manifest . --target checksum --input firmware-quality-results/<run>/artifacts/crash-...
```

A `crash` of class `application` names the panic's file and line in the project; `harness` is a panic in the fuzz
target itself. Read that line, explain the panic from the message and the input (show it as hex) and propose a fix.
Never call the crate correct after `no-crash`: say that nothing was found within that budget. On Windows fuzzing is
refused (`unsupported-platform`): suggest WSL2.
