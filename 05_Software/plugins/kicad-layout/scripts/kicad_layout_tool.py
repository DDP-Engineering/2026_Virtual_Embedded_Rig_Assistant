# /// script
# requires-python = ">=3.11"
# dependencies = ["kicad-python==0.8.0", "protobuf==5.29.6", "pynng==0.9.0"]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from kicad_layout_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
