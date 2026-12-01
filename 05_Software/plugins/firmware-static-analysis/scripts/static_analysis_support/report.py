"""Markdown reports of a run and of a comparison (spec REQ-DATA-4dccfd8a sections 6 and 8)."""

from __future__ import annotations

from typing import Any

STATEMENT = ("A run without findings does not prove the absence of defects: it covers only the analysed units, the "
             "enabled checks and what the engine can model. It makes no MISRA or other conformance claim.")
STATE_TEXT = {
    "completed": "completed - every unit in scope was analysed",
    "incomplete": "incomplete - some units in scope were not analysed (listed below); the result covers only the analysed units",
    "interrupted": "interrupted - the run was stopped, timed out or crashed; the result covers only the units listed as analysed",
    "error": "error - the run could not finish",
}


def _cell(text: Any) -> str:
    return str(text).replace("|", "\\|").replace("\n", " ")[:300]


def run_markdown(m: dict[str, Any]) -> str:
    s = m.get("summary") or {}
    c = m.get("configuration") or {}
    e = m.get("engine") or {}
    lines = [f"# Static analysis {m.get('runId')}", "",
             f"- State: **{m.get('state')}** ({STATE_TEXT.get(str(m.get('state')), '')})",
             f"- Verdict: **{m.get('verdict')}** ({s.get('active', 0)} active findings, {s.get('suppressed', 0)} suppressed)",
             "- Engines: " + ", ".join(f"{x['name']} {x['version']}" for x in (m.get("engines") or [{"name": "clang-tidy", "version": e.get("version")}]))
             + f" (helper {e.get('helper')}, {e.get('platform')})",
             f"- Profile: {c.get('profile')}{' + ' + c['checks'] if c.get('checks') else ''}; {len(c.get('enabledChecks') or [])} checks enabled",
             f"- Configuration: {c.get('label') or 'unnamed'}; defines {', '.join(c.get('defines') or []) or 'none'}",
             f"- Units: {s.get('inScope', 0)} in scope of {s.get('entries', 0)} entries; {s.get('analyzed', 0)} analysed, "
             f"{s.get('failed', 0)} failed, {s.get('timeout', 0)} timed out, {s.get('unsupported', 0)} unsupported, {s.get('limit', 0)} over the limit",
             ""]
    if m.get("inputs", {}).get("baseline"):
        lines.insert(-1, f"- Baseline: {m['inputs']['baseline'].get('runId')} - {s.get('new', 0)} new, {s.get('existing', 0)} existing, {s.get('fixed', 0)} fixed")
    not_analysed = [u for u in m.get("units") or [] if u["status"] not in ("analyzed", "skipped")]
    if not_analysed:
        lines += ["## Units not analysed", "", "| Unit | File | Status | Reason | First error |", "|---|---|---|---|---|"]
        for u in not_analysed[:200]:
            first = (u.get("errors") or [{}])[0].get("message", "")
            lines.append(f"| {u['id']} | {_cell(u['file'])} | {u['status']} | {u.get('reason', '')} | {_cell(first)} |")
        lines.append("")
    skipped = s.get("skipped") or {}
    if skipped:
        lines += ["Skipped by scope: " + ", ".join(f"{k} {v}" for k, v in sorted(skipped.items())), ""]
    findings = m.get("findings") or []
    lines += ["## Findings", ""]
    if not findings:
        lines += ["No findings in the analysed units.", ""]
    for level in ("high", "medium", "low"):
        group = [f for f in findings if f["severity"] == level]
        if not group:
            continue
        lines += [f"### {level.capitalize()} ({len(group)})", "", "| Check | Location | Message | Baseline | Suppressed | Fingerprint |", "|---|---|---|---|---|---|"]
        for f in group[:500]:
            lines.append(f"| {f['check']} | {_cell(f['file'])}:{f['line']}:{f['column']} | {_cell(f['message'])} | {f.get('baseline', '')} | "
                         f"{_cell(f['suppressed']['reason']) if f.get('suppressed') else ''} | {f['fingerprint'][:12]} |")
        lines.append("")
    if m.get("fixed"):
        lines += ["## Fixed since the baseline", ""] + [f"- {f['check']} {f['file']}:{f['line']} {_cell(f.get('message', ''))}" for f in m["fixed"][:200]] + [""]
    lines += ["## Suppressions", "", f"- Suppressions file: {s.get('suppressed', 0)} findings suppressed (listed above with their reason).",
              f"- Inline NOLINT comments applied by clang-tidy: {s.get('nolint', 0)} warnings.",
              f"- Diagnostics located outside the project: {s.get('outsideProject', 0)} (not listed).", ""]
    if m.get("findingsTruncated"):
        lines += [f"The finding list stops at {m.get('limits', {}).get('findings')} findings.", ""]
    lines += ["## Scope of this result", "", STATEMENT, ""]
    return "\n".join(lines)


def comparison_markdown(c: dict[str, Any]) -> str:
    f = c["findings"]
    lines = [f"# Static analysis comparison {c['base']['runId']} -> {c['head']['runId']}", "",
             f"- New: {len(f['new'])}, fixed: {len(f['fixed'])}, unknown: {len(f.get('unknown') or [])}, unchanged: {len(f['unchanged'])}, suppressed: {len(f['suppressed'])}",
             "- Unknown: absent from the head run, but a unit that saw the finding was not analysed there or its check is no longer enabled.", ""]
    for warning in c.get("warnings") or []:
        lines.append(f"- Warning: {warning}")
    d = c["differences"]
    lines += ["", "## Differences", "",
              f"- Engine: {d['engine']['base']} -> {d['engine']['head']}",
              f"- Profile: {d['profile']['base']} -> {d['profile']['head']}",
              f"- Checks added: {', '.join(d['checks']['added']) or 'none'}; removed: {', '.join(d['checks']['removed']) or 'none'}",
              f"- Defines added: {', '.join(d['defines']['added']) or 'none'}; removed: {', '.join(d['defines']['removed']) or 'none'}", ""]
    if d["units"]:
        lines += ["| Unit file | Base | Head |", "|---|---|---|"] + [f"| {_cell(u['file'])} | {u['base']} | {u['head']} |" for u in d["units"][:200]] + [""]
    for name in ("new", "fixed", "unknown"):
        if f.get(name):
            lines += [f"## {name.capitalize()}", ""] + [f"- {x['check']} {x['file']}:{x['line']} {_cell(x.get('message', ''))}" for x in f[name][:300]] + [""]
    lines += [STATEMENT, ""]
    return "\n".join(lines)
