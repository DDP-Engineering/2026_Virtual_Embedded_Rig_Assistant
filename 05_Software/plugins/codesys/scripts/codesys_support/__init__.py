"""Support package of codesys-tool (codesys plugin); standard library only."""

FORMAT = 1
KIND = "codesys-tool-result"
TOOL = "codesys-tool"
VERSION = "0.1.0"
# The fixed adapter script CODESYS runs (spec REQ-DATA-8443e166 section 3). A different file is refused.
SCRIPT = "vera_codesys.py"
SCRIPT_SHA256 = "be90823d91a8037ef9c5f713442450b4c9d5502aa0d6e892deb53ee06e3d1625"
# Supported CODESYS Development System versions: 3.5.19.0 up to below 3.6 (RULING-002 of TASK-09e7f23e).
SUPPORTED = ((3, 5, 19, 0), (3, 6, 0, 0))
