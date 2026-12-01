# Fuzzing fixture

Inputs of `tests/plugins/firmware-fuzzing.test.ts` (plugin `firmware-fuzzing`).

| Harness | Sources | Seeds | Expected |
|---|---|---|---|
| `fuzz/fuzz_tlv.c` | `src/tlv.c` | `seeds/tlv` | crash, heap-buffer-overflow read in `tlv_sum` (`src/tlv.c` line 9), class application |
| `fuzz/fuzz_tlv.c` | `src/tlv_fixed.c` | `seeds/tlv` | no crash within the budget (verdict unknown) |
| `fuzz/fuzz_hang.c` | `src/hang.c` | `seeds/hang` (`LOOP`) | timeout, class resource |
| `fuzz/fuzz_bomb.c` | `src/bomb.c` | `seeds/bomb` (`B`) | out of memory with `--rss-mb 64`, class resource |
| `fuzz/fuzz_harness_bug.c` | `src/tlv_fixed.c` | `seeds/harness` (`H`) | crash in the harness, class harness |
| `fuzz/fuzz_mcu.c` | `src/mcu_uart.c` | - | refused before compiling: device header, register address, inline assembly |
| `fuzz/no_entry.c`, `fuzz/with_main.c` | - | - | refused: no entry point; a `main` definition |
