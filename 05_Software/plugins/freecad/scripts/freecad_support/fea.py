"""The helper side of fea (spec REQ-DATA-623a6410): the request, checked before FreeCAD runs, and the solver versions.
Standard library only; quantities stay text and FreeCAD converts them with their units."""

from __future__ import annotations

import math
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

from .request import Problem, Refused

ANALYSES = ("static", "thermal")
MAX_ITEMS = 32
_VERSION = re.compile(r"(\d+\.\d+(?:\.\d+)?)")


def _number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _text(value: Any) -> bool:
    return isinstance(value, str) and 0 < len(value) <= 64


class _Reader:
    def __init__(self) -> None:
        self.problems: list[Problem] = []

    def fail(self, path: str, message: str, code: str = "request") -> None:
        self.problems.append(Problem(code, path, message))

    def keys(self, item: dict[str, Any], allowed: set[str], required: set[str], path: str) -> bool:
        ok = True
        for key in item:
            if key not in allowed:
                self.fail(f"{path}{key}", f"Unknown key {path}{key}.")
                ok = False
        for key in sorted(required - set(item)):
            self.fail(f"{path}{key}", f"{path}{key} is required.")
            ok = False
        return ok

    def selector(self, value: Any, path: str) -> None:
        if not isinstance(value, dict):
            self.fail(path, f"{path} must be {{plane, at}}, {{box}} or {{face, center, area}}.")
            return
        if "plane" in value:
            if self.keys(value, {"plane", "at", "tolerance"}, {"plane", "at"}, f"{path}."):
                if value["plane"] not in ("x", "y", "z") or not _number(value["at"]):
                    self.fail(path, f"{path}: plane is x, y or z and at a coordinate in mm.")
                if "tolerance" in value and (not _number(value["tolerance"]) or not 0 < value["tolerance"] <= 1):
                    self.fail(f"{path}.tolerance", f"{path}.tolerance is 0..1 mm.")
        elif "box" in value:
            if self.keys(value, {"box"}, {"box"}, f"{path}."):
                box = value["box"]
                if not (isinstance(box, list) and len(box) == 6 and all(_number(v) for v in box) and all(box[i] <= box[i + 3] for i in range(3))):
                    self.fail(f"{path}.box", f"{path}.box is [xmin, ymin, zmin, xmax, ymax, zmax] in mm.")
        elif "face" in value:
            # A bare face name breaks silently when the topology changes: its fingerprint is required.
            if self.keys(value, {"face", "center", "area"}, {"face", "center", "area"}, f"{path}."):
                if not (isinstance(value["face"], str) and re.fullmatch(r"Face\d{1,6}", value["face"])
                        and isinstance(value["center"], list) and len(value["center"]) == 3 and all(_number(v) for v in value["center"])
                        and _number(value["area"]) and value["area"] > 0):
                    self.fail(path, f"{path}: face is FaceN with its center [x, y, z] and area in mm^2 (as an earlier fea run reports them under faces).")
        else:
            self.fail(path, f"{path} must be {{plane, at}}, {{box}} or {{face, center, area}}.")

    def items(self, request: dict[str, Any], key: str, fields: dict[str, str], required: set[str]) -> list[dict[str, Any]]:
        items = request.get(key, [])
        if not isinstance(items, list) or len(items) > MAX_ITEMS:
            self.fail(key, f"{key} must be a list of at most {MAX_ITEMS} objects.")
            return []
        for index, item in enumerate(items):
            path = f"{key}[{index}]"
            if not isinstance(item, dict):
                self.fail(path, f"{path} must be an object.")
                continue
            if not self.keys(item, {"faces", *fields}, {"faces", *required}, f"{path}."):
                continue
            self.selector(item["faces"], f"{path}.faces")
            for field, kind in fields.items():
                if field not in item:
                    continue
                if kind == "quantity" and not _text(item[field]):
                    self.fail(f"{path}.{field}", f"{path}.{field} is a quantity with its unit, such as \"100 N\".")
                if kind == "direction" and not (isinstance(item[field], list) and len(item[field]) == 3
                                                 and all(_number(v) for v in item[field]) and any(v != 0 for v in item[field])):
                    self.fail(f"{path}.{field}", f"{path}.{field} is a non-zero vector [x, y, z].")
        return items


def request(document: dict[str, Any]) -> dict[str, Any]:
    r = _Reader()
    allowed = {"analysis", "object", "material", "supports", "loads", "temperatures", "heatFlux", "convection",
               "initialTemperature", "mesh", "refinement", "convergence", "stressConvergence", "probes", "limits"}
    r.keys(document, allowed, {"analysis", "material", "mesh"}, "")
    analysis = document.get("analysis")
    if analysis not in ANALYSES:
        r.fail("analysis", "analysis is static (linear elastic) or thermal (steady conduction).")
    if "object" in document and not (isinstance(document["object"], str) and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,63}", document["object"])):
        r.fail("object", "object is the name of one solid of the model.")
    material = document.get("material")
    if not isinstance(material, dict):
        r.fail("material", "material is {name, source, youngsModulus, poissonRatio} (static) or {name, source, thermalConductivity} (thermal).", "material")
    else:
        need = {"name", "source", "youngsModulus", "poissonRatio"} if analysis == "static" else {"name", "source", "thermalConductivity"}
        allowed_m = {"name", "source", "youngsModulus", "poissonRatio", "thermalConductivity"}
        for key in sorted(need - set(material)):
            r.fail(f"material.{key}", f"material.{key} is required for a {analysis} analysis; the run never assumes a material value.", "material")
        for key in material:
            if key not in allowed_m:
                r.fail(f"material.{key}", f"Unknown key material.{key}.")
        if "source" in material and not (isinstance(material["source"], str) and 3 <= len(material["source"].strip()) <= 300):
            r.fail("material.source", "material.source names where the values come from (datasheet, standard and table).", "material")
        if "name" in material and not (isinstance(material["name"], str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 ._()+/-]{0,63}", material["name"])):
            r.fail("material.name", "material.name is 1..64 letters, digits, spaces and . _ ( ) + / -.")
        for key in ("youngsModulus", "thermalConductivity"):
            if key in material and not _text(material[key]):
                r.fail(f"material.{key}", f"material.{key} is a quantity with its unit, such as \"210000 MPa\".", "material")
        if "poissonRatio" in material and not (_number(material["poissonRatio"]) and 0 < material["poissonRatio"] < 0.5):
            r.fail("material.poissonRatio", "material.poissonRatio is between 0 and 0.5.", "material")
    supports = r.items(document, "supports", {}, set())
    loads = r.items(document, "loads", {"force": "quantity", "direction": "direction", "pressure": "quantity"}, set())
    for index, load in enumerate(loads):
        if isinstance(load, dict) and ("force" in load) == ("pressure" in load):
            r.fail(f"loads[{index}]", f"loads[{index}] is either {{force, direction}} or {{pressure}}.")
        elif isinstance(load, dict) and "force" in load and "direction" not in load:
            r.fail(f"loads[{index}].direction", f"loads[{index}].direction is required with force.")
    temperatures = r.items(document, "temperatures", {"temperature": "quantity"}, {"temperature"})
    flux = r.items(document, "heatFlux", {"flux": "quantity"}, {"flux"})
    convection = r.items(document, "convection", {"coefficient": "quantity", "ambient": "quantity"}, {"coefficient", "ambient"})
    if analysis == "static":
        if not supports:
            r.fail("supports", "A static analysis needs at least one support: a body without supports is free to move and has no solution.", "under-constrained")
        if not loads:
            r.fail("loads", "A static analysis needs at least one load.", "request")
        if temperatures or flux or convection:
            r.fail("temperatures", "Temperatures, heat flux and convection belong to a thermal analysis.")
    elif analysis == "thermal":
        if not temperatures and not convection:
            r.fail("temperatures", "A steady thermal analysis needs a fixed temperature or convection somewhere, or the temperature is undetermined.", "under-constrained")
        if supports or loads:
            r.fail("supports", "Supports and loads belong to a static analysis.")
    if "initialTemperature" in document and not _text(document["initialTemperature"]):
        r.fail("initialTemperature", "initialTemperature is a temperature with its unit.")
    mesh = document.get("mesh")
    if not (isinstance(mesh, dict) and set(mesh) <= {"size", "order"} and _number(mesh.get("size")) and 0.05 <= mesh["size"] <= 1000
            and mesh.get("order", 2) in (1, 2)):
        r.fail("mesh", "mesh is {size: 0.05..1000 mm, order?: 1|2 (default 2)}.")
    out: dict[str, Any] = {k: v for k, v in document.items()}
    out["mesh"] = {"size": float(mesh["size"]), "order": int(mesh.get("order", 2))} if isinstance(mesh, dict) and _number(mesh.get("size")) else {}
    out["refinement"] = document.get("refinement", 3)
    if not isinstance(out["refinement"], int) or isinstance(out["refinement"], bool) or not 1 <= out["refinement"] <= 4:
        r.fail("refinement", "refinement is the number of meshes, 1..4 (each 1.5 times finer).")
    for key, default in (("convergence", 0.02), ("stressConvergence", 0.1)):
        out[key] = document.get(key, default)
        if not _number(out[key]) or not 0 < out[key] < 1:
            r.fail(key, f"{key} is a relative change between 0 and 1.")
    probes = document.get("probes", [])
    if not isinstance(probes, list) or len(probes) > MAX_ITEMS or not all(
            isinstance(p, dict) and set(p) == {"name", "point"} and isinstance(p["name"], str) and 0 < len(p["name"]) <= 32
            and isinstance(p["point"], list) and len(p["point"]) == 3 and all(_number(v) for v in p["point"]) for p in probes):
        r.fail("probes", "probes are [{name, point: [x, y, z]}].")
    limits = document.get("limits", {})
    if not isinstance(limits, dict) or not set(limits) <= {"maxDisplacement", "maxStress", "maxTemperature"} or not all(_number(v) for v in limits.values()):
        r.fail("limits", "limits are numbers: maxDisplacement (mm), maxStress (MPa), maxTemperature (degC).")
    if r.problems:
        raise Refused(r.problems[:40])
    return out


def versions(freecadcmd: str) -> dict[str, str | None]:
    """CalculiX and Gmsh as FreeCAD ships them, next to its console program."""
    folder = Path(freecadcmd).resolve().parent
    out: dict[str, str | None] = {}
    for name, args in (("ccx", ["-v"]), ("gmsh", ["--version"])):
        exe = folder / (name + (".exe" if sys.platform == "win32" else ""))
        out[name] = None
        if exe.is_file():
            try:
                flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0  # type: ignore[attr-defined]
                done = subprocess.run([str(exe), *args], capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL, creationflags=flags)
                match = _VERSION.search(done.stdout + done.stderr)
                out[name] = match.group(1) if match else None
            except (OSError, subprocess.SubprocessError):
                pass
    return out
