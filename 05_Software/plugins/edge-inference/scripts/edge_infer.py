# /// script
# requires-python = ">=3.12"
# dependencies = ["onnxruntime==1.32.0", "onnx==1.23.2", "numpy==2.5.5", "opencv-python-headless==5.1.0.95"]
# ///
"""ONNX image classifiers for VERA (program `edge-infer` of the edge-inference plugin).

Model checks, outputs on independent examples, inference on labelled image sets with the rates of vision-inspection,
benchmarks and int8 candidates - on the CPU, offline. Exit codes: 0 completed (validate-io: pass), 1 validate-io fail,
2 refused, 3 incomplete, 4 error.
"""

import os
import sys

# VERA hashes every file of the installed plugin folder: Python must not write a bytecode cache next to the
# support package. Set before the first import of it.
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("OPENCV_LOG_LEVEL", "ERROR")

from edge_inference.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
