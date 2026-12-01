# Firmware quality plugins in VERA sessions — 2026-12-01

How an embedded developer uses VERA's four firmware quality plugins on their own projects: static analysis of an ESP-IDF
project, an SBOM with a vulnerability scan, fuzzing a parser, and clippy on a new embedded Rust crate. The first real
VERA sessions for all four plugins (they were tested before only by running their programs directly).

**Verdict:** static analysis and the SBOM scan worked from chat at once; Rust worked after two fixes; fuzzing works in
VERA up to the build, then the ChatGPT model's provider refused to continue (a provider content filter, not VERA).
The review found 9 problems; all are fixed.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300 |
| Plugins | installed from Plugins with Install with dependencies: `firmware-static-analysis` 0.2.0 → 0.2.1, `firmware-supply-chain` 0.1.0 → 0.1.1, `firmware-fuzzing` 0.1.0 → 0.1.1, `firmware-rust-quality` 0.1.0 → 0.1.1 |
| Downloads (VERA) | clang-tidy and cppcheck wheels (PyPI), Syft 1.57.2 and Grype 0.122.1 (GitHub), the Grype database v6.1.10 (211 MB download, 3.5 GB on disk), llvm-mingw 20261117 (182 MB) |
| Rust | rustup with stable 1.100.1, host `x86_64-pc-windows-gnu`, profile minimal plus clippy, installed for the review (no Visual Studio Build Tools on this PC) |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" (`blink_counter` and `hello_vera`, ESP-IDF 6.1.1 builds); a new session per task |
| Driver | Playwright `_electron`; it approved writes and the plugins' operations; a person answered the model's questions |

## The evaluation path

| # | Developer | VERA | Result |
|---|---|---|---|
| 1 | "Run a static analysis of the blink_counter ESP-IDF project with clang-tidy and cppcheck and tell me which findings are real bugs. Fix what is safe to fix, but keep the deliberate panic test." | `inspect` (911 entries, 2 in scope), `analyze --engine both --query-driver …` (refused once, SA-1), triage, `edit`, `analyze` again with a baseline | Both engines found the deliberate NULL write (kept); two `bugprone-signed-bitwise` explained (an unsigned operand; an ESP-IDF log macro); a real bug fixed: `++counter` inside `ESP_LOGI` disappears when INFO logging is compiled out — 94 s, no question |
| 2 | "Make an SBOM of the hello_vera ESP-IDF project and check its dependencies for known vulnerabilities. Tell me what I should act on." | `db-status`, `inspect`, `generate` (CycloneDX 1.7 and SPDX 2.3 from `dependencies.lock`), a question about the database download (SC-1), `db-update`, `scan` | `led_strip` 3.1.1 and `esp-idf` 6.1.1: 0 known vulnerabilities with a database built that morning; the answer says what the scan does not cover and proposes a build-aware SBOM (`idf.py sbom-create`) — 206 s, 84 s of them the question |
| 3 | "Add a small command parser to blink_counter for serial lines … Then fuzz the parser for 60 seconds with libFuzzer and fix whatever it finds." | parser, harness, seeds, wiring into `app_main`; then a provider error with an empty message (P-1) three times | No fuzz run. The model also removed the deliberate panic test unasked; the files were restored after the session |
| 4 | the same prompt in a new session (after P-1) | the same, then the provider error now with its text | "This content was flagged for possible cybersecurity risk …": the provider refused the turn |
| 5 | the parser in its own folder `serial_cmd` (no panic code near it) | parser, harness, seeds without a stop (FZ-1 fixed), `fuzz inspect`, `fuzz build` (llvm-mingw, 0.9 s), then the same provider refusal | Built; the run itself was done by hand on that build: 61 s, 27.3 M executions, no crash, verdict `unknown` (never `pass`) |
| 6 | "Create a small no_std Rust library crate rust_ringbuf … Check it with clippy using the embedded lint profile and fix what clippy reports." | crate written, `inspect` → `lock-missing`, a question asking the user to run cargo in a terminal (RQ-1); after a manual `cargo generate-lockfile`, `clippy --profile embedded` | clippy passed, 0 findings, 1.5 s; the answer says it ran on the Windows host target and that the unit tests were not run — 96 s |
| 7 | (after RQ-1) "Create a small no_std Rust library crate rust_crc8 with a CRC-8 (polynomial 0x07) …" | crate written, `inspect` → `lock-missing`, `fetch` (created the lock), `clippy --profile embedded` | clippy passed, 0 findings; no question — 73 s |

By hand: an ESP-IDF 4.4.0 `dependencies.lock` scanned with the same database gives 20 vulnerabilities (2 critical, 9
high) through the `esp-idf` CPE, so the 0 of turn 2 is a real result, not a matching gap.

## Findings

| # | Finding | Fix |
|---|---|---|
| R-1 | firmware-rust-quality's Windows find list named `$PATH`, which VERA expands only on Linux: cargo was found only in `%USERPROFILE%\.cargo\bin`, never on PATH (scoop, choco, a moved CARGO_HOME) | 0.1.1: `%PATH%`, `%CARGO_HOME%/bin/cargo.exe`, then the rustup default; plugin validation now refuses `$NAME` in a Windows list and `%NAME%` in a Linux list |
| R-2 | Plugin programs did not get RUSTUP_HOME and CARGO_HOME, though the plugin's spec says the user's apply: a Rust install outside the user folder was found but "rustup could not choose a version of cargo" | The runner passes both (REQ-SEC-f5c114de); proven in turns 6 and 7, whose profile folder was not the Rust one |
| RQ-1 | A new crate without `Cargo.lock` was refused `lock-missing` and the skill told the model to send the user to a terminal for `cargo generate-lockfile` | 0.1.1: `fetch` (the approved network step) creates the missing lock, reports `lockCreated` and writes nothing else (REQ-SEC-e53aaec1); proven in turn 7 |
| S-1 | firmware-static-analysis 0.2.0 reported its program as 0.1.0 in every result | 0.2.1 |
| SA-1 | The skill asked for "a glob of the compiler path" without an example; the model passed an exact path outside the workbench, was refused, then wrote `gcc.ex[e]` to make it a glob | The skill gives a real ESP-IDF glob and says why an exact path is refused |
| SC-1 | The skill told the model to ask before `db-update`, also when the user asked for a vulnerability check; the approval card already asks | 0.1.1: run it when the user asked and name the cost (about 210 MB, 3.5 GB on disk) |
| FZ-1 | The skill told the model to show the harness before the build and to ask for the budget | 0.1.1: name the harness, use the user's budget or 60 s / 2048 MB, fix what the run finds when asked; proven in turn 5 |
| P-1 | A provider error without a message showed "Provider error:" and nothing: the runtime dropped the provider's own (scrubbed) reason | The error keeps the reason (up to 600 characters); an error without one says so and suggests Retry; proven in turns 4 and 5 |
| UI-1 | An install guide with its link in brackets read "Install Rust with rustup (), then …" | The text drops the brackets the link leaves |

Not fixed: the provider's cybersecurity filter. Fuzzing with sanitizers, near a deliberate fault, is refused by this
model; another provider, or `fuzz run` from the plugin page's terminal, is the way around it.

## What is not covered

- A fuzz run started by the model, a crash found and minimized in a session, cargo-fuzz (Linux only), an embedded Rust
  target (`thumbv*`), native Ubuntu. SC-1 and SA-1 were fixed after their turns and not re-run (the database is
  already present; turn 1's run succeeded).

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, questions, wall time (turn 3b is the Retry of turn 3, 3c its follow-up) |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn and the questions of turns 2 and 6 |
| [`data/by-hand/`](data/by-hand/) | The 61-second fuzz run on the session's build; the ESP-IDF 4.4.0 lock and its scan |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Install the four plugins from Plugins with Install with dependencies and enable them in a workbench with an ESP-IDF
   project that has a build folder. For Rust install rustup with clippy.
2. In Ask mode send the prompts of turns 1, 2, 5 and 7, each in a new session.
3. Check: no question in any turn; turn 1 runs both engines; turn 2 downloads the database and scans; turn 7 creates
   `Cargo.lock` through fetch. A provider refusal in turn 5 now shows its reason.
