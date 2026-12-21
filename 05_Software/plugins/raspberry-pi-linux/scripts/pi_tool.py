# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "asyncssh==2.24.1",
#   "cryptography==49.0.0",
#   "typing-extensions==4.16.0",
# ]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from pi_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
