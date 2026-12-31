# firmware-fuzzing: operations, build record, run results and exit codes

Owner requirement: REQ-DATA-19157fe0. Plugin `05_Software/plugins/firmware-fuzzing/` (FQA-03, #158). Checks before
compiling (section 3): REQ-SEC-5e56602d. Budgets and endings (section 5): REQ-REL-2003a12d. Stale builds and
minimization (sections 4 and 6): REQ-REL-c3ebe790.

## 1 Programs

| Program | Install | Use |
|---|---|---|
| `clang` | Linux: find (`$PATH`, `/usr/lib/llvm-*/bin/clang`; hint `sudo apt install clang`, the compiler runtime package holds libFuzzer); Windows: download llvm-mingw 20261117 ucrt x86_64 (SHA-256 and size in the manifest), `bin/clang.exe` | blocked directly; used by `fuzz` |
| `fuzz` | script `scripts/fuzz_tool.py`, Python >= 3.11, standard library | every operation |

The helper finds the compiler in `VERA_PROGRAM_CLANG`. Rules: `fuzz {--version,--help,-h}`, `inspect`, `build`,
`report` safe; `run`, `reproduce`, `minimize` device-write (they run the project's code on this computer); `clang *`
blocked.

## 2 Options

Every option is `--name value` (abbreviations off); paths follow `workspace.py`. Writing operations take
`--results-dir` (default `firmware-quality-results`) and `--run-id`.

- `inspect --harness <file> [--source <file>]...` - prints `vera-fuzz-inspection`: entry points found, MCU-dependence
  reasons per file (section 3), `supported`; runs nothing.
- `build --harness <file> --source <file>... [--include-dir <dir>]... [--define NAME[=VALUE]]... [--sanitizers
  address|address,undefined, default address,undefined] [--std <c99|c11|c17|gnu11|gnu17|c++14|c++17|c++20>]` - section 4.
- `run --build <run> [--corpus <dir>] [--dict <file>] [--seconds 1-3000, default 60; the run's wall deadline stays inside VERA's 3600 s program limit] [--input-timeout 1-60 s, default 10]
  [--rss-mb 64-8192, default 2048] [--max-len 1-1048576, default 4096] [--max-corpus-files 1-100000, default 10000]` -
  section 5.
- `reproduce --build <run> --input <file> [--input-timeout] [--rss-mb]` - runs the target once on the input.
- `minimize --build <run> --input <file> [--seconds 1-600, default 60]` - section 6.
- `report --run <run>` - rewrites the run's `report.md`.

## 3 Checks before compiling

Sources and harness are C (`.c`) or C++ (`.cc .cpp .cxx`) files of at most 2 MiB inside the workbench. The harness must
define `LLVMFuzzerTestOneInput` exactly once (comments and strings ignored); no file may define `main`. Otherwise
`harness-invalid`. A file is MCU-dependent (`mcu-dependent`, with each reason and line) when it includes a device or
RTOS header (`stm32*`, `esp_*`, `freertos/`, `FreeRTOS.h`, `driver/`, `hal/`, `nrf*`, `avr/`, `Arduino.h`, `zephyr/`,
`cmsis*`, `core_cm*`, `pico/`, `hardware/`), casts a numeric address to a pointer (`(volatile ... *)0x...`), or holds
inline assembly (`asm`, `__asm`). Defines are `NAME` or `NAME=VALUE` with printable text that does not start with `-`;
include folders are confined paths. The compiler receives only the helper's flags (section 4).

## 4 build

Compiler flags: `-g -O1 -fno-omit-frame-pointer -fsanitize=<sanitizers> -fno-sanitize-recover=all -std=<std if given>`
(`--driver-mode=g++` first when a C++ file is among them), then on Linux
`-fsanitize=fuzzer`; on Windows (llvm-mingw does not accept `-fsanitize=fuzzer` for mingw) SanitizerCoverage
`-fsanitize-coverage=inline-8bit-counters,indirect-calls,trace-cmp,pc-table` and the compiler's
`lib/clang/<v>/lib/windows/libclang_rt.fuzzer-x86_64.a` linked whole-archive with `-lc++`; the runtime DLLs
(`libc++.dll`, `libunwind.dll`, `libclang_rt.asan_dynamic-x86_64.dll`) are copied next to the target. Defines as
`-D`, include folders as `-I`. One compiler call compiles and links all files; at most 600 s.

`build.json` (`kind: vera-fuzz-build`, format 1): `compiler {path, version, sha256}`, `platform`, `sanitizers`,
`verifiedSanitizers` (`address`, `address,undefined`), `flags[]`, `harness {file, sha256}`, `sources [{file, sha256}]`,
`includeDirs`, `defines`, `target {file, sha256}`, `state` (`interrupted` while the compiler runs, then `completed` or `error` with the compiler output tail).
Exit 0 completed, 2 refused, 3 error. A later `run`, `reproduce` or `minimize` re-hashes the harness, the sources and the target, and the compiler VERA resolves
now, and refuses `build-stale` (exit 2) when one differs; headers and include folders are not hashed (build again after
changing them). `build.json` must name this build's own `target` or `target.exe` in its folder, otherwise it is refused
(`build`); the symbolizer comes from the current compiler, never from the record.

## 5 run

The seed corpus is checked before the run folder exists (at most `--max-corpus-files`, 10000 files and 256 MiB) and copied
into `<run>/corpus/`; the user's folder is never written. `--max-corpus-mb` (1-65536, default 1024) bounds the corpus
bytes and the target's output is bounded to 256 MiB; either stops the run with state `limit`.
The target runs as `[target, <run>/corpus, -max_total_time=<s>, -timeout=<input-timeout>, -rss_limit_mb=<rss>,
-malloc_limit_mb=<rss>, -max_len=<n>, -artifact_prefix=<run>/artifacts/, -print_final_stats=1, -dict=<copy>]` with the
run folder as working directory and a wall deadline of seconds + 60. The helper counts corpus files every half second and
stops the target (process tree) above `--max-corpus-files` (state `limit`). `fuzz.json` is written with state
`interrupted` before the target starts and replaced at the end. A target that exits non-zero without a sanitizer or
libFuzzer report (a missing runtime, a bad start) and any failure after the folder exists end with state `error`, verdict
`not-evaluated`, exit 3.

`fuzz.json` (`kind: vera-fuzz-run`): `build {runId, targetSha256}`, `budget {seconds, inputTimeout, rssMb, maxLen,
maxCorpusFiles, maxCorpusMb}`, `state` (`completed`, `limit`, `interrupted`, `error`), `outcome` (`crash`, `timeout`, `oom`, `leak`,
`no-crash`), `findings [{type, class, sanitizer, summary, frames [{function, file, line}], topProjectFrame, artifact {file,
sha256, bytes}, reproduce (the reproduce command)}]`, `stats {executions, coverage, features, corpusFiles, peakRssMb,
seconds (measured by the helper)}`, `verdict`. Stack frames without a file and line are skipped.
Types: `crash` (a sanitizer error or deadly signal), `timeout`, `oom`, `leak`. Class: `application` (top project frame in
a source), `harness` (top project frame in the harness, or a target that called exit with no project frame), `resource`
(timeout, oom), `unknown` (no project frame). Verdict: `fail` when a crash or leak of class application, harness or
unknown exists; `unknown` otherwise (no crash within the budget certifies nothing).
Exit 1 with a finding, 0 completed without one, 3 limit, interrupted or error.

## 6 reproduce and minimize

`reproduce` writes `reproduce.json` (`kind: vera-fuzz-reproduction`): the input's SHA-256, the finding or `none`, exit 1
or 0. `minimize` runs `[target, -minimize_crash=1, -max_total_time=<s>, -timeout=<input-timeout>,
-rss_limit_mb=<rss>, -exact_artifact_path=<run>/minimized, input]`,
then reproduces `minimized`; `minimize.json` holds both inputs' sizes and hashes, the finding of each, and
`preserved` (same type and the same top project frame function and file; the line may move as the input shrinks). An
input that reproduces no finding cannot be minimized (state `error`). Exit 0 preserved, 1 not preserved, 3 error.
