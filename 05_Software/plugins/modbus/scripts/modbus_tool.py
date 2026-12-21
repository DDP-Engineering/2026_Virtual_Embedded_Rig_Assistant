# /// script
# requires-python = ">=3.11"
# dependencies = ["pymodbus==3.16.2", "pyserial==3.5"]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from modbus_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
