# /// script
# requires-python = ">=3.12"
# dependencies = ["onnxruntime==1.32.0", "onnx==1.23.2", "numpy==2.5.5", "opencv-python-headless==5.1.0.95"]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")

from edge_inference.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
