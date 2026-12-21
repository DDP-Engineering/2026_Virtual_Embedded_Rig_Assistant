# /// script
# requires-python = ">=3.12"
# dependencies = ["opencv-python-headless==5.1.0.95", "numpy==2.5.5", "cv2-enumerate-cameras==1.4.0"]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")

from vision_camera.cli import main  # noqa: E402

if __name__ == "__main__":
    code = main()
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(code)
