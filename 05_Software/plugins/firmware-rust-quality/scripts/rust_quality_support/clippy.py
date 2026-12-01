"""Reading cargo's JSON messages of a clippy run (spec REQ-DATA-47799708 section 4): findings per lint, packages as
units, compile errors, and machine-applicable suggestions as fix candidates."""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import findings, workspace

ERROR_CODE = re.compile(r"E\d{4}")
LINE_LIMIT = 4 * 1024 * 1024
EMBEDDED = ["indexing_slicing", "unwrap_used", "expect_used", "panic", "arithmetic_side_effects", "missing_safety_doc",
            "undocumented_unsafe_blocks", "cast_possible_truncation"]
PROFILES = ("default", "embedded", "pedantic")
LINT = re.compile(r"(warn|deny|allow):([a-z_]+(::[a-z_]+)?)")
LEVEL_FLAG = {"warn": "-W", "deny": "-D", "allow": "-A"}


def lint_arguments(profile: str, lints: list[str]) -> list[str]:
    out = ["-W", "clippy::all"]
    if profile in ("embedded", "pedantic"):
        for lint in EMBEDDED:
            out += ["-W", f"clippy::{lint}"]
    if profile == "pedantic":
        out += ["-W", "clippy::pedantic"]
    for spec in lints:
        found = LINT.fullmatch(spec)
        assert found is not None  # checked by the command line
        out += [LEVEL_FLAG[found.group(1)], found.group(2)]
    return out


def package_name(package_id: str) -> str:
    """The package name of a cargo package id: `path+file:///p/name#0.1.0`, `path+file:///p#name@0.1.0` or the older
    `name 0.1.0 (path+file:///p)`."""
    if " " in package_id:
        return package_id.split(" ", 1)[0]
    url, _, fragment = package_id.partition("#")
    if "@" in fragment:
        return fragment.split("@", 1)[0]
    return url.rstrip("/").rsplit("/", 1)[-1]


def local(package_id: str) -> bool:
    return package_id.startswith("path+file:") or "(path+file:" in package_id


@dataclass
class Result:
    findings: list[dict[str, Any]] = field(default_factory=list)
    replacements: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    built: set[str] = field(default_factory=set)
    linted: set[str] = field(default_factory=set)
    failed: set[str] = field(default_factory=set)
    errors: list[dict[str, Any]] = field(default_factory=list)
    outside: int = 0
    truncated: bool = False
    success: bool | None = None
    unreadable: int = 0


def _primary(spans: list[Any]) -> dict[str, Any] | None:
    for span in spans:
        if isinstance(span, dict) and span.get("is_primary"):
            return span
    return spans[0] if spans and isinstance(spans[0], dict) else None


class Reader:
    def __init__(self, root: Path, project: Path):
        self.root = root
        self.project = project
        self.sources = findings.Sources()
        self.by_key: dict[tuple[Any, ...], dict[str, Any]] = {}
        self.result = Result()

    def _path(self, name: Any) -> Path | None:
        if not isinstance(name, str) or not name or name.startswith("<"):
            return None
        path = Path(name)
        return Path(os.path.normpath(path if path.is_absolute() else self.root / path))

    def _inside(self, path: Path) -> bool:
        try:
            return workspace.inside(Path(os.path.realpath(self.project)), Path(os.path.realpath(path)))
        except (OSError, ValueError):
            return False

    def _where(self, span: dict[str, Any]) -> tuple[str, int, int] | None:
        path = self._path(span.get("file_name"))
        if path is None:
            return None
        return workspace.relative(self.project, path), int(span.get("line_start") or 0), int(span.get("column_start") or 0)

    def line(self, line: str) -> None:
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            if line.strip():
                self.result.unreadable += 1
            return
        if not isinstance(message, dict):
            return
        reason = message.get("reason")
        package_id = str(message.get("package_id") or "")
        name = package_name(package_id) if package_id else ""
        if reason == "compiler-artifact" and local(package_id) and "custom-build" not in ((message.get("target") or {}).get("kind") or []):
            self.result.built.add(name)  # a build script's artifact is not the package's analysis
        elif reason == "build-finished":
            self.result.success = bool(message.get("success"))
        elif reason == "compiler-message" and local(package_id):
            self._message(name, message.get("message") or {})

    def _message(self, package: str, message: dict[str, Any]) -> None:
        code = (message.get("code") or {}).get("code") if isinstance(message.get("code"), dict) else None
        level = str(message.get("level") or "")
        text = str(message.get("message") or "")[: findings.MESSAGE_LIMIT]
        span = _primary(message.get("spans") or [])
        if level.startswith("error") and (code is None or ERROR_CODE.fullmatch(str(code))):
            if text.startswith("aborting due to"):
                return
            self.result.failed.add(package)
            where = self._where(span) if span else None
            self.result.errors.append({"package": package, "message": text, **({"code": code} if code else {}),
                                       **({"file": where[0], "line": where[1], "column": where[2]} if where else {})})
            return
        if not code or span is None:
            return  # summaries such as "3 warnings emitted"
        self.result.linted.add(package)
        path = self._path(span.get("file_name"))
        if path is None or not self._inside(path):
            self.result.outside += 1
            return
        shown, line, column = workspace.relative(self.project, path), int(span.get("line_start") or 0), int(span.get("column_start") or 0)
        check = str(code)
        key = (check, shown, line, column, text)
        existing = self.by_key.get(key)
        if existing is not None:
            if package not in existing["units"]:
                existing["units"].append(package)
            return
        if len(self.by_key) >= findings.FINDINGS_LIMIT:
            self.result.truncated = True
            return
        line_text = self.sources.line(path, line)
        notes: list[dict[str, Any]] = []
        replacements: list[dict[str, Any]] = []
        for child in [message, *(message.get("children") or [])]:
            if not isinstance(child, dict):
                continue
            for s in child.get("spans") or []:
                if not isinstance(s, dict):
                    continue
                if s.get("suggested_replacement") is not None and s.get("suggestion_applicability") == "MachineApplicable":
                    try:
                        start, end = int(s["byte_start"]), int(s["byte_end"])
                    except (KeyError, TypeError, ValueError):
                        continue
                    replacements.append({"path": self._path(s.get("file_name")), "offset": start, "length": end - start,
                                         "text": str(s["suggested_replacement"])})
                    continue
                if child is message and s is span:
                    continue
                where = self._where(s)
                if where and len(notes) < findings.NOTES_LIMIT:
                    note = str(s.get("label") or child.get("message") or "")[: findings.MESSAGE_LIMIT]
                    notes.append({"file": where[0], "line": where[1], "column": where[2], "message": note})
        severity = {"error": "high", "warning": "medium"}.get(level, "low")
        finding = {"fingerprint": "", "engine": "clippy", "check": check, "severity": severity, "level": level, "message": text, "file": shown,
                   "line": line, "column": column, "sourceSha256": self.sources.sha256(path), "snippet": line_text.strip()[: findings.SNIPPET_LIMIT],
                   "notes": notes, "units": [package], "fix": bool(replacements), "_path": str(path), "_line_text": line_text.strip()}
        if replacements:
            finding["_replacements"] = replacements
        self.by_key[key] = finding

    def read(self, jsonl: Path) -> Result:
        with jsonl.open("r", encoding="utf-8", errors="replace") as handle:
            for raw in handle:
                if len(raw) <= LINE_LIMIT:
                    self.line(raw)
        self.result.findings = findings.ordered(list(self.by_key.values()))
        return self.result


def units(expected: list[str], result: Result) -> list[dict[str, Any]]:
    out = []
    for name in expected:
        if name in result.failed:
            out.append({"name": name, "status": "failed", "reason": "compile-error"})
        elif name in result.built or name in result.linted:
            out.append({"name": name, "status": "analyzed"})
        else:
            out.append({"name": name, "status": "failed", "reason": "not-built"})
    return out
