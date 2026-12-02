"""test-results.json, junit.xml and report.md of a judged run (spec REQ-DATA-1c345177 section 7; REQ-FUNC-ec001af1,
REQ-FUNC-634190e1)."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from typing import Any

from . import FORMAT

TIME_TEXT = {
    "simulated-scan": "Times are simulated scan time (scans x cycle); measuredMs is the host time the simulation took.",
    "runtime-wall-clock": "Times are measured by the backend host's clock while the runtime ran; they are not the PLC task clock.",
}


def document(judged: dict[str, Any], prepared: dict[str, Any], observations: dict[str, Any], prepared_path: str, observations_ref: dict[str, Any]) -> dict[str, Any]:
    backend = observations["backend"]
    return {
        "format": FORMAT,
        "kind": "plc-test-results",
        "name": prepared["name"],
        "status": judged["status"],
        "counts": judged["counts"],
        "backend": {key: backend[key] for key in ("name", "version", "timeModel", "target", "deviceName", "build") if key in backend},
        "timeModel": backend["timeModel"],
        "timeNote": TIME_TEXT[backend["timeModel"]],
        "statement": str(backend.get("statement") or "")[:500],
        "prepared": {"path": prepared_path, "sha256": observations["prepared"]["sha256"]},
        "application": {key: prepared["application"][key] for key in ("path", "name", "sha256", "ioSha256")},
        "observations": observations_ref,
        "scenarios": judged["scenarios"],
        "traceability": judged["traceability"],
        "untested": judged["untested"],
    }


def _text(value: Any) -> str:
    return "" if value is None else str(value)


def junit(results: dict[str, Any]) -> bytes:
    counts = results["counts"]
    total_seconds = sum(float(item.get("measuredMs") or 0) for item in results["scenarios"]) / 1000
    suites = ET.Element("testsuites")
    for key, value in (("name", "plc-testing"), ("tests", len(results["scenarios"])), ("failures", counts["failed"]), ("errors", counts["incomplete"]), ("skipped", counts["skipped"]), ("time", f"{total_seconds:.3f}")):
        suites.set(key, str(value))
    suite = ET.SubElement(suites, "testsuite")
    for key, value in (("name", results["name"]), ("tests", len(results["scenarios"])), ("failures", counts["failed"]), ("errors", counts["incomplete"]), ("skipped", counts["skipped"]), ("time", f"{total_seconds:.3f}")):
        suite.set(key, str(value))
    properties = ET.SubElement(suite, "properties")
    for key, value in (
        ("backend", results["backend"]["name"]),
        ("timeModel", results["timeModel"]),
        ("statement", results["statement"]),
        ("applicationSha256", results["application"]["sha256"]),
        ("ioSha256", results["application"]["ioSha256"]),
        ("preparedSha256", results["prepared"]["sha256"]),
    ):
        ET.SubElement(properties, "property", {"name": key, "value": _text(value)})
    for item in results["scenarios"]:
        case = ET.SubElement(suite, "testcase", {"classname": f"plc-testing.{results['backend']['name']}", "name": f"{item['id']}: {item['title']}", "time": f"{float(item.get('measuredMs') or 0) / 1000:.3f}"})
        case_properties = ET.SubElement(case, "properties")
        ET.SubElement(case_properties, "property", {"name": "requirements", "value": ", ".join(item["requirements"])})
        if item.get("simulatedMs") is not None:
            ET.SubElement(case_properties, "property", {"name": "simulatedMs", "value": _text(item["simulatedMs"])})
        if item["verdict"] == "failed":
            failure = item["failure"]
            node = ET.SubElement(case, "failure", {"type": "assertion", "message": failure["message"]})
            node.text = f"step {failure['step']}: {failure['tag']} expected {failure['expected']}, observed {failure['observed']} at simulatedMs {failure.get('simulatedMs')}, measuredMs {failure.get('measuredMs')}"
        elif item["verdict"] == "skipped":
            ET.SubElement(case, "skipped", {"message": item.get("reason", "skipped")})
        elif item["verdict"] == "incomplete":
            ET.SubElement(case, "error", {"type": "incomplete", "message": item.get("reason", "incomplete")})
    ET.indent(suites)
    return b'<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(suites, encoding="utf-8") + b"\n"


def _cell(value: Any) -> str:
    return _text(value).replace("|", "\\|").replace("\n", " ")


def markdown(results: dict[str, Any]) -> str:
    counts = results["counts"]
    lines = [f"# PLC test run: {_cell(results['name'])}", "", results["statement"], "", results["timeNote"], ""]
    lines.append(f"- Status: **{results['status']}**: {counts['passed']} passed, {counts['failed']} failed, {counts['skipped']} skipped, {counts['incomplete']} incomplete")
    lines.append(f"- Backend: {results['backend']['name']} {_cell(results['backend'].get('version'))}, time model {results['timeModel']}")
    lines.append(f"- Application: `{results['application']['path']}` program sha256 `{results['application']['sha256']}`, io sha256 `{results['application']['ioSha256']}`")
    lines.append(f"- Prepared plan: `{results['prepared']['path']}` sha256 `{results['prepared']['sha256']}`")
    lines += ["", "## Scenarios", "", "| Scenario | Requirements | Verdict | Detail |", "|---|---|---|---|"]
    for item in results["scenarios"]:
        detail = item.get("failure", {}).get("message") if item["verdict"] == "failed" else item.get("reason", "")
        lines.append(f"| {_cell(item['id'])} | {', '.join(item['requirements'])} | {item['verdict']} | {_cell(detail)} |")
    failures = [item for item in results["scenarios"] if item["verdict"] == "failed"]
    if failures:
        lines += ["", "## Failures", ""]
        for item in failures:
            failure = item["failure"]
            lines.append(f"- {item['id']}, step {failure['step']}: {failure['tag']} expected `{failure['expected']}`, observed `{failure['observed']}` (simulatedMs {failure.get('simulatedMs')}, measuredMs {failure.get('measuredMs')})")
    lines += ["", "## Requirement trace", "", "| Requirement | Scenarios | Verdict |", "|---|---|---|"]
    for entry in results["traceability"]:
        lines.append(f"| {_cell(entry['requirement'])} | {', '.join(entry['scenarios'])} | {entry['verdict']} |")
    if results["untested"]:
        lines += ["", f"Requirements no scenario names (not-tested): {', '.join(results['untested'])}."]
    return "\n".join(lines).rstrip() + "\n"
