"""The run's side of VERA's supervision (spec REQ-DATA-f2cbfc23 section 6, REQ-DATA-cc17ab09 section 9), as modbus keeps it.

VERA gives a supervised run a control folder ($VERA_RUN_CONTROL): the helper reports its phase and the server's
physical state in `state.json` and stops at the next safe point when VERA creates `stop` there. A state VERA recorded
as unknown needs no release first: opcua-tool keeps no session open between runs.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

PHASES = ("start", "identified", "acting", "cleaning", "released")
PHYSICAL = ("unchanged", "pending", "confirmed", "unknown")


class Lifecycle:
    def __init__(self) -> None:
        folder = os.environ.get("VERA_RUN_CONTROL")
        self.folder = Path(folder) if folder else None
        self.phases: list[str] = []
        self.physical = "unchanged"
        self.stopped = False

    def report(self, phase: str, physical: str | None = None) -> None:
        if physical is not None:
            self.physical = physical
        if not self.phases or self.phases[-1] != phase:
            self.phases.append(phase)
        if self.folder is None:
            return
        target = self.folder / "state.json"
        temporary = self.folder / "state.json.tmp"
        try:
            temporary.write_text(json.dumps({"format": 1, "phase": phase, "physical": self.physical}), encoding="utf-8")
            os.replace(temporary, target)
        except OSError:
            pass

    def request_stop(self) -> None:
        """SIGTERM on Linux: the run stops at its next safe point, as with the stop file."""
        self.stopped = True

    def stop_requested(self) -> bool:
        if not self.stopped and self.folder is not None and (self.folder / "stop").exists():
            self.stopped = True
        return self.stopped
