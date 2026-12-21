# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from rust_quality_support.cli import main

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
