# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "west==1.5.0",
#   "cmake==4.4.4",
#   "ninja==1.13.2",
#   "pyelftools==0.33",
#   "PyYAML==6.0.3",
#   "pykwalify==1.8.0",
#   "jsonschema==4.26.0",
#   "packaging==26.3",
#   "anytree==2.13.0",
#   "intelhex==2.3.0",
#   "colorama==0.4.6",
#   "ply==3.11",
#   "tabulate==0.10.0",
#   "natsort==8.4.0",
#   "psutil==7.2.2",
#   "junitparser==5.0.3",
#   "python-dotenv==1.2.4",
#   "pyserial==3.5",
#   "requests==2.34.2",
#   "semver==3.1.0",
#   "tqdm==4.70.1",
#   "pytest==9.2.0",
# ]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from zephyr_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
