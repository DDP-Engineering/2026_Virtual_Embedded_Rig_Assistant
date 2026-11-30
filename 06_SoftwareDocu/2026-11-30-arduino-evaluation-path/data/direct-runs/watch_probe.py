"""Runs arduino-cli monitor as arduino-tool's watch does, on a board that is already running (no upload before)."""

import subprocess
import sys
import time

CLI = "D:/Temp/vat/cli/arduino-cli.exe"
CFG = "D:/Temp/vat/cfg.yaml"
port, delay = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
time.sleep(delay)
argv = [CLI, "--config-file", CFG, "monitor", "--port", port, "--protocol", "serial", "--config", "baudrate=115200", "--quiet"]
process = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
try:
    out, err = process.communicate(timeout=5)
    how = "ended by itself"
except subprocess.TimeoutExpired:
    process.stdin.close()
    process.stdin = None
    try:
        process.wait(timeout=2)
        how = "ended after stdin closed"
    except subprocess.TimeoutExpired:
        process.kill()
        how = "killed"
    out, err = process.communicate()
print(how, len(out), out[:80], err[:200])
