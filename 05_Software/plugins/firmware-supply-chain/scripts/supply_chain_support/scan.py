"""The vulnerability database and scan results (spec REQ-DATA-fdc4b47f sections 3 and 6)."""

from __future__ import annotations

import json
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import unquote

SEVERITIES = ["negligible", "low", "medium", "high", "critical"]


def status(grype: list[str], cwd: Path, env: dict[str, str]) -> dict[str, Any]:
    """`grype db status -o json` as {present, valid, schemaVersion, built, checksum, path, ageDays}."""
    config = cwd / "status-config.yaml"
    config.write_text("# Written by supply-chain.\nquiet: false\n", encoding="utf-8", newline="\n")
    try:
        done = subprocess.run([*grype, "db", "status", "-o", "json", "-c", str(config)], cwd=cwd, env=env, capture_output=True, timeout=120, check=False,
                              stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as error:
        return {"present": False, "valid": False, "error": f"grype db status failed: {type(error).__name__}"}
    text = done.stdout.decode("utf-8", errors="replace")
    try:
        document = json.loads(text[text.index("{"):]) if "{" in text else None
    except (ValueError, json.JSONDecodeError):
        document = None
    if done.returncode != 0 or not isinstance(document, dict) or not document.get("built"):
        detail = (done.stderr.decode("utf-8", errors="replace").strip() or text.strip())[-300:]
        return {"present": False, "valid": False, "error": detail or "no database"}
    built = str(document.get("built"))
    checksum = None
    found = re.search(r"checksum=([^&]+)", str(document.get("from") or ""))
    if found:
        checksum = unquote(found.group(1))
    out = {"present": True, "valid": bool(document.get("valid")), "schemaVersion": document.get("schemaVersion"), "built": built,
           "checksum": checksum, "from": document.get("from"), "path": document.get("path")}
    try:
        moment = datetime.fromisoformat(built.replace("Z", "+00:00"))
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)  # Grype writes UTC; a bare time is read as UTC
        out["ageDays"] = round((datetime.now(timezone.utc) - moment).total_seconds() / 86400, 2)
    except (TypeError, ValueError):
        out["ageDays"] = None
    return out


def matches(document: dict[str, Any]) -> list[dict[str, Any]]:
    out = []
    for m in document.get("matches") or []:
        if not isinstance(m, dict):
            continue
        v = m.get("vulnerability") if isinstance(m.get("vulnerability"), dict) else {}
        a = m.get("artifact") if isinstance(m.get("artifact"), dict) else {}
        details = [d for d in m.get("matchDetails") or [] if isinstance(d, dict)]
        kind = str(details[0].get("type")) if details else "unknown"
        fix = v.get("fix") if isinstance(v.get("fix"), dict) else {}
        out.append({
            "vulnerability": {"id": v.get("id"), "severity": str(v.get("severity") or "Unknown").lower(), "dataSource": v.get("dataSource"),
                              "namespace": v.get("namespace"), "urls": (v.get("urls") or [])[:10],
                              "cvss": [{"version": c.get("version"), "vector": c.get("vector"),
                                        "baseScore": c["metrics"].get("baseScore") if isinstance(c.get("metrics"), dict) else None}
                                       for c in v.get("cvss") or [] if isinstance(c, dict)][:4],
                              "fix": {"state": fix.get("state"), "versions": fix.get("versions") or []}},
            "related": [{"id": str(r.get("id")), "urls": (r.get("urls") or [])[:5]} for r in m.get("relatedVulnerabilities") or []
                        if isinstance(r, dict) and r.get("id")][:10],
            "artifact": {"name": a.get("name"), "version": a.get("version"), "type": a.get("type"), "purl": a.get("purl"),
                         "cpes": a.get("cpes") or []},
            "matchType": kind, "confidence": "cpe-triage" if kind == "cpe-match" else "package",
            "searchedBy": details[0].get("searchedBy") if details else None,
        })
    out.sort(key=lambda x: (-SEVERITIES.index(x["vulnerability"]["severity"]) if x["vulnerability"]["severity"] in SEVERITIES else 1,
                            str(x["artifact"]["name"]), str(x["vulnerability"]["id"])))
    return out


def verdict(found: list[dict[str, Any]], fail_on: str, stale: bool) -> str:
    threshold = SEVERITIES.index(fail_on)
    if any(m["vulnerability"]["severity"] in SEVERITIES and SEVERITIES.index(m["vulnerability"]["severity"]) >= threshold for m in found):
        return "fail"
    return "unknown" if stale else "pass"


def summary(found: list[dict[str, Any]], components: int, not_matchable: int) -> dict[str, Any]:
    by_sev: dict[str, int] = {}
    by_type: dict[str, int] = {}
    for m in found:
        by_sev[m["vulnerability"]["severity"]] = by_sev.get(m["vulnerability"]["severity"], 0) + 1
        by_type[m["matchType"]] = by_type.get(m["matchType"], 0) + 1
    return {"matches": len(found), "vulnerabilities": len({m["vulnerability"]["id"] for m in found}), "bySeverity": by_sev, "byMatchType": by_type,
            "components": components, "notMatchable": not_matchable}
