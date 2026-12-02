"""Support package of plc-test-tool (plc-testing plugin); standard library only, no device access."""

FORMAT = 1
KIND = "plc-test-tool-result"
TOOL = "plc-test-tool"
VERSION = "0.1.0"
PLUGIN = "plc-testing"
STEP_KINDS = ("set", "wait", "expect", "restart")
TIME_MODELS = ("simulated-scan", "runtime-wall-clock")
SIMULATOR_STATEMENT = (
    "Simulated scan of the generated Structured Text: no vendor compiler, runtime, I/O or CPU timing; "
    "a pass is not a timing test on a real PLC."
)
PREPARED_STATEMENT = (
    "The scenarios are bound to this application's program, tags and io list; any change to them makes the "
    "prepared plan stale. Only inputs and software commands are written; outputs are never written or forced."
)
