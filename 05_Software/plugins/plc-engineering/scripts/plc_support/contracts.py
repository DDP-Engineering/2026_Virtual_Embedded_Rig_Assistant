"""The output contracts the later PLC, HMI and commissioning plugins read (spec REQ-DATA-24a47b35 section 3;
REQ-FUNC-4545289b): plc-io-list, plc-tags (JSON and CSV), commissioning-io-list and the candidate trace."""

from __future__ import annotations

import csv
import io
from typing import Any

from . import FORMAT, PLUGIN, STATEMENT
from .model import Model

COMMISSIONING_KINDS = {"sensor": "sensor", "actuator": "actuator", "device": "device", "motor": "motor", "protection": "device", "load": "other", "terminal": "terminal"}


def io_list(model: Model, request: Any, rows: list[dict[str, Any]], software: list[dict[str, Any]], unused: list[dict[str, str]], scaling: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "format": FORMAT,
        "kind": "plc-io-list",
        "name": request.name,
        "plc": model.label(request.plc),
        "rows": rows,
        "software": software,
        "unusedModelIo": unused,
        "scaling": scaling,
    }


def tags(program: Any, rows: list[dict[str, Any]], software: list[dict[str, Any]], request: Any) -> dict[str, Any]:
    classes: dict[str, str] = {}
    requirements: dict[str, list[str]] = {}
    for row in rows:
        classes[row["tag"]] = row["class"]
        requirements[row["tag"]] = row["requirements"]
        if "rawTag" in row:
            classes[row["rawTag"]] = row["class"]
            requirements[row["rawTag"]] = row["requirements"]
    for tag in software:
        classes[tag["tag"]] = "SW"
        requirements[tag["tag"]] = tag["requirements"]
    entries = []
    for variable in program.globals:
        entries.append({
            "name": variable["name"],
            "type": variable["type"],
            "address": variable["address"],
            "scope": "global",
            "class": classes.get(variable["name"], "status"),
            "requirements": requirements.get(variable["name"], []),
            "comment": variable["comment"],
        })
    return {"format": FORMAT, "kind": "plc-tags", "name": request.name, "tags": entries}


def tags_csv(document: dict[str, Any]) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(["name", "type", "address", "class", "requirements", "comment"])
    for tag in document["tags"]:
        writer.writerow([tag["name"], tag["type"], tag["address"] or "", tag["class"], " ".join(tag["requirements"]), tag["comment"]])
    return buffer.getvalue().encode("utf-8")


def _ref(model: Model, entity_id: str) -> str:
    ref = model.ref(entity_id)
    return ref if len(ref) <= 32 else entity_id[:32]


def commissioning(model: Model, request: Any, run_id: str, rows: list[dict[str, Any]], software: list[dict[str, Any]]) -> dict[str, Any]:
    """The io list contract of the commissioning plugin, written from the I/O list (source plugin plc-engineering)."""
    objects: dict[str, dict[str, Any]] = {}

    def add(entity_id: str) -> str:
        entity = model.objects.get(entity_id) or {}
        ref = _ref(model, entity_id)
        if ref not in objects:
            objects[ref] = {"ref": ref, "id": entity_id, "kind": COMMISSIONING_KINDS.get(entity.get("type", ""), "other"), "description": str(entity.get("name") or "")[:200]}
        return ref

    plc = add(request.plc)
    entries = []
    signals = {sig["tag"]: sig for sig in request.signals}
    for row in rows:
        entry: dict[str, Any] = {"tag": row["tag"], "signal": row["class"], "object": add(row["device"]["id"]) if row.get("device") else plc}
        if row.get("terminal"):
            entry["terminal"] = add(row["terminal"]["id"])
        if row["address"]:
            entry["plc"] = row["address"]
        sig = signals[row["tag"]]
        if row["class"] in ("AI", "AO"):
            entry["unit"] = sig["engineering"]["unit"]
            entry["range"] = [sig["engineering"]["min"], sig["engineering"]["max"]]
        entries.append(entry)
    for tag in software:
        entry = {"tag": tag["tag"], "signal": "SW", "object": plc, "plc": tag["address"]}
        for key in ("unit", "range"):
            if key in tag:
                entry[key] = tag[key]
        entries.append(entry)
    return {
        "format": 1,
        "kind": "commissioning-io-list",
        "source": {"plugin": PLUGIN, "document": request.name[:64], "revision": run_id[:32]},
        "objects": list(objects.values()),
        "io": entries,
    }


def trace(request: Any, program: Any) -> tuple[list[dict[str, Any]], list[str]]:
    entries = []
    untraced = []
    for requirement, text in request.requirements.items():
        entry = {
            "requirement": requirement,
            "text": text,
            "signals": [sig["tag"] for sig in request.signals if requirement in sig["requirements"]],
            "software": [tag["tag"] for tag in request.software if requirement in tag["requirements"]],
            "functions": [function["id"] for function in request.functions if requirement in function["requirements"]],
            "interlocks": [interlock["id"] for interlock in request.interlocks if requirement in interlock["requirements"]],
            "pous": [pou.name for pou in program.pous if requirement in pou.requirements],
        }
        if not (entry["signals"] or entry["software"] or entry["functions"] or entry["interlocks"]):
            untraced.append(requirement)
        entries.append(entry)
    return entries, untraced


def candidate(files: list[dict[str, str]], entries: list[dict[str, Any]], untraced: list[str]) -> dict[str, Any]:
    return {"format": FORMAT, "kind": "plc-candidate", "statement": STATEMENT, "files": files, "trace": entries, "untraced": untraced}
