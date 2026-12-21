from __future__ import annotations


class Problem(Exception):
    status = "error"
    exit = 3

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class Refused(Problem):
    status = "error"
    exit = 2


class Blocked(Problem):
    status = "blocked"
    exit = 2


class Failed(Problem):
    status = "fail"
    exit = 1


class Incomplete(Problem):
    status = "incomplete"
    exit = 3
