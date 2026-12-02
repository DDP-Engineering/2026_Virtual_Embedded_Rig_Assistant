"""Support package of opcua-tool (opcua plugin); asyncua 2.1.0 reaches the server."""

FORMAT = 1
KIND = "opcua-tool-result"
TOOL = "opcua-tool"
VERSION = "0.1.0"
# The only OPC UA services opcua-tool sends (spec REQ-DATA-cc17ab09 section 1).
SERVICES = (
    "GetEndpoints",
    "OpenSecureChannel",
    "CloseSecureChannel",
    "CreateSession",
    "ActivateSession",
    "CloseSession",
    "Read",
    "Write",
    "Browse",
    "BrowseNext",
    "Call",
    "CreateSubscription",
    "CreateMonitoredItems",
    "Publish",
    "DeleteSubscriptions",
)
