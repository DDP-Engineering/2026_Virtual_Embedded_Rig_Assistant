from __future__ import annotations


class Refused(Exception):
    def __init__(self, message: str, problems: list[dict[str, str]] | None = None, path: str | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.problems = problems or [{**({"path": path} if path else {}), "message": message}]
