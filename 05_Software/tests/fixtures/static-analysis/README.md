# Static analysis fixture

Inputs of `tests/plugins/firmware-static-analysis.test.ts` (plugin `firmware-static-analysis`). The tests write
`project/build/compile_commands.json` themselves, with absolute paths, per configuration.

`project/include/fw_libc.h` declares the few C library functions the sources use, so every unit parses for any
target without a toolchain. `sdk/sdk.c` lies outside the project and is never analysed. `src/startup.S` is assembler
and is skipped. `src/board.c` needs `boards/a` on the include path; without it the unit fails to parse.

Expected findings of clang-tidy 23.1.6 with the `default` profile (`-Iinclude -Iboards/a`):

| File | Line | Check | Planted defect |
|---|---|---|---|
| `src/parser.c` | 14 | `clang-analyzer-unix.Malloc` | use after free |
| `src/parser.c` | 20 | `clang-analyzer-unix.Malloc` | leak |
| `src/parser.c` | 24 | `clang-analyzer-core.NullDereference` | null dereference |
| `src/parser.c` | 30 | `clang-analyzer-unix.Malloc` | double free, only with `-DCONFIG_RX_DOUBLE_FREE` |
| `src/parser.c` | 35 | `clang-analyzer-security.insecureAPI.strcpy` | unbounded copy |
| `src/parser.c` | 41 | `bugprone-suspicious-semicolon` | stray semicolon; the engine proposes a fix |
| `src/parser.c` | 41 | `clang-diagnostic-empty-body` | the compiler warning for the same semicolon |
| `src/protocol.cpp` | 12 | `clang-analyzer-cplusplus.NewDelete` | use after delete |
| `src/protocol.cpp` | 17 | `clang-analyzer-unix.MismatchedDeallocator` | `delete` of `new[]` memory |
| `src/protocol.cpp` | 17 | `clang-diagnostic-mismatched-new-delete` | the compiler warning for the same line |

The `security` profile adds `clang-analyzer-security.insecureAPI.DeprecatedOrUnsafeBufferHandling` at
`src/parser.c` line 12 (`memcpy`).
