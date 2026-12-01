"""Findings: positions, fingerprints, deduplication across units, suppressions, baseline and fix candidates
(spec REQ-DATA-4dccfd8a sections 4.2, 4.4, 5 and 7)."""

from __future__ import annotations

import fnmatch
import hashlib
import json
import os
from pathlib import Path
from typing import Any

from . import workspace
from .compdb import glob_match
from .errors import refuse

FINDINGS_LIMIT = 20_000
NOTES_LIMIT = 64
MESSAGE_LIMIT = 2000
SNIPPET_LIMIT = 200
SUPPRESSIONS_LIMIT = 5000


def severity(check: str) -> str:
    if check.startswith("clang-analyzer-"):
        return "high"
    if check.startswith(("bugprone-", "cert-", "clang-diagnostic-")):
        return "medium"
    return "low"


class Sources:
    """File bytes, read once, for offsets -> line/column and hashes."""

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

    def position(self, path: Path, offset: int) -> tuple[int, int, str]:
        data = self.data(path)
        if data is None or offset < 0 or offset > len(data):
            return 0, 0, ""
        start = data.rfind(b"\n", 0, offset) + 1
        end = data.find(b"\n", offset)
        line_text = data[start: end if end >= 0 else len(data)].decode("utf-8", errors="replace").rstrip("\r")
        return data.count(b"\n", 0, offset) + 1, offset - start + 1, line_text

    def line(self, path: Path, number: int) -> str:
        data = self.data(path)
        if data is None or number < 1:
            return ""
        lines = data.split(b"\n")
        return lines[number - 1].decode("utf-8", errors="replace").rstrip("\r") if number <= len(lines) else ""

    def sha256(self, path: Path) -> str | None:
        data = self.data(path)
        return hashlib.sha256(data).hexdigest() if data is not None else None


def _path(raw: Any, directory: str) -> Path | None:
    if not isinstance(raw, str) or not raw:
        return None
    path = Path(raw)
    return Path(os.path.normpath(path if path.is_absolute() else Path(directory) / path))


class Collector:
    def __init__(self, project: Path):
        self.project = project
        self.sources = Sources()
        self.by_key: dict[tuple[Any, ...], dict[str, Any]] = {}
        self.replacements: dict[tuple[Any, ...], list[dict[str, Any]]] = {}
        self.outside = 0
        self.truncated = False

    def inside(self, path: Path) -> bool:
        try:
            return workspace.inside(Path(os.path.realpath(self.project)), Path(os.path.realpath(path)))
        except (OSError, ValueError):
            return False

    def add(self, diagnostic: dict[str, Any], directory: str, unit_file: str) -> None:
        message = diagnostic.get("DiagnosticMessage") or {}
        check = str(diagnostic.get("DiagnosticName") or "unknown")
        path = _path(message.get("FilePath"), directory)
        if path is None or not self.inside(path):
            self.outside += 1
            return
        try:
            offset = int(message.get("FileOffset") or 0)
        except (TypeError, ValueError):
            offset = 0
        line, column, line_text = self.sources.position(path, offset)
        shown = workspace.relative(self.project, path)
        text = str(message.get("Message") or "")[:MESSAGE_LIMIT]
        key = (check, shown, line, column, text)
        existing = self.by_key.get(key)
        if existing is not None:
            if unit_file not in existing["units"]:
                existing["units"].append(unit_file)
            return
        if len(self.by_key) >= FINDINGS_LIMIT:
            self.truncated = True
            return
        notes: list[dict[str, Any]] = []
        for note in diagnostic.get("Notes") or []:
            if not isinstance(note, dict):
                continue
            note_path = _path(note.get("FilePath"), directory)
            try:
                note_offset = int(note.get("FileOffset") or 0)
            except (TypeError, ValueError):
                note_offset = 0
            note_message = str(note.get("Message") or "")[:MESSAGE_LIMIT]
            if note_path is None:
                continue
            n_line, n_column, _ = self.sources.position(note_path, note_offset)
            shown_note = workspace.relative(self.project, note_path)
            if (shown_note, n_line, n_column, note_message) == (shown, line, column, text):
                continue  # the analyzer repeats the diagnostic as its last path step
            notes.append({"file": shown_note, "line": n_line, "column": n_column, "message": note_message})
            if len(notes) >= NOTES_LIMIT:
                break
        finding = {"fingerprint": "", "engine": "clang-tidy", "check": check, "severity": severity(check), "level": str(diagnostic.get("Level") or "Warning").lower(),
                   "message": text, "file": shown, "line": line, "column": column, "sourceSha256": self.sources.sha256(path),
                   "snippet": line_text.strip()[:SNIPPET_LIMIT], "notes": notes, "units": [unit_file], "fix": False,
                   "_path": str(path), "_line_text": line_text.strip()}
        replacements = []
        for r in message.get("Replacements") or []:
            try:
                replacements.append({"path": _path(r.get("FilePath"), directory), "offset": int(r.get("Offset") or 0),
                                     "length": int(r.get("Length") or 0), "text": str(r.get("ReplacementText") or "")})
            except (AttributeError, TypeError, ValueError):
                continue  # an unusable replacement is no fix candidate; the finding stays
        if replacements:
            finding["fix"] = True
            self.replacements[key] = replacements
        self.by_key[key] = finding

    def add_located(self, engine: str, check: str, level: str, severity_: str, message: str, locations: list[tuple[str, int, int, Any]],
                    directory: str, unit_file: str, cwe: int | None = None) -> None:
        """A finding an engine reports by file, line and column (cppcheck); the first location is the finding, the
        others are its notes."""
        path = _path(locations[0][0], directory)
        if path is None or not self.inside(path):
            self.outside += 1
            return
        line, column = locations[0][1], locations[0][2]
        shown = workspace.relative(self.project, path)
        text = message[:MESSAGE_LIMIT]
        key = (check, shown, line, column, text)
        existing = self.by_key.get(key)
        if existing is not None:
            if unit_file not in existing["units"]:
                existing["units"].append(unit_file)
            return
        if len(self.by_key) >= FINDINGS_LIMIT:
            self.truncated = True
            return
        notes = []
        for file, n_line, n_column, info in locations[1:NOTES_LIMIT + 1]:
            note_path = _path(file, directory)
            if note_path is not None:
                notes.append({"file": workspace.relative(self.project, note_path), "line": n_line, "column": n_column, "message": str(info or text)[:MESSAGE_LIMIT]})
        line_text = self.sources.line(path, line)
        finding = {"fingerprint": "", "engine": engine, "check": check, "severity": severity_, "level": level, "message": text, "file": shown,
                   "line": line, "column": column, "sourceSha256": self.sources.sha256(path), "snippet": line_text.strip()[:SNIPPET_LIMIT],
                   "notes": notes, "units": [unit_file], "fix": False, "_path": str(path), "_line_text": line_text.strip()}
        if cwe is not None:
            finding["cwe"] = cwe
        self.by_key[key] = finding

    def findings(self) -> list[dict[str, Any]]:
        ordered = sorted(self.by_key.items(), key=lambda kv: (kv[1]["file"], kv[1]["line"], kv[1]["column"], kv[1]["check"]))
        seen: dict[str, int] = {}
        out = []
        for key, stored in ordered:
            finding = {**stored, "units": list(stored["units"]), "notes": list(stored["notes"])}
            base = "\0".join((finding["check"], finding["file"], finding.pop("_line_text"), finding["message"]))
            fingerprint = hashlib.sha256(base.encode("utf-8")).hexdigest()[:32]
            seen[fingerprint] = seen.get(fingerprint, 0) + 1
            finding["fingerprint"] = fingerprint if seen[fingerprint] == 1 else f"{fingerprint}#{seen[fingerprint]}"
            finding["_key"] = key
            out.append(finding)
        return out

    def candidates(self, findings: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Whole-line edit blocks per finding and file, with the file's hash at analysis time."""
        out: list[dict[str, Any]] = []
        for finding in findings:
            replacements = self.replacements.get(finding["_key"])
            if not replacements:
                continue
            by_file: dict[str, list[dict[str, Any]]] = {}
            for r in replacements:
                if r["path"] is None or not self.inside(r["path"]):
                    continue
                by_file.setdefault(str(r["path"]), []).append(r)
            for raw_path, items in by_file.items():
                path = Path(raw_path)
                data = self.sources.data(path)
                if data is None or any(r["offset"] < 0 or r["offset"] + r["length"] > len(data) for r in items):
                    continue
                items.sort(key=lambda r: r["offset"])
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
                    for r in sorted((r for r in items if start <= r["offset"] < stop), key=lambda r: r["offset"], reverse=True):
                        at = r["offset"] - start
                        new = new[:at] + r["text"].encode("utf-8") + new[at + r["length"]:]
                    edits.append({"startLine": data.count(b"\n", 0, start) + 1, "endLine": data.count(b"\n", 0, max(start, stop - 1)) + 1,
                                  "oldText": data[start:stop].decode("utf-8", errors="replace"), "newText": new.decode("utf-8", errors="replace")})
                out.append({"fingerprint": finding["fingerprint"], "check": finding["check"], "file": workspace.relative(self.project, path),
                            "baseSha256": hashlib.sha256(data).hexdigest(), "edits": edits})
        return out


def load_suppressions(path: Path) -> list[dict[str, Any]]:
    try:
        document = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise refuse("suppressions", f"The suppressions file cannot be read as JSON: {type(error).__name__}.") from error
    if not isinstance(document, dict) or document.get("format") != 1 or document.get("kind") != "vera-static-analysis-suppressions":
        raise refuse("suppressions", "A suppressions file is {format: 1, kind: vera-static-analysis-suppressions, entries: [...]}.")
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


def suppress(findings: list[dict[str, Any]], rules: list[dict[str, Any]]) -> None:
    for finding in findings:
        for rule in rules:
            if "fingerprint" in rule:
                hit = rule["fingerprint"] == finding["fingerprint"]
            else:
                hit = fnmatch.fnmatchcase(finding["check"], rule["check"]) and (rule["path"] is None or glob_match(rule["path"], finding["file"]))
            if hit:
                finding["suppressed"] = {"reason": rule["reason"], "source": "suppressions-file"}
                break


def apply_baseline(findings: list[dict[str, Any]], baseline: dict[str, Any], analyzed_files: set[str], enabled: set[str]) -> list[dict[str, Any]]:
    """Mark new/existing; return the baseline findings that are gone while every unit that saw them analysed now with
    their check still enabled (a disabled check fixes nothing)."""
    previous = {f.get("fingerprint"): f for f in baseline.get("findings") or [] if isinstance(f, dict)}
    current = {f["fingerprint"] for f in findings}
    for finding in findings:
        finding["baseline"] = "existing" if finding["fingerprint"] in previous else "new"
    fixed = []
    for fingerprint, old in previous.items():
        if fingerprint in current:
            continue
        units = old.get("units") or []
        check = str(old.get("check") or "")
        if not check_enabled(check, enabled):
            continue
        # "*" is a finding in a header cppcheck reported without its unit: every unit must have been analysed.
        if units and all(u in analyzed_files or (u == "*" and "*" in analyzed_files) for u in units):
            fixed.append({"fingerprint": fingerprint, "check": old.get("check"), "file": old.get("file"), "line": old.get("line"),
                          "message": old.get("message")})
    return fixed


def check_enabled(check: str, enabled: set[str]) -> bool:
    """Whether a finding's check ran: clang-tidy checks by name, compiler diagnostics always, cppcheck ids whenever
    cppcheck ran (its checkers report names checkers, not the ids its findings carry)."""
    if check.startswith("clang-diagnostic-"):
        return True
    if check.startswith("cppcheck:"):
        return "cppcheck:*" in enabled
    return check in enabled


def state_and_verdict(units: list[dict[str, Any]], active: int, interrupted: bool = False) -> tuple[str, str]:
    in_scope = [u for u in units if u["status"] != "skipped"]
    analyzed = sum(1 for u in in_scope if u["status"] == "analyzed")
    if interrupted:
        state = "interrupted"
    elif any(u["status"] in ("failed", "timeout", "unsupported", "limit", "pending") for u in in_scope):
        state = "incomplete"
    else:
        state = "completed"
    if active:
        return state, "fail"
    if analyzed == 0:
        return state, "not-evaluated"
    return state, "pass" if state == "completed" else "unknown"


def exit_code(state: str, verdict: str) -> int:
    if state != "completed":
        return 3
    return {"pass": 0, "fail": 1}.get(verdict, 3)
