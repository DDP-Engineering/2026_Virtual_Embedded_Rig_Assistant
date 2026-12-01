# Rust fixture

Inputs of `tests/plugins/firmware-rust-quality.test.ts` (plugin `firmware-rust-quality`). `frame-parser` is a
`no_std` library with a cargo-fuzz folder; both have a `Cargo.lock` (the fuzz lock pins libfuzzer-sys 0.4.10).

Expected clippy findings (Rust 1.100.1, `--target thumbv7em-none-eabihf`):

| Line of `src/lib.rs` | Lint | Profile |
|---|---|---|
| 8 | `clippy::indexing_slicing` | embedded |
| 11 | `clippy::indexing_slicing`, `clippy::arithmetic_side_effects` | embedded |
| 17 | `clippy::unwrap_used` | embedded |
| 20 | `clippy::missing_safety_doc` | default |
| 26 | `clippy::assign_op_pattern` (machine-applicable fix `out *= factor`), `clippy::arithmetic_side_effects` (embedded) | default |

Planted panic: `checksum` indexes `frame[2 + i]` up to the length byte, so `[_, 0xff]` panics at line 11 (index out
of bounds); the cargo-fuzz target `checksum` finds it from the seed `seeds/seed1`.
