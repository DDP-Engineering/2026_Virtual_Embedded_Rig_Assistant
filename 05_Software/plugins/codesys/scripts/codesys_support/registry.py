"""The codesys-runtime targets of the workbench registry `lab/resources.json` (spec REQ-DATA-8443e166 section 6), read
from $CODESYS_REGISTRY.

VERA validates the whole document before it reserves the target; codesys-tool validates its own entries again (it
runs without VERA in tests) and ignores entries of other kinds. A registry whose bytes differ from the approved hash
($VERA_REGISTRY_SHA256) is refused before CODESYS starts.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .report import refused

LIMIT_BYTES = 256 * 1024
ALIAS = re.compile(r"[a-z][a-z0-9-]{0,31}")
GATEWAY = re.compile(r"[A-Za-z0-9 ._-]{1,64}")
ADDRESS = re.compile(r"[0-9A-Fa-f]{1,4}(?:\.[0-9A-Fa-f]{1,4}){0,15}")
NAME = re.compile(r"[\x20-\x7e]{1,64}")
HOST = re.compile(r"(?:[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252})|[0-9A-Fa-f:.]{2,45})")
KEYS = {"alias", "kind", "gateway", "host", "port", "address", "runtime", "deviceName", "injection", "note"}
# A target declared for test injection: a soft PLC without field I/O whose inputs codesys-tool test may write.
INJECTION = ("simulated-io",)
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 11740
RUNTIMES = ("control-win", "control-linux")


@dataclass(frozen=True)
class Target:
    alias: str
    gateway: str
    host: str
    port: int
    address: str
    runtime: str
    device_name: str
    injection: str = ""

    def summary(self, sha256: str) -> dict[str, Any]:
        shown: dict[str, Any] = {"alias": self.alias, "gateway": self.gateway, "host": self.host, "port": self.port, "runtime": self.runtime, "deviceName": self.device_name, "registrySha256": sha256}
        if self.address:
            shown["address"] = self.address
        if self.injection:
            shown["injection"] = self.injection
        return shown

    def request(self) -> dict[str, Any]:
        return {"gateway": self.gateway, "host": self.host, "port": self.port, "address": self.address, "runtime": self.runtime, "deviceName": self.device_name}


def _target(raw: dict, where: str) -> Target:
    def bad(name: str, rule: str) -> Exception:
        return refused("registry", f"lab/resources.json {where}.{name} {rule}.")

    if not set(raw) <= KEYS:
        raise bad("", "has unknown fields")
    gateway, address, runtime, name = raw.get("gateway"), raw.get("address"), raw.get("runtime"), raw.get("deviceName")
    if not isinstance(gateway, str) or not GATEWAY.fullmatch(gateway) or gateway.strip() != gateway:
        raise bad("gateway", "must be the CODESYS gateway name, 1-64 letters, digits, spaces, '.', '_' or '-'")
    if address is not None and (not isinstance(address, str) or not ADDRESS.fullmatch(address)):
        raise bad("address", "must be a device address of 1-16 hex groups joined by '.'")
    host, port = raw.get("host", DEFAULT_HOST), raw.get("port", DEFAULT_PORT)
    if not isinstance(host, str) or not HOST.fullmatch(host):
        raise bad("host", "must be a host name or an IP address")
    if not isinstance(port, int) or isinstance(port, bool) or not 1 <= port <= 65535:
        raise bad("port", "must be 1 to 65535")
    if runtime not in RUNTIMES:
        raise bad("runtime", "must be control-win or control-linux")
    if not isinstance(name, str) or not NAME.fullmatch(name):
        raise bad("deviceName", "must be 1 to 64 printable ASCII characters")
    injection = raw.get("injection", "")
    if "injection" in raw and injection not in INJECTION:
        raise bad("injection", "must be simulated-io (a soft PLC without field I/O, declared for tests)")
    note = raw.get("note", "")
    if not isinstance(note, str) or len(note) > 256:
        raise bad("note", "must be text of at most 256 characters")
    return Target(str(raw["alias"]), gateway, host, port, address or "", str(runtime), name, str(injection))


def load(alias: str) -> tuple[Target, str]:
    """The named target and the registry's SHA-256."""
    raw_path = os.environ.get("CODESYS_REGISTRY", "")
    if not raw_path:
        raise refused("registry", "CODESYS_REGISTRY is not set; VERA sets it to <workbench>/lab/resources.json.")
    path = Path(raw_path)
    try:
        if not path.is_file():
            raise refused("registry", "lab/resources.json is missing; declare the CODESYS runtime there first.")
        if path.stat().st_size > LIMIT_BYTES:
            raise refused("registry", "lab/resources.json is larger than 256 KiB.")
        data = path.read_bytes()
    except OSError as error:
        raise refused("registry", f"lab/resources.json cannot be read: {error.strerror or error}.") from error
    digest = hashlib.sha256(data).hexdigest()
    approved = os.environ.get("VERA_REGISTRY_SHA256")
    if approved and approved.lower() != digest:
        raise refused("registry-changed", "lab/resources.json changed after VERA approved this run; nothing was started. Request the run again.")
    try:
        document = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise refused("registry", "lab/resources.json is not valid UTF-8 JSON.") from error
    if not isinstance(document, dict) or set(document) != {"format", "resources"} or document.get("format") != 1:
        raise refused("registry", "lab/resources.json must be {format: 1, resources: [...]}.")
    resources = document["resources"]
    if not isinstance(resources, list) or not 1 <= len(resources) <= 64:
        raise refused("registry", "lab/resources.json declares 1 to 64 resources.")
    for index, raw in enumerate(resources):
        if isinstance(raw, dict) and raw.get("alias") == alias:
            if not ALIAS.fullmatch(alias):
                break
            if raw.get("kind") != "codesys-runtime":
                raise refused("target-unknown", f"The alias {alias} is a {str(raw.get('kind'))[:32]} resource, not a codesys-runtime target.")
            return _target(raw, f"resources[{index}]"), digest
    raise refused("target-unknown", f"The alias {alias[:32]} is not declared in lab/resources.json.")
