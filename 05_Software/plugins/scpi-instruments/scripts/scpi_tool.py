# /// script
# requires-python = ">=3.11"
# dependencies = ["pyvisa==1.16.2", "pyvisa-py==0.8.1", "pyserial==3.5", "pyusb==1.3.1"]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from scpi_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
