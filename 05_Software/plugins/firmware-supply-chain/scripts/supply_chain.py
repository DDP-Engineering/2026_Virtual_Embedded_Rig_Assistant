# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""SBOMs and offline vulnerability scans for VERA (program `supply-chain` of the firmware-supply-chain plugin).

Operations: inspect, generate, validate, db-status, db-update, db-import, scan, compare, report. Drives the pinned Syft
and Grype with argument lists it builds itself, offline except db-update, and adds ESP-IDF component manager
dependencies Syft does not read. Standard library only. Exit codes: 0 pass or no difference, 1 findings or differences,
2 refused before anything was written, 3 incomplete, stale-database unknown or error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from supply_chain_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
