"""The design request, kind vera-plc-design format 1 (spec REQ-DATA-24a47b35 section 2; REQ-REL-ca1e3b1f).

Every check here runs before any folder exists: a problem is a refusal with exit 2. Model references are checked
later against the model (model.py), catalog contents in catalog.py.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from . import DIALECTS, FUNCTION_KINDS, LANGUAGES
from .jsonfile import REQ_ID, Fields, Loaded, refused

REQUEST_LIMIT = 1024 * 1024
CLASSES = ("DI", "DO", "AI", "AO")
RANGES = ("4-20 mA", "0-20 mA", "0-10 V", "+/-10 V")
SOFTWARE_TYPES = ("BOOL", "INT", "REAL")
INT_MIN, INT_MAX = -32768, 32767
LIMITS = {"requirements": 200, "signals": 1024, "software": 512, "functions": 64, "interlocks": 128}
CODE = "request-field"


@dataclass
class Request:
    loaded: Loaded
    name: str
    plc: str
    dialect: str
    requirements: dict[str, str]
    hardware: dict[str, Any]
    addressing: dict[str, Any]
    signals: list[dict[str, Any]]
    software: list[dict[str, Any]]
    functions: list[dict[str, Any]]
    interlocks: list[dict[str, Any]]
    tags: dict[str, dict[str, Any]] = field(default_factory=dict)  # tag name -> {kind signal|software, class|type}

    def tag_type(self, tag: str) -> str:
        entry = self.tags[tag]
        if entry["kind"] == "software":
            return entry["type"]
        return "BOOL" if entry["class"] in ("DI", "DO") else "REAL"


def _requirements(item: Fields, known: dict[str, str], key: str = "requirements", low: int = 1) -> list[str]:
    values = item.texts(key, low, 16, 32)
    for value in values:
        if value not in known:
            raise refused("unknown-requirement", f"{item.where}.{key} names {value}, which the request does not declare.")
    return values


def _signal(raw: Any, where: str, requirements: dict[str, str]) -> dict[str, Any]:
    allowed = (
        "tag", "class", "io", "device", "terminal", "requirements", "description", "voltage", "current", "response",
        "isolation", "range", "raw", "engineering", "underRange", "overRange", "substitute",
    )
    item = Fields(raw, where, CODE, allowed)
    sig: dict[str, Any] = {"tag": item.name("tag"), "class": item.choice("class", CLASSES)}
    for key in ("io", "device", "terminal"):
        if item.has(key):
            sig[key] = item.text(key, 1, 64)
    sig["requirements"] = _requirements(item, requirements)
    sig["description"] = item.text("description", 0, 200, "")
    if item.has("isolation"):
        sig["isolation"] = item.text("isolation", 1, 64)
    sig["response"] = item.optional_number("response", 0.001, 3_600_000)
    kind = sig["class"]
    field_item = Fields(raw, where, "signal-field")
    if kind in ("DI", "DO"):
        for key in ("range", "raw", "engineering", "underRange", "overRange", "substitute"):
            if item.has(key):
                raise refused("signal-field", f"{where}.{key} belongs to analog signals only.")
        if not item.has("voltage"):
            raise refused("signal-field", f"{where} needs voltage (V) for a {kind} signal.")
        sig["voltage"] = field_item.number("voltage", 0.001, 1000)
        if kind == "DO":
            if not item.has("current"):
                raise refused("signal-field", f"{where} needs current (A) for a DO signal.")
            sig["current"] = field_item.number("current", 0, 100)
        elif item.has("current"):
            raise refused("signal-field", f"{where}.current belongs to DO signals only.")
        if kind == "DO" and sig["response"] is not None:
            raise refused("signal-field", f"{where}.response is read for DI and AI signals only.")
        return sig
    for key in ("voltage", "current"):
        if item.has(key):
            raise refused("signal-field", f"{where}.{key} belongs to digital signals only.")
    if kind == "AO" and sig["response"] is not None:
        raise refused("signal-field", f"{where}.response is read for DI and AI signals only.")
    needed = ["range", "raw", "engineering"] + (["underRange", "overRange", "substitute"] if kind == "AI" else [])
    missing = [key for key in needed if not item.has(key)]
    if missing:
        raise refused("signal-field", f"{where} needs {', '.join(missing)} for a {kind} signal (explicit scaling parameters).")
    if kind == "AO":
        for key in ("underRange", "overRange", "substitute"):
            if item.has(key):
                raise refused("signal-field", f"{where}.{key} belongs to AI signals only.")
    sig["range"] = field_item.choice("range", RANGES)
    raw_item = Fields(raw.get("raw"), f"{where}.raw", "signal-field", ("min", "max"))
    sig["raw"] = {"min": raw_item.number("min", INT_MIN, INT_MAX, True), "max": raw_item.number("max", INT_MIN, INT_MAX, True)}
    if sig["raw"]["min"] >= sig["raw"]["max"]:
        raise refused("signal-field", f"{where}.raw needs min < max.")
    eng = Fields(raw.get("engineering"), f"{where}.engineering", "signal-field", ("min", "max", "unit"))
    sig["engineering"] = {"min": eng.number("min"), "max": eng.number("max"), "unit": eng.text("unit", 1, 16)}
    if sig["engineering"]["min"] >= sig["engineering"]["max"]:
        raise refused("signal-field", f"{where}.engineering needs min < max.")
    if kind == "AI":
        sig["underRange"] = field_item.number("underRange", INT_MIN, INT_MAX, True)
        sig["overRange"] = field_item.number("overRange", INT_MIN, INT_MAX, True)
        if sig["underRange"] > sig["raw"]["min"] or sig["overRange"] < sig["raw"]["max"]:
            raise refused("signal-field", f"{where} needs underRange <= raw.min and overRange >= raw.max.")
        if sig["underRange"] == INT_MIN or sig["overRange"] == INT_MAX:
            raise refused("signal-field", f"{where}: the invalid thresholds must leave room for an invalid raw value.")
        substitute = raw.get("substitute")
        if substitute != "hold" and (isinstance(substitute, bool) or not isinstance(substitute, (int, float))):
            raise refused("signal-field", f"{where}.substitute must be 'hold' or a number.")
        sig["substitute"] = substitute
    return sig


def _software(raw: Any, where: str, requirements: dict[str, str]) -> dict[str, Any]:
    item = Fields(raw, where, CODE, ("tag", "type", "access", "unit", "range", "requirements", "description"))
    tag: dict[str, Any] = {
        "tag": item.name("tag"),
        "type": item.choice("type", SOFTWARE_TYPES),
        "access": item.choice("access", ("read", "write")),
        "requirements": _requirements(item, requirements),
        "description": item.text("description", 0, 200, ""),
    }
    if item.has("unit"):
        tag["unit"] = item.text("unit", 1, 16)
    if item.has("range"):
        bounds = item.items("range", 2, 2)
        if any(isinstance(b, bool) or not isinstance(b, (int, float)) for b in bounds) or bounds[0] > bounds[1]:
            raise refused(CODE, f"{where}.range must be [min, max] numbers with min <= max.")
        if tag["type"] == "BOOL":
            raise refused(CODE, f"{where}.range belongs to INT and REAL tags.")
        tag["range"] = bounds
    return tag


FUNCTION_FIELDS = {
    "motor": ("run", "feedback", "fault", "feedbackTime", "manual", "reset"),
    "duty-standby": ("motors", "level", "startLevel", "stopLevel", "auto", "reset"),
    "analog-alarm": ("input", "high", "hysteresis", "output"),
}


def _function(raw: Any, where: str, requirements: dict[str, str]) -> dict[str, Any]:
    head = Fields(raw, where, CODE)
    kind = raw.get("kind") if isinstance(raw, dict) else None
    if kind not in FUNCTION_KINDS:
        raise refused("function-unsupported", f"{where}.kind must be one of {', '.join(FUNCTION_KINDS)}.")
    item = Fields(raw, where, CODE, ("id", "kind", "requirements", *FUNCTION_FIELDS[kind]))
    function: dict[str, Any] = {"id": item.name("id"), "kind": kind, "requirements": _requirements(item, requirements)}
    del head
    names = {"run", "feedback", "fault", "manual", "reset", "level", "auto", "input", "output"}
    for key in FUNCTION_FIELDS[kind]:
        if key in names and item.has(key):
            function[key] = item.name(key)
    fn = Fields(raw, where, "function-field")
    if kind == "motor":
        if "run" not in function:
            raise refused("function-field", f"{where} needs run (a DO tag).")
        if "feedback" in function:
            if not item.has("feedbackTime"):
                raise refused("function-field", f"{where} needs feedbackTime (s) with feedback.")
            function["feedbackTime"] = fn.number("feedbackTime", 0.01, 3600)
        elif item.has("feedbackTime"):
            raise refused("function-field", f"{where}.feedbackTime needs feedback.")
    elif kind == "duty-standby":
        for key in ("level", "auto", "reset"):
            if key not in function:
                raise refused("function-field", f"{where} needs {key}.")
        motors = item.items("motors", 2, 2)
        if any(not isinstance(m, str) for m in motors) or motors[0] == motors[1]:
            raise refused("function-field", f"{where}.motors must name two different motor functions.")
        function["motors"] = motors
        function["startLevel"] = fn.number("startLevel")
        function["stopLevel"] = fn.number("stopLevel")
        if function["stopLevel"] >= function["startLevel"]:
            raise refused("function-field", f"{where} needs stopLevel < startLevel.")
    else:
        for key in ("input", "output"):
            if key not in function:
                raise refused("function-field", f"{where} needs {key}.")
        function["high"] = fn.number("high")
        function["hysteresis"] = fn.number("hysteresis", 0)
    return function


def parse(loaded: Loaded) -> Request:
    data = loaded.data
    top = Fields(
        data,
        loaded.path,
        CODE,
        ("format", "kind", "name", "plc", "dialect", "languages", "requirements", "hardware", "addressing", "signals", "software", "functions", "interlocks"),
    )
    if data.get("dialect") not in DIALECTS:
        raise refused("dialect-unsupported", f"{loaded.path}.dialect must be {', '.join(DIALECTS)}; vendor dialects belong to the vendor plugins.")
    languages = data.get("languages", ["st"])
    if not isinstance(languages, list) or not languages or any(language not in LANGUAGES for language in languages):
        raise refused(
            "dialect-unsupported",
            f"{loaded.path}.languages may name only {', '.join(LANGUAGES)}: Ladder, FBD, SFC and IL are not generated without a demonstrated adapter.",
        )
    requirements: dict[str, str] = {}
    for index, raw in enumerate(top.items("requirements", 1, LIMITS["requirements"])):
        item = Fields(raw, f"{loaded.path}.requirements[{index}]", CODE, ("id", "text"))
        rid = item.text("id", 1, 32)
        if not REQ_ID.fullmatch(rid) or rid in requirements:
            raise refused(CODE, f"{item.where}.id must be a unique id of letters, digits, '.', '_' or '-'.")
        requirements[rid] = item.text("text", 1, 1000)
    hw = top.child(
        "hardware", ("catalog", "spare", "supplyVoltage", "cycleTime", "networks", "programMemory", "isolation", "supply")
    )
    memory = hw.data.get("programMemory")
    isolation = hw.data.get("isolation")
    hardware = {
        "catalog": hw.text("catalog", 1, 1024),
        "spare": hw.number("spare", 0, 100),
        "supplyVoltage": hw.number("supplyVoltage", 0.001, 1000),
        "cycleTime": hw.number("cycleTime", 0.001, 100000),
        "networks": hw.texts("networks", 0, 8, 64),
        "programMemory": None if memory is None else hw.number("programMemory", 0.001, 1e9),
        "isolation": None if isolation is None else hw.text("isolation", 1, 64),
        "supply": hw.boolean("supply"),
    }
    for key in ("programMemory", "isolation"):
        if key not in hw.data:
            raise refused(CODE, f"{hw.where}.{key} is required (null when it is not a requirement).")
    ad =top.child("addressing", ("digitalInputs", "digitalOutputs", "analogInputs", "analogOutputs", "memory", "analogStride"))
    addressing = {key: ad.number(key, 0, 65535, True) for key in ("digitalInputs", "digitalOutputs", "analogInputs", "analogOutputs", "memory")}
    addressing["analogStride"] = ad.number("analogStride", 1, 2, True)
    signals = [_signal(raw, f"{loaded.path}.signals[{i}]", requirements) for i, raw in enumerate(top.items("signals", 1, LIMITS["signals"]))]
    software = [_software(raw, f"{loaded.path}.software[{i}]", requirements) for i, raw in enumerate(top.items("software", 0, LIMITS["software"], required=False))]
    functions = [_function(raw, f"{loaded.path}.functions[{i}]", requirements) for i, raw in enumerate(top.items("functions", 0, LIMITS["functions"], required=False))]
    interlocks = []
    for index, raw in enumerate(top.items("interlocks", 0, LIMITS["interlocks"], required=False)):
        item = Fields(raw, f"{loaded.path}.interlocks[{index}]", CODE, ("id", "output", "blockedBy", "requirements"))
        blockers = item.items("blockedBy", 1, 8)
        interlocks.append({"id": item.name("id"), "output": item.name("output"), "blockedBy": blockers, "requirements": _requirements(item, requirements), "where": item.where})
    request = Request(
        loaded, top.text("name", 1, 120), top.text("plc", 1, 64), data["dialect"], requirements, hardware, addressing,
        signals, software, functions, interlocks,
    )
    _names(request)
    _references(request)
    return request


def _names(request: Request) -> None:
    """Tag names and the names the program generates from them are unique, case-insensitively (IEC names are)."""
    seen: dict[str, str] = {}

    def claim(name: str, what: str) -> None:
        key = name.upper()
        if key in seen:
            raise refused("duplicate-tag", f"{what} {name} repeats {seen[key]} (IEC names ignore letter case).")
        seen[key] = f"{what} {name}"

    for sig in request.signals:
        claim(sig["tag"], "signal")
        request.tags[sig["tag"]] = {"kind": "signal", "class": sig["class"]}
    for tag in request.software:
        claim(tag["tag"], "software tag")
        request.tags[tag["tag"]] = {"kind": "software", "type": tag["type"]}
    for sig in request.signals:
        if sig["class"] in ("AI", "AO"):
            claim(f"{sig['tag']}_Raw", "generated raw tag")
        if sig["class"] == "AI":
            claim(f"{sig['tag']}_Status", "generated status tag")
            claim(f"fb{sig['tag']}", "generated instance")
    ids = set()
    for function in request.functions:
        if function["id"].upper() in ids:
            raise refused("duplicate-tag", f"function id {function['id']} is used twice.")
        ids.add(function["id"].upper())
        claim(f"fb{function['id']}", "generated instance")
        if function["kind"] == "motor":
            claim(f"{function['id']}_Status", "generated status tag")
    interlock_ids = set()
    for interlock in request.interlocks:
        if interlock["id"].upper() in interlock_ids:
            raise refused("duplicate-tag", f"interlock id {interlock['id']} is used twice.")
        interlock_ids.add(interlock["id"].upper())


def _references(request: Request) -> None:
    """Every tag a function or interlock names exists with the class or type its role needs (function-field)."""

    def need(where: str, tag: str, allowed: tuple[str, ...]) -> None:
        entry = request.tags.get(tag)
        if entry is None:
            raise refused("unknown-tag", f"{where} names {tag}, which the request does not declare.")
        shown = entry["class"] if entry["kind"] == "signal" else f"SW {entry['type']}"
        if shown not in allowed:
            raise refused("function-field", f"{where} names {tag} ({shown}); it must be {' or '.join(allowed)}.")

    motors = {f["id"]: f for f in request.functions if f["kind"] == "motor"}
    for function in request.functions:
        where = f"function {function['id']}"
        if function["kind"] == "motor":
            need(f"{where}.run", function["run"], ("DO", "SW BOOL"))
            for key, allowed in (("feedback", ("DI", "SW BOOL")), ("fault", ("DI", "SW BOOL")), ("manual", ("SW BOOL",)), ("reset", ("SW BOOL",))):
                if key in function:
                    need(f"{where}.{key}", function[key], allowed)
        elif function["kind"] == "duty-standby":
            need(f"{where}.level", function["level"], ("AI",))
            need(f"{where}.auto", function["auto"], ("SW BOOL",))
            need(f"{where}.reset", function["reset"], ("SW BOOL",))
            for motor in function["motors"]:
                if motor not in motors:
                    raise refused("function-field", f"{where}.motors names {motor}, which is not a motor function.")
        else:
            need(f"{where}.input", function["input"], ("AI",))
            need(f"{where}.output", function["output"], ("DO", "SW BOOL"))
    # One driver per output and one sequence per motor: a second claim would silently replace the first.
    drivers: dict[str, str] = {}
    sequenced: dict[str, str] = {}
    for function in request.functions:
        key = {"motor": "run", "analog-alarm": "output"}.get(function["kind"])
        if key is not None:
            tag = function[key].upper()
            if tag in drivers:
                raise refused("function-field", f"function {function['id']}.{key} drives {function[key]}, which function {drivers[tag]} already drives.")
            drivers[tag] = function["id"]
        if function["kind"] == "duty-standby":
            for motor in function["motors"]:
                if motor in sequenced:
                    raise refused("function-field", f"function {function['id']}.motors names {motor}, which duty-standby {sequenced[motor]} already sequences.")
                sequenced[motor] = function["id"]
    for interlock in request.interlocks:
        need(f"{interlock['where']}.output", interlock["output"], ("DO", "SW BOOL"))
        if any(isinstance(b, str) and b.upper() == interlock["output"].upper() for b in interlock["blockedBy"]):
            raise refused("function-field", f"{interlock['where']} blocks {interlock['output']} by itself.")
        for blocker in interlock["blockedBy"]:
            if not isinstance(blocker, str):
                raise refused(CODE, f"{interlock['where']}.blockedBy holds tag names.")
            need(f"{interlock['where']}.blockedBy", blocker, ("DI", "DO", "SW BOOL"))
        del interlock["where"]
