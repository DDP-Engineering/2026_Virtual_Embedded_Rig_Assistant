"""The OPC UA servers of the workbench registry `lab/resources.json` (spec REQ-DATA-cc17ab09 section 3), read from
$OPCUA_REGISTRY.

VERA validates the whole document before it reserves the server; opcua-tool validates its own entries again (it runs
without VERA in tests) and ignores entries of other kinds. A registry whose bytes differ from the approved hash
($VERA_REGISTRY_SHA256) is refused before any connection (REQ-SEC-795bceb9).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from dataclasses import dataclass
from pathlib import Path

from .report import refused

LIMIT_BYTES = 256 * 1024
ALIAS = re.compile(r"[a-z][a-z0-9-]{0,31}")
ENDPOINT = re.compile(
    r"opc\.tcp://(\[[0-9A-Fa-f:.]{2,45}\]|[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252}))(?::(\d{1,5}))?(/[\x21\x22\x24-\x3e\x40-\x7e]{0,200})?"
)
KEYS = {"alias", "kind", "endpoint", "note"}


@dataclass(frozen=True)
class Server:
    alias: str
    endpoint: str
    host: str
    port: int
    note: str = ""

    def summary(self, sha256: str) -> dict:
        return {"alias": self.alias, "endpoint": self.endpoint, "registrySha256": sha256}


@dataclass(frozen=True)
class Registry:
    path: Path
    sha256: str
    servers: dict[str, Server]
    others: dict[str, str]

    def server(self, alias: str) -> Server:
        if alias in self.servers:
            return self.servers[alias]
        if alias in self.others:
            raise refused("server-unknown", f"The alias {alias} is a {self.others[alias]} resource, not an OPC UA server.")
        raise refused("server-unknown", f"The alias {alias} is not declared in lab/resources.json.")


def _server(raw: dict, where: str) -> Server:
    def bad(name: str, rule: str) -> Exception:
        return refused("registry", f"lab/resources.json {where}.{name} {rule}.")

    if not set(raw) <= KEYS:
        raise bad("", "has unknown fields")
    endpoint = raw.get("endpoint")
    match = ENDPOINT.fullmatch(endpoint) if isinstance(endpoint, str) and len(endpoint) <= 256 else None
    if match is None:
        raise bad("endpoint", "must be opc.tcp://<host>[:<port>][/<path>] without user info, query or fragment")
    port = int(match.group(2)) if match.group(2) else 4840
    if not 1 <= port <= 65535:
        raise bad("endpoint", "takes a port from 1 to 65535")
    note = raw.get("note", "")
    if not isinstance(note, str) or len(note) > 256:
        raise bad("note", "must be text of at most 256 characters")
    host = match.group(1).strip("[]").lower()
    return Server(str(raw["alias"]), str(endpoint), host, port, note)


def load() -> Registry:
    raw_path = os.environ.get("OPCUA_REGISTRY", "")
    if not raw_path:
        raise refused("registry", "OPCUA_REGISTRY is not set; VERA sets it to <workbench>/lab/resources.json.")
    path = Path(raw_path)
    try:
        if not path.is_file():
            raise refused("registry", "lab/resources.json is missing; declare the OPC UA server there first.")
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
    servers: dict[str, Server] = {}
    others: dict[str, str] = {}
    for index, raw in enumerate(resources):
        where = f"resources[{index}]"
        alias = raw.get("alias") if isinstance(raw, dict) else None
        if not isinstance(alias, str) or not ALIAS.fullmatch(alias):
            raise refused("registry", f"lab/resources.json {where}.alias must match [a-z][a-z0-9-]{{0,31}}.")
        if alias in servers or alias in others:
            raise refused("registry", "lab/resources.json uses an alias twice.")
        if raw.get("kind") == "opcua-server":
            servers[alias] = _server(raw, where)
        else:
            others[alias] = str(raw.get("kind"))[:32]
    return Registry(path, digest, servers, others)
