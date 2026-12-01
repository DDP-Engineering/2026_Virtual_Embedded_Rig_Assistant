"""Refusals: a problem the user can act on, raised before anything is written (exit 2)."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Problem:
    code: str
    message: str

    def json(self) -> dict[str, str]:
        return {"code": self.code, "message": self.message[:600]}


class Refused(Exception):
    def __init__(self, problems: list[Problem]):
        super().__init__("; ".join(p.message for p in problems))
        self.problems = problems


def refuse(code: str, message: str) -> Refused:
    return Refused([Problem(code, message)])
