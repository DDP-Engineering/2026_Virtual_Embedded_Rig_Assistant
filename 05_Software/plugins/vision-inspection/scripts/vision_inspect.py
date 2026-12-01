# /// script
# requires-python = ">=3.12"
# dependencies = ["opencv-python-headless==5.1.0.95", "numpy==2.5.5"]
# ///
"""Visual inspection for VERA (program `vision-inspect` of the vision-inspection plugin).

Declarative recipes measured on images (in millimetres on a calibrated fixture plane), verdicts per criterion and
error rates on labelled image sets; offline. Exit codes: 0 completed (evaluate-image: pass), 1 evaluate-image fail,
2 refused, 3 incomplete or unknown, 4 error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")

from vision_inspection.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
