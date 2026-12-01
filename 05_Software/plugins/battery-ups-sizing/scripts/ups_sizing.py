# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""UPS and battery autonomy sizing for VERA (program `ups-sizing` of the battery-ups-sizing plugin).

Validates a load profile, estimates the autonomy of UPS and battery configurations from manufacturer discharge tables
with the sectional method, checks voltage, power, current, charger and temperature limits, sizes candidate batteries
from the project or an industrial catalog and compares systems - offline, standard library only. Exit codes:
0 completed, 2 refused, 3 incomplete, 4 error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ups_sizing_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
