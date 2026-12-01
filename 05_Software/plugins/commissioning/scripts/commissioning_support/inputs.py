"""The input contracts a plan names - io-list (CAD-03 electrical-documentation), application (PLC-05 plc-testing),
hmi (PLC-06 hmi-scada) -, the bench registry and the sibling plugins' point profiles (spec REQ-DATA-dbe88ed7)."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import workspace
from .jsonfile import Fields, Loaded, load, refused

CONTRACT_LIMIT = 4 * 1024 * 1024
PROFILE_LIMIT = 1024 * 1024
REGISTRY_LIMIT = 1024 * 1024
OBJECT_KINDS = ("device", "motor", "drive", "terminal", "sensor", "actuator", "cable", "panel", "other")
SIGNALS = ("DI", "DO", "AI", "AO", "SW")
TOOL_KINDS = {"modbus": "modbus-device", "opcua": "opcua-server"}


def resolve(cwd: Path, spelled: Path, raw: str, option: str, code: str = "path") -> tuple[Path, str]:
    try:
        file = workspace.regular_file(cwd, raw, option, spelled)
    except workspace.PathRefused as error:
        raise refused(code, str(error)) from error
    return file, workspace.relative(cwd, file)


@dataclass
class IoList:
    loaded: Loaded
    document: str
    revision: str
    plugin: str
    objects: dict[str, dict[str, Any]]
    io: dict[str, dict[str, Any]]


def io_list(file: Path, shown: str) -> IoList:
    loaded = load(file, shown, CONTRACT_LIMIT, "contract-format", "commissioning-io-list")
    top = Fields(loaded.data, shown, "contract-field", ("format", "kind", "source", "objects", "io"))
    source = top.child("source", ("plugin", "document", "revision"))
    assert source is not None
    objects: dict[str, dict[str, Any]] = {}
    for index, raw in enumerate(top.items("objects", 1, 4096)):
        item = Fields(raw, f"{shown}.objects[{index}]", "contract-field", ("ref", "id", "kind", "description"))
        ref = item.text("ref", 1, 32)
        if ref in objects:
            raise refused("contract-field", f"{shown} declares object {ref} twice.")
        objects[ref] = {
            "ref": ref,
            "id": item.text("id", 1, 64),
            "kind": item.choice("kind", OBJECT_KINDS),
            "description": item.text("description", 0, 200, ""),
        }
    io: dict[str, dict[str, Any]] = {}
    for index, raw in enumerate(top.items("io", 0, 4096)):
        where = f"{shown}.io[{index}]"
        item = Fields(raw, where, "contract-field", ("tag", "signal", "object", "terminal", "plc", "unit", "range"))
        tag = item.text("tag", 1, 64)
        if tag in io:
            raise refused("contract-field", f"{shown} declares io tag {tag} twice.")
        entry: dict[str, Any] = {"tag": tag, "signal": item.choice("signal", SIGNALS)}
        for key in ("object", "terminal"):
            if item.has(key):
                ref = item.text(key, 1, 32)
                if ref not in objects:
                    raise refused("unknown-object", f"{where}.{key} names {ref}, which the io list does not declare.")
                entry[key] = ref
        for key, high in (("plc", 32), ("unit", 16)):
            if item.has(key):
                entry[key] = item.text(key, 0, high)
        if item.has("range"):
            bounds = item.items("range", 2, 2)
            if any(isinstance(b, bool) or not isinstance(b, (int, float)) for b in bounds) or bounds[0] > bounds[1]:
                raise refused("contract-field", f"{where}.range must be [min, max] numbers with min <= max.")
            entry["range"] = bounds
        io[tag] = entry
    return IoList(
        loaded,
        source.text("document", 1, 64),
        source.text("revision", 1, 32),
        source.text("plugin", 1, 64),
        objects,
        io,
    )


@dataclass
class Identity:
    loaded: Loaded
    name: str
    version: str
    sha256: str
    tests: str = ""
    tags: dict[str, str] = field(default_factory=dict)

    def summary(self) -> dict[str, Any]:
        shown: dict[str, Any] = {"path": self.loaded.path, "sha256": self.loaded.sha256, "name": self.name, "version": self.version, "build": self.sha256}
        if self.tests:
            shown["tests"] = self.tests
        return shown


def application(file: Path, shown: str) -> Identity:
    loaded = load(file, shown, CONTRACT_LIMIT, "contract-format", "commissioning-application")
    top = Fields(loaded.data, shown, "contract-field", ("format", "kind", "source", "application", "tests"))
    top.child("source", ("plugin",))
    app = top.child("application", ("name", "version", "sha256"))
    assert app is not None
    tests = top.child("tests", ("status", "report", "sha256"), required=False)
    status = "not-run"
    if tests is not None:
        status = tests.choice("status", ("pass", "fail", "not-run"))
        if tests.has("report"):
            tests.text("report", 1, 300)
        if tests.has("sha256"):
            tests.sha("sha256")
    return Identity(loaded, app.text("name", 1, 120), app.text("version", 1, 64), app.sha("sha256"), status)


def hmi(file: Path, shown: str, io: IoList) -> Identity:
    loaded = load(file, shown, CONTRACT_LIMIT, "contract-format", "commissioning-hmi")
    top = Fields(loaded.data, shown, "contract-field", ("format", "kind", "source", "hmi", "tags"))
    top.child("source", ("plugin",))
    panel = top.child("hmi", ("name", "version", "sha256"))
    assert panel is not None
    tags: dict[str, str] = {}
    for index, raw in enumerate(top.items("tags", 0, 4096, required=False)):
        item = Fields(raw, f"{shown}.tags[{index}]", "contract-field", ("tag", "hmiTag"))
        tag = item.text("tag", 1, 64)
        if tag not in io.io:
            raise refused("unknown-io", f"{shown}.tags[{index}] names io tag {tag}, which the io list does not declare.")
        tags[tag] = item.text("hmiTag", 1, 128)
    return Identity(loaded, panel.text("name", 1, 120), panel.text("version", 1, 64), panel.sha("sha256"), tags=tags)


def registry(cwd: Path) -> dict[str, str]:
    """alias -> kind of the bench registry ($COMMISSIONING_REGISTRY, default lab/resources.json); read only."""
    path = Path(os.environ.get("COMMISSIONING_REGISTRY") or cwd / "lab" / "resources.json")
    try:
        if path.stat().st_size > REGISTRY_LIMIT:
            raise refused("registry-missing", f"The bench registry {path.name} is larger than {REGISTRY_LIMIT} bytes.")
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise refused("registry-missing", f"The bench registry lab/resources.json cannot be read: {str(error)[:200]}.") from error
    entries = data.get("resources") if isinstance(data, dict) and data.get("format") == 1 else None
    if not isinstance(entries, list):
        raise refused("registry-missing", "The bench registry lab/resources.json must have format 1 and a resources list.")
    return {
        entry["alias"]: entry.get("kind", "")
        for entry in entries
        if isinstance(entry, dict) and isinstance(entry.get("alias"), str)
    }


@dataclass
class Profile:
    loaded: Loaded
    points: dict[str, dict[str, Any]]


def profile(file: Path, shown: str) -> Profile:
    """A modbus or opcua point profile; only the fields commissioning binds are read, the owning helper checks the
    rest when it runs."""
    loaded = load(file, shown, PROFILE_LIMIT, "profile-format")
    raw_points = loaded.data.get("points")
    if not isinstance(raw_points, list):
        raise refused("profile-format", f"{shown} has no points list.")
    points: dict[str, dict[str, Any]] = {}
    for raw in raw_points:
        if isinstance(raw, dict) and isinstance(raw.get("name"), str):
            points[raw["name"]] = raw
    return Profile(loaded, points)
