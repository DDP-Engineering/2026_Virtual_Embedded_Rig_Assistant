# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""A CODESYS Development System adapter for VERA (program `codesys-tool` of the codesys plugin).

Operations: capabilities, discover, inspect, import, export, build (engineering, on a copy of the project) and
login, download, start, stop, release (runtime, on a codesys-runtime lab target declared in lab/resources.json).
CODESYS runs only the plugin's fixed adapter script, whose SHA-256 is checked before every launch. Exit codes:
0 pass, 1 fail, 2 blocked before any effect, 3 incomplete or error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from codesys_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
