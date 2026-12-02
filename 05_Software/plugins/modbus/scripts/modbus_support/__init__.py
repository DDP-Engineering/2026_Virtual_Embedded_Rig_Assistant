"""Support package of modbus-tool (modbus plugin); pymodbus 3.16.2 and pyserial 3.5 reach the device."""

FORMAT = 1
KIND = "modbus-tool-result"
TOOL = "modbus-tool"
VERSION = "0.1.0"
# The only function codes modbus-tool sends (spec REQ-DATA-50e0a9b5 section 1); 43 is always MEI type 14.
FUNCTIONS = (1, 2, 3, 4, 5, 6, 16, 43)
