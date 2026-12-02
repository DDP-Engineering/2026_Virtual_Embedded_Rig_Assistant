"""design: request -> reconciliation -> hardware -> allocation -> ST -> check -> PLCopen -> contracts -> result,
computed in memory, then written into one exclusively created run folder with result.json last (spec
REQ-DATA-24a47b35 sections 2-8)."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from . import analog, contracts, hardware as hardware_selection, plcopen, report, request as requests, result, stcheck, workspace
from .allocate import allocate
from .catalog import open_catalog
from .jsonfile import load, refused, sha256, write_bytes, write_json
from .model import check_references, open_model
from .program import generate
from .reconcile import reconcile


def _file(cwd: Path, spelled: Path, raw: str, option: str, code: str) -> tuple[Path, str]:
    try:
        file = workspace.regular_file(cwd, raw, option, spelled)
    except workspace.PathRefused as error:
        raise refused(code, str(error)) from error
    return file, workspace.relative(cwd, file)


def design(cwd: Path, spelled: Path, request_path: str, model_path: str, results_dir: str, run_id: str | None, started: str) -> dict[str, Any]:
    file, shown = _file(cwd, spelled, request_path, "--request", "request-format")
    request = requests.parse(load(file, shown, requests.REQUEST_LIMIT, "request-format", "vera-plc-design"))
    model_file, model_shown = _file(cwd, spelled, model_path, "--model", "model-format")
    model = open_model(model_file, model_shown)
    check_references(model, request)
    catalog_file, catalog_shown = _file(cwd, spelled, request.hardware["catalog"], "hardware.catalog", "catalog-format")
    catalog = open_catalog(cwd, catalog_file, catalog_shown)
    try:
        results = workspace.results_directory(cwd, results_dir, spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    run_id = run_id or report.new_run_id()
    folder = results / run_id
    if folder.exists():
        raise refused("run-exists", f"The run folder {workspace.relative(cwd, folder)} already exists; choose another --run-id.")

    criteria, links, unused = reconcile(model, request)
    hardware = hardware_selection.select(catalog, request)
    criteria += hardware_selection.criteria(hardware, request.plc)
    rows, software = allocate(request, hardware, links)
    scaling = [analog.table(sig) for sig in request.signals if sig["class"] == "AI"]
    program = generate(request, rows, software)
    tags = contracts.tags(program, rows, software, request)
    created = report.stamp()
    exchange_model = plcopen.from_program(program, request.name, request.hardware["cycleTime"])
    xml = plcopen.export(exchange_model, created)
    sources = [(path, text) for path, text in program.files.items()]
    checked = stcheck.check(sources, tags["tags"], request.interlocks, plcopen.bodies(xml))
    trace, untraced = contracts.trace(request, program)
    for entry in trace:
        traced = entry["requirement"] not in untraced
        criteria.append({
            "id": "requirement-traced",
            "title": f"{entry['requirement']} is served by a signal, tag, function or interlock",
            "verdict": "pass" if traced else "fail",
            "note": entry["text"][:1000],
        })
    criteria.append({
        "id": "static-check",
        "title": "Static check of the ST candidate within the parser subset",
        "verdict": "pass" if checked["counts"]["errors"] == 0 and checked["status"] == "completed" else ("fail" if checked["counts"]["errors"] else "unknown"),
        "note": f"{checked['counts']['errors']} errors, {checked['counts']['warnings']} warnings, {checked['counts']['unparsed']} unparsed. Not vendor compilation; does not validate safety functions.",
    })
    unmet = [group for group in hardware["groups"] if group["selection"] is None]
    incomplete = bool(unmet) or hardware["cpu"]["selection"] is None or (hardware["supply"] is not None and hardware["supply"]["selection"] is None) or checked["status"] != "completed"
    status = "incomplete" if incomplete else "completed"
    messages = [f"Catalog {catalog.id}: {warning}" for warning in catalog.warnings]
    messages += [f"No eligible {group['key']['class']} module; its signals have no address." for group in unmet]

    documents: dict[str, bytes] = {}
    io_document = contracts.io_list(model, request, rows, software, unused, scaling)
    hardware_document = {"format": 1, "kind": "plc-hardware", **{key: value for key, value in hardware.items() if key != "warnings"}, "warnings": hardware["warnings"]}
    commissioning_document = contracts.commissioning(model, request, run_id, rows, software)

    def as_json(document: Any) -> bytes:
        import json

        return (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

    documents["plc-io-list.json"] = as_json(io_document)
    documents["plc-hardware.json"] = as_json(hardware_document)
    documents["plc-tags.json"] = as_json(tags)
    documents["plc-tags.csv"] = contracts.tags_csv(tags)
    for path, text in program.files.items():
        documents[path] = text.encode("utf-8")
    documents["plcopen.xml"] = xml
    documents["commissioning-io-list.json"] = as_json(commissioning_document)
    candidate_files = [{"path": path, "sha256": sha256(data)} for path, data in documents.items()]
    candidate = contracts.candidate(candidate_files, trace, untraced)
    check_document = {
        "format": 1,
        "kind": "plc-check",
        "statement": checked["statement"],
        "status": checked["status"],
        "checkedAt": created,
        "files": candidate_files,
        "counts": checked["counts"],
        "findings": checked["findings"],
    }
    summary = {
        "name": request.name,
        "runId": run_id,
        "status": status,
        "model": {"path": model.loaded.path, "sha256": model.loaded.sha256},
        "catalog": catalog.stamp(),
        "dialect": request.dialect,
        "check": check_document,
        "rows": rows,
        "software": software,
        "slots": hardware["slots"],
        "cpu": hardware["cpu"],
        "supply": hardware["supply"],
        "groups": hardware["groups"],
        "scaling": scaling,
        "criteria": criteria,
        "trace": trace,
    }
    finished = report.stamp()
    electrical = result.build(
        run_id=run_id, started=started, finished=finished, status=status, request=request, model=model, catalog=catalog,
        files=[{"path": shown, "sha256": request.loaded.sha256}, {"path": catalog.loaded.path, "sha256": catalog.loaded.sha256}],
        criteria=criteria, hardware=hardware, rows=rows, messages=messages,
    )

    results.mkdir(parents=True, exist_ok=True)
    if not workspace.allowed_output(cwd, results):
        raise refused("path", "--results-dir resolves outside the working directory or into .vera.")
    try:
        folder.mkdir()
    except FileExistsError as error:
        raise refused("run-exists", f"The run folder {workspace.relative(cwd, folder)} already exists; choose another --run-id.") from error
    try:
        (folder / "inputs").mkdir()
        (folder / "program").mkdir()
        write_bytes(folder / "inputs" / "design-request.json", request.loaded.raw, exclusive=True)
        for path, data in documents.items():
            write_bytes(folder / path, data, exclusive=True)
        write_json(folder / "candidate.json", candidate, exclusive=True)
        write_json(folder / "check.json", check_document, exclusive=True)
        write_bytes(folder / "report.md", report.markdown(summary).encode("utf-8"), exclusive=True)
        write_json(folder / "result.json", electrical, exclusive=True)
    except OSError as error:
        # The folder exists but is incomplete (no result.json): name it, never remove it.
        raise RuntimeError(f"writing {workspace.relative(cwd, folder)} failed after it was created; it has no result.json: {error}") from error

    counts = {verdict: sum(1 for c in criteria if c["verdict"] == verdict) for verdict in ("pass", "fail", "unknown", "not-evaluated")}
    return {
        "run": {"id": run_id, "path": workspace.relative(cwd, folder)},
        "resultStatus": status,
        "criteria": counts,
        "failing": [{key: c.get(key) for key in ("id", "subject", "verdict", "note")} for c in criteria if c["verdict"] in ("fail", "unknown")],
        "hardware": {
            "cpu": hardware["cpu"]["selection"]["orderCode"] if hardware["cpu"]["selection"] else None,
            "supply": (hardware["supply"]["selection"] or {}).get("orderCode") if hardware["supply"] else None,
            "modules": [
                {"class": g["key"]["class"], "orderCode": g["selection"]["orderCode"] if g["selection"] else None, "modules": g["selection"]["modules"] if g["selection"] else 0, "requiredChannels": g["requiredChannels"]}
                for g in hardware["groups"]
            ],
        },
        "check": {"status": checked["status"], "counts": checked["counts"]},
        "untraced": untraced,
        "files": ["inputs/design-request.json", *documents, "candidate.json", "check.json", "report.md", "result.json"],
        "statement": candidate["statement"],
        "messages": messages,
    }


__all__ = ["design", "os"]
