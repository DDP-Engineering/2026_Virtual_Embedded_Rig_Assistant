"""A Modbus TCP and RTU server for the modbus plugin tests, written from the protocol specification without pymodbus.

It listens on 127.0.0.1 only: one port speaks Modbus TCP (MBAP header), the other speaks Modbus RTU framing (unit,
PDU, CRC-16) over a TCP stream, which the tests' serial stand-in connects COM ports to. It prints
`READY {"tcp": port, "rtu": port}` once both listen.

The control file (JSON, re-read before every request) holds:
- `generation`: when it changes, the data store is rebuilt from `data`;
- `data`: {table: {address: value}} with tables coil, discrete-input, holding-register, input-register (registers
  0..65535, coils 0/1); addresses outside 0..`size`-1 (default 1000) answer illegal-data-address;
- `units`: the unit ids that answer (others get no answer, as on a serial line);
- `identity`: {"vendor", "product", "revision"} for FC 43/14, or null to answer illegal-function;
- `faults`: [{"function": n, "action": "drop" | "exception" | "delay" | "mismatch", "code": n, "ms": n, "times": n}]; a
  matching fault is applied `times` times (default 1, -1 forever). A dropped write is applied, then not answered; a
  mismatch answers with the function code of another read (3 <-> 4), as a late answer to an earlier request would;
- `clamp`: {"address": n, "max": n}: holding-register writes to that address keep at most `max`.

Every request is appended to the log file as one JSON line {transport, unit, function, address, count, values, action}.
"""

from __future__ import annotations

import argparse
import json
import socket
import struct
import sys
import threading
import time

TABLES = ("coil", "discrete-input", "holding-register", "input-register")
LOCK = threading.Lock()
STATE: dict = {"generation": None, "store": {}, "used": {}}


def crc16(data: bytes) -> bytes:
    crc = 0xFFFF
    for byte in data:
        crc ^= byte
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return struct.pack("<H", crc)


class Sim:
    def __init__(self, control: str, log: str) -> None:
        self.control_path = control
        self.log_path = log

    def control(self) -> dict:
        try:
            with open(self.control_path, encoding="utf-8") as handle:
                return json.load(handle)
        except (OSError, ValueError):
            return {}

    def log(self, entry: dict) -> None:
        with open(self.log_path, "a", encoding="utf-8") as handle:
            handle.write(json.dumps(entry) + "\n")

    def store(self, control: dict) -> dict:
        if STATE["generation"] != control.get("generation"):
            STATE["generation"] = control.get("generation")
            STATE["store"] = {table: {int(k): int(v) for k, v in (control.get("data", {}).get(table) or {}).items()} for table in TABLES}
            STATE["used"] = {}
        return STATE["store"]

    def fault(self, control: dict, function: int) -> dict | None:
        for index, fault in enumerate(control.get("faults") or []):
            if fault.get("function") not in (None, function):
                continue
            key = (STATE["generation"], index)
            times = fault.get("times", 1)
            used = STATE["used"].get(key, 0)
            if times != -1 and used >= times:
                continue
            STATE["used"][key] = used + 1
            return fault
        return None

    def handle(self, transport: str, unit: int, pdu: bytes) -> bytes | None:
        """The response PDU, or None for no answer."""
        with LOCK:
            control = self.control()
            store = self.store(control)
            function = pdu[0] if pdu else 0
            entry: dict = {"transport": transport, "unit": unit, "function": function, "t": time.time()}
            if unit not in (control.get("units") or [1]):
                entry["action"] = "ignored-unit"
                self.log(entry)
                return None
            fault = self.fault(control, function)
            try:
                response, applied = self.execute(control, store, pdu, entry)
            except ValueError:
                response, applied = bytes([function | 0x80, 3]), False
            if fault and fault.get("action") == "exception":
                if applied:
                    entry["applied"] = True
                entry["action"] = "exception"
                self.log(entry)
                return bytes([function | 0x80, int(fault.get("code", 4))])
            if fault and fault.get("action") == "drop":
                entry["action"] = "dropped"
                self.log(entry)
                return None
            if fault and fault.get("action") == "mismatch" and not response[0] & 0x80:
                entry["action"] = "mismatched"
                self.log(entry)
                return bytes([4 if function == 3 else 3]) + response[1:]
            if fault and fault.get("action") == "delay":
                entry["action"] = "delayed"
                self.log(entry)
                time.sleep(int(fault.get("ms", 0)) / 1000)
                return response
            entry["action"] = "exception" if response[0] & 0x80 else "answered"
            self.log(entry)
            return response

    def execute(self, control: dict, store: dict, pdu: bytes, entry: dict) -> tuple[bytes, bool]:
        function = pdu[0]
        size = int(control.get("size", 1000))

        def illegal(code: int) -> tuple[bytes, bool]:
            return bytes([function | 0x80, code]), False

        if function in (1, 2, 3, 4):
            address, count = struct.unpack(">HH", pdu[1:5])
            entry.update(address=address, count=count)
            table = TABLES[function - 1]
            if count < 1 or address + count > size:
                return illegal(2)
            values = [store[table].get(address + i, 0) for i in range(count)]
            if function in (1, 2):
                packed = bytearray((count + 7) // 8)
                for i, value in enumerate(values):
                    if value:
                        packed[i // 8] |= 1 << (i % 8)
                return bytes([function, len(packed)]) + bytes(packed), False
            return bytes([function, 2 * count]) + b"".join(struct.pack(">H", v & 0xFFFF) for v in values), False
        if function == 5:
            address, value = struct.unpack(">HH", pdu[1:5])
            entry.update(address=address, count=1, values=[value])
            if address >= size:
                return illegal(2)
            if value not in (0x0000, 0xFF00):
                return illegal(3)
            store["coil"][address] = 1 if value == 0xFF00 else 0
            return pdu[:5], True
        if function == 6:
            address, value = struct.unpack(">HH", pdu[1:5])
            entry.update(address=address, count=1, values=[value])
            if address >= size:
                return illegal(2)
            store["holding-register"][address] = self.clamped(control, address, value)
            return pdu[:5], True
        if function == 16:
            address, count, length = struct.unpack(">HHB", pdu[1:6])
            values = [struct.unpack(">H", pdu[6 + 2 * i : 8 + 2 * i])[0] for i in range(count)]
            entry.update(address=address, count=count, values=values)
            if length != 2 * count or address + count > size:
                return illegal(2)
            for i, value in enumerate(values):
                store["holding-register"][address + i] = self.clamped(control, address + i, value)
            return pdu[:5], True
        if function == 43 and len(pdu) >= 4 and pdu[1] == 14:
            entry.update(meiType=14, readCode=pdu[2], objectId=pdu[3])
            identity = control.get("identity")
            if not identity:
                return illegal(1)
            objects = [(0, identity.get("vendor", "")), (1, identity.get("product", "")), (2, identity.get("revision", ""))]
            body = b"".join(bytes([oid, len(text.encode())]) + text.encode() for oid, text in objects)
            return bytes([43, 14, pdu[2], 0x01, 0x00, 0x00, len(objects)]) + body, False
        entry["unsupported"] = True
        return illegal(1)

    @staticmethod
    def clamped(control: dict, address: int, value: int) -> int:
        clamp = control.get("clamp")
        if clamp and clamp.get("address") == address:
            return min(value, int(clamp.get("max", value)))
        return value


def rtu_length(buffer: bytes) -> int | None:
    """The length of the request frame at the start of `buffer`, or None while too short to tell."""
    if len(buffer) < 2:
        return None
    function = buffer[1]
    if function in (1, 2, 3, 4, 5, 6):
        return 8
    if function in (15, 16):
        return 9 + buffer[6] if len(buffer) >= 7 else None
    if function == 43:
        return 7
    return len(buffer)


def serve_tcp(sim: Sim, connection: socket.socket) -> None:
    buffer = b""
    with connection:
        while True:
            try:
                chunk = connection.recv(4096)
            except OSError:
                return
            if not chunk:
                return
            buffer += chunk
            while len(buffer) >= 7:
                tid, protocol, length, unit = struct.unpack(">HHHB", buffer[:7])
                if len(buffer) < 6 + length:
                    break
                pdu = buffer[7 : 6 + length]
                buffer = buffer[6 + length :]
                response = sim.handle("tcp", unit, pdu)
                if response is not None:
                    try:
                        connection.sendall(struct.pack(">HHHB", tid, protocol, len(response) + 1, unit) + response)
                    except OSError:
                        return


def serve_rtu(sim: Sim, connection: socket.socket) -> None:
    buffer = b""
    with connection:
        while True:
            try:
                chunk = connection.recv(4096)
            except OSError:
                return
            if not chunk:
                return
            buffer += chunk
            while True:
                length = rtu_length(buffer)
                if length is None or len(buffer) < length:
                    break
                frame, buffer = buffer[:length], buffer[length:]
                if crc16(frame[:-2]) != frame[-2:]:
                    sim.log({"transport": "rtu", "action": "bad-crc", "t": time.time()})
                    buffer = b""
                    break
                response = sim.handle("rtu", frame[0], frame[1:-2])
                if response is not None:
                    body = bytes([frame[0]]) + response
                    try:
                        connection.sendall(body + crc16(body))
                    except OSError:
                        return


def listen(handler, sim: Sim) -> int:
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.bind(("127.0.0.1", 0))
    server.listen(16)

    def accept() -> None:
        while True:
            connection, _ = server.accept()
            threading.Thread(target=handler, args=(sim, connection), daemon=True).start()

    threading.Thread(target=accept, daemon=True).start()
    return server.getsockname()[1]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--control", required=True)
    parser.add_argument("--log", required=True)
    args = parser.parse_args()
    sim = Sim(args.control, args.log)
    ports = {"tcp": listen(serve_tcp, sim), "rtu": listen(serve_rtu, sim)}
    sys.stdout.write("READY " + json.dumps(ports) + "\n")
    sys.stdout.flush()
    while True:
        time.sleep(3600)


if __name__ == "__main__":
    main()
