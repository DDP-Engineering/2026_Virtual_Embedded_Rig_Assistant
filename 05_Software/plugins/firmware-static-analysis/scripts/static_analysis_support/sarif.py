"""SARIF 2.1.0 for a run manifest (spec REQ-DATA-4dccfd8a section 4.3)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

LEVEL = {"high": "error", "medium": "warning", "low": "note"}


def help_uri(check: str) -> str:
    if check.startswith("cppcheck:"):
        return "https://cppcheck.sourceforge.io/manual.html"
    if check.startswith("clang-analyzer-"):
        return "https://clang.llvm.org/docs/analyzer/checkers.html"
    if check.startswith("clang-diagnostic-"):
        return "https://clang.llvm.org/docs/DiagnosticsReference.html"
    group, _, name = check.partition("-")
    return f"https://clang.llvm.org/extra/clang-tidy/checks/{group}/{name}.html"


def _location(file: str, line: int, column: int, snippet: str | None = None) -> dict[str, Any]:
    region: dict[str, Any] = {"startLine": max(line, 1), "startColumn": max(column, 1)}
    if snippet:
        region["snippet"] = {"text": snippet}
    return {"physicalLocation": {"artifactLocation": {"uri": file, "uriBaseId": "PROJECTROOT"}, "region": region}}


def document(manifest: dict[str, Any], project: Path) -> dict[str, Any]:
    """One SARIF run per engine of the analysis."""
    engines = manifest.get("engines") or [{"name": "clang-tidy", "version": (manifest.get("engine") or {}).get("version")}]
    runs = [_run(manifest, project, e["name"], e.get("version"), [f for f in manifest.get("findings") or [] if f.get("engine", "clang-tidy") == e["name"]])
            for e in engines]
    return {"$schema": "https://json.schemastore.org/sarif-2.1.0.json", "version": "2.1.0", "runs": runs}


def _run(manifest: dict[str, Any], project: Path, name: str, version: str | None, findings: list[dict[str, Any]]) -> dict[str, Any]:
    rules = sorted({f["check"] for f in findings})
    results = []
    for f in findings:
        result: dict[str, Any] = {
            "ruleId": f["check"], "ruleIndex": rules.index(f["check"]), "level": LEVEL.get(f["severity"], "note"),
            "message": {"text": f["message"]}, "locations": [_location(f["file"], f["line"], f["column"], f.get("snippet"))],
            "partialFingerprints": {"veraFingerprint/v1": f["fingerprint"]},
            "properties": {"severity": f["severity"], "units": f.get("units", []), "sourceSha256": f.get("sourceSha256")},
        }
        if f.get("notes"):
            steps = [{"location": {**_location(n["file"], n["line"], n["column"]), "message": {"text": n["message"]}}} for n in f["notes"]]
            steps.append({"location": {**_location(f["file"], f["line"], f["column"]), "message": {"text": f["message"]}}})
            result["codeFlows"] = [{"threadFlows": [{"locations": steps}]}]
        if f.get("baseline"):
            result["baselineState"] = "new" if f["baseline"] == "new" else "unchanged"
        if f.get("suppressed"):
            result["suppressions"] = [{"kind": "external", "justification": f["suppressed"]["reason"]}]
        results.append(result)
    notifications = [{"level": "error", "message": {"text": f"{u['file']}: {u['status']}" + (f" ({u['reason']})" if u.get("reason") else "")},
                      "locations": [_location(u["file"], 1, 1)]}
                     for u in manifest.get("units") or [] if u["status"] not in ("analyzed", "skipped")]
    uri = "https://clang.llvm.org/extra/clang-tidy/" if name == "clang-tidy" else "https://cppcheck.sourceforge.io/"
    return {
            "tool": {"driver": {"name": name, "version": version, "informationUri": uri,
                                "rules": [{"id": r, "helpUri": help_uri(r)} for r in rules]}},
            "originalUriBaseIds": {"PROJECTROOT": {"uri": project.as_uri() + "/"}},
            "artifacts": [{"location": {"uri": s["file"], "uriBaseId": "PROJECTROOT"}, "hashes": {"sha-256": s["sha256"]}}
                          for s in manifest.get("sources") or [] if s.get("sha256")],
            "invocations": [{"executionSuccessful": manifest.get("state") == "completed", "toolExecutionNotifications": notifications}],
            "results": results,
            "properties": {"state": manifest.get("state"), "verdict": manifest.get("verdict"), "runId": manifest.get("runId")},
    }
