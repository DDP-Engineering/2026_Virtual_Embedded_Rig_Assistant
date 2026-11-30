"""Refusals and problems of the vision helpers (a byte-identical copy in each vision plugin)."""

from __future__ import annotations


class Refused(Exception):
    """A request refused before any device was opened and before any folder was made: exit 2, nothing written.
    `problems` lists every finding when there is more than one (an invalid recipe)."""

    def __init__(self, code: str, message: str, problems: list[dict[str, str]] | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.problems = problems or [{"code": code, "message": message}]


class Problem(Exception):
    """A failure after the run started; `status` is the run status it sets."""

    def __init__(self, code: str, message: str, status: str = "error") -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
