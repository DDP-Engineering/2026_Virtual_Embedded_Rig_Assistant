"""CPU, I/O module and supply selection on firm catalog requirements (spec REQ-DATA-24a47b35 3.2;
REQ-FUNC-afd00177, REQ-DATA-8b17aca8).

A failing confirmed value eliminates an item with the criterion; a missing one makes it unknown, never eligible. The
choice is deterministic: fewest modules, then fewest channels, then order code (CPU: smallest program memory, then
module count, then order code; supply: smallest output current, then order code).
"""

from __future__ import annotations

import math
from typing import Any

from .catalog import Catalog, attribute, confirmed, normalised, values

CLASS_ORDER = ("DI", "DO", "AI", "AO")
TOLERANCE = 1e-9


def _equal(a: float, b: float) -> bool:
    return abs(a - b) <= TOLERANCE * max(1.0, abs(a), abs(b))


class _Judge:
    """Collects one item's criteria: failures eliminate, unknowns block, evidence cites what decided."""

    def __init__(self, item: dict[str, Any]) -> None:
        self.item = item
        self.fails: list[dict[str, Any]] = []
        self.unknowns: list[dict[str, str]] = []
        self.evidence: list[dict[str, Any]] = []

    def at_least(self, criterion: str, dimension: str, limit: float, shown: str) -> float | None:
        found = confirmed(self.item, criterion, dimension, "min")
        if found.value is None:
            self.unknowns.append({"criterion": criterion, "reason": found.reason or "absent"})
            return None
        self.evidence.append(found.evidence or {})
        if found.value + TOLERANCE * max(1.0, abs(limit)) < limit:
            self.fails.append({"criterion": criterion, "reason": "fails", "detail": f"{found.evidence['value']} {found.evidence['unit']} < {shown}"})  # type: ignore[index]
        return found.value

    def at_most(self, criterion: str, dimension: str, offset: float, limit: float, shown: str) -> None:
        found = confirmed(self.item, criterion, dimension, "max")
        if found.value is None:
            self.unknowns.append({"criterion": criterion, "reason": found.reason or "absent"})
            return
        self.evidence.append(found.evidence or {})
        if found.value + offset > limit + TOLERANCE * max(1.0, abs(limit)):
            self.fails.append({"criterion": criterion, "reason": "fails", "detail": f"{found.evidence['value']} {found.evidence['unit']} + 2 cycles > {shown}"})  # type: ignore[index]

    def equals(self, criterion: str, dimension: str, wanted: float, shown: str) -> None:
        found = values(self.item, criterion, dimension)
        known = [value for value in found if value.value is not None]
        if not known:
            self.unknowns.append({"criterion": criterion, "reason": found[0].reason or "absent"})
            return
        match = next((value for value in known if _equal(value.value, wanted)), None)  # type: ignore[arg-type]
        if match is None:
            listed = ", ".join(f"{v.evidence['value']} {v.evidence['unit']}" for v in known)  # type: ignore[index]
            self.fails.append({"criterion": criterion, "reason": "fails", "detail": f"{listed} is not {shown}"})
        else:
            self.evidence.append(match.evidence or {})

    def lists(self, criterion: str, wanted: list[str], shown: str) -> None:
        stated = attribute(self.item, criterion)
        if stated is None:
            self.unknowns.append({"criterion": criterion, "reason": "absent"})
            return
        missing = [entry for entry in wanted if normalised(entry) not in stated]
        if missing:
            self.fails.append({"criterion": criterion, "reason": "fails", "detail": f"does not list {', '.join(missing)}"})
        else:
            self.evidence.append({"item": self.item["id"], "orderCode": self.item["orderCode"], "parameter": criterion, "attribute": self.item["attributes"][criterion]})

    def entry(self, **extra: Any) -> dict[str, Any]:
        return {"item": self.item["id"], "orderCode": self.item["orderCode"], **extra}


def _verdict(eligible: list[Any], unknown: list[Any]) -> str:
    return "pass" if eligible else ("unknown" if unknown else "fail")


def _groups(request: Any) -> list[dict[str, Any]]:
    groups: dict[tuple[Any, ...], dict[str, Any]] = {}
    default_isolation = request.hardware["isolation"]
    for sig in request.signals:
        isolation = sig.get("isolation", default_isolation)
        key: dict[str, Any] = {"class": sig["class"]}
        if sig["class"] in ("DI", "DO"):
            key["voltage"] = sig["voltage"]
        else:
            key["range"] = sig["range"]
        key["isolation"] = isolation
        token = tuple(key.items())
        groups.setdefault(token, {"key": key, "signals": []})["signals"].append(sig)
    return sorted(groups.values(), key=lambda group: CLASS_ORDER.index(group["key"]["class"]))


def _module_group(catalog: Catalog, request: Any, group: dict[str, Any]) -> dict[str, Any]:
    key = group["key"]
    signals = group["signals"]
    kind = key["class"]
    spare = request.hardware["spare"]
    required = math.ceil(len(signals) * (1 + spare / 100) - 1e-9)
    eligible, unknown, eliminated = [], [], []
    best: tuple[Any, ...] | None = None
    chosen: dict[str, Any] | None = None
    responses = [sig["response"] for sig in signals if sig.get("response") is not None]
    for item in catalog.of("plc-io-module"):
        stated = attribute(item, "signalType")
        if stated is not None and normalised(kind) not in stated:
            continue  # a module of another class
        judge = _Judge(item)
        if stated is None:
            judge.unknowns.append({"criterion": "signalType", "reason": "absent"})
        channels = judge.at_least("channels", "ratio", 1, "1 channel")
        if kind == "DI":
            judge.equals("inputVoltage", "voltage", key["voltage"], f"{key['voltage']} V")
        elif kind == "DO":
            judge.equals("outputVoltage", "voltage", key["voltage"], f"{key['voltage']} V")
            largest = max(sig["current"] for sig in signals)
            judge.at_least("outputCurrent", "current", largest, f"{largest} A")
        else:
            judge.lists("signalRange", [key["range"]], key["range"])
        if key["isolation"] is not None:
            judge.lists("isolation", [key["isolation"]], key["isolation"])
        if responses and kind in ("DI", "AI"):
            response = min(responses) / 1000
            cycle = request.hardware["cycleTime"] / 1000
            judge.at_most("inputDelay" if kind == "DI" else "conversionTime", "time", 2 * cycle, response, f"{min(responses)} ms")
        if judge.fails:
            eliminated.append(judge.entry(reasons=judge.fails + judge.unknowns))
            continue
        if judge.unknowns:
            unknown.append(judge.entry(reasons=judge.unknowns))
            continue
        per_module = int(channels or 0)
        modules = math.ceil(required / per_module) if per_module else 0
        eligible.append(judge.entry(modules=modules, channels=per_module))
        rank = (modules, modules * per_module, item["orderCode"])
        if best is None or rank < best:
            best = rank
            chosen = {"item": item["id"], "orderCode": item["orderCode"], "modules": modules, "channels": per_module, "slots": [], "evidence": judge.evidence, "_item": item}
    selection = None
    evidence: list[dict[str, Any]] = []
    if chosen is not None:
        evidence = chosen.pop("evidence")
        selection = chosen
    return {
        "key": key,
        "signals": len(signals),
        "tags": [sig["tag"] for sig in signals],
        "spare": spare,
        "requiredChannels": required,
        "selection": selection,
        "eligible": eligible,
        "unknown": unknown,
        "eliminated": eliminated,
        "evidence": evidence,
        "verdict": _verdict(eligible, unknown),
    }


def _cpu(catalog: Catalog, request: Any, modules: int) -> dict[str, Any]:
    hw = request.hardware
    eligible, unknown, eliminated = [], [], []
    best: tuple[Any, ...] | None = None
    chosen: dict[str, Any] | None = None
    for item in catalog.of("plc-cpu"):
        judge = _Judge(item)
        judge.equals("supplyVoltage", "voltage", hw["supplyVoltage"], f"{hw['supplyVoltage']} V")
        if hw["networks"]:
            judge.lists("networks", hw["networks"], ", ".join(hw["networks"]))
        memory = None
        if hw["programMemory"] is not None:
            memory = judge.at_least("programMemory", "memory", hw["programMemory"] * 1000, f"{hw['programMemory']} kB")
        slots = judge.at_least("maxModules", "ratio", modules, f"{modules} modules")
        if judge.fails:
            eliminated.append(judge.entry(reasons=judge.fails + judge.unknowns))
            continue
        if judge.unknowns:
            unknown.append(judge.entry(reasons=judge.unknowns))
            continue
        eligible.append(judge.entry())
        if memory is None:
            found = confirmed(item, "programMemory", "memory", "min")
            memory = found.value if found.value is not None else math.inf
        rank = (memory, slots or 0, item["orderCode"])
        if best is None or rank < best:
            best = rank
            chosen = {"item": item["id"], "orderCode": item["orderCode"], "evidence": judge.evidence, "_item": item}
    evidence = chosen.pop("evidence") if chosen else []
    return {"selection": chosen, "eligible": eligible, "unknown": unknown, "eliminated": eliminated, "evidence": evidence, "verdict": _verdict(eligible, unknown), "modules": modules}


def _supply(catalog: Catalog, request: Any, cpu: dict[str, Any], groups: list[dict[str, Any]]) -> dict[str, Any]:
    hw = request.hardware
    consumers: list[tuple[dict[str, Any], int]] = []
    missing = []
    if cpu["selection"] is None:
        missing.append("CPU")
    else:
        consumers.append((cpu["selection"]["_item"], 1))
    for group in groups:
        if group["selection"] is None:
            missing.append(f"{group['key']['class']} modules")
        else:
            consumers.append((group["selection"]["_item"], group["selection"]["modules"]))
    total = 0.0
    used: list[dict[str, Any]] = []
    for item, count in consumers:
        found = confirmed(item, "supplyCurrent", "current", "max")
        if found.value is None:
            missing.append(f"supplyCurrent of {item['orderCode']} ({found.reason})")
            continue
        total += found.value * count
        used.append({**(found.evidence or {}), "count": count})
    if missing:
        return {"selection": None, "eligible": [], "unknown": [], "eliminated": [], "evidence": used, "verdict": "unknown", "need": None, "note": "Consumption unknown: " + "; ".join(missing)}
    need = total * (1 + hw["spare"] / 100)
    eligible, unknown, eliminated = [], [], []
    best: tuple[Any, ...] | None = None
    chosen: dict[str, Any] | None = None
    for item in catalog.of("plc-power-supply"):
        judge = _Judge(item)
        judge.equals("outputVoltage", "voltage", hw["supplyVoltage"], f"{hw['supplyVoltage']} V")
        current = judge.at_least("outputCurrent", "current", need, f"{need:.3f} A")
        if judge.fails:
            eliminated.append(judge.entry(reasons=judge.fails + judge.unknowns))
            continue
        if judge.unknowns:
            unknown.append(judge.entry(reasons=judge.unknowns))
            continue
        eligible.append(judge.entry())
        rank = (current or 0, item["orderCode"])
        if best is None or rank < best:
            best = rank
            chosen = {"item": item["id"], "orderCode": item["orderCode"], "evidence": judge.evidence, "_item": item}
    evidence = used + (chosen.pop("evidence") if chosen else [])
    return {"selection": chosen, "eligible": eligible, "unknown": unknown, "eliminated": eliminated, "evidence": evidence, "verdict": _verdict(eligible, unknown), "need": {"value": round(need, 6), "unit": "A"}}


def select(catalog: Catalog, request: Any) -> dict[str, Any]:
    groups = [_module_group(catalog, request, group) for group in _groups(request)]
    modules = sum(group["selection"]["modules"] for group in groups if group["selection"])
    cpu = _cpu(catalog, request, modules)
    supply = _supply(catalog, request, cpu, groups) if request.hardware["supply"] else None
    slots: list[dict[str, Any]] = [
        {"slot": 0, "orderCode": cpu["selection"]["orderCode"] if cpu["selection"] else None, "item": cpu["selection"]["item"] if cpu["selection"] else None, "role": "CPU"}
    ]
    number = 1
    for group in groups:
        selection = group["selection"]
        if selection is None:
            continue
        for _ in range(selection["modules"]):
            selection["slots"].append(number)
            slots.append({"slot": number, "orderCode": selection["orderCode"], "item": selection["item"], "role": f"{group['key']['class']} module"})
            number += 1
    if supply is not None:
        slots.append({"slot": "PS", "orderCode": supply["selection"]["orderCode"] if supply["selection"] else None, "item": supply["selection"]["item"] if supply["selection"] else None, "role": "power supply"})
    for block in [cpu, supply, *[group["selection"] for group in groups]]:
        if block and isinstance(block.get("selection"), dict):
            block["selection"].pop("_item", None)
        if block and "_item" in block:
            block.pop("_item", None)
    return {"catalog": catalog.stamp(), "cpu": cpu, "supply": supply, "groups": groups, "slots": slots, "warnings": catalog.warnings}


def criteria(hardware: dict[str, Any], plc: str) -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = []
    seen: dict[str, int] = {}
    for group in hardware["groups"]:
        name = f"hardware-{group['key']['class']}"
        seen[name] = seen.get(name, 0) + 1
        criterion_id = name if seen[name] == 1 else f"{name}-{seen[name]}"
        selection = group["selection"]
        note = (
            f"{selection['modules']} x {selection['orderCode']} for {group['requiredChannels']} channels ({group['signals']} signals, {group['spare']} % spare)."
            if selection
            else f"No eligible module: {len(group['unknown'])} unknown, {len(group['eliminated'])} eliminated."
        )
        found.append({"id": criterion_id, "title": f"{group['key']['class']} modules for {group['signals']} signals", "subject": plc, "verdict": group["verdict"], "note": note})
    cpu = hardware["cpu"]
    found.append({
        "id": "hardware-cpu", "title": "CPU meets network, memory, module count and supply voltage", "subject": plc, "verdict": cpu["verdict"],
        "note": f"{cpu['selection']['orderCode']} for {cpu['modules']} modules." if cpu["selection"] else "No eligible CPU.",
    })
    supply = hardware["supply"]
    if supply is not None:
        note = supply.get("note") or (f"{supply['selection']['orderCode']} for {supply['need']['value']} A." if supply["selection"] else "No eligible supply.")
        found.append({"id": "hardware-supply", "title": "Supply covers the consumption with spare", "subject": plc, "verdict": supply["verdict"], "note": note})
    return found
