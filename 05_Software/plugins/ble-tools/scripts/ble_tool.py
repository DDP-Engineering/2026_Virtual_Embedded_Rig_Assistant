# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "bleak==3.1.0",
#   "winrt-runtime==4.1.0; sys_platform == 'win32'",
#   "winrt-windows-devices-bluetooth==4!10.0.28000.2957; sys_platform == 'win32'",
#   "winrt-windows-devices-bluetooth-advertisement==4!10.0.28000.2957; sys_platform == 'win32'",
#   "winrt-windows-devices-bluetooth-genericattributeprofile==4!10.0.28000.2957; sys_platform == 'win32'",
#   "winrt-windows-devices-enumeration==4!10.0.28000.2957; sys_platform == 'win32'",
#   "winrt-windows-devices-radios==4!10.0.28000.2957; sys_platform == 'win32'",
#   "winrt-windows-foundation==4!10.0.28000.2957; sys_platform == 'win32'",
#   "winrt-windows-foundation-collections==4!10.0.28000.2957; sys_platform == 'win32'",
#   "winrt-windows-storage-streams==4!10.0.28000.2957; sys_platform == 'win32'",
#   "typing-extensions==4.16.0; sys_platform == 'win32'",
#   "dbus-fast==5.2.0; sys_platform == 'linux'",
# ]
# ///
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ble_support.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
