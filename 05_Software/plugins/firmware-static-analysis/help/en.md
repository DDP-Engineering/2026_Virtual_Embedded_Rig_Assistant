# Firmware static analysis

This plugin lets the agent statically analyse your C/C++ firmware with clang-tidy and the Clang Static Analyzer and, on
request, cppcheck as a second independent engine, in the configuration the project is really built with. It reads the project's `compile_commands.json`, analyses every
source file of the project, and writes a run folder under `firmware-quality-results/` with the findings (check,
location, the analyzer's path through the code, the source file's hash), a SARIF file for other tools, a report and
fix proposals from the engine. It lists every file it could not analyse and why, so "no findings" never hides a file
that was not parsed.

## What it needs

- **A compile database** (`compile_commands.json`) from the project's own build: CMake with
  `CMAKE_EXPORT_COMPILE_COMMANDS`, ESP-IDF, Zephyr or PlatformIO (`pio run -t compiledb`). The plugin never builds.
- **clang-tidy 23.1.6 and cppcheck 2.22.0**, which VERA installs with the plugin's script (**Install dependencies**). No
  other program.
- For cross compilers, the toolchain on disk; for some (ESP-IDF 6) the agent asks to query the compiler once.

## How to use it

The agent uses the `static-analysis-triage` skill.

- "Analyse the firmware in build/compile_commands.json and triage the findings."
- "Run the security profile on src/ only."
- "Compare this analysis with yesterday's run: what is new?"
- "Which files could not be analysed, and why?"
- "Propose the engine's fix for the stray semicolon and apply it."

## Risk and approvals

Inspecting, analysing, comparing and reporting are rated **Safe**: they only read your sources and write a new run
folder; the recorded build command never runs and no source file is changed. Asking the compiler for its header
folders (`--query-driver`) is rated **Device write** and needs your approval, because it runs that compiler. A fix is
applied only through VERA's edit tool, which follows your permission mode.

## Limits

- Windows x64 and Linux x64. GCC- and Clang-style compilers; MSVC (`cl`) and other compilers are reported as
  unsupported.
- clang may not understand every vendor-specific GCC option or builtin: such a file is listed as failed and the run
  as incomplete.
- No findings is not proof that the firmware has no defects, and the plugin makes no MISRA conformance claim.
