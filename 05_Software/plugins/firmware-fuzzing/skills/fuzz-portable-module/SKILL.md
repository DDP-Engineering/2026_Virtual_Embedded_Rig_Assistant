---
name: fuzz-portable-module
description: Fuzz a firmware module that also compiles for the host (a parser, codec or protocol state machine) with libFuzzer and sanitizers within a declared budget, then reproduce and minimize the crashing input and explain the defect. Use when asked to fuzz or robustness-test firmware code that parses untrusted input, or to check that a fix removed a crash.
---

Use `run_program` with program `fuzz`; `clang` is blocked. Runs go to `firmware-quality-results/`.

## 1. Write or review the harness

A harness is one C or C++ file defining `int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size)` that feeds the
bytes to the module's public function and returns 0. It must not define `main`, keep global state between calls or use
hardware. Do not stop to show it: name it in your answer. The build and run approval cards show what runs, and
running it runs the user's code.

```text
fuzz inspect --harness fuzz/fuzz_tlv.c --source src/tlv.c
```

`mcu-dependent` means the file uses device headers, register addresses or inline assembly: fuzz the portable part
behind an interface instead (move the parsing into its own file), never stub registers silently.

## 2. Build

```text
fuzz build --harness fuzz/fuzz_tlv.c --source src/tlv.c --include-dir include
```

Defaults: AddressSanitizer and UndefinedBehaviorSanitizer. Report the compiler and its version from the result.

## 3. Run within a budget

Use the budget the user gave, otherwise 60 s and 2048 MB, and say which; do not ask. Give a seed corpus folder with
real example inputs:

```text
fuzz run --build <build run> --corpus fuzz/seeds --seconds 60
```

Report the outcome: a `crash` of class `application` or `harness`, a `timeout` or `oom` (class `resource`: a hang or an
allocation the input controls, which can still be a real defect), or `no-crash`. Never call the module correct after
`no-crash`: say that nothing was found within that budget.

## 4. Reproduce, minimize, explain

```text
fuzz minimize --build <build run> --input firmware-quality-results/<run>/artifacts/crash-...
fuzz reproduce --build <build run> --input firmware-quality-results/<minimize run>/minimized
```

Read the top project frame's source line with `read`, explain the defect from the stack and the minimized input (show it
as hex). When the user asked you to fix what the run finds, fix it with `edit`; otherwise propose the fix. After a code
change the build is stale: build again, reproduce the input to show it no longer crashes, and run again.
