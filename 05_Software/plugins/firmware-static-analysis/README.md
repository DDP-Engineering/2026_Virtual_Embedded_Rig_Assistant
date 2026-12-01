# firmware-static-analysis

Static analysis of C/C++ firmware in the configuration it is really built with. The helper `static-analysis` reads
the project's `compile_commands.json`, rebuilds each translation unit's arguments from an allow-list and runs the
pinned clang-tidy 23.1.6 (the Clang Static Analyzer included) once per unit. The format contract is spec
`.agentic/specs/REQ-DATA-4dccfd8a.md` of the VERA repository.

## Engine

| Item | Value |
|---|---|
| Engine | clang-tidy 23.1.6 (LLVM), from the PyPI wheel `clang-tidy==23.1.6` (project ssciwr/clang-tidy-wheel), in the helper's PEP 723 environment |
| Second engine | cppcheck 2.22.0, from the PyPI wheel `cppcheck==1.5.3` (project msclock/cppcheck-wheel; GPL-3.0-or-later, run as a separate program); `analyze --engine clang-tidy|cppcheck|both` |
| Licence | LLVM: Apache-2.0 WITH LLVM-exception; the wheel packaging: Apache-2.0 |
| Platforms | windows-x64 and linux-x64 wheels; the helper itself is standard-library Python 3.11+ |
| Other override | `STATIC_ANALYSIS_CLANG_TIDY` and `STATIC_ANALYSIS_CPPCHECK` name other executables (tests) |

clang-tidy's `--export-fixes` YAML is read by the helper's own reader (`exportyaml.py`) for the subset LLVM's YAML
writer emits; a document outside it marks the unit failed.

## Operations

| Operation | Writes | Purpose |
|---|---|---|
| `inspect --compile-db <file|dir> [--project <dir>]` | nothing | units, scope, compiler families, dropped and refused arguments, toolchains, include folders outside the project |
| `checks [--profile p] [--checks list]` | nothing | the checks a configuration enables, with the engine version |
| `analyze --compile-db ... [options]` | run folder | the analysis (below) |
| `fixes --run <id>` | nothing | the run's engine fix candidates, each `ready`, `conflict` (the file changed) or `overlap` |
| `compare --base <id> --head <id>` | run folder | new, fixed, unknown (not re-analysed or check disabled), unchanged and suppressed findings; engine, check, define and unit differences |
| `report --run <id>` | the run's `report.md` | rewrites the report; an interrupted run is presented as such |

`analyze` options: `--project`, `--include`/`--exclude` globs on project-relative paths, `--profile
default|security|strict`, `--checks`, `--define`, `--undefine`, `--include-dir`, `--label`, `--query-driver <glob>`,
`--project-config` (reads `Checks` and `CheckOptions` of the project's `.clang-tidy`; every other key is ignored and
listed), `--baseline <run>`, `--suppressions <file>`, `--jobs`, `--unit-timeout`, `--max-units`, `--results-dir`
(default `firmware-quality-results`), `--run-id`.

Exit codes: 0 pass, 1 findings in a completed run, 2 refused before anything was written, 3 incomplete,
interrupted or error (also `fixes` with a conflict, `compare` with a run that is not completed).

## cppcheck

`--engine cppcheck` or `both` runs cppcheck once over the queued units through `cppcheck-project.json`, a compile
database the helper writes from the rebuilt (allow-listed) arguments, with `--platform` from the most frequent compiler
family (arm32-wchar_t4, arm64-wchar_t4, riscv32/64, avr8, unix32 for Xtensa and other cross targets, native for the
host) and the classes `warning,performance,portability,missingInclude` (`security` and `strict` add `style`). Its
findings are `cppcheck:<id>` with CWE numbers and their location chain as notes; its active checkers are listed as
`cppcheck:<checker>` in `enabledChecks`; SARIF holds one run per engine. A missing project header, a syntax or
preprocessor error makes the unit `failed` for cppcheck and the run `incomplete` (missing system headers do not: cppcheck
models the C library through its `cfg` files). cppcheck needs no toolchain headers, so it also covers a cross project
whose headers clang-tidy cannot find. Inline `cppcheck-suppress` comments and the addons (MISRA) are not used.

## Compile database rules

- The recorded command never runs and no shell is used. `command` is split by clang's rules (Windows rules on
  Windows); `ccache`/`sccache` wrappers are removed.
- Kept: defines, undefines, include folders and forced includes, `-std=`, `-x`, target and sysroot, `-O`, a short list
  of language flags (`-ffreestanding`, `-fno-builtin`, `-fshort-enums`, `-fno-exceptions`, `-fno-rtti`, ...) and the
  family's target flags (ARM `-mcpu -march -mthumb -mfloat-abi -mfpu`, RISC-V `-march -mabi -mcmodel`, AVR
  `-mmcu`, host `-m32 -m64 -march`).
- Refused (listed per unit, never passed): `-fplugin*`, `-fpass-plugin*`, `-Xclang` and the other `-X` pass-throughs,
  `-Wl, -Wp, -Wa,`, `-load`, `--config`, `-B`, `-specs`, `-wrapper`, response files outside the entry folder, the
  build folder and the project. Everything else is listed as dropped.
- Families come from the compiler name: `gcc cc g++ c++ clang clang++` (host), `<triple>-gcc|g++|...` (cross,
  `--target=<triple>`, `riscv-none-elf` as `riscv32-unknown-elf`). `cl`/`clang-cl` (MSVC) and unknown compilers
  are `unsupported`: the run is then `incomplete`.
- Toolchain headers: for a cross compiler found on disk the layout `lib/gcc/<triple>/<ver>/include`,
  `include-fixed` and `<triple>/include` is read without running it. `--query-driver <glob>` (rule device-write)
  runs a matching gcc-like compiler as `-E -v -x c|c++ -` with the unit's target flags and an allowed `-specs` file,
  and uses its target and header search list. ESP-IDF 6 needs it: its picolibc headers come from a specs file.

## Run folder

`firmware-quality-results/<run-id>/`: `manifest.json` (kind `vera-static-analysis-run`, format 1: engine, inputs and
hashes, configuration with every enabled check and each driver, every unit with status and arguments file, findings
with fingerprints, analyzer path notes and source hashes, summary, state, verdict), `results.sarif` (SARIF 2.1.0),
`report.md`, `clang-tidy.yaml` (the exact configuration), `units/<id>.args.json` (the exact arguments) and
`units/<id>.export.yaml` (the engine's export), `units/<id>.log` (its output), and `fixes.json` when the engine
proposed a fix.

The manifest is written as `interrupted` before the first unit and after every unit, so a Stop or timeout leaves the
units finished so far. States: `completed`, `incomplete`, `interrupted`, `error`; verdicts: `pass`, `fail`, `unknown`,
`not-evaluated`. A run without findings does not prove the absence of defects and makes no MISRA claim.

Suppressions file (`--suppressions`): `{format: 1, kind: "vera-static-analysis-suppressions", entries: [{fingerprint |
check (+ path glob), reason}]}`. Suppressed findings stay listed with their reason; inline `NOLINT` counts are
reported per unit.

## Evidence

- Fixture: `tests/fixtures/static-analysis` (planted memory, API and configuration defects; README lists the
  expected checks). cppcheck finds the planted defects at parser.c 14, 20, 30 and protocol.cpp 17; on the real ESP-IDF
  6.1.1 project both engines report the deliberate NULL write at main/blink_counter.c:33 (cppcheck CWE-476). Tests: `tests/plugins/firmware-static-analysis.test.ts`; the real-engine block runs with
  `VERA_TEST_CLANG_TIDY` set to the pinned executable.
