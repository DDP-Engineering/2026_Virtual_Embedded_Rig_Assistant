# /// script
# requires-python = ">=3.12"
# dependencies = ["pvlib==0.16.1", "pandas==3.1.2", "numpy==2.5.5"]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from photovoltaic_design.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
