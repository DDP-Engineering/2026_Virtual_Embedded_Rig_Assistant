"""Node profiles of opcua-tool: a workbench JSON file of the server's identity, security, browse roots, points and
methods (spec REQ-DATA-cc17ab09 section 4).

Nodes are named by namespace URI (`nsu=`), never by a namespace index, which a server may change; every rule is
checked before a connection is opened (REQ-REL-0304fda8).
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import json
import math
import re
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import values
from .report import Refused, refused

LIMIT_BYTES = 64 * 1024
MAX_POINTS = 256
MAX_METHODS = 64
MAX_INPUTS = 16
MAX_ROOTS = 16
NAME = re.compile(r"[a-z][a-z0-9_]{0,47}")
PRINTABLE = re.compile(r"[\x20-\x7e]{1,256}")
TAG = re.compile(r"[\x20-\x7e]{1,64}")
NODE = re.compile(r"(?:nsu=([^;\x00-\x1f]{1,256});)?([isgb])=([\s\S]{1,4096})")
GUID = re.compile(r"[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}")
POLICIES = ("None", "Basic256Sha256", "Aes128_Sha256_RsaOaep", "Aes256_Sha256_RsaPss")
MODES = ("Sign", "SignAndEncrypt")
TOP_KEYS = {"format", "name", "note", "server", "security", "browse", "points", "methods"}
SECURITY_KEYS = {"policy", "mode", "serverCertificate", "clientCertificate", "clientKey"}
POINT_KEYS = {"name", "node", "type", "unit", "tolerance", "tag", "note", "writable", "min", "max", "maxLength", "effect", "readback"}
WRITE_KEYS = ("min", "max", "maxLength", "effect", "readback")
METHOD_KEYS = {"name", "object", "method", "inputs", "effect", "note"}
INPUT_KEYS = {"name", "type", "min", "max", "maxLength"}


@dataclass(frozen=True)
class NodeRef:
    """A node by namespace URI ("" is namespace 0), identifier kind (i, s, g, b) and identifier."""

    text: str
    uri: str
    kind: str
    identifier: Any


@dataclass(frozen=True)
class Limits:
    minimum: float | None = None
    maximum: float | None = None
    max_length: int | None = None


@dataclass(frozen=True)
class Point:
    name: str
    node: NodeRef
    type: str
    unit: str
    tolerance: float
    tag: str
    note: str
    writable: bool
    limits: Limits
    effect: str
    readback: bool

    def meta(self) -> dict[str, Any]:
        shown: dict[str, Any] = {"name": self.name, "node": self.node.text, "type": self.type}
        if self.unit:
            shown["unit"] = self.unit
        if self.tag:
            shown["tag"] = self.tag
        return shown

    def summary(self) -> dict[str, Any]:
        shown = self.meta()
        shown.update({"tolerance": self.tolerance, "writable": self.writable})
        if self.writable:
            if self.limits.minimum is not None:
                shown.update({"min": self.limits.minimum, "max": self.limits.maximum})
            if self.limits.max_length is not None:
                shown["maxLength"] = self.limits.max_length
            shown["readback"] = self.readback
            if self.effect:
                shown["effect"] = self.effect
        return shown


@dataclass(frozen=True)
class Argument:
    name: str
    type: str
    limits: Limits


@dataclass(frozen=True)
class Method:
    name: str
    object: NodeRef
    method: NodeRef
    inputs: tuple[Argument, ...]
    effect: str
    note: str

    def summary(self) -> dict[str, Any]:
        shown: dict[str, Any] = {
            "name": self.name,
            "object": self.object.text,
            "method": self.method.text,
            "inputs": [{"name": item.name, "type": item.type} for item in self.inputs],
        }
        if self.effect:
            shown["effect"] = self.effect
        return shown


@dataclass(frozen=True)
class Security:
    policy: str
    mode: str
    server_certificate: str = ""
    client_certificate: str = ""
    client_key: str = ""


@dataclass(frozen=True)
class Profile:
    path: str
    sha256: str
    name: str
    application_uri: str
    security: Security
    points: dict[str, Point]
    methods: dict[str, Method]
    roots: dict[str, NodeRef]
    max_depth: int
    max_references: int
    warnings: tuple[dict[str, Any], ...] = field(default_factory=tuple)

    def identity(self) -> dict[str, Any]:
        return {"path": self.path, "sha256": self.sha256, "name": self.name}

    def summary(self) -> dict[str, Any]:
        return {
            **self.identity(),
            "server": {"applicationUri": self.application_uri},
            "security": {"policy": self.security.policy, "mode": self.security.mode},
            "browse": {"roots": {name: node.text for name, node in self.roots.items()}, "maxDepth": self.max_depth, "maxReferences": self.max_references},
            "points": [point.summary() for point in self.points.values()],
            "methods": [method.summary() for method in self.methods.values()],
        }

    def select(self, names: list[str] | None) -> list[Point]:
        if not names:
            if not self.points:
                raise refused("point-unknown", "The profile declares no point.")
            return list(self.points.values())
        chosen: list[Point] = []
        for name in names:
            if name not in self.points:
                raise refused("point-unknown", f"The profile declares no point {name}.")
            if self.points[name] not in chosen:
                chosen.append(self.points[name])
        return chosen


def node_ref(text: Any) -> NodeRef | None:
    """A node id text of the profile, or None when it is not `nsu=<uri>;<i|s|g|b>=<id>` or a namespace-0 id."""
    if not isinstance(text, str) or text.startswith("ns="):
        return None
    match = NODE.fullmatch(text)
    if match is None:
        return None
    uri, kind, raw = match.group(1) or "", match.group(2), match.group(3)
    identifier: Any = raw
    if kind == "i":
        if not raw.isdigit() or int(raw) > 2**32 - 1:
            return None
        identifier = int(raw)
    elif kind == "g":
        if not GUID.fullmatch(raw):
            return None
        identifier = uuid.UUID(raw)
    elif kind == "b":
        try:
            identifier = base64.b64decode(raw, validate=True)
        except (binascii.Error, ValueError):
            return None
    elif values.CONTROL.search(raw):
        return None
    return NodeRef(text, uri, kind, identifier)


def _number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _reject_constant(name: str) -> Any:
    raise ValueError(f"{name} is not JSON")


def _limits(raw: dict, kind: str, bad: Any, writable_word: str) -> Limits:
    if kind in values.NUMERIC:
        low, high = raw.get("min"), raw.get("max")
        if not _number(low) or not _number(high) or float(low) > float(high):
            raise bad(f"{writable_word} and needs finite min and max, min not above max")
        if not values.in_range(kind, float(low)) or not values.in_range(kind, float(high)):
            raise bad(f"takes min and max inside the range of {kind}")
        if "maxLength" in raw:
            raise bad("takes no maxLength (numeric type)")
        return Limits(float(low) if kind in ("Float", "Double") else low, float(high) if kind in ("Float", "Double") else high)
    if kind == "String":
        length = raw.get("maxLength")
        if not isinstance(length, int) or isinstance(length, bool) or not 1 <= length <= 1024:
            raise bad(f"{writable_word} and needs maxLength 1 to 1024 (String)")
        if "min" in raw or "max" in raw:
            raise bad("takes no min or max (String)")
        return Limits(max_length=length)
    if kind == "Boolean":
        if any(key in raw for key in ("min", "max", "maxLength")):
            raise bad("takes no min, max or maxLength (Boolean)")
        return Limits()
    raise bad(f"cannot be written: opcua-tool writes {', '.join(values.WRITABLE)}")


def _effect(raw: dict, bad: Any) -> str:
    effect = raw.get("effect", "")
    if not isinstance(effect, str) or ("effect" in raw and not 1 <= len(effect) <= 200):
        raise bad("takes an effect of 1 to 200 characters")
    return effect


def _text(raw: dict, key: str, limit: int, bad: Any) -> str:
    value = raw.get(key, "")
    if not isinstance(value, str) or len(value) > limit:
        raise bad(f"takes a {key} of at most {limit} characters")
    return value


def _point(raw: Any, index: int) -> Point:
    where = f"points[{index}]"

    def bad(rule: str) -> Refused:
        return refused("profile", f"The profile's {where} {rule}.")

    if not isinstance(raw, dict):
        raise bad("must be an object")
    unknown = set(raw) - POINT_KEYS
    if unknown:
        raise bad(f"has unknown fields: {', '.join(sorted(unknown))}")
    name = raw.get("name")
    if not isinstance(name, str) or not NAME.fullmatch(name):
        raise bad("needs a name of a lower-case letter followed by up to 47 lower-case letters, digits or _")
    where = f"point {name}"
    node = node_ref(raw.get("node"))
    if node is None:
        raise bad("needs a node id nsu=<namespace URI>;<i|s|g|b>=<identifier> (or a namespace 0 id); a namespace index ns= is refused")
    kind = raw.get("type")
    if kind not in values.TYPES:
        raise bad(f"needs a type: {', '.join(values.TYPES)}")
    tolerance = raw.get("tolerance", 0)
    if not _number(tolerance) or tolerance < 0:
        raise bad("takes a finite tolerance of 0 or more")
    tag = raw.get("tag", "")
    if not isinstance(tag, str) or (tag and not TAG.fullmatch(tag)):
        raise bad("takes a tag of 1 to 64 printable ASCII characters")
    unit, note = _text(raw, "unit", 16, bad), _text(raw, "note", 256, bad)
    writable = raw.get("writable", False)
    if not isinstance(writable, bool):
        raise bad("takes writable as true or false")
    limits, effect, readback = Limits(), "", True
    if writable:
        limits = _limits(raw, kind, bad, "is writable")
        effect = _effect(raw, bad)
        readback = raw.get("readback", True)
        if not isinstance(readback, bool):
            raise bad("takes readback as true or false")
    else:
        declared = [key for key in WRITE_KEYS if key in raw]
        if declared:
            raise bad(f"declares {', '.join(declared)} but is not writable")
    return Point(name, node, kind, unit, float(tolerance), tag, note, writable, limits, effect, readback)


def _method(raw: Any, index: int) -> Method:
    where = f"methods[{index}]"

    def bad(rule: str) -> Refused:
        return refused("profile", f"The profile's {where} {rule}.")

    if not isinstance(raw, dict):
        raise bad("must be an object")
    unknown = set(raw) - METHOD_KEYS
    if unknown:
        raise bad(f"has unknown fields: {', '.join(sorted(unknown))}")
    name = raw.get("name")
    if not isinstance(name, str) or not NAME.fullmatch(name):
        raise bad("needs a name of a lower-case letter followed by up to 47 lower-case letters, digits or _")
    where = f"method {name}"
    target, method = node_ref(raw.get("object")), node_ref(raw.get("method"))
    if target is None or method is None:
        raise bad("needs object and method node ids nsu=<namespace URI>;<i|s|g|b>=<identifier>")
    inputs_raw = raw.get("inputs", [])
    if not isinstance(inputs_raw, list) or len(inputs_raw) > MAX_INPUTS:
        raise bad(f"takes 0 to {MAX_INPUTS} inputs")
    inputs: list[Argument] = []
    for position, item in enumerate(inputs_raw):

        def bad_input(rule: str, position: int = position) -> Refused:
            return refused("profile", f"The profile's {where} input {position} {rule}.")

        if not isinstance(item, dict) or set(item) - INPUT_KEYS:
            raise bad_input("must be {name, type, min?, max?, maxLength?}")
        argument = item.get("name")
        if not isinstance(argument, str) or not NAME.fullmatch(argument) or argument in [entry.name for entry in inputs]:
            raise bad_input("needs a unique name of lower-case letters, digits or _")
        kind = item.get("type")
        if kind not in values.WRITABLE:
            raise bad_input(f"needs a type: {', '.join(values.WRITABLE)}")
        inputs.append(Argument(argument, kind, _limits(item, kind, bad_input, "is an input")))
    return Method(name, target, method, tuple(inputs), _effect(raw, bad), _text(raw, "note", 256, bad))


def _security(raw: Any, bad: Any) -> Security:
    if not isinstance(raw, dict) or set(raw) - SECURITY_KEYS:
        raise bad("needs security {policy, mode, serverCertificate?, clientCertificate?, clientKey?}")
    policy, mode = raw.get("policy"), raw.get("mode")
    if policy not in POLICIES:
        raise bad(f"takes security.policy {', '.join(POLICIES)}")
    if policy == "None":
        if mode != "None" or set(raw) != {"policy", "mode"}:
            raise bad("takes security.mode None and no certificate with policy None")
        return Security("None", "None")
    if mode not in MODES:
        raise bad("takes security.mode Sign or SignAndEncrypt with a policy other than None")
    files = [raw.get(key) for key in ("serverCertificate", "clientCertificate", "clientKey")]
    if not all(isinstance(item, str) and item for item in files):
        raise bad("needs security.serverCertificate (the pinned server certificate), clientCertificate and clientKey with that policy")
    return Security(policy, mode, *files)  # type: ignore[arg-type]


def load(file: Path, shown: str) -> Profile:
    try:
        if file.stat().st_size > LIMIT_BYTES:
            raise refused("profile", f"The profile {shown} is larger than 64 KiB.")
        data = file.read_bytes()
    except OSError as error:
        raise refused("profile", f"The profile {shown} cannot be read: {error.strerror or error}.") from error
    try:
        document = json.loads(data.decode("utf-8"), parse_constant=_reject_constant)
    except (UnicodeDecodeError, ValueError) as error:
        raise refused("profile", f"The profile {shown} is not valid UTF-8 JSON.") from error

    def bad(rule: str) -> Refused:
        return refused("profile", f"The profile {shown} {rule}.")

    if not isinstance(document, dict):
        raise bad("must be a JSON object")
    unknown = set(document) - TOP_KEYS
    if unknown:
        raise bad(f"has unknown fields: {', '.join(sorted(unknown))}")
    if document.get("format") != 1 or isinstance(document.get("format"), bool):
        raise bad("must declare format 1")
    name = document.get("name")
    if not isinstance(name, str) or not 1 <= len(name) <= 128:
        raise bad("needs a name of 1 to 128 characters")
    _text(document, "note", 256, bad)
    server = document.get("server")
    uri = server.get("applicationUri") if isinstance(server, dict) and set(server) == {"applicationUri"} else None
    if not isinstance(uri, str) or not PRINTABLE.fullmatch(uri):
        raise bad("needs server.applicationUri: the application URI the server's endpoints report (1 to 256 printable ASCII)")
    security = _security(document.get("security"), bad)
    raw_points, raw_methods = document.get("points", []), document.get("methods", [])
    if not isinstance(raw_points, list) or len(raw_points) > MAX_POINTS:
        raise bad(f"takes 0 to {MAX_POINTS} points")
    if not isinstance(raw_methods, list) or len(raw_methods) > MAX_METHODS:
        raise bad(f"takes 0 to {MAX_METHODS} methods")
    points: dict[str, Point] = {}
    for index, raw in enumerate(raw_points):
        point = _point(raw, index)
        if point.name in points:
            raise bad(f"declares the point {point.name} twice")
        points[point.name] = point
    methods: dict[str, Method] = {}
    for index, raw in enumerate(raw_methods):
        method = _method(raw, index)
        if method.name in methods:
            raise bad(f"declares the method {method.name} twice")
        methods[method.name] = method
    roots: dict[str, NodeRef] = {}
    depth, references = 1, 200
    if "browse" in document:
        browse = document["browse"]
        if not isinstance(browse, dict) or set(browse) - {"roots", "maxDepth", "maxReferences"}:
            raise bad("takes browse {roots, maxDepth?, maxReferences?}")
        depth, references = browse.get("maxDepth", 1), browse.get("maxReferences", 200)
        if not isinstance(depth, int) or isinstance(depth, bool) or not 1 <= depth <= 3:
            raise bad("takes browse.maxDepth 1 to 3")
        if not isinstance(references, int) or isinstance(references, bool) or not 1 <= references <= 1000:
            raise bad("takes browse.maxReferences 1 to 1000")
        raw_roots = browse.get("roots")
        if not isinstance(raw_roots, list) or not 1 <= len(raw_roots) <= MAX_ROOTS:
            raise bad(f"takes 1 to {MAX_ROOTS} browse.roots")
        for item in raw_roots:
            node = node_ref(item.get("node")) if isinstance(item, dict) and set(item) == {"name", "node"} else None
            root_name = item.get("name") if isinstance(item, dict) else None
            if node is None or not isinstance(root_name, str) or not NAME.fullmatch(root_name) or root_name in roots:
                raise bad("takes browse.roots of {name, node} with unique names and nsu= node ids")
            roots[root_name] = node
    if not points and not methods and not roots:
        raise bad("declares no point, method or browse root")
    warnings = ()
    if security.policy == "None":
        warnings = ({"code": "security-none", "message": "The profile declares security policy None: messages are neither signed nor encrypted."},)
    return Profile(shown, hashlib.sha256(data).hexdigest(), name, uri, security, points, methods, roots, depth, references, warnings)
