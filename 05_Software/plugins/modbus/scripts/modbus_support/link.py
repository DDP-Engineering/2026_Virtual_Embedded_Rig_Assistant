"""The one way modbus-tool reaches a device (spec REQ-DATA-50e0a9b5 sections 1 and 6).

pymodbus' own retries are off (`retries=0`): a request is sent once by pymodbus, and only this module decides on a
repeat. A plain read without an answer may be sent again up to --retries times; a read of a readClears point and every
write go out exactly once (REQ-REL-663160ca, REQ-REL-1e178e18). An exception response ends the operation and is never
repeated (REQ-REL-b1d51edb). Only the methods below exist: function codes 1, 2, 3, 4, 5, 6, 16 and 43/14 to the
registry's unit (REQ-SEC-a7f6a654).
"""

from __future__ import annotations

import logging
from typing import Any

from .lifecycle import Lifecycle
from .registry import Device
from .report import Ended

# pymodbus logs a missing answer itself; stdout carries one JSON document only.
logging.getLogger("pymodbus").disabled = True
logging.getLogger("pymodbus.logging").disabled = True

from pymodbus import FramerType  # noqa: E402
from pymodbus.client import ModbusSerialClient, ModbusTcpClient  # noqa: E402
from pymodbus.exceptions import ConnectionException, ModbusIOException  # noqa: E402
from pymodbus.pdu import ExceptionResponse  # noqa: E402

MAX_FRAMES = 256
EXCEPTIONS = {
    1: "illegal-function",
    2: "illegal-data-address",
    3: "illegal-data-value",
    4: "server-device-failure",
    5: "acknowledge",
    6: "server-device-busy",
    8: "memory-parity-error",
    10: "gateway-path-unavailable",
    11: "gateway-target-no-response",
}
PARITY = {"none": "N", "even": "E", "odd": "O"}
READS = {1: "read_coils", 2: "read_discrete_inputs", 3: "read_holding_registers", 4: "read_input_registers"}


class NoResponse(Exception):
    """No answer within the timeout after every allowed attempt."""

    def __init__(self, attempts: int) -> None:
        super().__init__(f"no answer after {attempts} attempt(s)")
        self.attempts = attempts


class Stopped(Exception):
    """VERA asked the run to stop before the next request."""


class Link:
    def __init__(self, device: Device, timeout_ms: int, retries: int, lifecycle: Lifecycle) -> None:
        self.device = device
        self.retries = retries
        self.lifecycle = lifecycle
        self.frames: list[dict[str, str]] = []
        self.requests = 0
        self._rx: bytes | None = None
        timeout = timeout_ms / 1000
        if device.transport == "tcp":
            self.client: Any = ModbusTcpClient(device.host, port=device.port, timeout=timeout, retries=0, trace_packet=self._trace)
        else:
            self.client = ModbusSerialClient(
                device.resource,
                framer=FramerType.RTU,
                baudrate=device.baud,
                bytesize=8,
                parity=PARITY[device.parity],
                stopbits=device.stop_bits,
                timeout=timeout,
                retries=0,
                trace_packet=self._trace,
            )

    def _trace(self, sending: bool, data: bytes) -> bytes:
        if sending:
            self._frame("tx", data)
        else:
            self._rx = data
        return data

    def _frame(self, direction: str, data: bytes) -> None:
        if len(self.frames) < MAX_FRAMES:
            self.frames.append({"dir": direction, "hex": data.hex()})

    def open(self) -> None:
        if not self.client.connect():
            where = f"{self.device.host}:{self.device.port}" if self.device.transport == "tcp" else self.device.resource
            raise Ended("incomplete", "unreachable", f"The device {self.device.alias} at {where} could not be reached; no request was sent.")

    def close(self) -> None:
        try:
            self.client.close()
        except Exception:  # noqa: BLE001 - closing never decides a result
            pass

    def _call(self, function: int, method: str, once: bool, *args: Any, **kwargs: Any) -> Any:
        attempts = 1 if once else 1 + self.retries
        for _ in range(attempts):
            if self.lifecycle.stop_requested():
                raise Stopped()
            self._rx = None
            self.requests += 1
            try:
                response = getattr(self.client, method)(*args, device_id=self.device.unit, **kwargs)
            except (ModbusIOException, ConnectionException):
                response = None
            finally:
                if self._rx:
                    self._frame("rx", self._rx)
            if response is None or (response.isError() and not isinstance(response, ExceptionResponse)):
                continue
            if not isinstance(response, ExceptionResponse) and getattr(response, "function_code", function) != function:
                # An answer for another function (a late reply to an earlier request on an RTU line, which has no
                # transaction id) is no answer to this one.
                continue
            if isinstance(response, ExceptionResponse):
                code = int(response.exception_code)
                name = EXCEPTIONS.get(code, "unknown-exception")
                raise Ended(
                    "fail",
                    "exception",
                    f"The device answered function {function} with exception {code} ({name}); the request was not repeated.",
                    function=function,
                    exceptionCode=code,
                    exceptionName=name,
                )
            return response
        raise NoResponse(attempts)

    def read(self, function: int, address: int, count: int, once: bool) -> list[int]:
        """Bits (FC 1, 2) or registers (FC 3, 4); exactly `count` of them."""
        response = self._call(function, READS[function], once, address, count=count)
        if function in (1, 2):
            return [1 if bit else 0 for bit in response.bits[:count]] if len(response.bits) >= count else list(response.bits)
        return list(response.registers)

    def write_coil(self, address: int, value: bool) -> Any:
        return self._call(5, "write_coil", True, address, value)

    def write_register(self, address: int, word: int) -> Any:
        return self._call(6, "write_register", True, address, word)

    def write_registers(self, address: int, words: list[int]) -> Any:
        return self._call(16, "write_registers", True, address, words)

    def identification(self) -> dict[int, str]:
        """FC 43/14, read device id code 1 (basic objects 0-2); a plain read, so a timeout may be retried."""
        response = self._call(43, "read_device_information", False, read_code=1, object_id=0)
        return {int(key): bytes(value).decode("latin-1") for key, value in (response.information or {}).items()}
