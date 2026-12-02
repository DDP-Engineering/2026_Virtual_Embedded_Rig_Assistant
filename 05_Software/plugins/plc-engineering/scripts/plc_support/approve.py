"""check --run and approve --run on an existing run folder (spec REQ-DATA-24a47b35 sections 5 and 7;
REQ-SEC-c7f4c93c). check replaces only check.json; approve creates only approval.json, recording what the user
stated - never a signature, never on the agent's own judgement. check of a folder of hand-written ST (no
candidate.json) checks its `program/*.st` or `*.st` without a tag table or interlocks and writes nothing."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from . import FORMAT, STATEMENT, plcopen, report, stcheck, workspace
from .jsonfile import load, refused, sha256, write_json

LIMIT = 8 * 1024 * 1024


SOURCE_FILES = 64


def open_run(cwd: Path, spelled: Path, raw: str, design_only: bool = True) -> Path:
    try:
        folder = workspace.confined(cwd, raw, "--run", spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    if not folder.is_dir():
        raise refused("run-format", f"--run '{raw[:120]}' is not a folder.")
    if design_only and not (folder / "candidate.json").is_file():
        raise refused("run-format", f"--run '{raw[:120]}' is not a plc-tool design run folder (no candidate.json).")
    return folder


def _file(folder: Path, relative: str) -> Path:
    path = (folder / relative).resolve()
    if not workspace.inside(folder.resolve(), path) or not path.is_file():
        raise refused("run-format", f"The run folder lists {relative[:120]}, which is not a file inside it.")
    return path


def hashes(folder: Path, files: list[dict[str, Any]]) -> list[dict[str, str]]:
    return [{"path": entry["path"], "sha256": sha256(_file(folder, entry["path"]).read_bytes())} for entry in files]


def run_check(folder: Path) -> dict[str, Any]:
    candidate = load(folder / "candidate.json", "candidate.json", LIMIT, "run-format", "plc-candidate").data
    tags = load(folder / "plc-tags.json", "plc-tags.json", LIMIT, "run-format", "plc-tags").data["tags"]
    request = json.loads((folder / "inputs" / "design-request.json").read_text(encoding="utf-8"))
    interlocks = [entry for entry in request.get("interlocks", []) if isinstance(entry, dict)]
    files = candidate["files"]
    sources = [(entry["path"], _file(folder, entry["path"]).read_text(encoding="utf-8")) for entry in files if entry["path"].endswith(".st")]
    exchange: dict[str, str] | None
    try:
        exchange = plcopen.bodies(_file(folder, "plcopen.xml").read_bytes())
    except Exception:  # noqa: BLE001 - an unreadable exchange file is a finding, not a crash
        exchange = {}
    checked = stcheck.check(sources, tags, interlocks, exchange)
    return {
        "format": FORMAT,
        "kind": "plc-check",
        "statement": checked["statement"],
        "status": checked["status"],
        "checkedAt": report.stamp(),
        "files": hashes(folder, files),
        "counts": checked["counts"],
        "findings": checked["findings"],
    }


def check_handwritten(folder: Path) -> dict[str, Any]:
    """The static check of a folder of hand-written ST: no tag table, no declared interlocks, nothing written."""
    program = folder / "program"
    base = program if program.is_dir() else folder
    paths = sorted(path for path in base.iterdir() if path.suffix.lower() == ".st" and path.is_file())
    if not paths:
        raise refused("run-format", f"{base.name or base} holds no .st file and no candidate.json.")
    if len(paths) > SOURCE_FILES:
        raise refused("run-format", f"{base.name} holds more than {SOURCE_FILES} .st files.")
    prefix = "program/" if base == program else ""
    sources = []
    digests = []
    for path in paths:
        if path.stat().st_size > LIMIT:
            raise refused("run-format", f"{prefix}{path.name} is larger than {LIMIT} bytes.")
        try:
            raw = path.read_bytes()
            sources.append((f"{prefix}{path.name}", raw.decode("utf-8-sig")))
            digests.append({"path": f"{prefix}{path.name}", "sha256": sha256(raw)})
        except UnicodeDecodeError as error:
            raise refused("run-format", f"{prefix}{path.name} is not UTF-8 text.") from error
    checked = stcheck.check(sources, None, [], None)
    return {
        "statement": checked["statement"],
        "status": checked["status"],
        "files": digests,
        "counts": checked["counts"],
        "findings": checked["findings"],
    }


def check(folder: Path) -> dict[str, Any]:
    document = run_check(folder)
    write_json(folder / "check.json", document)
    return document


def approve(folder: Path, by: str, statement: str) -> dict[str, Any]:
    check_doc = load(folder / "check.json", "check.json", LIMIT, "run-format", "plc-check")
    data = check_doc.data
    if data.get("status") != "completed" or data.get("counts", {}).get("errors", 1) != 0:
        raise refused("check-failed", f"The last check is {data.get('status')} with {data.get('counts', {}).get('errors')} error(s); fix the candidate and run check again.")
    candidate = load(folder / "candidate.json", "candidate.json", LIMIT, "run-format", "plc-candidate").data
    current = hashes(folder, candidate["files"])
    if current != data.get("files"):
        changed = [entry["path"] for entry in current if entry not in data.get("files", [])]
        raise refused("candidate-changed", f"Candidate files changed after the last check: {', '.join(changed)[:300]}. Run check again.")
    target = folder / "approval.json"
    if target.exists():
        raise refused("already-approved", "This candidate already has an approval record.")
    document = {
        "format": FORMAT,
        "kind": "plc-approval",
        "by": by,
        "statement": statement,
        "at": report.stamp(),
        "scope": STATEMENT,
        "files": current,
        "trace": candidate["trace"],
        "check": {"sha256": check_doc.sha256, "counts": data["counts"]},
        "note": "A record of what the user stated in VERA; not a signature.",
    }
    try:
        raw = write_json(target, document, exclusive=True)
    except FileExistsError as error:
        raise refused("already-approved", "This candidate already has an approval record.") from error
    return {"path": "approval.json", "sha256": sha256(raw), "files": len(current)}
