# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""FAT/SAT commissioning runs for VERA (program `commissioning-tool` of the commissioning plugin).

Operations: capabilities, validate, start, status, prepare, record, confirm, skip, stop, report, signoff. A declarative
plan binds every test step to requirements, objects, IO tags and the pinned application, documentation and HMI
versions. commissioning-tool never contacts a device and never starts a process: `prepare` prints the exact
modbus-tool or opcua-tool command of an automatic step, which runs under that plugin's own rule and approval, and
`record` binds its result.json to the step. Exit codes: 0 ok, 2 refused before any change, 3 error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from commissioning_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
