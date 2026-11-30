"""Board facts read from the native `.kicad_pcb` in one streamed pass (spec REQ-DATA-c32834e3 §4, §6.1).

`scan` reads the board one top-level item at a time (`sexpr.iterate`), so a board of any size is read with
little memory: layers, stackup, the net table, footprints (with pads, nets and 3D models), tracks, vias, zones
and holes. KiCad 8 and 9 boards name nets by number (`(net 3)`) and list the names in a top-level net table;
KiCad 10 names them directly; both read as names. Dimensions and counts come from `kicad-cli pcb export stats`.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any

from . import sexpr

_MEASURE = re.compile(r"^\s*(-?[\d.]+)")
COPPER = re.compile(r"^(F|B|In\d+)\.Cu$")
# KiCad's standard layer names next to its canonical ones (KiCad 7 and later show these; kicad-cli takes both).
STANDARD_NAMES = {
    "F.SilkS": "F.Silkscreen", "B.SilkS": "B.Silkscreen", "F.Adhes": "F.Adhesive", "B.Adhes": "B.Adhesive",
    "F.CrtYd": "F.Courtyard", "B.CrtYd": "B.Courtyard", "Dwgs.User": "User.Drawings", "Cmts.User": "User.Comments",
    "Eco1.User": "User.Eco1", "Eco2.User": "User.Eco2", "F.Fab": "F.Fabrication", "B.Fab": "B.Fabrication",
}  # fmt: skip


def _measure(text: Any) -> float | None:
    found = _MEASURE.match(str(text)) if text is not None else None
    return float(found.group(1)) if found else None


def _round(value: float) -> float:
    return round(value, 4)


def _arc_length(start: tuple[float, float], mid: tuple[float, float], end: tuple[float, float]) -> float:
    (ax, ay), (bx, by), (cx, cy) = start, mid, end
    d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
    if abs(d) < 1e-12:
        return math.dist(start, end)
    ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d
    uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d
    radius = math.dist((ux, uy), start)

    def angle(p: tuple[float, float]) -> float:
        return math.atan2(p[1] - uy, p[0] - ux)

    sweep = (angle(end) - angle(start)) % (2 * math.pi)
    through = (angle(mid) - angle(start)) % (2 * math.pi)
    if through > sweep:  # The arc runs the other way round.
        sweep = 2 * math.pi - sweep
    return radius * sweep


def _point(node: list[Any] | None) -> tuple[float, float] | None:
    if node is None or len(node) < 3:
        return None
    x, y = sexpr.number(node[1]), sexpr.number(node[2])
    return (x, y) if x is not None and y is not None else None


@dataclass
class Board:
    version: int | None = None
    thickness: float | None = None
    layers: list[dict[str, Any]] = field(default_factory=list)
    stackup: dict[str, Any] = field(default_factory=lambda: {"available": False, "layers": []})
    nets: dict[str, str] = field(default_factory=dict)  # Net number -> name (KiCad 8 and 9 boards).
    footprints: list[dict[str, Any]] = field(default_factory=list)
    tracks: dict[str, dict[str, Any]] = field(default_factory=dict)
    vias: dict[tuple[str, float, float, str], int] = field(default_factory=dict)
    zones: list[dict[str, Any]] = field(default_factory=list)
    plated: int = 0
    non_plated: int = 0
    models: list[str] = field(default_factory=list)
    min_track: float | None = None

    def net(self, node: list[Any]) -> str:
        """The net name of an item: KiCad 10 writes the name, KiCad 8 and 9 the number of the net table."""
        found = sexpr.child(node, "net")
        if found is None or len(found) < 2:
            return ""
        token = found[1]
        if isinstance(token, sexpr.Atom):
            if len(found) > 2:
                return str(found[2])
            return self.nets.get(str(token), str(token))
        return str(token)

    def layer_names(self) -> set[str]:
        return {layer["name"] for layer in self.layers}

    def copper(self) -> list[str]:
        """The board's copper layers, top to bottom."""
        names = [layer["name"] for layer in self.layers if COPPER.match(layer["name"])]
        inner = sorted((name for name in names if name.startswith("In")), key=lambda name: int(name[2:-3]))
        return [*(["F.Cu"] if "F.Cu" in names else []), *inner, *(["B.Cu"] if "B.Cu" in names else [])]

    def resolve(self, name: str) -> str | None:
        """The canonical layer a name means, as kicad-cli takes it: canonical, standard or the board's user name."""
        wanted = name.strip().casefold()
        for layer in self.layers:
            candidates = [layer["name"], STANDARD_NAMES.get(layer["name"], ""), layer.get("userName", "")]
            if any(candidate and candidate.casefold() == wanted for candidate in candidates):
                return layer["name"]
        return None

    def holes(self) -> dict[str, int]:
        return {"plated": self.plated, "nonPlated": self.non_plated}

    def track_list(self) -> list[dict[str, Any]]:
        return [
            {**entry, "length": _round(entry["length"]), "widths": sorted(entry["widths"]), "layers": sorted(entry["layers"])}
            for entry in self.tracks.values()
        ]

    def via_list(self) -> list[dict[str, Any]]:
        found = []
        for (net, size, drill, kind), count in self.vias.items():
            item: dict[str, Any] = {"net": net, "size": size, "drill": drill, "count": count}
            if kind != "through":
                item["type"] = kind
            found.append(item)
        return found


def _layer_entries(node: list[Any]) -> list[dict[str, Any]]:
    found = []
    for item in node[1:]:
        if isinstance(item, list) and len(item) >= 3:
            entry: dict[str, Any] = {"ordinal": sexpr.integer(item[0]), "name": str(item[1]), "type": str(item[2])}
            if len(item) > 3 and not isinstance(item[3], list):
                entry["userName"] = str(item[3])
            found.append(entry)
    return found


def _stackup(setup: list[Any]) -> dict[str, Any]:
    holder = sexpr.child(setup, "stackup")
    if holder is None:
        return {"available": False, "layers": []}
    entries = []
    for layer in sexpr.children(holder, "layer"):
        entry: dict[str, Any] = {"name": str(layer[1]), "type": str(sexpr.value(layer, "type", ""))}
        for key, name in (("thickness", "thickness"), ("epsilon_r", "epsilonR"), ("loss_tangent", "lossTangent")):
            number = sexpr.number(sexpr.value(layer, key))
            if number is not None:
                entry[name] = number
        material = sexpr.value(layer, "material")
        if material is not None:
            entry["material"] = str(material)
        entries.append(entry)
    return {"available": True, "layers": entries}


def _footprint(board: Board, node: list[Any]) -> None:
    at = sexpr.child(node, "at")
    attr = sexpr.child(node, "attr")
    flags = [str(token) for token in attr[1:]] if attr is not None else []
    pads = []
    for pad in sexpr.children(node, "pad"):
        kind = str(pad[2]) if len(pad) > 2 else ""
        if sexpr.child(pad, "drill") is not None:
            if kind == "thru_hole":
                board.plated += 1
            elif kind == "np_thru_hole":
                board.non_plated += 1
        pads.append({"number": str(pad[1]) if len(pad) > 1 else "", "type": kind, "net": board.net(pad)})
    models = [str(model[1]) for model in sexpr.children(node, "model") if len(model) > 1]
    board.models += models
    board.footprints.append(
        {
            "reference": sexpr.prop(node, "Reference") or "",
            "value": sexpr.prop(node, "Value") or "",
            "libId": str(node[1]) if len(node) > 1 and not isinstance(node[1], list) else "",
            "layer": str(sexpr.value(node, "layer", "")),
            "x": sexpr.number(at[1], 0.0) if at is not None and len(at) > 1 else 0.0,
            "y": sexpr.number(at[2], 0.0) if at is not None and len(at) > 2 else 0.0,
            "rotation": sexpr.number(at[3], 0.0) if at is not None and len(at) > 3 else 0.0,
            "attributes": flags,
            "excludeFromPos": "exclude_from_pos_files" in flags,
            "excludeFromBom": "exclude_from_bom" in flags,
            "dnp": "dnp" in flags,
            "pads": pads,
            "models": models,
        }
    )


def _track(board: Board, node: list[Any], kind: str) -> None:
    start, end = _point(sexpr.child(node, "start")), _point(sexpr.child(node, "end"))
    if start is None or end is None:
        return
    mid = _point(sexpr.child(node, "mid")) if kind == "arc" else None
    length = _arc_length(start, mid, end) if mid is not None else math.dist(start, end)
    net = board.net(node)
    entry = board.tracks.setdefault(net, {"net": net, "segments": 0, "length": 0.0, "widths": set(), "layers": set()})
    entry["segments"] += 1
    entry["length"] += length
    width = sexpr.number(sexpr.value(node, "width"))
    if width is not None:
        entry["widths"].add(width)
        board.min_track = width if board.min_track is None else min(board.min_track, width)
    entry["layers"].add(str(sexpr.value(node, "layer", "")))


def _via(board: Board, node: list[Any]) -> None:
    kind = next((str(token) for token in node[1:] if isinstance(token, sexpr.Atom) and str(token) in ("blind", "buried", "micro")), "through")
    key = (board.net(node), sexpr.number(sexpr.value(node, "size"), 0.0) or 0.0, sexpr.number(sexpr.value(node, "drill"), 0.0) or 0.0, kind)
    board.vias[key] = board.vias.get(key, 0) + 1
    board.plated += 1


def _zone(board: Board, node: list[Any]) -> None:
    single = sexpr.value(node, "layer")
    many = sexpr.child(node, "layers")
    names = [str(single)] if single is not None else [str(token) for token in many[1:]] if many is not None else []
    board.zones.append({"net": board.net(node) or str(sexpr.value(node, "net_name", "")), "layers": names})


def scan(text: str) -> Board:
    """Reads a board in one pass, one top-level item at a time."""
    board = Board()
    items = sexpr.iterate(text)
    first = next(items, None)
    if first != "kicad_pcb":
        raise sexpr.SexprError(f"the file starts with '{str(first or '?')[:60]}', not kicad_pcb")
    for item in items:
        name = sexpr.head(item)
        if name == "version":
            board.version = sexpr.integer(item[1], 0) if len(item) > 1 else None
        elif name == "general":
            board.thickness = sexpr.number(sexpr.value(item, "thickness"))
        elif name == "layers":
            board.layers = _layer_entries(item)
        elif name == "setup":
            board.stackup = _stackup(item)
        elif name == "net" and len(item) > 2:
            board.nets[str(item[1])] = str(item[2])
        elif name == "footprint":
            _footprint(board, item)
        elif name in ("segment", "arc"):
            _track(board, item, name)
        elif name == "via":
            _via(board, item)
        elif name == "zone":
            _zone(board, item)
    return board


def net_classes(settings: dict[str, Any] | None) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    net = (settings or {}).get("net_settings")
    if not isinstance(net, dict):
        return [], []
    keys = (("clearance", "clearance"), ("track_width", "trackWidth"), ("via_diameter", "viaDiameter"), ("via_drill", "viaDrill"), ("diff_pair_width", "diffPairWidth"), ("diff_pair_gap", "diffPairGap"))

    def finite(value: Any) -> bool:
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            return False
        try:
            return math.isfinite(float(value))
        except OverflowError:
            return False

    raw = net.get("classes")
    classes = []
    for item in raw if isinstance(raw, list) else []:
        if isinstance(item, dict):
            named = item.get("name") if isinstance(item.get("name"), str) else None
            classes.append({"name": named, **{name: item[key] for key, name in keys if finite(item.get(key))}})
    raw = net.get("netclass_patterns")
    patterns = [
        {"netclass": str(item.get("netclass")), "pattern": str(item.get("pattern"))}
        for item in (raw if isinstance(raw, list) else [])
        if isinstance(item, dict)
    ]
    return classes, patterns


def dimensions(stats: dict[str, Any]) -> dict[str, Any]:
    raw = stats.get("board")
    board: dict[str, Any] = raw if isinstance(raw, dict) else {}
    keys = (("width", "width"), ("height", "height"), ("area", "area"), ("board_thickness", "thickness"), ("min_track_width", "minTrackWidth"), ("min_track_clearance", "minTrackClearance"), ("min_drill_diameter", "minDrill"))
    found: dict[str, Any] = {"hasOutline": bool(board.get("has_outline"))}
    for key, name in keys:
        value = _measure(board.get(key))
        found[name] = value if value is None or abs(value) < 2000 else None  # KiCad's "none" is INT_MAX nm (2147.48 mm).
    return found


def statistics(board: Board, classes: list[dict[str, Any]], nets: list[dict[str, Any]]) -> dict[str, Any]:
    """Layer count, track widths per net class (rule against the narrowest track drawn), via kinds and sizes, and
    the stackup inputs an impedance calculation needs (for the electronics-calc plugin)."""
    copper = board.copper()
    by_class: dict[str, list[float]] = {}
    net_class = {net["name"]: net.get("class") or "Default" for net in nets}
    for track in board.tracks.values():
        if track["widths"]:
            by_class.setdefault(net_class.get(track["net"], "Default"), []).append(min(track["widths"]))
    rules = {item.get("name"): item for item in classes}
    widths = []
    for name in sorted(set(by_class) | {item.get("name") or "" for item in classes if item.get("name")}):
        drawn = by_class.get(name)
        rule = rules.get(name, {}).get("trackWidth")
        entry: dict[str, Any] = {"netClass": name, "ruleTrackWidth": rule, "minTrackWidth": min(drawn) if drawn else None}
        if rule is not None and drawn and min(drawn) + 1e-9 < rule:
            entry["narrowerThanRule"] = True
        widths.append(entry)
    kinds: dict[str, int] = {}
    sizes: dict[str, int] = {}
    for (_, size, drill, kind), count in board.vias.items():
        kinds[kind] = kinds.get(kind, 0) + count
        sizes[f"{size}/{drill}"] = sizes.get(f"{size}/{drill}", 0) + count
    stack = board.stackup.get("layers", [])
    impedance = []
    for index, layer in enumerate(stack):
        if layer.get("type") != "copper":
            continue
        neighbours = [stack[i] for i in (index - 1, index + 1) if 0 <= i < len(stack) and stack[i].get("type") in ("core", "prepreg")]
        for dielectric in neighbours:
            impedance.append(
                {
                    "layer": layer["name"],
                    "copperThickness": layer.get("thickness"),
                    "dielectric": dielectric["name"],
                    "dielectricThickness": dielectric.get("thickness"),
                    "epsilonR": dielectric.get("epsilonR"),
                }
            )
    return {
        "copperLayers": len(copper),
        "copperLayerNames": copper,
        "minTrackWidth": board.min_track,
        "trackWidthsByNetClass": widths,
        "viaKinds": kinds,
        "viaSizes": sizes,
        "impedanceInputs": impedance,
    }


def facts(board: Board, stats: dict[str, Any] | None, settings: dict[str, Any] | None, nets: list[dict[str, Any]]) -> dict[str, Any]:
    classes, patterns = net_classes(settings)
    return {
        "layers": board.layers,
        "stackup": board.stackup,
        "dimensions": dimensions(stats or {}),
        "counts": {key: (stats or {}).get(key) for key in ("pads", "vias", "components") if key in (stats or {})},
        "statistics": statistics(board, classes, nets),
        "footprints": [{key: value for key, value in item.items() if key not in ("pads", "models")} for item in board.footprints],
        "tracks": board.track_list(),
        "vias": board.via_list(),
        "zones": board.zones,
        "netClasses": classes,
        "netClassPatterns": patterns,
        "unconnected": "not-evaluated",
    }
