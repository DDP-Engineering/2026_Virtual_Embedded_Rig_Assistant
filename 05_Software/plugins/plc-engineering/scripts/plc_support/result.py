"""The electrical result of a design run, kind vera-electrical-result format 1 (spec REQ-DATA-24a47b35 section 8;
REQ-DATA-80951df4). Its input snapshots are the model entities plc-tool read, so VERA marks it stale when one of
them changes."""

from __future__ import annotations

from typing import Any

from . import CHECK_STATEMENT, PLUGIN, STATEMENT, TOOL, VERSION

INPUT_LIMIT = 1000


def build(
    *,
    run_id: str,
    started: str,
    finished: str,
    status: str,
    request: Any,
    model: Any,
    catalog: Any,
    files: list[dict[str, str]],
    criteria: list[dict[str, Any]],
    hardware: dict[str, Any],
    rows: list[dict[str, Any]],
    messages: list[str],
) -> dict[str, Any]:
    inputs = [{"id": entity_id, "snapshot": snapshot} for entity_id, snapshot in model.read.items()]
    if len(inputs) > INPUT_LIMIT:
        messages.append(f"{len(inputs) - INPUT_LIMIT} model entities read beyond the first {INPUT_LIMIT} are not snapshotted; their changes do not mark this result stale.")
        inputs = inputs[:INPUT_LIMIT]
    intermediate = []
    for group in hardware["groups"]:
        kind = group["key"]["class"]
        intermediate.append({"name": f"{kind} signals", "subject": request.plc, "value": group["signals"], "unit": "1"})
        intermediate.append({"name": f"{kind} channels required with spare", "subject": request.plc, "value": group["requiredChannels"], "unit": "1"})
    rows_with_io = [row for row in rows if row.get("io")]
    summary = {
        "columns": ["Tag", "Class", "Address", "Slot/channel", "Terminal", "Device"],
        "rows": [
            {
                "subject": row["io"]["id"],
                "cells": [
                    row["tag"],
                    row["class"],
                    row["address"] or "unallocated",
                    f"{row['slot']}/{row['channel']}" if row["slot"] is not None else "-",
                    (row.get("terminal") or {}).get("ref", "-"),
                    (row.get("device") or {}).get("ref", "-"),
                ],
            }
            for row in rows_with_io[:500]
        ],
    }
    document: dict[str, Any] = {
        "kind": "vera-electrical-result",
        "format": 1,
        "runId": run_id,
        "producer": {"plugin": PLUGIN, "operation": "design", "engine": {"name": TOOL, "version": VERSION}},
        "method": {
            "id": "plc-engineering-design",
            "title": "PLC I/O reconciliation, hardware selection and program candidate",
            "reference": "IEC 61131-3 Structured Text subset; PLCopen TC6 XML 2.01 mapped subset",
        },
        "status": status,
        "preliminary": True,
        "startedAt": started,
        "finishedAt": finished,
        "model": {"path": model.loaded.path, "sha256": model.loaded.sha256},
        "catalog": {"id": catalog.id, "version": catalog.version},
        "inputs": inputs,
        "files": files,
        "assumptions": [
            "Only confirmed catalog values decide; attributes are taken as the item's stated data.",
            f"Response check: input delay or conversion time plus two cycles of {request.hardware['cycleTime']} ms.",
        ],
        "sources": [f"catalog {catalog.id} {catalog.version}"[:200]],
        "conditions": {
            "supplyVoltage": {"value": request.hardware["supplyVoltage"], "unit": "V"},
            "cycleTime": {"value": request.hardware["cycleTime"], "unit": "ms"},
            "spare": {"value": request.hardware["spare"], "unit": "%"},
            "dialect": {"text": request.dialect},
        },
        "intermediate": intermediate,
        "criteria": criteria,
        "limits": [STATEMENT, CHECK_STATEMENT, "PLCopen XML is an exchange format in the mapped subset, not a guarantee of equivalence between environments."],
        "messages": messages,
    }
    if summary["rows"]:
        document["summary"] = summary
    return document
