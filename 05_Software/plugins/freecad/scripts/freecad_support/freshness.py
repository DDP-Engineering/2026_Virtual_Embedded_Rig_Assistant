from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

from . import workspace
from .request import Problem, Refused


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def check(cwd: Path, spelled: Path, raw: str) -> dict[str, Any]:
    try:
        folder = workspace.confined(cwd, raw, "--run", spelled)
        result = workspace.regular_file(cwd, str(folder / "result.json"), "--run", spelled)
        document = json.loads(result.read_text(encoding="utf-8"))
    except (workspace.PathRefused, OSError, ValueError) as error:
        raise Refused([Problem("run", "--run", f"{raw[:120]} holds no readable freecad-tool result.json.")]) from error
    if not isinstance(document, dict) or document.get("kind") != "freecad-result" or document.get("format") != 1:
        raise Refused([Problem("run", "--run", f"{raw[:120]} is not a freecad-tool run folder.")])
    entries = [dict(s) for s in document.get("sources") or [] if isinstance(s, dict)]
    origin = document.get("request") or {}
    if isinstance(origin, dict) and origin.get("origin") == "file" and origin.get("path"):
        entries.append({"path": origin["path"], "role": "request", "sha256": origin.get("sha256")})
    changed = []
    entries = list({(entry.get("path"), entry.get("role")): entry for entry in entries}.values())
    for entry in entries:
        try:
            path = workspace.regular_file(cwd, str(entry.get("path", "")), "source", spelled)
            reason = None if sha256(path) == entry.get("sha256") else "changed"
        except workspace.PathRefused:
            reason = "missing"
        if reason:
            changed.append({"path": entry.get("path"), "role": entry.get("role"), "reason": reason})
    return {"run": workspace.relative(cwd, folder), "operation": document.get("operation"), "runId": document.get("runId"),
            "status": "stale" if changed else "current", "sources": len(entries), "changed": changed}
