"""Support package of plc-tool (plc-engineering plugin); standard library only, no device access."""

FORMAT = 1
KIND = "plc-tool-result"
TOOL = "plc-tool"
VERSION = "0.1.0"
PLUGIN = "plc-engineering"
DIALECTS = ("iec-61131-3",)
LANGUAGES = ("st",)
FUNCTION_KINDS = ("motor", "duty-standby", "analog-alarm")
STATEMENT = "Engineering candidate. Not compiled by a vendor tool, not downloaded to a PLC and not safety-validated."
CHECK_STATEMENT = (
    "Static check within the plc-tool parser subset: passing it is not vendor compilation and does not validate "
    "safety functions."
)
