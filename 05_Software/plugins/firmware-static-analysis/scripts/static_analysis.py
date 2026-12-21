# /// script
# requires-python = ">=3.11"
# dependencies = ["clang-tidy==23.1.6", "cppcheck==1.5.3"]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from static_analysis_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
