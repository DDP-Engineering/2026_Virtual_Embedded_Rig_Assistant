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
