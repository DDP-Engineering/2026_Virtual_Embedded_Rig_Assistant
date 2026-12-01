# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Mechanical models with FreeCAD for VERA (program `freecad-tool` of the freecad plugin).

Operations: inspect, validate, generate, modify, export, compare. FreeCAD's console program runs in safe mode with the
adaptor's own worker on a copy of the model in a staging folder; each run publishes one folder with result.json,
report.md and, for generate and modify, a candidate FCStd, its STEP and an SVG drawing. Standard library only.
Exit codes: 0 completed, 2 refused (nothing ran on the model), 3 failed (FreeCAD failed or timed out, an input changed).
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from freecad_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
