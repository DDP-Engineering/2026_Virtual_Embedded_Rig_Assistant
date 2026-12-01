"""The adaptor's templates (spec REQ-DATA-10208140 §4): request reading, rules and the expected values the checks
compare with. Standard library only and no import from its package: freecad-tool imports it before FreeCAD runs and
the worker imports the same file inside FreeCAD to check a change to a template-made document."""

from __future__ import annotations

import math
import re
from typing import Any

TEMPLATES = ("enclosure", "bracket")
UNITS = {"mm": 1.0, "in": 25.4}
ID = re.compile(r"[A-Za-z][A-Za-z0-9]{0,31}")
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")
WALLS = ("front", "back", "left", "right", "lid")
SHAPES = ("rect", "round")
LEGS = ("A", "B")
MAX_HOLES = 32
MAX_CUTOUTS = 32
MAX_BRACKET_HOLES = 16
EPS = 1e-9

Issue = tuple[str, str, str]  # (code, path, message)

# Spreadsheet alias of a request field where the field's own name is an expression function (floor) or unclear.
ALIAS = {"floor": "floorThickness", "lid": "lidThickness"}
ENCLOSURE_SCALARS = ("clearance", "wall", "floor", "lid", "standoffHeight", "standoffDiameter", "screwHole",
                     "componentHeight", "cornerRadius")
BRACKET_SCALARS = ("legA", "legB", "width", "thickness", "bendRadius")


def rounded_area(length: float, width: float, radius: float) -> float:
    """Area of a rectangle whose four corners are rounded with `radius` (0 = sharp)."""
    return length * width - ((4 - math.pi) * radius * radius if radius > 0 else 0.0)


def _number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


class _Reader:
    def __init__(self, scale: float) -> None:
        self.scale = scale
        self.issues: list[Issue] = []

    def length(self, holder: dict[str, Any], key: str, path: str) -> float:
        value = holder.get(key)
        if not isinstance(value, (int, float)) or not _number(value):
            self.issues.append(("request", path, f"{path} must be a number in the request's units."))
            return 0.0
        return float(value) * self.scale

    def keys(self, holder: dict[str, Any], allowed: set[str], required: set[str], path: str) -> None:
        for key in holder:
            if key not in allowed:
                self.issues.append(("request", f"{path}{key}", f"Unknown key {path}{key}."))
        for key in sorted(required - set(holder)):
            self.issues.append(("request", f"{path}{key}", f"{path}{key} is required."))


def read(document: Any) -> tuple[str, dict[str, Any], list[Issue]]:
    """A generate request in mm: (template, parameters, issues). Every problem is reported together."""
    if not isinstance(document, dict):
        return "", {}, [("request", "", "The request must be a JSON object.")]
    template = document.get("template")
    if template not in TEMPLATES:
        return "", {}, [("request", "template", f"template must be one of {', '.join(TEMPLATES)}.")]
    units = document.get("units")
    if units not in UNITS:
        return template, {}, [("request", "units", "units is required: mm or in. Every length of the request uses it.")]
    reader = _Reader(UNITS[units])
    name = document.get("name")
    if not isinstance(name, str) or not NAME.fullmatch(name):
        reader.issues.append(("request", "name", "name must be 1..64 letters, digits, '.', '_' or '-', starting with a letter or digit."))
    if template == "enclosure":
        params = _read_enclosure(document, reader)
    else:
        params = _read_bracket(document, reader)
    params["name"] = name if isinstance(name, str) else ""
    params["units"] = units
    return template, params, reader.issues


def _read_enclosure(d: dict[str, Any], r: _Reader) -> dict[str, Any]:
    r.keys(d, {"template", "units", "name", "board", "holes", "cutouts", *ENCLOSURE_SCALARS},
           {"name", "board", "holes", "cutouts", *ENCLOSURE_SCALARS}, "")
    p: dict[str, Any] = {key: r.length(d, key, key) for key in ENCLOSURE_SCALARS}
    raw_board = d.get("board")
    board: dict[str, Any] = raw_board if isinstance(raw_board, dict) else {}
    if not isinstance(raw_board, dict):
        r.issues.append(("request", "board", "board must be an object {length, width, thickness}."))
    r.keys(board, {"length", "width", "thickness"}, {"length", "width", "thickness"}, "board.")
    p["board"] = {key: r.length(board, key, f"board.{key}") for key in ("length", "width", "thickness")}
    holes = d.get("holes")
    p["holes"] = []
    if not isinstance(holes, list) or len(holes) > MAX_HOLES:
        r.issues.append(("request", "holes", f"holes must be a list of at most {MAX_HOLES} {{x, y}} objects (board coordinates)."))
        holes = []
    for index, hole in enumerate(holes):
        path = f"holes[{index}]"
        if not isinstance(hole, dict):
            r.issues.append(("request", path, f"{path} must be an object {{x, y}}."))
            continue
        r.keys(hole, {"x", "y"}, {"x", "y"}, f"{path}.")
        p["holes"].append({"x": r.length(hole, "x", f"{path}.x"), "y": r.length(hole, "y", f"{path}.y")})
    cutouts = d.get("cutouts")
    p["cutouts"] = []
    if not isinstance(cutouts, list) or len(cutouts) > MAX_CUTOUTS:
        r.issues.append(("request", "cutouts", f"cutouts must be a list of at most {MAX_CUTOUTS} objects."))
        cutouts = []
    seen: set[str] = set()
    for index, cut in enumerate(cutouts):
        path = f"cutouts[{index}]"
        if not isinstance(cut, dict):
            r.issues.append(("request", path, f"{path} must be an object."))
            continue
        shape = cut.get("shape")
        size = {"width", "height"} if shape == "rect" else {"diameter"}
        # A lid cutout sits in the board's plane: its centre is board x and y, like a mounting hole.
        place = ("x", "y") if cut.get("wall") == "lid" else ("position", "elevation")
        r.keys(cut, {"id", "wall", "shape", *place, *size}, {"id", "wall", "shape", *place, *size}, f"{path}.")
        ident = cut.get("id")
        if not isinstance(ident, str) or not ID.fullmatch(ident) or ident in seen:
            r.issues.append(("request", f"{path}.id", f"{path}.id must be a unique name of 1..32 letters and digits starting with a letter."))
        else:
            seen.add(ident)
        if cut.get("wall") not in WALLS:
            r.issues.append(("request", f"{path}.wall", f"{path}.wall must be one of {', '.join(WALLS)}."))
        if shape not in SHAPES:
            r.issues.append(("request", f"{path}.shape", f"{path}.shape must be rect or round."))
        item: dict[str, Any] = {"id": ident if isinstance(ident, str) else "", "wall": cut.get("wall"), "shape": shape}
        for key in place:
            item[key] = r.length(cut, key, f"{path}.{key}")
        for key in sorted(size):
            item[key] = r.length(cut, key, f"{path}.{key}")
        p["cutouts"].append(item)
    return p


def _read_bracket(d: dict[str, Any], r: _Reader) -> dict[str, Any]:
    r.keys(d, {"template", "units", "name", "holes", *BRACKET_SCALARS}, {"name", "holes", *BRACKET_SCALARS}, "")
    p: dict[str, Any] = {key: r.length(d, key, key) for key in BRACKET_SCALARS}
    holes = d.get("holes")
    p["holes"] = []
    if not isinstance(holes, list) or len(holes) > MAX_BRACKET_HOLES:
        r.issues.append(("request", "holes", f"holes must be a list of at most {MAX_BRACKET_HOLES} objects."))
        holes = []
    seen: set[str] = set()
    for index, hole in enumerate(holes):
        path = f"holes[{index}]"
        if not isinstance(hole, dict):
            r.issues.append(("request", path, f"{path} must be an object."))
            continue
        r.keys(hole, {"id", "leg", "position", "offset", "diameter"}, {"id", "leg", "position", "offset", "diameter"}, f"{path}.")
        ident = hole.get("id")
        if not isinstance(ident, str) or not ID.fullmatch(ident) or ident in seen:
            r.issues.append(("request", f"{path}.id", f"{path}.id must be a unique name of 1..32 letters and digits starting with a letter."))
        else:
            seen.add(ident)
        if hole.get("leg") not in LEGS:
            r.issues.append(("request", f"{path}.leg", f"{path}.leg must be A or B."))
        p["holes"].append({"id": ident if isinstance(ident, str) else "", "leg": hole.get("leg"),
                           "position": r.length(hole, "position", f"{path}.position"),
                           "offset": r.length(hole, "offset", f"{path}.offset"),
                           "diameter": r.length(hole, "diameter", f"{path}.diameter")})
    return p


# ---------------------------------------------------------------------------------------------------------- rules


def _fmt(value: float) -> str:
    return f"{value:.6g}"


def rules(template: str, p: dict[str, Any]) -> list[Issue]:
    return _enclosure_rules(p) if template == "enclosure" else _bracket_rules(p)


def enclosure_frame(p: dict[str, Any]) -> dict[str, float]:
    """Derived sizes of an enclosure in mm."""
    b = p["board"]
    li = b["length"] + 2 * p["clearance"]
    wi = b["width"] + 2 * p["clearance"]
    hi = p["standoffHeight"] + b["thickness"] + p["componentHeight"]
    r = p["cornerRadius"]
    return {"innerLength": li, "innerWidth": wi, "outerLength": li + 2 * p["wall"], "outerWidth": wi + 2 * p["wall"],
            "innerHeight": hi, "baseHeight": p["floor"] + hi, "innerRadius": max(r - p["wall"], 0.0) if r > 0 else 0.0,
            "boardX": p["wall"] + p["clearance"], "boardY": p["wall"] + p["clearance"],
            "boardZ": p["floor"] + p["standoffHeight"]}


def _cutout_box(p: dict[str, Any], f: dict[str, float], cut: dict[str, Any]) -> tuple[float, float, float, float]:
    """(along_lo, along_hi, z_lo, z_hi) of a wall cutout in enclosure coordinates; for the lid (x_lo, x_hi, y_lo, y_hi)."""
    size_a = cut.get("width", cut.get("diameter", 0.0))
    size_b = cut.get("height", cut.get("diameter", 0.0))
    if cut["wall"] == "lid":
        cx, cy = f["boardX"] + cut["x"], f["boardY"] + cut["y"]
        return cx - size_a / 2, cx + size_a / 2, cy - size_b / 2, cy + size_b / 2
    along = (f["boardX"] if cut["wall"] in ("front", "back") else f["boardY"]) + cut["position"]
    cz = f["boardZ"] + p["board"]["thickness"] + cut["elevation"]
    return along - size_a / 2, along + size_a / 2, cz - size_b / 2, cz + size_b / 2


def _enclosure_rules(p: dict[str, Any]) -> list[Issue]:
    issues: list[Issue] = []
    lengths = [("board.length", p["board"]["length"]), ("board.width", p["board"]["width"]),
               ("board.thickness", p["board"]["thickness"])] + [(k, p[k]) for k in ENCLOSURE_SCALARS if k not in ("clearance", "cornerRadius")]
    for path, value in lengths:
        if not value > 0:
            issues.append(("template", path, f"{path} must be greater than 0 (it is {_fmt(value)} mm)."))
    if p["clearance"] < 0:
        issues.append(("template", "clearance", "clearance must not be negative."))
    r, wall = p["cornerRadius"], p["wall"]
    if r < 0 or (r > 0 and not r > wall + EPS):
        issues.append(("template", "cornerRadius, wall", f"cornerRadius must be 0 (sharp) or larger than wall: {_fmt(r)} mm against wall {_fmt(wall)} mm."))
    if not p["screwHole"] < p["standoffDiameter"]:
        issues.append(("template", "screwHole, standoffDiameter", f"screwHole ({_fmt(p['screwHole'])} mm) must be smaller than standoffDiameter ({_fmt(p['standoffDiameter'])} mm)."))
    for cut in p["cutouts"]:
        for key in ("width", "height", "diameter"):
            if key in cut and not cut[key] > 0:
                issues.append(("template", f"cutouts[{p['cutouts'].index(cut)}].{key}", f"The cutout's {key} must be greater than 0."))
    if issues:
        return issues
    f = enclosure_frame(p)
    b = p["board"]
    radius = p["standoffDiameter"] / 2
    ri = f["innerRadius"]
    centres = []
    for index, hole in enumerate(p["holes"]):
        path = f"holes[{index}]"
        x, y = hole["x"], hole["y"]
        if not (x - p["screwHole"] / 2 >= -EPS and y - p["screwHole"] / 2 >= -EPS
                and x + p["screwHole"] / 2 <= b["length"] + EPS and y + p["screwHole"] / 2 <= b["width"] + EPS):
            issues.append(("template", path, f"{path} ({_fmt(x)}, {_fmt(y)}) must lie on the board (0..{_fmt(b['length'])}, 0..{_fmt(b['width'])})."))
            continue
        # The standoff must lie inside the cavity: its axis inside the cavity shrunk by its radius.
        cx, cy = x + p["clearance"], y + p["clearance"]  # from the cavity's lower-left corner
        li, wi = f["innerLength"], f["innerWidth"]
        inside = radius - EPS <= cx <= li - radius + EPS and radius - EPS <= cy <= wi - radius + EPS
        shrunk = ri - radius
        if inside and shrunk > 0:
            for corner_x, corner_y in ((ri, ri), (li - ri, ri), (ri, wi - ri), (li - ri, wi - ri)):
                if (cx < ri if corner_x == ri else cx > li - ri) and (cy < ri if corner_y == ri else cy > wi - ri):
                    if math.hypot(cx - corner_x, cy - corner_y) > shrunk + EPS:
                        inside = False
        if not inside:
            issues.append(("template", f"{path}, standoffDiameter", f"The standoff of {path} ({_fmt(p['standoffDiameter'])} mm) does not fit inside the cavity; move the hole inward or raise clearance."))
            continue
        for other_index, (ox, oy) in enumerate(centres):
            if math.hypot(cx - ox, cy - oy) < p["standoffDiameter"] - EPS:
                issues.append(("template", f"holes[{other_index}], {path}", f"The standoffs of holes[{other_index}] and {path} overlap; holes must be at least standoffDiameter apart."))
        centres.append((cx, cy))
    lo_hi = {"front": (f["outerLength"],), "back": (f["outerLength"],), "left": (f["outerWidth"],), "right": (f["outerWidth"],)}
    flat = max(p["cornerRadius"], p["wall"])
    boxes: dict[str, list[tuple[int, tuple[float, float, float, float]]]] = {wall_name: [] for wall_name in WALLS}
    for index, cut in enumerate(p["cutouts"]):
        path = f"cutouts[{index}]"
        box = _cutout_box(p, f, cut)
        if cut["wall"] == "lid":
            if not (box[0] >= p["wall"] - EPS and box[1] <= f["outerLength"] - p["wall"] + EPS
                    and box[2] >= p["wall"] - EPS and box[3] <= f["outerWidth"] - p["wall"] + EPS):
                issues.append(("template", path, f"{path} must lie inside the lid above the cavity."))
        else:
            (span,) = lo_hi[cut["wall"]]
            if not (box[0] >= flat - EPS and box[1] <= span - flat + EPS):
                issues.append(("template", path, f"{path} must lie on the flat part of the {cut['wall']} wall ({_fmt(flat)}..{_fmt(span - flat)} mm along it)."))
            elif not (box[2] >= p["floor"] - EPS and box[3] <= f["baseHeight"] + EPS):
                issues.append(("template", path, f"{path} must lie between the floor ({_fmt(p['floor'])} mm) and the top of the base ({_fmt(f['baseHeight'])} mm)."))
            elif box[2] < f["boardZ"] and _meets_standoff(p, f, cut, box, centres):
                issues.append(("template", f"{path}, holes", f"{path} meets a standoff behind its wall; move the cutout or the hole."))
        for other, other_box in boxes[cut["wall"]]:
            if box[0] < other_box[1] - EPS and other_box[0] < box[1] - EPS and box[2] < other_box[3] - EPS and other_box[2] < box[3] - EPS:
                issues.append(("template", f"cutouts[{other}], {path}", f"cutouts[{other}] and {path} overlap on the {cut['wall']} wall."))
        boxes[cut["wall"]].append((index, box))
    return issues


def _meets_standoff(p: dict[str, Any], f: dict[str, float], cut: dict[str, Any], box: tuple[float, float, float, float],
                    centres: list[tuple[float, float]]) -> bool:
    """Whether a standoff stands within 0.5 mm behind a wall cutout that reaches below the board."""
    radius = p["standoffDiameter"] / 2
    for cx, cy in centres:
        ax, ay = cx + p["wall"], cy + p["wall"]  # enclosure coordinates
        along, depth = {"front": (ax, ay - p["wall"]), "back": (ax, f["outerWidth"] - p["wall"] - ay),
                        "left": (ay, ax - p["wall"]), "right": (ay, f["outerLength"] - p["wall"] - ax)}[cut["wall"]]
        if depth - radius < 0.5 and box[0] - radius < along < box[1] + radius:
            return True
    return False


def _bracket_rules(p: dict[str, Any]) -> list[Issue]:
    issues: list[Issue] = []
    for key in ("legA", "legB", "width", "thickness"):
        if not p[key] > 0:
            issues.append(("template", key, f"{key} must be greater than 0 (it is {_fmt(p[key])} mm)."))
    if p["bendRadius"] < 0:
        issues.append(("template", "bendRadius", "bendRadius must not be negative (0 = sharp)."))
    if issues:
        return issues
    outer = p["bendRadius"] + p["thickness"] if p["bendRadius"] > 0 else p["thickness"]
    for leg_key, other in (("legA", "legB"), ("legB", "legA")):
        if p[leg_key] < outer + EPS:
            issues.append(("template", f"{leg_key}, bendRadius, thickness", f"{leg_key} must be longer than bendRadius + thickness ({_fmt(outer)} mm)."))
    spans: dict[str, list[tuple[int, float, float, float, float]]] = {"A": [], "B": []}
    for index, hole in enumerate(p["holes"]):
        path = f"holes[{index}]"
        if not hole["diameter"] > 0:
            issues.append(("template", f"{path}.diameter", f"{path}.diameter must be greater than 0."))
            continue
        leg = p["legA"] if hole["leg"] == "A" else p["legB"]
        half = hole["diameter"] / 2
        flat = p["thickness"] + p["bendRadius"]
        across = p["width"] / 2 + hole["offset"]
        if hole["position"] - half < flat - EPS or hole["position"] + half > leg + EPS:
            issues.append(("template", path, f"{path} must lie on the flat part of leg {hole['leg']} ({_fmt(flat)}..{_fmt(leg)} mm from the outer corner)."))
            continue
        if across - half < -EPS or across + half > p["width"] + EPS:
            issues.append(("template", f"{path}.offset", f"{path} must lie inside the width ({_fmt(p['width'])} mm)."))
            continue
        for other, op, oa, od, _ in spans[hole["leg"]]:
            if math.hypot(hole["position"] - op, across - oa) < half + od / 2 - EPS:
                issues.append(("template", f"holes[{other}], {path}", f"holes[{other}] and {path} overlap on leg {hole['leg']}."))
        spans[hole["leg"]].append((index, hole["position"], across, hole["diameter"], 0.0))
    return issues


# -------------------------------------------------------------------------------------- aliases and structure


def structure(template: str, p: dict[str, Any]) -> dict[str, Any]:
    """The choices fixed at generation; stored in the document's Meta with the template name."""
    if template == "enclosure":
        return {"corners": "round" if p["cornerRadius"] > 0 else "sharp", "holes": len(p["holes"]),
                "cutouts": [{"id": c["id"], "wall": c["wall"], "shape": c["shape"]} for c in p["cutouts"]]}
    return {"bend": "round" if p["bendRadius"] > 0 else "sharp", "holes": [{"id": h["id"], "leg": h["leg"]} for h in p["holes"]]}


def _place(cut: dict[str, Any]) -> tuple[str, str]:
    """The keys that place a cutout: board x/y for the lid, position along the wall and elevation for a wall."""
    return ("x", "y") if cut["wall"] == "lid" else ("position", "elevation")


def aliases(template: str, p: dict[str, Any]) -> list[tuple[str, float]]:
    """The input aliases of the Parameters spreadsheet and their values in mm."""
    if template == "enclosure":
        out = [("boardLength", p["board"]["length"]), ("boardWidth", p["board"]["width"]), ("boardThickness", p["board"]["thickness"])]
        out += [(ALIAS.get(k, k), p[k]) for k in ENCLOSURE_SCALARS if not (k == "cornerRadius" and p[k] == 0)]
        for index, hole in enumerate(p["holes"], 1):
            out += [(f"hole{index}X", hole["x"]), (f"hole{index}Y", hole["y"])]
        for cut in p["cutouts"]:
            out += [(f"{cut['id']}{key.capitalize()}", cut[key]) for key in _place(cut)]
            out += [(f"{cut['id']}Width", cut["width"]), (f"{cut['id']}Height", cut["height"])] if cut["shape"] == "rect" else [(f"{cut['id']}Diameter", cut["diameter"])]
        return out
    out = [(k, p[k]) for k in BRACKET_SCALARS if not (k == "bendRadius" and p[k] == 0)]
    for hole in p["holes"]:
        out += [(f"{hole['id']}Position", hole["position"]), (f"{hole['id']}Offset", hole["offset"]), (f"{hole['id']}Diameter", hole["diameter"])]
    return out


def derived(template: str, shape: dict[str, Any]) -> list[tuple[str, str]]:
    """Spreadsheet formulas computed from the input aliases."""
    if template == "enclosure":
        out = [("innerLength", "=boardLength + 2 * clearance"), ("innerWidth", "=boardWidth + 2 * clearance"),
               ("outerLength", "=innerLength + 2 * wall"), ("outerWidth", "=innerWidth + 2 * wall"),
               ("innerHeight", "=standoffHeight + boardThickness + componentHeight"), ("baseHeight", "=floorThickness + innerHeight"),
               ("boardX", "=wall + clearance"), ("boardY", "=wall + clearance"), ("boardZ", "=floorThickness + standoffHeight"),
               ("boardTop", "=boardZ + boardThickness")]
        if shape["corners"] == "round":
            out.append(("innerRadius", "=cornerRadius - wall"))
        return out
    return [("outerRadius", "=bendRadius + thickness")] if shape["bend"] == "round" else []


def from_aliases(template: str, shape: dict[str, Any], values: dict[str, float]) -> dict[str, Any]:
    """Template parameters rebuilt from the spreadsheet's input aliases (mm), for the rules of a changed document."""
    v = values.get
    if template == "enclosure":
        p: dict[str, Any] = {k: v(ALIAS.get(k, k), 0.0) for k in ENCLOSURE_SCALARS}
        if shape["corners"] == "sharp":
            p["cornerRadius"] = 0.0
        p["board"] = {"length": v("boardLength", 0.0), "width": v("boardWidth", 0.0), "thickness": v("boardThickness", 0.0)}
        p["holes"] = [{"x": v(f"hole{i}X", 0.0), "y": v(f"hole{i}Y", 0.0)} for i in range(1, shape["holes"] + 1)]
        p["cutouts"] = []
        for cut in shape["cutouts"]:
            item = {**cut, **{key: v(f"{cut['id']}{key.capitalize()}", 0.0) for key in _place(cut)}}
            if cut["shape"] == "rect":
                item.update(width=v(f"{cut['id']}Width", 0.0), height=v(f"{cut['id']}Height", 0.0))
            else:
                item["diameter"] = v(f"{cut['id']}Diameter", 0.0)
            p["cutouts"].append(item)
        return p
    p = {k: v(k, 0.0) for k in BRACKET_SCALARS}
    if shape["bend"] == "sharp":
        p["bendRadius"] = 0.0
    p["holes"] = [{**h, "position": v(f"{h['id']}Position", 0.0), "offset": v(f"{h['id']}Offset", 0.0),
                   "diameter": v(f"{h['id']}Diameter", 0.0)} for h in shape["holes"]]
    return p


def alias_path(template: str, shape: dict[str, Any], issue_path: str) -> str:
    """The spreadsheet aliases behind a rule's request path, for diagnostics on a changed document."""
    parts = []
    for item in issue_path.split(", "):
        match = re.fullmatch(r"(holes|cutouts)\[(\d+)\](?:\.(\w+))?", item)
        if match and template == "enclosure" and match.group(1) == "holes":
            index = int(match.group(2)) + 1
            parts.append(f"Parameters.hole{index}X/Y")
        elif match and match.group(1) == "cutouts":
            parts.append(f"Parameters.{shape['cutouts'][int(match.group(2))]['id']}*")
        elif match:
            parts.append(f"Parameters.{shape['holes'][int(match.group(2))]['id']}*")
        else:
            parts.append("Parameters." + {"board.length": "boardLength", "board.width": "boardWidth",
                                          "board.thickness": "boardThickness", **ALIAS}.get(item, item))
    return ", ".join(parts)


# ---------------------------------------------------------------------------------------------- expected values


def expected(template: str, p: dict[str, Any]) -> dict[str, Any]:
    """Values the checks compare the measured geometry with, computed here from the request alone."""
    if template == "enclosure":
        return _expected_enclosure(p)
    return _expected_bracket(p)


def _expected_enclosure(p: dict[str, Any]) -> dict[str, Any]:
    f = enclosure_frame(p)
    b = p["board"]
    n = len(p["holes"])
    base = (rounded_area(f["outerLength"], f["outerWidth"], p["cornerRadius"]) * f["baseHeight"]
            - rounded_area(f["innerLength"], f["innerWidth"], f["innerRadius"]) * f["innerHeight"]
            + n * math.pi * (p["standoffDiameter"] / 2) ** 2 * p["standoffHeight"]
            - n * math.pi * (p["screwHole"] / 2) ** 2 * p["standoffHeight"])
    lid = rounded_area(f["outerLength"], f["outerWidth"], p["cornerRadius"]) * p["lid"]
    cutouts = []
    for cut in p["cutouts"]:
        opening = cut["width"] * cut["height"] if cut["shape"] == "rect" else math.pi * (cut["diameter"] / 2) ** 2
        box = _cutout_box(p, f, cut)
        if cut["wall"] == "lid":
            lid -= opening * p["lid"]
            centre = [(box[0] + box[1]) / 2, (box[2] + box[3]) / 2, f["baseHeight"] + p["lid"] / 2]
        else:
            base -= opening * p["wall"]
            along, z = (box[0] + box[1]) / 2, (box[2] + box[3]) / 2
            centre = {"front": [along, p["wall"] / 2, z], "back": [along, f["outerWidth"] - p["wall"] / 2, z],
                      "left": [p["wall"] / 2, along, z], "right": [f["outerLength"] - p["wall"] / 2, along, z]}[cut["wall"]]
        cutouts.append({"id": cut["id"], "wall": cut["wall"], "shape": cut["shape"], "centre": centre,
                        "span": cut.get("width", cut.get("diameter")), "height": cut.get("height", cut.get("diameter"))})
    return {
        "outer": [f["outerLength"], f["outerWidth"], f["baseHeight"]],
        "lidZ": [f["baseHeight"], f["baseHeight"] + p["lid"]],
        "wall": p["wall"], "floor": p["floor"], "clearance": p["clearance"],
        "volumes": {"Base": base, "Lid": lid},
        "standoffs": [[f["boardX"] + h["x"], f["boardY"] + h["y"]] for h in p["holes"]],
        "screwHole": p["screwHole"], "standoffDiameter": p["standoffDiameter"],
        "board": {"origin": [f["boardX"], f["boardY"], f["boardZ"]], "size": [b["length"], b["width"], b["thickness"]]},
        "frame": f,
        "cutouts": cutouts,
    }


def _expected_bracket(p: dict[str, Any]) -> dict[str, Any]:
    t, w, r = p["thickness"], p["width"], p["bendRadius"]
    outer = r + t
    volume = t * w * (p["legA"] + p["legB"] - t)
    if r > 0:
        volume += -(outer ** 2 - math.pi * outer ** 2 / 4) * w + (r ** 2 - math.pi * r ** 2 / 4) * w
    holes = []
    for hole in p["holes"]:
        volume -= math.pi * (hole["diameter"] / 2) ** 2 * t
        across = w / 2 + hole["offset"]
        axis = [hole["position"], across] if hole["leg"] == "A" else [across, hole["position"]]
        holes.append({"id": hole["id"], "leg": hole["leg"], "axis": axis, "diameter": hole["diameter"]})
    return {"bbox": [0.0, 0.0, 0.0, p["legA"], w, p["legB"]], "volume": volume, "holes": holes,
            "bend": {"inner": r, "outer": outer if r > 0 else 0.0, "centre": [t + r, t + r] if r > 0 else None,
                     "outerCentre": [outer, outer] if r > 0 else None}}
