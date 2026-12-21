# /// script
# requires-python = ">=3.12"
# dependencies = ["pyjoulescope_driver==2.5.5"]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from power_support.cli_profile import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
