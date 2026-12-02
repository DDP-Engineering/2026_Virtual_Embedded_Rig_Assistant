"""The profile a project names (spec REQ-DATA-d91d48ca "Simulation project file", profile): steps, a CSV drive cycle,
or a battery-ups-sizing export whose per-cell power steps, identity and conditions it reads."""

from __future__ import annotations

import csv
import hashlib
import io
import json
from itertools import pairwise
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .errors import Refused
from .project import Project, Step
from .units import number
from .workspace import PathRefused, confined, regular_file, relative

MAX_ROWS = 100_000
MAX_FILE = 16 * 1024 * 1024
TIME = {"s": 1.0, "min": 60.0, "h": 3600.0}


@dataclass
class Profile:
    steps: list[Step] | None = None
    drive: tuple[str, list[float], list[float]] | None = None  # (current|power, seconds, values)
    files: list[dict[str, str]] = field(default_factory=list)
    hash: str = ""
    identity: dict[str, Any] | None = None  # conditions of a battery-ups-sizing export
    ambient: float | None = None
    preliminary: bool = False  # the sizing export was preliminary
    notes: list[str] = field(default_factory=list)

    def peak(self, mode: str) -> float:
        """The highest discharge value of one mode (current, power or c-rate) in the profile."""
        if self.drive is not None:
            return max(self.drive[2]) if self.drive[0] == mode else 0.0
        return max((step.value for step in self.steps or [] if step.mode == mode), default=0.0)

    def charges(self) -> bool:
        """Whether any part of the profile charges the cell (a negative current or power)."""
        if self.drive is not None:
            return min(self.drive[2]) < 0
        return any(step.value < 0 for step in self.steps or [] if step.mode != "rest")

    def duration(self) -> float:
        if self.drive is not None:
            return self.drive[1][-1]
        return sum(step.seconds for step in self.steps or [])


def _file(cwd: Path, spelled: Path, raw: str, option: str) -> tuple[Path, bytes]:
    try:
        path = regular_file(cwd, raw, option, spelled)
    except PathRefused as error:
        raise Refused(str(error), path=option) from error
    data = path.read_bytes()
    if len(data) > MAX_FILE:
        raise Refused(f"{option} {raw[:120]} is larger than 16 MiB.", path=option)
    return path, data


def read_series(data: bytes, raw: str, option: str, columns: tuple[str, ...]) -> list[list[float]]:
    """Rows of a CSV with exactly the named header columns, as finite numbers, time strictly increasing from 0."""
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise Refused(f"{raw[:120]} is not UTF-8 text.", path=option) from error
    rows = list(csv.reader(io.StringIO(text)))
    if not rows or [cell.strip() for cell in rows[0]] != list(columns):
        raise Refused(f"{raw[:120]} needs the header {','.join(columns)}.", path=option)
    out: list[list[float]] = []
    for at, row in enumerate(rows[1:], start=2):
        if not row:
            continue
        values = [number(_float(cell)) for cell in row]
        if len(values) != len(columns) or any(value is None for value in values):
            raise Refused(f"{raw[:120]} row {at} needs {len(columns)} finite numbers.", path=option)
        out.append([float(value) for value in values if value is not None])
        if len(out) > MAX_ROWS:
            raise Refused(f"{raw[:120]} has more than {MAX_ROWS} rows.", path=option)
    if len(out) < 2:
        raise Refused(f"{raw[:120]} needs at least 2 rows.", path=option)
    if out[0][0] != 0 or any(b[0] <= a[0] for a, b in pairwise(out)):
        raise Refused(f"{raw[:120]}: time must start at 0 and increase strictly from row to row.", path=option)
    return out


def _float(cell: str) -> float | None:
    try:
        return float(cell)
    except ValueError:
        return None


def _export(cwd: Path, spelled: Path, raw: str, parallel: int = 1) -> Profile:
    """The steps of a battery-ups-sizing export; `parallel` cells share each exported cell position (a 14S8P module
    has 8), so the power of one simulated cell is the exported value divided by it."""
    option = "profile.sizingExport.run"
    try:
        folder = confined(cwd, raw, option, spelled)
    except PathRefused as error:
        raise Refused(str(error), path=option) from error
    result_path, result_data = _file(cwd, spelled, str(folder / "result.json"), option)
    profile_path, profile_data = _file(cwd, spelled, str(folder / "profile.csv"), option)
    try:
        doc = json.loads(result_data.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise Refused(f"{raw[:120]}/result.json is not JSON.", path=option) from error
    producer = doc.get("producer") if isinstance(doc, dict) else None
    if not isinstance(producer, dict) or producer.get("plugin") != "battery-ups-sizing" \
            or producer.get("operation") != "export-cell-profile" or not isinstance(doc.get("conditions"), dict):
        raise Refused(f"{raw[:120]} is not a battery-ups-sizing export-cell-profile run.", path=option)
    conditions = {key: value for key, value in doc["conditions"].items() if _condition(value)}
    chemistry = (conditions.get("chemistry") or {}).get("text")
    if chemistry != "lithium-ion":
        raise Refused(f"The exported battery {str((conditions.get('battery') or {}).get('text'))[:64]} is "
                      f"{str(chemistry)[:40]}: battery-simulation models lithium-ion cells only.", path=option)
    text = profile_data.decode("utf-8", errors="replace")
    rows = list(csv.reader(io.StringIO(text)))
    if not rows or rows[0] != ["duration_min", "power_w", "label"]:
        raise Refused(f"{raw[:120]}/profile.csv needs the header duration_min,power_w,label.", path=option)
    steps: list[Step] = []
    for at, row in enumerate(rows[1:], start=2):
        values = [number(_float(cell)) for cell in row[:2]] if len(row) == 3 else []
        if len(values) != 2 or values[0] is None or values[1] is None or values[0] <= 0 or values[1] < 0:
            raise Refused(f"{raw[:120]}/profile.csv row {at} needs a positive duration and a power.", path=option)
        steps.append(Step("power", float(values[1]) / parallel, float(values[0]) * 60) if values[1] > 0
                     else Step("rest", 0.0, float(values[0]) * 60))
    if not steps:
        raise Refused(f"{raw[:120]}/profile.csv holds no step.", path=option)
    required = conditions.get("requiredAutonomy")
    total = sum(step.seconds for step in steps) / 60
    if isinstance(required, dict) and number(required.get("value")) is not None \
            and abs(total - float(required["value"])) > 1e-4 * max(1.0, float(required["value"])):
        raise Refused(f"{raw[:120]}/profile.csv covers {total:.4g} min, not the {float(required['value']):g} min the "
                      "export requires: the file does not match its result.", path=option)
    ambient = conditions.get("ambientTemperature")
    files = [{"path": relative(cwd, profile_path), "sha256": hashlib.sha256(profile_data).hexdigest()},
             {"path": relative(cwd, result_path), "sha256": hashlib.sha256(result_data).hexdigest()}]
    identity = {**conditions, "parallelCells": {"value": parallel, "unit": "1"}}
    digest = hashlib.sha256(f"{files[0]['sha256']}/{parallel}".encode()).hexdigest()
    preliminary = doc.get("preliminary") is True
    notes = [f"The sizing export is preliminary: {'; '.join(str(line)[:200] for line in doc.get('assumptions', [])[:3])}"
             ] if preliminary and isinstance(doc.get("assumptions"), list) else []
    return Profile(steps=steps, files=files, hash=digest, identity=identity, preliminary=preliminary, notes=notes,
                   ambient=number(ambient.get("value")) if isinstance(ambient, dict) else None)


def _condition(value: Any) -> bool:
    """An electrical result condition: {"text": text} or {"value": number, "unit": text}."""
    if not isinstance(value, dict):
        return False
    if set(value) == {"text"}:
        return isinstance(value["text"], str) and len(value["text"]) <= 200
    return set(value) == {"value", "unit"} and number(value["value"]) is not None and isinstance(value["unit"], str)


def resolve(project: Project, cwd: Path, spelled: Path) -> Profile:
    spec = project.profile
    if "steps" in spec:
        canonical = json.dumps([[step.mode, step.value, step.seconds] for step in spec["steps"]])
        return Profile(steps=list(spec["steps"]), hash=hashlib.sha256(canonical.encode()).hexdigest())
    if "csv" in spec:
        raw = spec["csv"]["path"]
        path, data = _file(cwd, spelled, raw, "profile.csv.path")
        rows = read_series(data, raw, "profile.csv.path", ("time", "value"))
        scale = TIME[spec["csv"]["timeUnit"]]
        values = [row[1] for row in rows]
        if spec["csv"]["quantity"] == "power" and any(value < 0 for value in values):
            raise Refused(f"{raw[:120]}: a power drive cycle takes discharge powers only (>= 0).", path="profile.csv")
        digest = hashlib.sha256(data).hexdigest()
        return Profile(drive=(spec["csv"]["quantity"], [row[0] * scale for row in rows], values),
                       files=[{"path": relative(cwd, path), "sha256": digest}], hash=digest)
    return _export(cwd, spelled, spec["sizingExport"], spec.get("parallelCells", 1))
