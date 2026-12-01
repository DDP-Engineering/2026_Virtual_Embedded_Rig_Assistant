"""Refusals of ups-sizing: a request refused before any folder is made (exit 2, nothing written)."""

from __future__ import annotations


class Refused(Exception):
    """`problems` lists every finding, each `{path?, message}`, when there is more than one (an invalid project)."""

    def __init__(self, message: str, problems: list[dict[str, str]] | None = None, path: str | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.problems = problems or [{**({"path": path} if path else {}), "message": message}]
