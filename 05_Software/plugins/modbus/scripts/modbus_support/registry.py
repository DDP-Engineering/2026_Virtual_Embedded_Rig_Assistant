"""The Modbus devices of the workbench registry `lab/resources.json` (spec REQ-DATA-50e0a9b5 section 3), read from
$MODBUS_REGISTRY.

VERA validates the whole document before it reserves the device; modbus-tool validates its own entries again (it runs
without VERA in tests) and ignores entries of other kinds. A registry whose bytes differ from the approved hash
($VERA_REGISTRY_SHA256) is refused before any connection (REQ-SEC-73a0137e).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from dataclasses import dataclass, field
from pathlib import Path

from .report import refused

LIMIT_BYTES = 256 * 1024
ALIAS = re.compile(r"[a-z][a-z0-9-]{0,31}")
PORT = re.compile(r"(?:[Cc][Oo][Mm][1-9]\d{0,2}|/dev/[\x21-\x7e]{1,250})")
HOST = re.compile(r"(?:[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252})|[0-9A-Fa-f:.]{2,45})")
PRINTABLE = re.compile(r"[\x20-\x7e]{1,64}")
KEYS = {"alias", "kind", "transport", "host", "port", "resource", "baud", "parity", "stopBits", "unit", "identity", "note"}
SERIAL_KEYS = ("resource", "baud", "parity", "stopBits")
BAUD = (1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200)
IDENTITY_KEYS = ("vendor", "product", "revision")


@dataclass(frozen=True)
class Device:
    alias: str
    transport: str
    unit: int
    host: str = ""
    port: int = 502
    resource: str = ""
    baud: int = 0
    parity: str = "even"
    stop_bits: int = 1
    identity: dict[str, str] = field(default_factory=dict)
    note: str = ""

    @property
    def endpoint(self) -> str:
        return f"{self.host}:{self.port}" if self.transport == "tcp" else self.resource

    def summary(self, sha256: str) -> dict:
        shown = {"alias": self.alias, "transport": self.transport, "endpoint": self.endpoint, "unit": self.unit, "registrySha256": sha256}
        if self.transport == "rtu":
            shown["serial"] = {"baud": self.baud, "parity": self.parity, "stopBits": self.stop_bits, "dataBits": 8}
        return shown


@dataclass(frozen=True)
class Registry:
    path: Path
    sha256: str
    devices: dict[str, Device]
    others: dict[str, str]

    def device(self, alias: str) -> Device:
        if alias in self.devices:
            return self.devices[alias]
        if alias in self.others:
            raise refused("device-unknown", f"The alias {alias} is a {self.others[alias]} resource, not a Modbus device.")
        raise refused("device-unknown", f"The alias {alias} is not declared in lab/resources.json.")


def _integer(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _device(raw: dict, where: str) -> Device:
    def bad(name: str, rule: str) -> Exception:
        return refused("registry", f"lab/resources.json {where}.{name} {rule}.")

    if not set(raw) <= KEYS:
        raise bad("", "has unknown fields")
    transport = raw.get("transport")
    if transport not in ("tcp", "rtu"):
        raise bad("transport", "must be tcp or rtu")
    unit = raw.get("unit")
    top = 255 if transport == "tcp" else 247
    if not isinstance(unit, int) or isinstance(unit, bool) or not 1 <= unit <= top:
        raise bad("unit", f"must be 1 to {top}; 0 (broadcast) is never used")
    identity = raw.get("identity", {})
    if "identity" in raw:
        if not isinstance(identity, dict) or not identity or not set(identity) <= set(IDENTITY_KEYS):
            raise bad("identity", "must declare one or more of vendor, product and revision")
        if not all(isinstance(value, str) and PRINTABLE.fullmatch(value) for value in identity.values()):
            raise bad("identity", "fields must be 1 to 64 printable ASCII characters")
    note = raw.get("note", "")
    if not isinstance(note, str) or len(note) > 256:
        raise bad("note", "must be text of at most 256 characters")
    if transport == "tcp":
        host, port = raw.get("host"), raw.get("port", 502)
        if not isinstance(host, str) or not HOST.fullmatch(host):
            raise bad("host", "must be a host name or an IP address")
        if not _integer(port) or not 1 <= port <= 65535:
            raise bad("port", "must be 1 to 65535")
        if any(key in raw for key in SERIAL_KEYS):
            raise bad("", "of a tcp device has serial line settings")
        return Device(str(raw["alias"]), "tcp", unit, host=host, port=port, identity=dict(identity), note=note)
    resource, baud = raw.get("resource"), raw.get("baud")
    parity, stop_bits = raw.get("parity", "even"), raw.get("stopBits", 1)
    if not isinstance(resource, str) or not PORT.fullmatch(resource):
        raise bad("resource", "must be COM<n> or a /dev/ path")
    if baud not in BAUD or not _integer(baud):
        raise bad("baud", "must be one of " + ", ".join(str(rate) for rate in BAUD))
    if parity not in ("none", "even", "odd"):
        raise bad("parity", "must be none, even or odd")
    if stop_bits not in (1, 2) or not _integer(stop_bits):
        raise bad("stopBits", "must be 1 or 2")
    if "host" in raw or "port" in raw:
        raise bad("", "of an rtu device has a host or port")
    return Device(str(raw["alias"]), "rtu", unit, resource=resource, baud=baud, parity=parity, stop_bits=stop_bits, identity=dict(identity), note=note)


def load() -> Registry:
    raw_path = os.environ.get("MODBUS_REGISTRY", "")
    if not raw_path:
        raise refused("registry", "MODBUS_REGISTRY is not set; VERA sets it to <workbench>/lab/resources.json.")
    path = Path(raw_path)
    try:
        if not path.is_file():
            raise refused("registry", "lab/resources.json is missing; declare the Modbus device there first.")
        if path.stat().st_size > LIMIT_BYTES:
            raise refused("registry", "lab/resources.json is larger than 256 KiB.")
        data = path.read_bytes()
    except OSError as error:
        raise refused("registry", f"lab/resources.json cannot be read: {error.strerror or error}.") from error
    digest = hashlib.sha256(data).hexdigest()
    approved = os.environ.get("VERA_REGISTRY_SHA256")
    if approved and approved.lower() != digest:
        raise refused("registry-changed", "lab/resources.json changed after VERA approved this run; nothing was opened. Request the run again.")
    try:
        document = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise refused("registry", "lab/resources.json is not valid UTF-8 JSON.") from error
    if not isinstance(document, dict) or set(document) != {"format", "resources"} or document.get("format") != 1:
        raise refused("registry", "lab/resources.json must be {format: 1, resources: [...]}.")
    resources = document["resources"]
    if not isinstance(resources, list) or not 1 <= len(resources) <= 64:
        raise refused("registry", "lab/resources.json declares 1 to 64 resources.")
    devices: dict[str, Device] = {}
    others: dict[str, str] = {}
    for index, raw in enumerate(resources):
        where = f"resources[{index}]"
        alias = raw.get("alias") if isinstance(raw, dict) else None
        if not isinstance(alias, str) or not ALIAS.fullmatch(alias):
            raise refused("registry", f"lab/resources.json {where}.alias must match [a-z][a-z0-9-]{{0,31}}.")
        if alias in devices or alias in others:
            raise refused("registry", "lab/resources.json uses an alias twice.")
        if raw.get("kind") == "modbus-device":
            devices[alias] = _device(raw, where)
        else:
            others[alias] = str(raw.get("kind"))[:32]
    return Registry(path, digest, devices, others)
