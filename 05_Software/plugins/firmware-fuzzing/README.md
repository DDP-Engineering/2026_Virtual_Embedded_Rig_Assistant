# firmware-fuzzing

Bounded libFuzzer runs on firmware modules that also compile for the host (parsers, codecs, protocol state machines).
The helper `fuzz` checks the harness and module as text, builds the target with sanitizers, runs it within a budget
and records every finding with its input, stack, toolchain and source hashes. The format contract is spec
`.agentic/specs/REQ-DATA-19157fe0.md` of the VERA repository.

## Compiler

| Platform | Source | Notes |
|---|---|---|
| Windows x64 | llvm-mingw 20261117 ucrt x86_64 (clang 23), mstorsjo/llvm-mingw release zip, SHA-256 `4d002e33...a412`, 191082415 bytes | its clang refuses `-fsanitize=fuzzer` for the mingw target, so `fuzz` builds with SanitizerCoverage (`inline-8bit-counters,indirect-calls,trace-cmp,pc-table`), links `libclang_rt.fuzzer-x86_64.a` whole-archive with `-lc++`, and copies `libc++.dll`, `libunwind.dll` and `libclang_rt.asan_dynamic-x86_64.dll` next to the target. Licence: Apache-2.0 WITH LLVM-exception (LLVM) and the mingw-w64 licences. |
| Linux x64 | the distribution's clang, found on PATH or in `/usr/lib/llvm-*/bin`: `sudo apt install clang` (libFuzzer is in its compiler runtime package, `libclang-rt-<v>-dev` on Ubuntu) | `-fsanitize=fuzzer`. VERA never installs system packages. |

Direct `clang` commands are blocked. Verified sanitizer combinations: `address` and `address,undefined` (default), with
`-fno-sanitize-recover=all`. MemorySanitizer and ThreadSanitizer are not offered; LeakSanitizer is off on Windows.

## Operations

| Operation | Rule | Purpose |
|---|---|---|
| `inspect --harness <file> --source <file>...` | safe | entry point count, `main` definitions and MCU dependence (device or RTOS headers, register addresses, inline assembly) |
| `build --harness ... --source ... [--include-dir] [--define] [--sanitizers] [--std]` | safe | the target and `build.json` (compiler path, version and SHA-256, flags, harness and source hashes) |
| `run --build <run> [--corpus <dir>] [--dict <file>] [--seconds] [--input-timeout] [--rss-mb] [--max-len] [--max-corpus-files]` | device-write | fuzzing within the budget; `fuzz.json`, `artifacts/`, `corpus/` (a copy of the seeds), `report.md` |
| `reproduce --build <run> --input <file>` | device-write | one run of the target on one input |
| `minimize --build <run> --input <file> [--seconds]` | device-write | `-minimize_crash=1`, then a reproduction: `preserved` when the type and top project frame are unchanged |
| `report --run <run>` | safe | rewrites the run's report |

A build whose harness, sources, target or compiler changed is refused (`build-stale`): build again; headers and include
folders are not hashed, so build again after changing them too. A `build.json` that names any file but its own target is
refused. A target that exits without a sanitizer or libFuzzer report (a missing runtime DLL, say) ends the run in state
`error`, never `no-crash`. `--max-corpus-mb` (default 1024) and a 256 MiB output limit bound the disk use. Findings: `crash`, `timeout`,
`oom`, `leak`; class `application` (top project frame in a source), `harness`, `resource` (timeout, out of memory) or
`unknown`. Verdict `fail` with a crash or leak (class application, harness or unknown), otherwise `unknown`: no crash within a budget certifies nothing.
Results go to `firmware-quality-results/<run-id>/`.

Exit codes: 0 completed without a finding (minimize: preserved), 1 a finding (minimize: not preserved), 2 refused,
3 corpus limit, interrupted or error.

## Evidence

- Fixtures `tests/fixtures/fuzzing` (README lists the expected endings); tests `tests/plugins/firmware-fuzzing.test.ts`;
  the real block runs with `VERA_TEST_FUZZ_CLANG`.
