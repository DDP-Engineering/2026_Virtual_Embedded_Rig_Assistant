from __future__ import annotations

import math
import time
from typing import Any

from . import SIMULATOR_STATEMENT, VERSION, values
from .common import dumps
from .evaluate import OBSERVATION_LIMIT, SAMPLES
from .interpreter import Program, RunError
from .lifecycle import Lifecycle

OFFERS = ["set", "wait", "expect", "restart"]


class _Ended(Exception):
    def __init__(self, status: str) -> None:
        super().__init__(status)
        self.status = status


def backend() -> dict[str, Any]:
    return {"name": "simulator", "version": VERSION, "timeModel": "simulated-scan", "statement": SIMULATOR_STATEMENT, "offers": OFFERS}


def _thin(steps: list[dict[str, Any]], limit: int) -> None:
    for step in steps:
        samples = step.get("samples") or []
        if len(samples) > limit:
            step.setdefault("samplesTaken", len(samples))
            stride = math.ceil((len(samples) - 3) / (limit - 3))
            step["samples"] = [samples[0], *samples[1:-2:stride], *samples[-2:]]


def _bounded(observations: dict[str, Any]) -> dict[str, Any]:
    steps = [step for scenario in observations["scenarios"] for step in scenario["steps"]]
    limit = SAMPLES
    _thin(steps, limit)
    while limit > 4 and len(dumps(observations)) > OBSERVATION_LIMIT:
        limit //= 2
        _thin(steps, limit)
    return observations


def run(prepared: dict[str, Any], prepared_sha: str, program: Program, timeout_s: int, lifecycle: Lifecycle) -> dict[str, Any]:
    cycle = int(prepared["cycle"])
    tags = prepared["tags"]
    field_inputs = {tag for tag, info in tags.items() if info["stimulus"] and (info["address"] or "").upper().startswith("%I")}
    deadline = time.monotonic() + timeout_s
    observations: dict[str, Any] = {
        "format": 1,
        "kind": "plc-test-observations",
        "backend": backend(),
        "prepared": {"sha256": prepared_sha, "name": prepared["name"]},
        "status": "completed",
        "scenarios": [],
    }
    checks = [0]

    def guard() -> None:
        checks[0] += 1
        if time.monotonic() > deadline:
            raise _Ended("timeout")
        if checks[0] % 64 == 1 and lifecycle.stop_requested():
            raise _Ended("stopped")

    ended: str | None = None
    for scenario in prepared["scenarios"]:
        record: dict[str, Any] = {"id": scenario["id"], "status": "not-started", "steps": []}
        observations["scenarios"].append(record)
        if ended is not None:
            continue
        try:
            guard()
        except _Ended as stop:
            ended = stop.status
            continue
        record["status"] = "executed"
        started = time.monotonic()
        program.now = 0
        program.scans = 0
        program.cold_start()
        current: dict[str, Any] = {}

        def sample(names: list[str]) -> dict[str, Any]:
            return {
                "measuredMs": round((time.monotonic() - started) * 1000, 3),
                "simulatedMs": program.now,
                "scans": program.scans,
                "values": {name: program.read(name) for name in names},
            }

        try:
            for step in scenario["steps"]:
                entry: dict[str, Any] = {"index": step["index"], "kind": step["kind"], "outcome": "done", "runtimeMs": None}
                record["steps"].append(entry)
                kind = step["kind"]
                try:
                    if kind == "set":
                        for tag, value in step["values"].items():
                            program.write(tag, value)
                            if tag in field_inputs:
                                current[tag] = value
                    elif kind == "wait":
                        for _ in range(math.ceil(step["ms"] / cycle)):
                            guard()
                            program.scan()
                    elif kind == "restart":
                        program.cold_start(keep={tag: current[tag] for tag in current})
                    else:
                        names = list(step["values"])
                        samples = [sample(names)]
                        entry["samples"] = samples
                        satisfied = values.mismatch(step["values"], samples[0]["values"]) is None
                        if "within" in step:
                            for _ in range(math.ceil(step["within"] / cycle)):
                                if satisfied:
                                    break
                                guard()
                                program.scan()
                                samples.append(sample(names))
                                satisfied = values.mismatch(step["values"], samples[-1]["values"]) is None
                        elif "hold" in step and satisfied:
                            for _ in range(math.ceil(step["hold"] / cycle)):
                                guard()
                                program.scan()
                                samples.append(sample(names))
                                if values.mismatch(step["values"], samples[-1]["values"]) is not None:
                                    satisfied = False
                                    break
                        if not satisfied:
                            entry["simulatedMs"] = program.now
                            break
                except RunError as error:
                    entry["outcome"] = "error"
                    entry["error"] = {"code": error.code, "message": str(error)}
                    record["status"] = "aborted"
                    record["error"] = {"code": error.code, "message": str(error)}
                    break
                entry["simulatedMs"] = program.now
        except _Ended as stop:
            ended = stop.status
            record["status"] = "aborted"
            record["error"] = {"code": stop.status, "message": "VERA's stop request ended the run." if stop.status == "stopped" else f"The run passed its --timeout of {timeout_s} s."}
            if record["steps"] and "samples" not in record["steps"][-1] and record["steps"][-1]["kind"] == "expect":
                record["steps"].pop()
            if record["steps"]:
                last = record["steps"][-1]
                last["outcome"] = "error"
                last["error"] = record["error"]
    if ended is not None:
        observations["status"] = ended
    return _bounded(observations)
