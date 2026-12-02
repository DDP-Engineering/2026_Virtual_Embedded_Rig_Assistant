"""identify, read, capture and write on a declared device (spec REQ-DATA-50e0a9b5 sections 5-7).

`prepare` decides everything that can be decided without the device - registry entry, profile, points, the value to
write and its words, the effect acknowledgement - so every refusal comes before a connection is opened
(REQ-REL-121dadfd, REQ-SEC-951e177c, REQ-SEC-8f1607a3). `Session.run` then opens the link, checks a declared identity
(REQ-SEC-b6c37755) and runs the operation.
"""

from __future__ import annotations

import csv
import json
import math
import os
import time
from pathlib import Path
from typing import Any

from . import codec, workspace
from . import profile as profiles
from . import registry as registries
from .lifecycle import Lifecycle
from .link import Link, NoResponse, Stopped
from .report import Ended, Refused, problem, refused

OPERATIONS = ("identify", "read", "capture", "write")
SILENT_CYCLES = 3
# Seconds the worst case of a call may take: under the program timeout (120 s) and the capture rule's (3600 s).
CALL_BUDGET = 110
CAPTURE_BUDGET = 3590
IDENTITY_OBJECTS = {"vendor": 0, "product": 1, "revision": 2}


class Plan:
    """What `prepare` settled before any device contact."""

    def __init__(self) -> None:
        self.device: registries.Device | None = None
        self.registry_sha256 = ""
        self.profile: profiles.Profile | None = None
        self.points: list[profiles.Point] = []
        self.value: Any = None
        self.words: list[int] = []


def prepare(args: Any, document: dict[str, Any], cwd: Path, spelled: Path) -> Plan:
    plan = Plan()
    registry = registries.load()
    device = registry.device(args.device)
    plan.device = device
    plan.registry_sha256 = registry.sha256
    document["device"] = device.summary(registry.sha256)
    previous = _previous_state(args.device)
    if previous:
        document["warnings"].append(previous)
    if args.operation == "identify":
        return plan
    try:
        file = workspace.regular_file(cwd, args.profile, "--profile", spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    profile = profiles.load(file, workspace.relative(cwd, file))
    plan.profile = profile
    document["profile"] = profile.identity()
    document["warnings"].extend(profile.warnings)
    if args.operation in ("read", "capture"):
        plan.points = profile.select(args.point, args.clears)
        _budget(args, device, plan.points)
        return plan
    point = profile.points.get(args.point)
    if point is None:
        raise refused("point-unknown", f"The profile declares no point {args.point}.")
    if not point.writable:
        raise refused("not-writable", f"Point {point.name} is not declared writable in the profile; nothing is written.")
    value = codec.parse(point, args.value)
    if not point.bit:
        if not (point.minimum is not None and point.maximum is not None and point.minimum <= value <= point.maximum):
            raise refused("out-of-range", f"{args.value} lies outside {point.minimum}..{point.maximum} {point.unit} declared for point {point.name}.")
        plan.words = codec.encode(point, float(value))
    if point.effect and not args.acknowledge_effect:
        raise refused(
            "effect-not-acknowledged",
            f"Writing point {point.name} {point.effect} (declared effect). Tell the user, then repeat the call with --acknowledge-effect.",
        )
    plan.points = [point]
    plan.value = value
    _budget(args, device, plan.points)
    return plan


def _budget(args: Any, device: registries.Device, points: list[profiles.Point]) -> None:
    """Refuses a call whose worst case - every request waiting its full timeout and every allowed retry - could outlast
    the time VERA gives it, so a run is never killed without its result (spec section 6)."""
    timeout = args.timeout / 1000
    attempts = 1 + args.retries
    identity = attempts if device.identity else 0
    if args.operation == "write":
        requests = identity + 2  # the write and its readback, each sent once
        worst, limit = timeout * (1 + requests), CALL_BUDGET
    elif args.operation == "capture":
        cycle = timeout * sum(1 if point.read_clears else attempts for point in points)
        worst, limit = timeout * (1 + identity) + args.duration + cycle, CAPTURE_BUDGET
    else:
        requests = identity + sum(1 if point.read_clears else attempts for point in points)
        worst, limit = timeout * (1 + requests), CALL_BUDGET
    if worst > limit:
        raise refused(
            "time-budget",
            f"With --timeout {args.timeout} and --retries {args.retries} this call could take {worst:.0f} s, more than the {limit} s VERA allows; lower --timeout or --retries, or name fewer points.",
        )


def _previous_state(alias: str) -> dict[str, Any] | None:
    try:
        states = json.loads(os.environ.get("VERA_RESOURCE_STATE") or "{}")
    except ValueError:
        return None
    state = states.get(alias) if isinstance(states, dict) else None
    if isinstance(state, dict) and state.get("state") == "unknown":
        return problem(
            "previous-state-unknown",
            f"VERA recorded the state of {alias} unknown since {state.get('since')} ({state.get('reason')}); an earlier write may or may not have been applied.",
        )
    return None


class Session:
    def __init__(self, args: Any, document: dict[str, Any], lifecycle: Lifecycle, plan: Plan, folder: Path | None, cwd: Path) -> None:
        self.args = args
        self.document = document
        self.lifecycle = lifecycle
        self.plan = plan
        self.folder = folder
        self.cwd = cwd
        self.device = plan.device
        self.link: Link | None = None

    def run(self) -> None:
        import pymodbus  # noqa: PLC0415 - imported once a device operation runs

        self.document["backend"] = {"pymodbus": pymodbus.__version__, "pyserial": pyserial_version()}
        assert self.device is not None
        self.lifecycle.report("start", "unchanged")
        self.link = Link(self.device, self.args.timeout, self.args.retries, self.lifecycle)
        try:
            self.link.open()
            self._identity()
            self.lifecycle.report("identified")
            self.lifecycle.report("acting")
            if self.args.operation == "read":
                self._read()
            elif self.args.operation == "capture":
                self._capture()
            elif self.args.operation == "write":
                self._write()
        except Stopped as stop:
            raise Ended("incomplete", "stopped", "VERA asked the run to stop; it ended before the next request.") from stop
        finally:
            self.document["frames"] = self.link.frames
            self.link.close()

    # -- identity -------------------------------------------------------------------------------------------------

    def _identity(self) -> None:
        assert self.device is not None and self.link is not None
        declared = self.device.identity
        identify = self.args.operation == "identify"
        if not declared:
            self.document["warnings"].append(
                problem("identity-not-declared", f"lab/resources.json declares no identity for {self.device.alias}; the device answering at this address is not checked against one.")
            )
        if not declared and not identify:
            self.document["identity"] = {"checked": False}
            return
        entry: dict[str, Any] = {"checked": bool(declared)}
        self.document["identity"] = entry
        if declared:
            entry["declared"] = dict(declared)
        try:
            objects = self.link.identification()
        except (Ended, NoResponse) as error:
            entry["matches"] = None
            reason = error.problem["message"] if isinstance(error, Ended) else "it did not answer"
            if identify and not declared:
                raise Ended("fail", "identity-unknown", f"The device reports no basic identification (function 43/14): {reason}.") from error
            message = f"The device's identity cannot be checked against lab/resources.json: {reason}. No point request was sent."
            if identify:
                raise Ended("fail", "identity-unknown", message) from error
            raise refused("identity-unknown", message) from error
        reported = {name: objects[number] for name, number in IDENTITY_OBJECTS.items() if number in objects}
        entry["reported"] = reported
        if not declared:
            entry["matches"] = None
            return
        differing = [name for name, value in declared.items() if reported.get(name) != value]
        entry["matches"] = not differing
        if differing:
            message = "The device reports " + ", ".join(f"{name} '{reported.get(name)}' instead of '{declared[name]}'" for name in differing) + "; no point request was sent."
            if identify:
                raise Ended("fail", "identity-mismatch", message)
            raise refused("identity-mismatch", message)

    # -- reads ----------------------------------------------------------------------------------------------------

    def _value(self, point: profiles.Point, once: bool | None = None) -> tuple[list[int], Any]:
        """One read of a point: its words (bits for a coil or input) and engineering value."""
        assert self.link is not None
        raw = self.link.read(point.read_function, point.pdu, point.count, point.read_clears if once is None else once)
        if len(raw) != point.count:
            raise Ended("fail", "count-mismatch", f"Point {point.name}: the device returned {len(raw)} values instead of {point.count}.", point=point.name)
        if point.bit:
            return raw, bool(raw[0])
        try:
            return raw, codec.decode(point, raw)
        except ValueError as error:
            raise Ended("fail", "invalid-value", f"Point {point.name}: the registers {codec.hex_words(raw)} hold no finite {point.type}.", point=point.name) from error

    def _read(self) -> None:
        points: list[dict[str, Any]] = []
        self.document["points"] = points
        for point in self.plan.points:
            entry = point.meta()
            try:
                raw, value = self._value(point)
            except NoResponse as missing:
                raise Ended(
                    "incomplete",
                    "timeout",
                    f"Point {point.name} got no answer after {missing.attempts} attempt(s)" + (" (a readClears point is read once)." if point.read_clears else "."),
                    point=point.name,
                ) from missing
            if not point.bit:
                entry["words"] = codec.hex_words(raw)
            entry["value"] = value
            points.append(entry)

    def _capture(self) -> None:
        assert self.folder is not None
        points = self.plan.points
        self.document["points"] = [point.meta() for point in points]
        cycles = self.args.duration * 1000 // self.args.interval
        path = self.folder / "capture.csv"
        samples: dict[str, list[Any]] = {point.name: [] for point in points}
        missing = {point.name: 0 for point in points}
        rows = 0
        silent = 0
        started = time.monotonic()
        handle = path.open("w", encoding="utf-8", newline="")
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["time_s", *[point.name for point in points]])
        interval = self.args.interval / 1000
        end = started + self.args.duration
        try:
            slot = 0
            while slot < cycles:
                # One cycle per slot of the interval until the duration ends; a slow cycle skips the slots it
                # overran instead of sending them in a burst.
                due = started + slot * interval
                if due >= end:
                    break
                if self.lifecycle.wait(max(0.0, due - time.monotonic())):
                    raise Stopped()
                moment = round(time.monotonic() - started, 3)
                row: list[Any] = [moment]
                answered = 0
                for point in points:
                    try:
                        _, value = self._value(point)
                        samples[point.name].append(value)
                        row.append(int(value) if isinstance(value, bool) else value)
                        answered += 1
                    except NoResponse:
                        missing[point.name] += 1
                        row.append("")
                writer.writerow(row)
                handle.flush()
                rows += 1
                silent = silent + 1 if answered == 0 else 0
                if silent >= SILENT_CYCLES:
                    raise Ended("incomplete", "device-silent", f"The device did not answer {SILENT_CYCLES} cycles in a row; the capture ended after {rows} rows.")
                slot = max(slot + 1, math.ceil((time.monotonic() - started) / interval))
        finally:
            handle.close()
            self.document["capture"] = {
                "file": workspace.relative(self.cwd, path),
                "rows": rows,
                "intervalMs": self.args.interval,
                "durationS": self.args.duration,
                "stats": {name: _stats(values, missing[name]) for name, values in samples.items()},
            }
        if any(missing.values()):
            raise Ended("incomplete", "missing-samples", f"{sum(missing.values())} samples got no answer; see capture.missing per point.")

    # -- write ----------------------------------------------------------------------------------------------------

    def _write(self) -> None:
        assert self.link is not None
        point = self.plan.points[0]
        entry: dict[str, Any] = {"point": point.name, "value": self.plan.value, "function": point.write_function}
        if not point.bit:
            entry["words"] = codec.hex_words(self.plan.words)
        if point.effect:
            entry["effect"] = point.effect
        self.document["write"] = entry
        self.document["points"] = [point.meta()]
        self.lifecycle.report("acting", "pending")
        try:
            if point.bit:
                self.link.write_coil(point.pdu, bool(self.plan.value))
            elif point.write_function == 6:
                self.link.write_register(point.pdu, self.plan.words[0])
            else:
                self.link.write_registers(point.pdu, self.plan.words)
        except NoResponse as lost:
            self.lifecycle.physical = "unknown"
            entry["readback"] = "not-evaluated"
            raise Ended(
                "incomplete",
                "response-lost",
                f"The write of {point.name} got no answer: it may have been applied. It was not sent again and not read back; read the point to see its value.",
            ) from lost
        except Ended:
            self.lifecycle.physical = "unknown"
            raise
        if not point.readback:
            entry["readback"] = "not-evaluated"
            self.lifecycle.physical = "unknown"
            return
        try:
            raw, value = self._value(point, once=True)
        except NoResponse as missing:
            self.lifecycle.physical = "unknown"
            entry["readback"] = "not-evaluated"
            raise Ended("incomplete", "timeout", f"The write of {point.name} was answered, but its one readback got no answer.") from missing
        except Ended:
            self.lifecycle.physical = "unknown"
            raise
        entry["readbackValue"] = value
        expected = [1 if self.plan.value else 0] if point.bit else self.plan.words
        if not point.bit:
            entry["readbackWords"] = codec.hex_words(raw)
        if raw != expected:
            entry["readback"] = "mismatch"
            self.lifecycle.physical = "unknown"
            raise Ended("fail", "readback-mismatch", f"Point {point.name} reads back {value} after writing {self.plan.value}; the device did not keep the written value.")
        entry["readback"] = "confirmed"
        self.lifecycle.physical = "confirmed"


def _stats(values: list[Any], missing: int) -> dict[str, Any]:
    stats: dict[str, Any] = {"samples": len(values), "missing": missing}
    if not values:
        return stats
    if all(isinstance(value, bool) for value in values):
        # A bit counts as 1 when true: mean is the share of samples that were true.
        numbers = [1 if value else 0 for value in values]
        stats.update({"min": min(numbers), "max": max(numbers), "mean": round(sum(numbers) / len(numbers), 9), "last": values[-1]})
        return stats
    stats.update({"min": min(values), "max": max(values), "mean": round(sum(values) / len(values), 9), "last": values[-1]})
    return stats


def pyserial_version() -> str:
    try:
        from importlib.metadata import version  # noqa: PLC0415

        return version("pyserial")
    except Exception:  # noqa: BLE001 - a missing distribution record only hides the version
        return "unknown"


__all__ = ["OPERATIONS", "Plan", "Refused", "Session", "prepare"]
