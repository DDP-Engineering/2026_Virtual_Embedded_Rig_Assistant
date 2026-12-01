"""Reports: Markdown for clippy runs, comparisons and fuzzing runs, and SARIF 2.1.0 for clippy runs (spec
REQ-DATA-47799708 sections 4 to 6)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

STATEMENT = ("A run without findings does not prove the absence of defects: it covers only the analysed packages, the "
             "enabled lints and what clippy can see. It makes no conformance claim.")
FUZZ_STATEMENT = "No crash within a budget certifies nothing about the crate: fuzzing explores only the inputs it reached."
STATE_TEXT = {
    "completed": "completed - every package in scope was analysed",
    "incomplete": "incomplete - some packages were not analysed (listed below); the result covers only the analysed ones",
    "interrupted": "interrupted - the run was stopped, timed out or crashed",
    "error": "error - the run could not finish",
}
SARIF_LEVEL = {"high": "error", "medium": "warning", "low": "note"}


def _cell(text: Any) -> str:
    return str(text).replace("|", "\\|").replace("\n", " ")[:300]


def run_markdown(m: dict[str, Any]) -> str:
    s = m.get("summary") or {}
    c = m.get("configuration") or {}
    t = m.get("tools") or {}
    lines = [f"# Rust clippy {m.get('runId')}", "",
             f"- State: **{m.get('state')}** ({STATE_TEXT.get(str(m.get('state')), '')})",
             f"- Verdict: **{m.get('verdict')}** ({s.get('active', 0)} active findings, {s.get('suppressed', 0)} suppressed)",
             f"- Tools: cargo {t.get('cargo')}, clippy {t.get('clippy')}, rustc {t.get('rustc')} (helper {t.get('helper')})",
             f"- Profile: {c.get('profile')}; lint arguments {' '.join(c.get('lintArguments') or [])}",
             f"- Target: {c.get('target') or 'host'}; package {c.get('package') or 'all in scope'}; features {c.get('features') or 'default'}",
             f"- Packages: {s.get('analyzed', 0)} analysed, {s.get('failed', 0)} failed", ""]
    if (m.get("inputs") or {}).get("baseline"):
        lines.insert(-1, f"- Baseline: {m['inputs']['baseline'].get('runId')} - {s.get('new', 0)} new, {s.get('existing', 0)} existing, {s.get('fixed', 0)} fixed")
    failed = [u for u in m.get("units") or [] if u["status"] != "analyzed"]
    if failed:
        lines += ["## Packages not analysed", "", "| Package | Reason |", "|---|---|"] + [f"| {_cell(u['name'])} | {u.get('reason', '')} |" for u in failed] + [""]
    if m.get("errors"):
        lines += ["## Compile errors", ""] + [f"- {_cell(e.get('package'))} {_cell(e.get('file', ''))}:{e.get('line', '')} {_cell(e['message'])}"
                                              for e in m["errors"][:100]] + [""]
    if m.get("error"):
        lines += [f"Error: {_cell(m['error'])}", ""]
    listed = m.get("findings") or []
    lines += ["## Findings", ""]
    if not listed:
        lines += ["No findings in the analysed packages.", ""]
    for level in ("high", "medium", "low"):
        group = [f for f in listed if f["severity"] == level]
        if group:
            lines += [f"### {level.capitalize()} ({len(group)})", "", "| Lint | Location | Message | Baseline | Suppressed | Fix | Fingerprint |",
                      "|---|---|---|---|---|---|---|"]
            for f in group[:500]:
                lines.append(f"| {f['check']} | {_cell(f['file'])}:{f['line']}:{f['column']} | {_cell(f['message'])} | {f.get('baseline', '')} | "
                             f"{_cell(f['suppressed']['reason']) if f.get('suppressed') else ''} | {'yes' if f.get('fix') else ''} | {f['fingerprint'][:12]} |")
            lines.append("")
    if m.get("fixed"):
        lines += ["## Fixed since the baseline", ""] + [f"- {f['check']} {f['file']}:{f['line']} {_cell(f.get('message', ''))}" for f in m["fixed"][:200]] + [""]
    lines += [f"Diagnostics located outside the project: {s.get('outsideProject', 0)} (not listed).", "", "## Scope of this result", "", STATEMENT, ""]
    return "\n".join(lines)


def comparison_markdown(c: dict[str, Any]) -> str:
    f = c["findings"]
    d = c["differences"]
    lines = [f"# Rust clippy comparison {c['base']['runId']} -> {c['head']['runId']}", "",
             f"- New: {len(f['new'])}, fixed: {len(f['fixed'])}, unknown: {len(f['unknown'])}, unchanged: {len(f['unchanged'])}, suppressed: {len(f['suppressed'])}",
             "- Unknown: absent from the head run, but a package that saw the finding was not analysed there or a lint argument was removed.",
             f"- Tools: {d['tools']['base']} -> {d['tools']['head']}; profile {d['profile']['base']} -> {d['profile']['head']}", ""]
    lines += [f"- Warning: {w}" for w in c.get("warnings") or []]
    for name in ("new", "fixed", "unknown"):
        if f.get(name):
            lines += ["", f"## {name.capitalize()}", ""] + [f"- {x['check']} {x['file']}:{x['line']} {_cell(x.get('message', ''))}" for x in f[name][:300]]
    lines += ["", STATEMENT, ""]
    return "\n".join(lines)


def fuzz_markdown(kind: str, d: dict[str, Any]) -> str:
    lines = [f"# Rust fuzzing {kind} {d.get('runId')}", "", f"- State: **{d.get('state')}**" + (f", verdict **{d['verdict']}**" if d.get("verdict") else ""),
             f"- Target: {d.get('target')} in {d.get('fuzzFolder')}"]
    if d.get("outcome"):
        lines.append(f"- Outcome: {d['outcome']}")
    if d.get("budget"):
        b = d["budget"]
        lines.append(f"- Budget: {b['seconds']} s, {b['inputTimeout']} s per input, {b['rssMb']} MB, inputs up to {b['maxLen']} bytes")
    if d.get("toolchain"):
        lines.append(f"- Toolchain: {json.dumps(d['toolchain'])}")
    if d.get("stats"):
        lines.append(f"- Stats: {json.dumps(d['stats'])}")
    for f in d.get("findings") or ([d["finding"]] if d.get("finding") else []):
        lines += ["", f"## {f['type']} ({f['class']})", "", f"- {_cell(f['summary'])}"]
        if f.get("panic"):
            p = f["panic"]
            lines.append(f"- Panic at {p.get('file')}:{p.get('line')}:{p.get('column')}: {_cell(p.get('message', ''))}")
        if f.get("artifact"):
            lines.append(f"- Input: {f['artifact']['file']} ({f['artifact']['bytes']} bytes, sha256 {f['artifact']['sha256']})")
        if f.get("reproduce"):
            lines.append(f"- Reproduce: `{f['reproduce']}`")
    if d.get("error"):
        lines += ["", f"Error: {d['error']}"]
    lines += ["", FUZZ_STATEMENT, ""]
    return "\n".join(lines)


def _location(file: str, line: int, column: int, snippet: str | None = None) -> dict[str, Any]:
    region: dict[str, Any] = {"startLine": max(line, 1), "startColumn": max(column, 1)}
    if snippet:
        region["snippet"] = {"text": snippet}
    return {"physicalLocation": {"artifactLocation": {"uri": file, "uriBaseId": "PROJECTROOT"}, "region": region}}


def help_uri(check: str) -> str:
    if check.startswith("clippy::"):
        return f"https://rust-lang.github.io/rust-clippy/master/index.html#{check.split('::', 1)[1]}"
    return "https://doc.rust-lang.org/rustc/lints/listing/index.html"


def sarif(m: dict[str, Any], project: Path) -> dict[str, Any]:
    listed = m.get("findings") or []
    rules = sorted({f["check"] for f in listed})
    results = []
    for f in listed:
        result: dict[str, Any] = {
            "ruleId": f["check"], "ruleIndex": rules.index(f["check"]), "level": SARIF_LEVEL.get(f["severity"], "note"),
            "message": {"text": f["message"]}, "locations": [_location(f["file"], f["line"], f["column"], f.get("snippet"))],
            "partialFingerprints": {"veraFingerprint/v1": f["fingerprint"]},
            "properties": {"severity": f["severity"], "packages": f.get("units", []), "sourceSha256": f.get("sourceSha256"), "fix": f.get("fix", False)},
        }
        if f.get("notes"):
            result["relatedLocations"] = [{**_location(n["file"], n["line"], n["column"]), "message": {"text": n["message"]}} for n in f["notes"]]
        if f.get("baseline"):
            result["baselineState"] = "new" if f["baseline"] == "new" else "unchanged"
        if f.get("suppressed"):
            result["suppressions"] = [{"kind": "external", "justification": f["suppressed"]["reason"]}]
        results.append(result)
    notifications = [{"level": "error", "message": {"text": f"{u['name']}: {u['status']} ({u.get('reason', '')})"}}
                     for u in m.get("units") or [] if u["status"] != "analyzed"]
    run = {"tool": {"driver": {"name": "clippy", "version": (m.get("tools") or {}).get("clippy"), "informationUri": "https://doc.rust-lang.org/clippy/",
                               "rules": [{"id": r, "helpUri": help_uri(r)} for r in rules]}},
           "originalUriBaseIds": {"PROJECTROOT": {"uri": project.as_uri() + "/"}},
           "artifacts": [{"location": {"uri": s["file"], "uriBaseId": "PROJECTROOT"}, "hashes": {"sha-256": s["sha256"]}}
                         for s in (m.get("inputs") or {}).get("sources") or []],
           "invocations": [{"executionSuccessful": m.get("state") == "completed", "toolExecutionNotifications": notifications}],
           "results": results, "properties": {"state": m.get("state"), "verdict": m.get("verdict"), "runId": m.get("runId")}}
    return {"$schema": "https://json.schemastore.org/sarif-2.1.0.json", "version": "2.1.0", "runs": [run]}
