# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""PLC application tests for VERA (program `plc-test-tool` of the plc-testing plugin).

Operations: capabilities, prepare, simulate, evaluate. `prepare` validates a declarative test plan against one
plc-engineering run folder and binds it to the application's program, tags and io list by hash; `simulate` executes
the prepared scenarios on a scan-cycle interpreter of the generated Structured Text; `evaluate` judges the
observations of any backend (the simulator, or codesys-tool test) and writes JSON, JUnit and Markdown reports.
plc-test-tool never contacts a PLC, opens no socket and starts no process. Exit codes: 0 pass (or prepared), 1 fail,
2 blocked before any run folder, 3 incomplete or error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from plc_test_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
