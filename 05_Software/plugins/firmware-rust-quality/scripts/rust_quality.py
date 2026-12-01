# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Rust firmware quality for VERA (program `rust-quality` of the firmware-rust-quality plugin).

Operations: inspect, fetch, clippy, fixes, compare, report, fuzz, reproduce. cargo runs with --locked and offline (all
but fetch), the target folder in the results directory and the project's folder as working directory; the helper never
writes a file of the project. Standard library only. Exit codes: 0 completed without a finding, 1 a finding, 2 refused
before anything was written, 3 incomplete, interrupted or error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from rust_quality_support.cli import main

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
