"""Channel and IEC address allocation: the signal-terminal-address-tag mapping (spec REQ-DATA-24a47b35 3.3;
REQ-FUNC-fb9d0aa2).

Within each class, signals in request order fill the class's selected modules channel by channel; spare channels
stay at the end of each group. Addresses come only from the request's explicit addressing parameters.
"""

from __future__ import annotations

import math
from typing import Any

PREFIX = {"DI": "%IX", "DO": "%QX", "AI": "%IW", "AO": "%QW"}
BASE = {"DI": "digitalInputs", "DO": "digitalOutputs", "AI": "analogInputs", "AO": "analogOutputs"}


def allocate(request: Any, hardware: dict[str, Any], links: dict[str, dict[str, Any]]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(I/O list rows in request order, software tags with addresses)."""
    addressing = request.addressing
    stride = addressing["analogStride"]
    placed: dict[str, dict[str, Any]] = {}
    offsets = {kind: 0 for kind in PREFIX}  # digital: bytes used, analog: channels used
    for group in hardware["groups"]:
        kind = group["key"]["class"]
        selection = group["selection"]
        if selection is None:
            continue
        per_module = selection["channels"]
        modules = []
        for slot in selection["slots"]:
            modules.append((slot, offsets[kind]))
            offsets[kind] += math.ceil(per_module / 8) if kind in ("DI", "DO") else per_module
        for index, tag in enumerate(group["tags"]):
            slot, offset = modules[index // per_module]
            channel = index % per_module
            if kind in ("DI", "DO"):
                address = f"{PREFIX[kind]}{addressing[BASE[kind]] + offset + channel // 8}.{channel % 8}"
            else:
                address = f"{PREFIX[kind]}{addressing[BASE[kind]] + (offset + channel) * stride}"
            placed[tag] = {"address": address, "slot": slot, "channel": channel, "module": selection["orderCode"]}
    rows = []
    for sig in request.signals:
        tag = sig["tag"]
        where = placed.get(tag, {"address": None, "slot": None, "channel": None, "module": None})
        analog = sig["class"] in ("AI", "AO")
        row: dict[str, Any] = {"tag": tag, "class": sig["class"], **where, "dataType": "REAL" if analog else "BOOL"}
        if analog:
            row["rawTag"] = f"{tag}_Raw"
        for key in ("terminal", "device", "io"):
            if key in links.get(tag, {}):
                row[key] = links[tag][key]
        for key in ("voltage", "current", "range"):
            if key in sig:
                row[key] = sig[key]
        if analog:
            row["scaling"] = {key: sig[key] for key in ("raw", "engineering", "underRange", "overRange", "substitute") if key in sig}
        row["requirements"] = sig["requirements"]
        row["description"] = sig["description"]
        rows.append(row)
    software = []
    bools = [tag for tag in request.software if tag["type"] == "BOOL"]
    for index, tag in enumerate(bools):
        software.append((tag, f"%MX{addressing['memory'] + index // 8}.{index % 8}"))
    first = addressing["memory"] + math.ceil(len(bools) / 8)
    if stride == 2:
        position = first + first % 2
        for tag in (t for t in request.software if t["type"] == "INT"):
            software.append((tag, f"%MW{position}"))
            position += 2
        for tag in (t for t in request.software if t["type"] == "REAL"):
            software.append((tag, f"%MD{position}"))
            position += 4
    else:
        word = math.ceil(first / 2)
        for tag in (t for t in request.software if t["type"] == "INT"):
            software.append((tag, f"%MW{word}"))
            word += 1
        double = math.ceil(word / 2)
        for tag in (t for t in request.software if t["type"] == "REAL"):
            software.append((tag, f"%MD{double}"))
            double += 1
    order = {tag["tag"]: index for index, tag in enumerate(request.software)}
    software.sort(key=lambda entry: order[entry[0]["tag"]])
    tags = []
    for tag, address in software:
        entry = {"tag": tag["tag"], "type": tag["type"], "address": address, "access": tag["access"]}
        for key in ("unit", "range"):
            if key in tag:
                entry[key] = tag[key]
        entry["requirements"] = tag["requirements"]
        entry["description"] = tag["description"]
        tags.append(entry)
    return rows, tags
