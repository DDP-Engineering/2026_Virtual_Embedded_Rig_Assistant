# Firmware fuzzing

This plugin lets the agent fuzz firmware code that also compiles for your computer, such as a message parser or a
codec: libFuzzer feeds it millions of generated inputs while AddressSanitizer and UndefinedBehaviorSanitizer watch for
memory errors and undefined behaviour. Each run has a time, per-input, memory and corpus budget. A crash is kept with
the input that causes it, the stack, the compiler and the hashes of your sources, and the agent can reproduce it and
shrink the input to the smallest one that still crashes.

## What it needs

- **A clang with libFuzzer.** On Windows, **Install dependencies** downloads the pinned llvm-mingw toolchain. On
  Ubuntu install it yourself: `sudo apt install clang`.
- **A harness**: a small C or C++ file with `LLVMFuzzerTestOneInput` that passes the bytes to your module. The agent can
  write it with you.
- Optionally, a folder of real example inputs as seeds.

## How to use it

The agent uses the `fuzz-portable-module` skill.

- "Fuzz the TLV parser in src/tlv.c for 60 seconds."
- "Write a fuzz harness for parse_frame and check it before building."
- "Minimize this crash input and explain the defect."
- "I fixed the bug: does the old crash input still crash?"

## Risk and approvals

Checking, building and reports are rated **Safe**. Running, reproducing and minimizing are rated **Device write** and
need your approval, because they run your code on this computer (they never touch a device or the network). Running
clang directly is **Blocked**.

## Limits

- Windows x64 and Linux x64. Only code that builds for the computer: modules using MCU headers, register addresses or
  inline assembly are refused.
- Verified sanitizers: AddressSanitizer, and AddressSanitizer with UndefinedBehaviorSanitizer. Leak detection is off on
  Windows.
- No crash within a budget does not mean the code is correct.
