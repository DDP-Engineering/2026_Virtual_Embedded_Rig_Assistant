# Rust firmware quality

This plugin lets the agent check embedded Rust code with clippy, Rust's linter, and fuzz `no_std` crates with
cargo-fuzz. The **embedded** profile adds the lints that matter on a microcontroller: indexing that can panic,
`unwrap`, `expect` and `panic!`, arithmetic that can overflow, and undocumented `unsafe`. Each run lists every package
as analysed or failed, keeps the findings with the hash of each source file, and can be compared with an earlier run so
you see what is new and what was fixed. The agent can apply clippy's own suggested fixes, after your approval.

## What it needs

- **Rust installed with rustup** (<https://rustup.rs>), then `rustup component add clippy` and your target, for
  example `rustup target add thumbv7em-none-eabihf`.
- **A Cargo.lock** in the project. Cargo runs locked and offline, so nothing is resolved or downloaded during a check;
  the agent downloads the locked dependencies first with **fetch**, which asks for your approval.
- For fuzzing (Linux only): `rustup toolchain install nightly`, `cargo install cargo-fuzz` and a fuzz folder made with
  `cargo fuzz init`.

## How to use it

The agent uses the `rust-embedded-quality` skill.

- "Run clippy with the embedded profile on this firmware for thumbv7em-none-eabihf."
- "Which clippy findings are new since the last run?"
- "Apply the fixes clippy suggests for src/lib.rs."
- "Fuzz the frame parser target for two minutes and explain the panic."

## Risk and approvals

Inspecting, listing fixes, comparing and reports are rated **Safe**. clippy, fetch, fuzz and reproduce are rated
**Device write** and need your approval: building runs the project's build scripts and macros on this computer, and
fetch uses the network. Running cargo directly is **Blocked**.

## Limits

- Windows x64 and Linux x64 for clippy; fuzzing on Linux only (WSL2 works).
- No findings does not mean the code is correct.
