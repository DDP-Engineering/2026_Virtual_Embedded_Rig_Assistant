---
name: static-analysis-triage
description: Statically analyse C/C++ firmware with clang-tidy and the Clang Static Analyzer in the project's real build configuration, triage the findings, compare against a baseline and propose engine-backed fixes. Use when asked to analyse, lint or security-review C/C++ firmware sources, to compare findings between builds or configurations, or to check that a change introduced no new findings.
---

Use `run_program` with program `static-analysis`. It reads the project's `compile_commands.json` as data (the
recorded build command never runs), runs the pinned clang-tidy per unit and writes a new run folder under
`firmware-quality-results/`. It never changes a source file.

## 1. Find the compile database

The project's own build writes it; this plugin never builds. CMake: `-DCMAKE_EXPORT_COMPILE_COMMANDS=ON`
(`build/compile_commands.json`); ESP-IDF and Zephyr write it in their build folder; PlatformIO: `pio run -t
compiledb`. If there is none, ask the user to build with the project's plugin first, then inspect it:

```text
static-analysis inspect --compile-db build/compile_commands.json --project .
```

Read `summary`: units in scope, `skipped` (outside the project, excluded, assembler), `unsupported` (MSVC or
unknown compilers), `refusedArguments` (never passed to clang), `toolchains` (`includeSource: none` means the
toolchain's headers will be missing) and `externalIncludeRoots` (SDK folders clang will read).

## 2. Analyse

```text
static-analysis analyze --compile-db build/compile_commands.json --project . --label "board A, release"
```

- A cross toolchain whose headers the layout does not give (ESP-IDF 6 picolibc, vendor IDEs) needs
  `--query-driver "<glob of the compiler path>"`, a pattern with `*`, such as
  `C:/Espressif/tools/xtensa-esp-elf/*/xtensa-esp-elf/bin/xtensa-esp32-elf-gcc*` (VERA refuses an exact compiler path
  outside the workbench as a file argument). That runs the compiler once as `-E -v` and needs approval; say so.
- `--engine both` adds cppcheck, an independent analyzer that finds other defect classes and needs no toolchain
  headers (`--engine cppcheck` alone when clang-tidy cannot get the toolchain's headers). A finding both engines report
  at one line is strong evidence; say which engine found what.
- `--profile security` adds the CERT checks and the insecure buffer API checker; `strict` adds style and
  performance checks. `--checks` appends globs. Name a configuration with `--label`, and use `--define` only to
  analyse a variant the build does not produce.
- Restrict a large project with `--include "src/**"`; never `--exclude` a unit because it failed.

## 3. Read the result honestly

Start with `state` and `verdict`. `incomplete` means some units in scope were not analysed: list them from
`notAnalysed` with the first error (a missing header usually means a missing toolchain folder or define) and never
call the firmware clean. `pass` only says that the enabled checks found nothing in the analysed units: it is not
proof of absence of defects and not MISRA conformance.

For each finding give the check, `file:line`, the message and the analyzer path (`notes` in the manifest, or
`codeFlows` in `results.sarif`). Read the source around it with `read` before you judge it. Classify it as a real
defect, a false positive (say why the path is impossible) or needing information. Group repeated findings by check.

## 4. Baselines, suppressions and comparison

- `--baseline <run>` marks findings `new` or `existing` and lists `fixed` ones (only where the file was analysed).
- A reviewed false positive goes into a suppressions file the user approves (`{"format": 1, "kind":
  "vera-static-analysis-suppressions", "entries": [{"fingerprint": "...", "reason": "..."}]}`); it stays visible as
  suppressed. Never add `NOLINT` comments without the user asking.
- `static-analysis compare --base <run> --head <run>` shows new and fixed findings and every difference in engine,
  checks, defines and unit status. A finding that vanished because its check was disabled is not fixed.

## 5. Fixes

`static-analysis fixes --run <run>` lists engine fix candidates. Apply only a `ready` candidate the user accepted,
with the edit tool: `oldText` -> `newText` in `path`. A `conflict` means the file changed since the analysis: analyse
again. Then rerun `analyze` with `--baseline` to show the finding is fixed and nothing new appeared.
