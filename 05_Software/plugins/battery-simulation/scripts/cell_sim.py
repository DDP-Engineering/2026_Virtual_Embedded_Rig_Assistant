# /// script
# requires-python = ">=3.12"
# dependencies = ["pybamm==26.11.0.1", "numpy==2.5.5", "scipy==1.18.1", "casadi==3.8.1", "pybammsolvers==0.13.0", "sympy==1.14.0"]
# ///
import os
import sys

os.environ["PYBAMM_DISABLE_TELEMETRY"] = "true"
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from cell_sim_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
