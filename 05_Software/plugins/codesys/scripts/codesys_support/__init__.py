"""Support package of codesys-tool (codesys plugin); standard library only."""

FORMAT = 1
KIND = "codesys-tool-result"
TOOL = "codesys-tool"
VERSION = "0.1.0"
# The fixed adapter script CODESYS runs (spec REQ-DATA-8443e166 section 3). A different file is refused.
SCRIPT = "vera_codesys.py"
SCRIPT_SHA256 = "c7b628ad65b872c366b0ba5f7ae5069c04ee2802707abbc40e9317ddfd309d0b"
# Supported CODESYS Development System versions: 3.5.19.0 up to below 3.6 (RULING-002 of TASK-09e7f23e).
SUPPORTED = ((3, 5, 19, 0), (3, 6, 0, 0))
