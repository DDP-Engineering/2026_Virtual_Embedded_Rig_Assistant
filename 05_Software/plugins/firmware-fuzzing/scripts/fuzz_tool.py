# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Bounded libFuzzer runs on host-portable firmware modules for VERA (program `fuzz` of the firmware-fuzzing plugin).

Operations: inspect, build, run, reproduce, minimize, report. Harness and module are checked as text before anything
is built (entry point, no main, no MCU dependence); the target is built with sanitizers by the identified clang and run
within a time, per-input, memory and corpus budget; findings keep the input, stack, toolchain and source hashes.
Standard library only. Exit codes: 0 completed without a finding (or minimization preserved), 1 a finding, 2 refused
before anything was written (also a stale build), 3 limit, interrupted or error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from fuzz_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
