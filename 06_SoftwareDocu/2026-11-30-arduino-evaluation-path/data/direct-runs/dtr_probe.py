# /// script
# requires-python = ">=3.10"
# dependencies = ["pyserial==3.5"]
# ///
"""Reads a native-USB board's CDC output with DTR released, then asserted (Leonardo probe)."""

import sys
import time

import serial

port = sys.argv[1]
for dtr in (False, True):
    connection = serial.Serial()
    connection.port = port
    connection.baudrate = 115200
    connection.timeout = 0.1
    connection.dtr = dtr
    connection.rts = False
    connection.open()
    data = b""
    end = time.monotonic() + 3
    while time.monotonic() < end:
        data += connection.read(256)
    connection.close()
    print(f"DTR {'asserted' if dtr else 'released'}: {len(data)} bytes {data[:80]!r}")
    time.sleep(0.5)
