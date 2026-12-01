# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""PLC engineering for VERA (program `plc-tool` of the plc-engineering plugin).

Operations: capabilities, design, check, xml, approve. `design` turns a PLC design request and the workbench's
electrical model and industrial catalog into a vendor-neutral candidate: a reconciled I/O list, a CPU/module/supply
selection, a tag table, IEC 61131-3 Structured Text, a PLCopen TC6 XML file, the commissioning io list and an
electrical result, in one new run folder. plc-tool never contacts a PLC, opens no socket and starts no process.
Exit codes: 0 ok, 2 refused before any change, 3 error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from plc_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
