# /// script
# requires-python = ">=3.12"
# dependencies = ["pvlib==0.16.1", "pandas==3.1.2", "numpy==2.5.5"]
# ///
"""Photovoltaic yield for VERA (program `pv-design` of the photovoltaic-design plugin).

Validates site and weather data, simulates DC and AC power with clipping per interval with pvlib, checks string and
inverter limits from datasheet values, compares configurations and matches the production with electrical model
loads - offline. Exit codes: 0 completed (validate-site-data: pass), 1 validate-site-data fail, 2 refused,
3 incomplete, 4 error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from photovoltaic_design.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
