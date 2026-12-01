"""Markdown reports of supply-chain runs (spec REQ-DATA-fdc4b47f section 8)."""

from __future__ import annotations

from typing import Any

SCOPE = ("An SBOM covers only what the catalogers read: firmware binaries without package metadata, vendored sources "
         "and version ranges are not inventoried. A vulnerability match is a finding to triage against the firmware's "
         "configuration, never proof of exploitability; no match is not proof of absence.")


def _cell(text: Any) -> str:
    return str(text if text is not None else "").replace("|", "\\|").replace("\n", " ")[:200]


def generate_markdown(m: dict[str, Any]) -> str:
    c = m.get("coverage") or {}
    lines = [f"# SBOM {m.get('runId')}", "", f"- State: **{m.get('state')}**", f"- Syft {m.get('tools', {}).get('syft')}, helper {m.get('tools', {}).get('helper')}",
             f"- Source: {m.get('source', {}).get('path')} ({m.get('source', {}).get('type')})",
             f"- Components: {len(m.get('components') or [])}; ecosystems: " + ", ".join(f"{k} {v}" for k, v in sorted((c.get("ecosystems") or {}).items())), ""]
    if m.get("error"):
        lines += [f"Error: {_cell(m['error'])}", ""]
    lines += ["## Components", "", "| Name | Version | Type | purl | Found by |", "|---|---|---|---|---|"]
    lines += [f"| {_cell(x['name'])} | {_cell(x['version'])} | {_cell(x['type'])} | {_cell(x['purl'])} | {_cell(x['foundBy'])} |" for x in (m.get("components") or [])[:1000]]
    lines += ["", "## Not inventoried", ""]
    for item in c.get("notInventoried") or []:
        lines.append(f"- {item['path']}: {item['reason']}")
    for item in c.get("binaries") or []:
        lines.append(f"- {item['path']} ({item['format']}): {item['note']}")
    for error in c.get("errors") or []:
        lines.append(f"- Error: {_cell(error)}")
    if not (c.get("notInventoried") or c.get("binaries") or c.get("errors")):
        lines.append("Nothing found that the catalogers skip.")
    lines += ["", "## Scope", "", SCOPE, ""]
    return "\n".join(lines)


def scan_markdown(s: dict[str, Any]) -> str:
    d = s.get("database") or {}
    lines = [f"# Vulnerability scan {s.get('runId')}", "", f"- State: **{s.get('state')}**, verdict **{s.get('verdict')}** (fail on {s.get('failOn')} and above)",
             f"- Grype {s.get('tools', {}).get('grype')}; database schema {d.get('schemaVersion')}, built {d.get('built')}, checksum {d.get('checksum')}",
             f"- Database age {d.get('ageDays')} days" + (f" - **stale** (limit {d.get('maxAgeDays')} days): no pass is possible" if d.get("stale") else ""),
             f"- SBOM: {s.get('sbom', {}).get('file')} ({s.get('sbom', {}).get('format')}, sha256 {s.get('sbom', {}).get('sha256')})", ""]
    lines += ["## Matches", "", "| Severity | Vulnerability | Related | Component | Match | Fix |", "|---|---|---|---|---|---|"]
    for m in (s.get("matches") or [])[:1000]:
        fix = m["vulnerability"]["fix"]
        lines.append(f"| {m['vulnerability']['severity']} | {m['vulnerability']['id']} | {', '.join(r['id'] for r in m['related'])} | "
                     f"{_cell(m['artifact']['name'])} {_cell(m['artifact']['version'])} | {m['matchType']} ({m['confidence']}) | "
                     f"{fix.get('state')} {', '.join(fix.get('versions') or [])} |")
    if s.get("notMatchable"):
        lines += ["", "Components with neither purl nor CPE (not matchable): " + ", ".join(f"{x['name']} {x['version']}" for x in s["notMatchable"][:100])]
    lines += ["", "`cpe-match` (cpe-triage) matches were found by product name and version only: confirm the component really is that product.",
              "", "## Scope", "", SCOPE, ""]
    return "\n".join(lines)


def comparison_markdown(c: dict[str, Any]) -> str:
    lines = [f"# SBOM comparison {c['runId']}", "", f"- Base: {c['base']['file']} ({c['base']['format']} {c['base']['specVersion']}, sha256 {c['base']['sha256']})",
             f"- Head: {c['head']['file']} ({c['head']['format']} {c['head']['specVersion']}, sha256 {c['head']['sha256']})",
             f"- Added {len(c['added'])}, removed {len(c['removed'])}, version changed {len(c['versionChanged'])}, licence changed {len(c['licenseChanged'])}, unchanged {c['unchanged']}", ""]
    for name, title in (("added", "Added"), ("removed", "Removed")):
        if c[name]:
            lines += [f"## {title}", ""] + [f"- {_cell(x['name'])} {_cell(', '.join(x['versions']))} ({_cell(x['key'])})" for x in c[name][:500]] + [""]
    if c["versionChanged"]:
        lines += ["## Version changed", ""] + [f"- {_cell(x['key'])}: {', '.join(x['base']) or 'none'} -> {', '.join(x['head']) or 'none'}" for x in c["versionChanged"][:500]] + [""]
    if c["licenseChanged"]:
        lines += ["## Licence changed", ""] + [f"- {_cell(x['key'])}: {', '.join(x['base']) or 'none'} -> {', '.join(x['head']) or 'none'}" for x in c["licenseChanged"][:500]] + [""]
    return "\n".join(lines)
