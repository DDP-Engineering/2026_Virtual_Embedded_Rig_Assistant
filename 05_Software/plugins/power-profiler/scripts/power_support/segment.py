"""segment (spec REQ-DATA-dd3e4fe1 section 7, REQ-FUNC-b22a6d3f, REQ-SEC-cf1a9ecb).

Events come from the capture's marker inputs, the measured current or a timestamp file. Timestamps on another clock
(a UART line's arrival time on the PC) are used as given and marked external: the result says its edges are uncertain.
"""

from __future__ import annotations

import json
import math
import re
import statistics
from pathlib import Path
from typing import Any

from .errors import Refused
from .signals import Signals, integral
from .workspace import PathRefused, regular_file

NAME = re.compile(r"[a-z][a-z0-9_-]{0,31}")
TIMESTAMP_LIMIT = 1024 * 1024
TIMESTAMPS_SHAPE = ("The file is a JSON object {events: [{from, to, name?}], clock?, capture?, provenance?}, a JSON list of "
                    "such events or of [from, to] pairs, or text lines 'from,to[,name]'; times in s on the capture's time axis.")


# ---- event sources ----


def by_markers(signals: Signals, channel: int, event: str, a: float, b: float) -> tuple[list[tuple[float, float]], int, dict[str, Any]]:
    levels = signals.capture.gpi.get(channel)
    if levels is None:
        raise Refused("request", f"The capture has no marker gpi{channel}; capture it with --markers {channel}.")
    t = signals.capture.t
    edges: list[tuple[float, str]] = []
    last: int | None = None
    for k, level in enumerate(levels):
        if not a <= t[k] <= b:
            last = None
            continue
        if level is None:
            if last is not None:
                edges.append((t[k], "hidden"))  # a missing marker sample hides any edge next to it
            last = None
            continue
        if last is not None and level != last:
            edges.append((t[k], "rise" if level else "fall"))
        last = level
    begin, end = {"high": ("rise", "fall"), "low": ("fall", "rise"), "cycle": ("rise", "rise")}[event]
    events: list[tuple[float, float]] = []
    partial = 0
    start: float | None = None
    for time, kind in edges:
        if kind == "hidden":
            if start is not None:
                partial += 1  # the event's end may lie in the hidden stretch
            start = None
            continue
        if start is not None and kind == end:
            events.append((start, time))
            start = None
        if kind == begin:
            start = time
    if start is not None:
        partial += 1
    if edges and edges[0][1] == end and event != "cycle":
        partial += 1
    rate = signals.capture.rate
    sync = {"method": "marker", "channel": f"gpi{channel}", "event": event,
            "resolution": 1 / rate if rate else None,
            "clock": "the meter samples the marker input on the same clock as the current"}
    return events, partial, sync


def by_threshold(signals: Signals, threshold: float, min_gap: float, min_duration: float | None, a: float,
                 b: float) -> tuple[list[tuple[float, float]], int, dict[str, Any], list[tuple[str, str]]]:
    if not math.isfinite(threshold):
        raise Refused("request", "--threshold is a finite current in A.")
    if not math.isfinite(min_gap) or min_gap < 0:
        raise Refused("request", "--min-gap is a time >= 0 s.")
    if min_duration is not None and (not math.isfinite(min_duration) or min_duration < 0):
        raise Refused("request", "--min-duration is a time >= 0 s.")
    rate = signals.capture.rate or signals.series_i.rate
    shortest = min_duration if min_duration is not None else (2 / rate if rate else 0.0)
    t, current = signals.capture.t, signals.current
    runs: list[tuple[float, float]] = []
    partial = 0
    start: float | None = None
    cut = False  # the open run touched the window edge or a missing sample
    inside = [k for k, time in enumerate(t) if a <= time <= b]
    for position, k in enumerate(inside):
        value = current[k]
        first = position == 0
        if value is None:
            if start is not None:
                partial += 1
            start, cut = None, False
            continue
        if value >= threshold:
            if start is None:
                start, cut = t[k], first or (k > 0 and current[k - 1] is None)
        elif start is not None:
            if cut:
                partial += 1
            else:
                runs.append((start, t[k]))
            start = None
    if start is not None:
        partial += 1
    merged: list[tuple[float, float]] = []
    for run in runs:
        if merged and run[0] - merged[-1][1] < min_gap:
            merged[-1] = (merged[-1][0], run[1])
        else:
            merged.append(run)
    # A one-sample spike above the threshold is noise, not a wake-up: it is counted, never an event.
    kept = [run for run in merged if run[1] - run[0] >= shortest * (1 - 1e-9)]
    shorter = len(merged) - len(kept)
    source = "--min-duration" if min_duration is not None else "default: two samples"
    sync = {"method": "threshold", "threshold": threshold, "minGap": min_gap, "minDuration": shortest,
            "minDurationSource": source, "shorterExcursions": shorter,
            "clock": "events measured in the current itself on the meter clock"}
    notes = [("short-excursions", f"{shorter} excursion(s) above the threshold shorter than {shortest:g} s ({source}) "
              "are not events; pass --min-duration 0 to count them.")] if shorter else []
    return kept, partial, sync, notes


def _stamp_lines(text: str) -> list[Any]:
    """`from,to[,name]` per line (comma, semicolon, tab or blank separated); a first line without numbers is a header."""
    items: list[Any] = []
    for number, line in enumerate(text.splitlines(), start=1):
        cells = [cell for cell in re.split(r"[,;\t ]+", line.strip()) if cell]
        if not cells:
            continue
        try:
            item: dict[str, Any] = {"from": float(cells[0]), "to": float(cells[1])}
        except (ValueError, IndexError) as error:
            if not items and number <= 2:
                continue
            raise Refused("request", f"--timestamps line {number} is not 'from,to[,name]' in s.") from error
        if len(cells) > 2:
            item["name"] = cells[2]
        items.append(item)
    return items


def by_timestamps(signals: Signals, cwd: Path, spelled: Path, raw: str, a: float,
                  b: float) -> tuple[list[tuple[float, float]], int, dict[str, Any], list[tuple[str, str]]]:
    try:
        path = regular_file(cwd, raw, "--timestamps", spelled)
    except PathRefused as error:
        raise Refused("path", str(error)) from error
    if path.stat().st_size > TIMESTAMP_LIMIT:
        raise Refused("limit", "--timestamps is larger than 1 MiB.")
    try:
        text = path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError) as error:
        raise Refused("request", f"--timestamps cannot be read as UTF-8 text: {error}") from error
    meta: dict[str, Any] = {}
    try:
        document = json.loads(text)
    except ValueError:
        items = _stamp_lines(text)
    else:
        if isinstance(document, dict):
            meta, items = document, document.get("events")
        else:
            items = document
    if not isinstance(items, list) or not 1 <= len(items) <= 10000:
        raise Refused("request", f"--timestamps lists 1 to 10000 events. {TIMESTAMPS_SHAPE}")
    t = signals.capture.t
    events: list[tuple[float, float]] = []
    outside = 0
    for index, item in enumerate(items):
        if isinstance(item, dict):
            start, end = item.get("from", item.get("start")), item.get("to", item.get("end"))
        elif isinstance(item, list) and len(item) >= 2:
            start, end = item[0], item[1]
        else:
            raise Refused("request", f"--timestamps event {index} is {{from, to, name?}} or [from, to]. {TIMESTAMPS_SHAPE}")
        if not all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) for x in (start, end)) or not start < end:
            raise Refused("request", f"--timestamps event {index} needs numbers from < to (s).")
        if start < t[0] or end > t[-1]:
            outside += 1
            continue
        events.append((float(start), float(end)))
    events.sort()
    own = (signals.capture.document.get("timebase") or {}).get("clock")
    clock, provenance, named = meta.get("clock"), meta.get("provenance"), meta.get("capture")
    external = clock is not None and clock != own
    notes: list[tuple[str, str]] = []
    if external:
        notes.append(("sync-external", f"The timestamps are on the clock {str(clock)[:40]!r}, not the capture's own "
                      f"({own!r}). They are used as given: every event edge is uncertain by the offset and jitter "
                      "between the two clocks, which this result cannot measure. A marker wired to a meter input or "
                      "--threshold has no such uncertainty."))
    if named is not None and named != signals.capture.result_sha256:
        notes.append(("timestamps-other-capture", "The timestamp file names another capture (its capture value is not "
                      "the SHA-256 of this capture's result.json); its times are used as given."))
    lacking = [name for name, value in (("capture hash", named), ("provenance", provenance)) if value is None]
    if lacking:
        notes.append(("timestamps-unverified", f"The timestamp file gives no {' and no '.join(lacking)}: only the "
                      "request ties its times to this capture."))
    if outside:
        notes.append(("events-outside", f"{outside} event(s) lie outside the capture [{t[0]:g}, {t[-1]:g}] s and are "
                      "left out."))
    inside = [event for event in events if a <= event[0] and event[1] <= b]
    sync = {"method": "timestamps", "clock": clock if isinstance(clock, str) else own, "external": external,
            "provenance": str(provenance)[:200] if provenance is not None else None}
    return inside, len(events) - len(inside), sync, notes


# ---- energy per event, states, periods ----


def _summary(values: list[float]) -> dict[str, Any] | None:
    if not values:
        return None
    return {"n": len(values), "mean": statistics.fmean(values), "stdev": statistics.stdev(values) if len(values) > 1 else None,
            "min": min(values), "max": max(values)}


def per_event(signals: Signals, events: list[tuple[float, float]]) -> list[dict[str, Any]]:
    out = []
    for index, (start, end) in enumerate(events):
        # A capture without voltage has no energy at all: its events are whole by their charge.
        energy = integral(signals.series_p, start, end)["value"] if signals.series_p is not None else None
        charge = integral(signals.series_i, start, end)
        overflow = signals.overflow_in(start, end)
        complete = (charge["value"] is not None and not any(overflow.values())
                    and (signals.series_p is None or energy is not None))
        peak = signals.peak(start, end)
        out.append({"index": index, "from": start, "to": end, "duration": end - start,
                    "charge": charge["value"] if complete else None, "energy": energy if complete else None,
                    "meanCurrent": charge["value"] / (end - start) if complete else None, "peakCurrent": peak,
                    "status": "ok" if complete else "incomplete",
                    **({} if complete else {"reason": "overflow" if any(overflow.values()) else "gap"})})
    return out


def periods(signals: Signals, events: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Start-to-start periods (sleep between bursts included): average power and current per period."""
    if len(events) < 2:
        return None
    power: list[float] = []
    current: list[float] = []
    energies: list[float] = []
    charges: list[float] = []
    for left, right in zip(events, events[1:]):
        start, end = left["from"], right["from"]
        energy = integral(signals.series_p, start, end)["value"] if signals.series_p is not None else None
        charge = integral(signals.series_i, start, end)["value"]
        if charge is None or any(signals.overflow_in(start, end).values()) or (signals.series_p is not None and energy is None):
            return None
        current.append(charge / (end - start))
        charges.append(charge)
        if energy is not None:
            power.append(energy / (end - start))
            energies.append(energy)
    return {"n": len(current), "from": events[0]["from"], "to": events[-1]["from"], "power": _summary(power),
            "current": _summary(current), "energy": _summary(energies), "charge": _summary(charges),
            "duration": _summary([right["from"] - left["from"] for left, right in zip(events, events[1:])])}


def parse_states(text: str) -> list[tuple[str, float]]:
    """`name:upper,...,name` -> [(name, upper limit in A)], the last without a limit (inf)."""
    states: list[tuple[str, float]] = []
    parts = text.split(",")
    for position, part in enumerate(parts):
        name, sep, limit = part.partition(":")
        name = name.strip()
        if not NAME.fullmatch(name) or any(name == known for known, _ in states):
            raise Refused("request", f"--states: {name[:32]!r} is not a new state name ([a-z][a-z0-9_-]).")
        if position == len(parts) - 1:
            if sep:
                raise Refused("request", "--states: the last state has no upper limit.")
            states.append((name, math.inf))
            continue
        try:
            upper = float(limit)
        except ValueError as error:
            raise Refused("request", f"--states: '{limit[:20]}' is not a current in A.") from error
        if not math.isfinite(upper) or (states and upper <= states[-1][1]):
            raise Refused("request", "--states: the upper limits are finite and increasing.")
        states.append((name, upper))
    if len(states) < 2:
        raise Refused("request", "--states names at least two states.")
    return states


def _pieces(i0: float, i1: float, thresholds: list[tuple[str, float]]) -> list[tuple[float, float, str]]:
    """A sample interval whose current runs in a straight line from i0 to i1, cut where it crosses a state limit:
    (from, to, state) in fractions of the interval. Each state gets its own share of a transition, so the charge of a
    wake-up edge is not booked on the sleep state."""
    def state(value: float) -> str:
        return next(name for name, upper in thresholds if value < upper)

    if state(i0) == state(i1):
        return [(0.0, 1.0, state(i0))]
    low, high = min(i0, i1), max(i0, i1)
    cuts = sorted((upper - i0) / (i1 - i0) for _name, upper in thresholds if low < upper <= high)
    edges = [0.0, *cuts, 1.0]
    return [(left, right, state(i0 + (i1 - i0) * (left + right) / 2)) for left, right in zip(edges, edges[1:]) if right > left]


def states(signals: Signals, a: float, b: float, thresholds: list[tuple[str, float]] | None, marker: int | None,
           withheld: bool) -> dict[str, Any] | None:
    """Time, charge and energy per state over the sample intervals inside [a, b]. With current limits an interval is
    split where the current crosses a limit (linear between the two samples); with a marker it belongs to the level of
    its left sample. Charge and energy are null when the window has gaps or overflow."""
    if thresholds is None and marker is None:
        return None
    t, current, power = signals.capture.t, signals.current, signals.power
    levels = signals.capture.gpi.get(marker) if marker is not None else None
    names = [name for name, _ in thresholds] if thresholds else ["high", "low"]
    found = {name: {"seconds": 0.0, "charge": 0.0, "energy": 0.0} for name in names}
    unknown = 0.0
    for k in range(len(t) - 1):
        if not (a <= t[k] and t[k + 1] <= b):
            continue
        dt = t[k + 1] - t[k]
        if k in signals.gap_rows:
            unknown += dt
            continue
        i0, i1 = current[k], current[k + 1]
        assert i0 is not None and i1 is not None
        if thresholds:
            pieces = _pieces(i0, i1, thresholds)
        else:
            level = levels[k] if levels is not None else None
            if level is None:
                unknown += dt
                continue
            pieces = [(0.0, 1.0, "high" if level else "low")]
        p0, p1 = power[k], power[k + 1]
        for left, right, name in pieces:
            entry = found[name]
            width, middle = (right - left) * dt, (left + right) / 2
            entry["seconds"] += width
            entry["charge"] += (i0 + (i1 - i0) * middle) * width
            if p0 is not None and p1 is not None:
                entry["energy"] += (p0 + (p1 - p0) * middle) * width
            else:
                entry["energy"] = math.nan
    out: dict[str, Any] = {"by": "threshold" if thresholds else f"marker gpi{marker}", "unknownSeconds": unknown,
                           "transitions": ("split where the current crosses a limit" if thresholds
                                           else "at the marker's edge sample"), "states": {}}
    for name, entry in found.items():
        whole = not withheld and unknown == 0
        valid = whole and math.isfinite(entry["energy"])
        out["states"][name] = {"seconds": entry["seconds"], "charge": entry["charge"] if whole else None,
                               "energy": entry["energy"] if valid else None,
                               "meanCurrent": entry["charge"] / entry["seconds"] if whole and entry["seconds"] > 0 else None,
                               **({"upper": dict(thresholds)[name]} if thresholds and math.isfinite(dict(thresholds)[name]) else {})}
    return out


def statistics_of(events: list[dict[str, Any]]) -> dict[str, Any]:
    ok = [event for event in events if event["status"] == "ok"]
    return {"events": len(events), "complete": len(ok), "energy": _summary([e["energy"] for e in ok if e["energy"] is not None]),
            "charge": _summary([e["charge"] for e in ok]), "duration": _summary([e["duration"] for e in ok])}


def events_csv(events: list[dict[str, Any]]) -> str:
    def cell(value: Any) -> str:
        return "" if value is None else format(value, ".9g") if isinstance(value, float) else str(value)

    lines = ["index,from_s,to_s,duration_s,charge_C,energy_J,mean_A,peak_A,status"]
    for e in events:
        lines.append(",".join(cell(e[key]) for key in ("index", "from", "to", "duration", "charge", "energy", "meanCurrent",
                                                         "peakCurrent", "status")))
    return "\n".join(lines) + "\n"
