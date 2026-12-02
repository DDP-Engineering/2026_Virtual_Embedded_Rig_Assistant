"""VERA's stop request and SIGTERM for simulate (spec REQ-DATA-1c345177 section 8; REQ-REL-a054e482).

A supervised run gets a control folder ($VERA_RUN_CONTROL) in which VERA creates `stop`; SIGTERM (Linux) sets the
same flag. Both are checked between scans, so the reports are still written. A Windows Stop of an unsupervised run
ends the process tree: its run folder then has no result.json and no verdict.
"""

from __future__ import annotations

import os
import signal
from pathlib import Path
from typing import Any


class Lifecycle:
    def __init__(self) -> None:
        folder = os.environ.get("VERA_RUN_CONTROL")
        self.folder = Path(folder) if folder else None
        self.stopped = False
        if hasattr(signal, "SIGTERM") and os.name != "nt":
            signal.signal(signal.SIGTERM, self._terminate)

    def _terminate(self, _signum: int, _frame: Any) -> None:
        self.stopped = True

    def stop_requested(self) -> bool:
        if not self.stopped and self.folder is not None and (self.folder / "stop").exists():
            self.stopped = True
        return self.stopped
