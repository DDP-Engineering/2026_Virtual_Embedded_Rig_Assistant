"""Findings of a clippy run: fingerprints, fix candidates, suppressions, baseline, state and verdict (spec
REQ-DATA-47799708 sections 4 and 5, as firmware-static-analysis)."""

from __future__ import annotations

import fnmatch
import hashlib
import itertools
import json
import os
from pathlib import Path
from typing import Any

from . import workspace
from .errors import refuse

FINDINGS_LIMIT = 20_000
NOTES_LIMIT = 64
MESSAGE_LIMIT = 2000
SNIPPET_LIMIT = 200
SUPPRESSIONS_LIMIT = 5000
SUPPRESSIONS_KIND = "vera-rust-clippy-suppressions"


class Sources:
    """File bytes, read once, for lines and hashes."""

    def __init__(self) -> None:
        self._data: dict[str, bytes | None] = {}

    def data(self, path: Path) -> bytes | None:
        key = os.path.normcase(str(path))
        if key not in self._data:
            try:
                self._data[key] = path.read_bytes()
            except OSError:
                self._data[key] = None
        return self._data[key]

    def line(self, path: Path, number: int) -> str:
        data = self.data(path)
        if data is None or number < 1:
            return ""
        lines = data.split(b"\n")
        return lines[number - 1].decode("utf-8", errors="replace").rstrip("\r") if number <= len(lines) else ""

    def sha256(self, path: Path) -> str | None:
        data = self.data(path)
        return hashlib.sha256(data).hexdigest() if data is not None else None


def ordered(stored: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Findings sorted by place, each with a fingerprint over lint, file, line text and message (a repeat gets #n)."""
    seen: dict[str, int] = {}
    out = []
    for finding in sorted(stored, key=lambda f: (f["file"], f["line"], f["column"], f["check"])):
        finding = {**finding, "units": list(finding["units"]), "notes": list(finding["notes"])}
        base = "\0".join((finding["check"], finding["file"], finding.pop("_line_text"), finding["message"]))
        fingerprint = hashlib.sha256(base.encode("utf-8")).hexdigest()[:32]
        seen[fingerprint] = seen.get(fingerprint, 0) + 1
        finding["fingerprint"] = fingerprint if seen[fingerprint] == 1 else f"{fingerprint}#{seen[fingerprint]}"
        out.append(finding)
    return out


def public(finding: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in finding.items() if not k.startswith("_")}


def candidates(listed: list[dict[str, Any]], project: Path, sources: Sources, inside) -> list[dict[str, Any]]:  # type: ignore[no-untyped-def]
    """Whole-line edit blocks per finding and file, with the file's hash at analysis time."""
    out: list[dict[str, Any]] = []
    for finding in listed:
        replacements = finding.get("_replacements") or []
        by_file: dict[str, list[dict[str, Any]]] = {}
        for r in replacements:
            if r["path"] is None or not inside(r["path"]):
                continue
            by_file.setdefault(str(r["path"]), []).append(r)
        for raw_path, items in by_file.items():
            path = Path(raw_path)
            data = sources.data(path)
            if data is None or any(r["offset"] < 0 or r["length"] < 0 or r["offset"] + r["length"] > len(data) for r in items):
                continue
            items = sorted({(r["offset"], r["length"], r["text"]): r for r in items}.values(), key=lambda r: r["offset"])
            if any(a["offset"] + a["length"] > b["offset"] for a, b in itertools.pairwise(items)):
                continue  # overlapping suggestions: not one candidate
            blocks: list[list[int]] = []
            for r in items:
                start = data.rfind(b"\n", 0, r["offset"]) + 1
                stop = data.find(b"\n", r["offset"] + r["length"])
                stop = len(data) if stop < 0 else stop + 1
                if blocks and start <= blocks[-1][1]:
                    blocks[-1][1] = max(blocks[-1][1], stop)
                else:
                    blocks.append([start, stop])
            edits = []
            for start, stop in blocks:
                new = data[start:stop]
                within = [r for r in items if start <= r["offset"] < stop or r["offset"] == stop == len(data)]  # an insertion at the end of the file
                for r in sorted(within, key=lambda r: r["offset"], reverse=True):
                    at = r["offset"] - start
                    new = new[:at] + r["text"].encode("utf-8") + new[at + r["length"]:]
                edits.append({"startLine": data.count(b"\n", 0, start) + 1, "endLine": data.count(b"\n", 0, max(start, stop - 1)) + 1,
                              "oldText": data[start:stop].decode("utf-8", errors="replace"), "newText": new.decode("utf-8", errors="replace")})
            out.append({"fingerprint": finding["fingerprint"], "check": finding["check"], "file": workspace.relative(project, path),
                        "baseSha256": hashlib.sha256(data).hexdigest(), "edits": edits})
    return out


def load_suppressions(path: Path) -> list[dict[str, Any]]:
    try:
        document = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise refuse("suppressions", f"The suppressions file cannot be read as JSON: {type(error).__name__}.") from error
    if not isinstance(document, dict) or document.get("format") != 1 or document.get("kind") != SUPPRESSIONS_KIND:
        raise refuse("suppressions", f"A suppressions file is {{format: 1, kind: {SUPPRESSIONS_KIND}, entries: [...]}}.")
    entries = document.get("entries")
    if not isinstance(entries, list) or len(entries) > SUPPRESSIONS_LIMIT:
        raise refuse("suppressions", f"entries must be a list of at most {SUPPRESSIONS_LIMIT} suppressions.")
    out = []
    for index, entry in enumerate(entries):
        reason = entry.get("reason") if isinstance(entry, dict) else None
        if not isinstance(reason, str) or not 1 <= len(reason.strip()) <= 500:
            raise refuse("suppressions", f"Suppression {index + 1} needs a reason of 1-500 characters.")
        if isinstance(entry.get("fingerprint"), str):
            out.append({"fingerprint": entry["fingerprint"], "reason": reason.strip()})
        elif isinstance(entry.get("check"), str):
            path_glob = entry.get("path")
            if path_glob is not None and not isinstance(path_glob, str):
                raise refuse("suppressions", f"Suppression {index + 1}: path must be a glob text.")
            out.append({"check": entry["check"], "path": path_glob, "reason": reason.strip()})
        else:
            raise refuse("suppressions", f"Suppression {index + 1} needs a fingerprint or a check.")
    return out


def suppress(listed: list[dict[str, Any]], rules: list[dict[str, Any]]) -> None:
    for finding in listed:
        for rule in rules:
            if "fingerprint" in rule:
                hit = rule["fingerprint"] == finding["fingerprint"]
            else:
                hit = fnmatch.fnmatchcase(finding["check"], rule["check"]) and (
                    rule["path"] is None or fnmatch.fnmatchcase(finding["file"], rule["path"]))
            if hit:
                finding["suppressed"] = {"reason": rule["reason"], "source": "suppressions-file"}
                break


def _levels(arguments: list[str]) -> dict[str, str]:
    """Each lint's level after the arguments (the last flag wins)."""
    return {arguments[i + 1]: arguments[i] for i in range(0, len(arguments) - 1, 2)}


def lints_kept(base: list[str], head: list[str]) -> bool:
    """Whether the head run still reports every lint the base run reported and allows nothing new (an allowed or
    removed lint fixes nothing)."""
    b, h = _levels(base), _levels(head)
    reported = all(h.get(lint) in ("-W", "-D") for lint, flag in b.items() if flag in ("-W", "-D"))
    allowed = all(b.get(lint) == "-A" for lint, flag in h.items() if flag == "-A")
    return reported and allowed


def apply_baseline(listed: list[dict[str, Any]], baseline: dict[str, Any], analyzed: set[str], same_lints: bool) -> list[dict[str, Any]]:
    """Mark new/existing; return the baseline findings that are gone while every package that saw them was analysed now
    with no lint argument removed."""
    previous = {f.get("fingerprint"): f for f in baseline.get("findings") or [] if isinstance(f, dict)}
    current = {f["fingerprint"] for f in listed}
    for finding in listed:
        finding["baseline"] = "existing" if finding["fingerprint"] in previous else "new"
    fixed = []
    if not same_lints:
        return fixed
    for fingerprint, old in previous.items():
        units = old.get("units") or []
        if fingerprint not in current and units and all(u in analyzed for u in units):
            fixed.append({k: old.get(k) for k in ("fingerprint", "check", "file", "line", "message")})
    return fixed


def state_and_verdict(units: list[dict[str, Any]], active: int) -> tuple[str, str]:
    analyzed = sum(1 for u in units if u["status"] == "analyzed")
    state = "completed" if units and analyzed == len(units) else "incomplete"
    if active:
        return state, "fail"
    if analyzed == 0:
        return state, "not-evaluated"
    return state, "pass" if state == "completed" else "unknown"


def exit_code(state: str, verdict: str) -> int:
    if state != "completed":
        return 3
    return {"pass": 0, "fail": 1}.get(verdict, 3)
