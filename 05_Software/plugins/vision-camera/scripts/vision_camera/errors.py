"""Refusals and problems of the vision-camera helper (spec REQ-DATA-2be517ef section 4)."""

from __future__ import annotations


class Refused(Exception):
    """A request refused before any device was opened and before any folder was made: exit 2, nothing written."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class Problem(Exception):
    """A failure after the run started; `status` is the run status it sets."""

    def __init__(self, code: str, message: str, status: str = "error") -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
