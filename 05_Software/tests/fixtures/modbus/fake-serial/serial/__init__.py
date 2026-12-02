"""A stand-in for pyserial in the modbus plugin tests: `serial_for_url("COM91", ...)` connects to the test simulator's
RTU port instead of a serial line, so modbus-tool's real RTU client runs unchanged against tests/support/modbus-test-sim.py.

$VERA_FAKE_SERIAL maps port names to 127.0.0.1 ports, e.g. {"COM91": 50123}; any other port fails to open as a missing
port would. Only what pymodbus' synchronous serial client uses is provided.
"""

from __future__ import annotations

import json
import os
import socket
import threading
import time

VERSION = "3.5"
PARITY_NONE, PARITY_EVEN, PARITY_ODD = "N", "E", "O"


class SerialException(OSError):
    pass


class SerialTimeoutException(SerialException):
    pass


class _Port:
    def __init__(self, port: str, timeout: float | None, **settings) -> None:
        mapping = json.loads(os.environ.get("VERA_FAKE_SERIAL", "{}"))
        if port not in mapping:
            raise SerialException(f"could not open port '{port}': FileNotFoundError")
        self.port = port
        self.timeout = timeout if timeout is not None else 1.0
        self.settings = settings
        self.inter_byte_timeout = 0
        self._socket = socket.create_connection(("127.0.0.1", int(mapping[port])), timeout=2)
        self._buffer = bytearray()
        self._lock = threading.Lock()
        self._open = True
        threading.Thread(target=self._pump, daemon=True).start()

    def _pump(self) -> None:
        while self._open:
            try:
                chunk = self._socket.recv(4096)
            except socket.timeout:
                continue
            except OSError:
                return
            if not chunk:
                return
            with self._lock:
                self._buffer.extend(chunk)

    @property
    def in_waiting(self) -> int:
        with self._lock:
            return len(self._buffer)

    def read(self, size: int = 1) -> bytes:
        deadline = time.monotonic() + self.timeout
        while True:
            with self._lock:
                if len(self._buffer) >= size or (self._buffer and time.monotonic() >= deadline):
                    data = bytes(self._buffer[:size])
                    del self._buffer[:size]
                    return data
            if time.monotonic() >= deadline:
                return b""
            time.sleep(0.002)

    def write(self, data: bytes) -> int:
        self._socket.sendall(data)
        return len(data)

    def flush(self) -> None:
        pass

    def reset_input_buffer(self) -> None:
        with self._lock:
            self._buffer.clear()

    def close(self) -> None:
        self._open = False
        try:
            self._socket.close()
        except OSError:
            pass


def serial_for_url(url: str, *args, timeout: float | None = None, **settings) -> _Port:
    return _Port(url, timeout, **settings)


Serial = serial_for_url
