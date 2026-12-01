# /// script
# requires-python = ">=3.11"
# dependencies = ["pymodbus==3.16.2", "pyserial==3.5"]
# ///
"""Bounded Modbus TCP and RTU operations on a declared device for VERA (program `modbus-tool` of the modbus plugin).

Operations: capabilities, identify, read, capture, write, compare, release. The device is declared in
lab/resources.json ($MODBUS_REGISTRY, kind modbus-device) and its points in a profile file. Only function codes 1, 2,
3, 4, 5, 6, 16 and 43/14 are sent, never to unit 0, and a write is never sent twice. Exit codes: 0 pass, 1 fail,
2 blocked before any device effect, 3 incomplete or error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from modbus_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
