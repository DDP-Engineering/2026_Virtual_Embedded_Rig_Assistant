# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "platformio==6.2.0",
#   "ajsonrpc==1.2.0",
#   "anyio==4.16.0",
#   "bottle==0.13.4",
#   "certifi==2026.10.23",
#   "charset-normalizer==3.5.2",
#   "click==8.5.1",
#   "colorama==0.4.6",
#   "h11==0.16.0",
#   "idna==3.20",
#   "marshmallow==4.4.0",
#   "pip==26.3",
#   "pyelftools==0.33",
#   "pyserial==3.5",
#   "requests==2.34.2",
#   "semantic-version==2.10.0",
#   "starlette==1.10.0",
#   "tabulate==0.10.0",
#   "typing-extensions==4.16.0",
#   "urllib3==2.8.0",
#   "uvicorn==0.54.0",
#   "wsproto==1.3.2",
# ]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from pio_support.upload import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
