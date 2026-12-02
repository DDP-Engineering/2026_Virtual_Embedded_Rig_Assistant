"""report.md of each run, and the review facts (spec REQ-DATA-c32834e3 §6.7).

The review report keeps KiCad's checks apart from facts the agent may use for a functional review: power nets
and the power tree (regulators, their input and output rails and loads), decoupling capacitors per IC power pin,
I2C pull-ups, debug and programming nets with their connectors, pins left unconnected, single-node nets, and
parts without footprint, MPN or datasheet. Facts are read from KiCad's netlist by names and pin types; they
judge nothing. report.md starts with the summary and the findings; the project files and their hashes come last.
"""

from __future__ import annotations

import re
from collections import Counter
from typing import Any

from .netlist import single_node

REVIEW_LIMITS = [
    (
        "The facts below are not a functional review: supplies, logic levels, reset, boot and debug, pull-ups, "
        "decoupling, protection and stress need the circuit's requirements and datasheets."
    ),
    "A net is not sized without its electrical requirements (current, voltage, impedance, return path).",
    (
        "Facts come from net names, reference prefixes (C, R, J, P) and KiCad pin types; a part named or typed "
        "otherwise is not recognised."
    ),
]
SHOWN = 50
_GROUND = re.compile(r"(^|[^A-Z0-9])([ADPSC]?GND[A-Z0-9_]*|VSS[A-Z0-9_]*|0V)$", re.IGNORECASE)
_I2C = re.compile(r"(^|[^A-Z])(I2C\d?_?)?(SDA|SCL)\d*([^A-Z]|$)", re.IGNORECASE)
_DEBUG = re.compile(r"(^|[^A-Z])(SWDIO|SWCLK|SWO|TMS|TCK|TDI|TDO|NRST|RESET|RST|BOOT\d?|UART\d*_?(TX|RX)|TXD|RXD|USB_?D[PM+-])([^A-Z]|$)", re.IGNORECASE)
_NO_PART = re.compile(r"^(#|TP|H\d|MH|FID|LOGO|G\d|NT)", re.IGNORECASE)


def _escape(text: object) -> str:
    return str(text).replace("\\", "\\\\").replace("|", "\\|").replace("\r", " ").replace("\n", " ")


def ground(name: str) -> bool:
    return bool(_GROUND.search(name.split("/")[-1]))


def facts(nets: list[dict[str, Any]], instances: list[dict[str, Any]]) -> dict[str, Any]:
    pins: dict[str, list[tuple[str, dict[str, Any]]]] = {}
    for net in nets:
        for node in net["nodes"]:
            pins.setdefault(node["reference"], []).append((net["name"], node))
    parts: dict[str, dict[str, Any]] = {}
    for item in instances:
        parts.setdefault(item["reference"], item)
    power = sorted(net["name"] for net in nets if any(node.get("pinType") in ("power_in", "power_out") for node in net["nodes"]))
    unconnected = [
        f"{node['reference']}.{node['pin']}"
        for net in nets
        if net["name"].startswith("unconnected-(")
        for node in net["nodes"]
        if node.get("pinType") not in ("no_connect", "free")
    ]

    def other(ref: str, net: str) -> list[str]:
        return [name for name, _ in pins.get(ref, []) if name != net]

    decoupling = []
    for ref in sorted(pins):
        rails = sorted({name for name, node in pins[ref] if node.get("pinType") == "power_in" and not ground(name)})
        for rail in rails:
            caps = sorted(
                {
                    node["reference"]
                    for net in nets
                    if net["name"] == rail
                    for node in net["nodes"]
                    if node["reference"].upper().startswith("C") and any(ground(name) for name in other(node["reference"], rail))
                }
            )
            decoupling.append({"reference": ref, "net": rail, "capacitors": caps})
    i2c = []
    for net in sorted(nets, key=lambda net: net["name"]):
        if _I2C.search(net["name"].split("/")[-1]):
            pullups = sorted(
                {
                    node["reference"]
                    for node in net["nodes"]
                    if node["reference"].upper().startswith("R") and any(name in power and not ground(name) for name in other(node["reference"], net["name"]))
                }
            )
            i2c.append({"net": net["name"], "pullUps": pullups})
    debug = []
    for net in sorted(nets, key=lambda net: net["name"]):
        if _DEBUG.search(net["name"].split("/")[-1]):
            connectors = sorted({node["reference"] for node in net["nodes"] if re.match(r"^(J|P|CN|X)\d", node["reference"], re.IGNORECASE)})
            debug.append({"net": net["name"], "connectors": connectors, "nodes": len(net["nodes"])})
    tree = []
    for ref in sorted(pins):
        inputs = sorted({name for name, node in pins[ref] if node.get("pinType") == "power_in" and not ground(name)})
        outputs = sorted({name for name, node in pins[ref] if node.get("pinType") == "power_out" and not ground(name)})
        if inputs and outputs and set(outputs) - set(inputs):
            rails = []
            for rail in outputs:
                loads = sorted({node["reference"] for net in nets if net["name"] == rail for node in net["nodes"] if node.get("pinType") == "power_in" and node["reference"] != ref})
                rails.append({"net": rail, "loads": loads})
            tree.append({"reference": ref, "value": parts.get(ref, {}).get("value", ""), "inputs": inputs, "outputs": rails})
    placed = [item for ref, item in parts.items() if not item["excludeFromBom"] and not item["dnp"] and not _NO_PART.match(ref)]
    return {
        "powerNets": power,
        "powerTree": tree,
        "decoupling": decoupling,
        "i2c": i2c,
        "debugNets": debug,
        "unconnectedPins": unconnected,
        "singleNodeNets": sorted(net["name"] for net in nets if single_node(net)),
        "withoutFootprint": sorted({item["reference"] for item in instances if not item["footprint"] and not item["excludeFromBoard"]}),
        "withoutMpn": sorted((item["reference"] for item in placed if not item.get("mpn")), key=_natural),
        "withoutDatasheet": sorted((item["reference"] for item in placed if not item.get("datasheet") and re.match(r"^(U|IC)\d", item["reference"], re.IGNORECASE)), key=_natural),
        "dnp": sorted({item["reference"] for item in instances if item["dnp"]}, key=_natural),
    }


def _natural(text: str) -> tuple:
    return tuple((1, int(part), "") if part.isdigit() else (0, 0, part) for part in re.split(r"(\d+)", text))


def _violations(title: str, entries: list[dict[str, Any]]) -> list[str]:
    lines = [f"### {title}", ""]
    if not entries:
        return [*lines, "None.", ""]
    lines += ["| Severity | Type | Where | Objects |", "|---|---|---|---|"]
    for entry in entries[:SHOWN]:
        where = entry.get("sheet", {}).get("path", "")
        objects = "; ".join(f"{item['description']} ({item['x']}, {item['y']})" for item in entry["items"])
        lines.append(f"| {_escape(entry['severity'])} | {_escape(entry['type'])} | {_escape(where)} | {_escape(objects)} |")
    if len(entries) > SHOWN:
        lines.append(f"| ... | {len(entries) - SHOWN} more in result.json (kicad-tool query) | | |")
    return [*lines, ""]


def _types(title: str, check: dict[str, Any]) -> list[str]:
    counted = Counter()
    for entry in [*check.get("violations", []), *check.get("unconnected", []), *check.get("parity", [])]:
        counted[(entry["type"], entry["severity"])] += 1
    if not counted:
        return [f"{title}: no findings.", ""]
    lines = [f"{title} by type:", "", "| Type | Severity | Count |", "|---|---|---|"]
    lines += [f"| {_escape(kind)} | {severity} | {count} |" for (kind, severity), count in counted.most_common()]
    return [*lines, ""]


def _duplicates(found: list[dict[str, Any]] | None) -> list[str]:
    if found is None:
        return []
    text = ", ".join(f"{_escape(item['reference'])} (unit {item['unit']}) x{item['count']}" for item in found[:SHOWN])
    more = f", ... {len(found) - SHOWN} more in result.json" if len(found) > SHOWN else ""
    return [f"Duplicate references (kicad-tool's check, not KiCad's): {text or 'none'}{more}", ""]


def _list(items: list[Any]) -> str:
    shown = ", ".join(f"`{_escape(item)}`" for item in items[:SHOWN])
    return (shown + (f", ... {len(items) - SHOWN} more" if len(items) > SHOWN else "")) or "none"


def _facts(found: dict[str, Any]) -> list[str]:
    lines = ["## Facts for review", ""]
    lines.append(f"- Power nets (a power input or output pin): {_list(found['powerNets'])}")
    for item in found["powerTree"][:SHOWN]:
        rails = "; ".join(f"{rail['net']} -> {len(rail['loads'])} load(s)" for rail in item["outputs"])
        lines.append(f"- Regulator `{_escape(item['reference'])}` ({_escape(item['value'])}): {', '.join(item['inputs'])} -> {rails}")
    gaps = [item["reference"] + " " + item["net"] for item in found["decoupling"] if not item["capacitors"]]
    i2c = [item["net"] + " (pull-ups: " + (", ".join(item["pullUps"]) or "none") + ")" for item in found["i2c"]]
    debug = [item["net"] + " (" + (", ".join(item["connectors"]) or "no connector") + ")" for item in found["debugNets"]]
    lines.append(f"- IC power pins: {len(found['decoupling'])} (part, rail); without a capacitor from the rail to ground: {_list(gaps)}")
    lines.append(f"- I2C nets: {_list(i2c)}")
    lines.append(f"- Debug and programming nets: {_list(debug)}")
    lines.append(f"- Pins left unconnected (KiCad's `unconnected-(...)` nets; ERC says which lack a no-connect flag): {len(found['unconnectedPins'])}")
    for key, title in (("singleNodeNets", "Nets with a single node"), ("withoutFootprint", "Instances without footprint"), ("withoutMpn", "Fitted parts without MPN"), ("withoutDatasheet", "ICs without datasheet"), ("dnp", "Do-not-populate instances")):
        lines.append(f"- {title}: {_list(found[key])}")
    return [*lines, ""]


def _files(document: dict[str, Any]) -> list[str]:
    project = document["project"]
    lines = ["## Project files", "", "| File | Role | SHA-256 |", "|---|---|---|"]
    lines += [f"| `{_escape(item['path'])}` | {item['role']} | `{item['sha256'] or 'not hashed'}` |" for item in project["files"][:500]]
    if len(project["files"]) > 500:
        lines.append(f"| ... | {len(project['files']) - 500} more in result.json | |")
    return [*lines, ""]


def _notes(document: dict[str, Any], extra_limits: list[str]) -> list[str]:
    lines = []
    for key, title in (("warnings", "Warnings"), ("assumptions", "Assumptions")):
        if document.get(key):
            lines += [f"## {title}", "", *[f"- {_escape(text)}" for text in document[key]], ""]
    limits = [*document.get("limits", []), *extra_limits]
    if limits:
        lines += ["## Limits", "", *[f"- {_escape(text)}" for text in limits], ""]
    return lines


def markdown(document: dict[str, Any]) -> str:
    """report.md: summary and findings first, then facts, notes and the project files."""
    summary = document["summary"]
    operation = document["operation"]
    project = document["project"]
    lines = [f"# kicad-tool {operation}: `{project['folder']}/{project['name']}`", ""]
    found = document.get("kicad") or {}
    lines += [f"KiCad {found.get('version', 'not found')}, run `{document['runId']}`, {document['started']} to {document['finished']}. The complete result is in result.json; `kicad-tool query --run {document['runId']}` pages through it.", ""]
    lines += ["## Summary", ""]
    counts = summary.get("counts")
    if counts is not None:
        lines += [f"Counts: `{counts}`", ""]
    if operation == "review-report":
        erc, drc = summary.get("erc"), summary.get("drc")
        lines += ["## KiCad checks", ""]
        if erc is None:
            lines += ["ERC: not run (the project has no schematic).", ""]
        else:
            c = erc["counts"]
            lines += [f"ERC: {c['error']} errors, {c['warning']} warnings, {c['exclusion']} exclusions.", "", *_types("ERC findings", erc), *_violations("ERC violations", erc["violations"]), *_duplicates(erc.get("duplicateReferences"))]
        if drc is None:
            lines += ["DRC: not run (the project has no board).", ""]
        else:
            c = drc["counts"]
            lines += [
                (
                    f"DRC: {c['violations']['error']} errors, {c['violations']['warning']} warnings, {c['violations']['exclusion']} exclusions, "
                    f"{c['unconnected']} unconnected items, {c['parity']} parity differences; zones refilled on the work copy: {'yes' if drc['zonesRefilled'] else 'no'}."
                ),
                "",
                *_types("DRC findings", drc),
                *_violations("DRC violations", drc["violations"]),
                *_violations("Unconnected items", drc["unconnected"]),
            ]
        lines += _facts(summary["facts"])
        lines += _notes(document, REVIEW_LIMITS)
        return "\n".join([*lines, *_files(document)]) + "\n"
    if "violations" in summary:
        lines += [*_types("Findings", summary), *_violations("Violations", summary["violations"])]
    lines += _duplicates(summary.get("duplicateReferences"))
    if "unconnected" in summary:
        lines += _violations("Unconnected items", summary["unconnected"])
    if "checks" in summary:
        lines += ["| Check | Status | Detail |", "|---|---|---|", *[f"| {item['id']} | {item['status']} | {_escape(item['detail'])} |" for item in summary["checks"]], ""]
    if "files" in summary:
        lines += ["| File | Check |", "|---|---|"]
        lines += [f"| `{_escape(item['path'])}` | {item['check']}{(': ' + _escape(item['reason'])) if 'reason' in item else ''} |" for item in summary["files"][:SHOWN]]
        lines.append("")
    if "fileChanges" in summary:
        lines += ["| File | Role | Change |", "|---|---|---|", *[f"| `{_escape(item['file'])}` | {item['role']} | {item['change']} |" for item in summary["fileChanges"][:SHOWN]], ""]
    if "changes" in summary:
        lines += ["| Change | Item | Detail |", "|---|---|---|", *[f"| {item['change']} | {_escape(item['item'])} | {_escape(item.get('detail', ''))} |" for item in summary["changes"][:SHOWN]], ""]
    if "pins" in summary:
        lines += ["| Part | Pin | Name | Type | Net |", "|---|---|---|---|---|", *[f"| {_escape(p['reference'])} | {_escape(p['pin'])} | {_escape(p['name'])} | {_escape(p['type'])} | {_escape(p['net'])} |" for p in summary["pins"][:200]], ""]
    lines += _notes(document, [])
    return "\n".join([*lines, *_files(document)]) + "\n"
