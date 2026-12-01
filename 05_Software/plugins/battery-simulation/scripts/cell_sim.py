# /// script
# requires-python = ">=3.12"
# dependencies = ["pybamm==26.11.0.1", "numpy==2.5.5", "scipy==1.18.1", "casadi==3.8.1", "pybammsolvers==0.13.0", "sympy==1.14.0"]
# ///
"""Lithium-ion cell simulation for VERA (program `cell-sim` of the battery-simulation plugin).

Simulates one cell with PyBaMM (SPM, SPMe or DFN, isothermal or lumped thermal) and an identified parameter set over a
current or power profile, reports voltage, current, SOC, temperature, limit events and solver diagnostics, runs
bounded sweeps and compares with measured discharges - offline, without PyBaMM telemetry or data downloads. Exit codes:
0 completed (validate-parameters: pass), 1 validate-parameters fail, 2 refused, 3 incomplete, 4 error.
"""

import os
import sys

# PyBaMM asks for telemetry consent on stdin and reports usage unless this is set before it is imported.
os.environ["PYBAMM_DISABLE_TELEMETRY"] = "true"
# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from cell_sim_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
