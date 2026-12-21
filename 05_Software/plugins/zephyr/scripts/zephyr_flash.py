# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "west==1.5.0",
#   "pyelftools==0.33",
#   "PyYAML==6.0.3",
#   "pykwalify==1.8.0",
#   "packaging==26.3",
#   "intelhex==2.3.0",
#   "colorama==0.4.6",
#   "psutil==7.2.2",
#   "pyserial==3.5",
# ]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from zephyr_support.flash import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
