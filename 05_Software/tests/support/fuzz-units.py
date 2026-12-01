"""Unit checks of the firmware-fuzzing classifier on recorded outputs, run by tests/plugins/firmware-fuzzing.test.ts.

Usage: python -I fuzz-units.py <plugin scripts folder>. Prints the classification of each recorded output as JSON.
"""

import json
import sys

sys.dont_write_bytecode = True
sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
sys.path.insert(0, sys.argv[1])

from fuzz_support import classify  # noqa: E402

PROJECT = {"harness": "fuzz/fuzz_tlv.c", "sources": ["src/tlv.c"]}
LINUX_ASAN = """INFO: Seed: 1
#2	INITED cov: 10 ft: 11 corp: 1/4b exec/s: 0 rss: 32Mb
==848==ERROR: AddressSanitizer: heap-buffer-overflow on address 0x5020000005d2 at pc 0x5f796e499605 bp 0x7ffd8a3b7af0 sp 0x7ffd8a3b7ae8
READ of size 1 at 0x5020000005d2 thread T0
    #0 0x5f796e499604 in tlv_sum /work/src/tlv.c:9:46
    #1 0x5f796e499697 in LLVMFuzzerTestOneInput /work/fuzz/fuzz_tlv.c:8:3
    #2 0x5f796e3a0e44 in fuzzer::Fuzzer::ExecuteCallback(unsigned char const*, unsigned long) (/work/fuzz_tlv+0x46e44)
SUMMARY: AddressSanitizer: heap-buffer-overflow /work/src/tlv.c:9:46 in tlv_sum
artifact_prefix='./'; Test unit written to ./crash-a08fd486bf5d8a1ef89ae2dff418b764550071c6
stat::number_of_executed_units: 37
stat::peak_rss_mb:              33
"""
WINDOWS_HARNESS = """==7380==ERROR: AddressSanitizer: access-violation on unknown address 0x000000000000 (pc 0x7ff789e51742 bp 0x0 sp 0x0 T0)
==7380==The signal is caused by a WRITE memory access.
    #0 0x7ff789e51741 in LLVMFuzzerTestOneInput C:\\work\\fuzz\\fuzz_harness_bug.c:10
    #1 0x7ff789e60000 in fuzzer::Fuzzer::ExecuteCallback(unsigned char const *, unsigned long long) (C:\\work\\t.exe+0x140001741)
SUMMARY: AddressSanitizer: access-violation C:\\work\\fuzz\\fuzz_harness_bug.c:10 in LLVMFuzzerTestOneInput
artifact_prefix='C:/work/artifacts/'; Test unit written to C:/work/artifacts/crash-1234
"""
TIMEOUT = """#3	NEW    cov: 12 ft: 13 corp: 2/8b lim: 4 exec/s: 0 rss: 33Mb
ALARM: working on the last Unit for 2 seconds
       and the timeout value is 2 (use -timeout=N to change)
==12==ERROR: libFuzzer: timeout after 2 seconds
    #0 0x55d in spin /work/src/hang.c:10:24
SUMMARY: libFuzzer: timeout
artifact_prefix='./'; Test unit written to ./timeout-ab12
"""
OOM = """==21== ERROR: libFuzzer: out-of-memory (malloc(536870912))
   To change the out-of-memory limit use -rss_limit_mb=<N>
    #0 0x55e in malloc
    #1 0x55f in bomb /work/src/bomb.c:10:17
SUMMARY: libFuzzer: out-of-memory (malloc(536870912))
artifact_prefix='./'; Test unit written to ./oom-cd34
"""
UBSAN = """/work/src/tlv.c:9:46: runtime error: index 300 out of bounds for type 'uint8_t[8]'
SUMMARY: UndefinedBehaviorSanitizer: undefined-behavior /work/src/tlv.c:9:46 in
==5== ERROR: libFuzzer: deadly signal
    #0 0x1 in tlv_sum /work/src/tlv.c:9:46
artifact_prefix='./'; Test unit written to ./crash-ef56
"""
CLEAN = """#1024	pulse  cov: 14 ft: 20 corp: 5/40b lim: 4096 exec/s: 512 rss: 40Mb
Done 5000 runs in 2 second(s)
stat::number_of_executed_units: 5000
stat::peak_rss_mb:              40
"""

out = {}
for name, text in (("linux", LINUX_ASAN), ("windows", WINDOWS_HARNESS), ("timeout", TIMEOUT), ("oom", OOM), ("ubsan", UBSAN), ("clean", CLEAN)):
    harness = "fuzz/fuzz_harness_bug.c" if name == "windows" else PROJECT["harness"]
    out[name] = classify.parse(text, harness, PROJECT["sources"] + ["src/hang.c", "src/bomb.c"])
print(json.dumps(out))
