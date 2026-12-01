# /// script
# requires-python = ">=3.12"
# dependencies = ["opencv-python-headless==5.1.0.95", "numpy==2.5.5", "cv2-enumerate-cameras==1.4.0"]
# ///
"""Cameras for VERA (program `camera` of the vision-camera plugin).

Declared cameras selected by USB id or device name - never by index - with bounded lossless captures, an exact-scale
chessboard target, calibration and its validation on independent views. Exit codes: 0 completed (validate: pass),
1 validate fail, 2 refused or blocked, 3 incomplete or unknown, 4 error, 5 interrupted.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
# OpenCV's own warnings (a DirectShow device that does not open) would only repeat the helper's diagnostic.
os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")

from vision_camera.cli import main  # noqa: E402

if __name__ == "__main__":
    code = main()
    sys.stdout.flush()
    sys.stderr.flush()
    # A read that hangs in the camera driver keeps a thread inside native code; interpreter shutdown could wait on it.
    os._exit(code)
