# /// script
# requires-python = ">=3.11"
# dependencies = ["clang-tidy==23.1.6", "cppcheck==1.5.3"]
# ///
"""Static analysis of C/C++ firmware for VERA (program `static-analysis` of the firmware-static-analysis plugin).

Operations: inspect, checks, analyze, fixes, compare, report. The project's compile_commands.json is read as data:
each unit's arguments are rebuilt from an allow-list and the pinned clang-tidy (Clang Static Analyzer included) runs
once per unit, and/or the pinned cppcheck 2.22.0 once over them, never through a shell; the recorded compile command never runs. Each analysis writes a new run folder
with a manifest, SARIF, a Markdown report and engine fix candidates that the helper never applies. Exit codes: 0
pass, 1 findings in a completed run, 2 refused before anything was written, 3 incomplete, interrupted or error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from static_analysis_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
