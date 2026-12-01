"""watch: lights on the bench over a few seconds - steady, changed, blinking, irregular or too fast (spec
REQ-DATA-2be517ef sections 3, 4 and 6).

The window reads the camera for --seconds after the warm-up. Per frame it keeps only the time and the region levels
(regions given) or the brightness image (no regions: at most FRAME_BUDGET bytes), plus a running per-pixel maximum
that becomes peak.png; no frame is written. Manual settings, Stop, failed and hung reads behave as in capture.
"""

from __future__ import annotations

import argparse
import math
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import devices, report
from .capture import FAILED_IN_A_ROW, Reader, _start, close, configure
from .errors import Problem
from .lifecycle import Lifecycle
from .result import Result

clock = time.monotonic  # the frame times; the tests' scripted camera replaces it
FRAME_BUDGET = 512 * 1024 * 1024  # brightness images an automatic watch may hold
MIN_FRAMES = 8
MAX_SPOTS = 16
SPOT_PIXELS = 4
SPOT_SHARE = 0.01
LIT_LEVEL = 128  # a found spot is a light: it reaches half scale at least once
GROW = 2
GAP = 2.5
JITTER = 0.2
HYSTERESIS = 0.1
TOO_FAST_RUN = 1.5
TRANSITIONS = 200
CLIPPED = 250
GREY = 60
HUES = [(15, "red"), (40, "orange"), (70, "yellow"), (170, "green"), (200, "cyan"), (260, "blue"), (330, "magenta"),
        (361, "red")]
LIT = ("changed", "blinking", "irregular", "too-fast")


def level(v: np.ndarray, box: list[int]) -> float:
    """The mean of the brightest quarter of the box's pixels: a box larger than the LED still follows the LED."""
    x, y, w, h = box
    pixels = v[y:y + h, x:x + w].ravel()
    keep = max(1, pixels.size // 4)
    return float(np.partition(pixels, pixels.size - keep)[pixels.size - keep:].mean())


def find_spots(stack: list[np.ndarray], min_contrast: float) -> tuple[list[dict[str, Any]], int, np.ndarray]:
    """Lights that changed: compact spots whose pixels changed by at least min_contrast and whose region level both
    changed by min_contrast and reached LIT_LEVEL - not edges that jitter, people, shadows or dark moving things."""
    low, high = stack[0].copy(), stack[0].copy()
    for v in stack[1:]:
        np.minimum(low, v, out=low)
        np.maximum(high, v, out=high)
    span = high - low
    mask = cv2.morphologyEx((span >= min_contrast).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    count, _, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    height, width = mask.shape
    spots = []
    for index in range(1, count):
        x, y, w, h, area = (int(value) for value in stats[index])
        if not SPOT_PIXELS <= area <= SPOT_SHARE * height * width:
            continue
        x0, y0 = max(0, x - GROW), max(0, y - GROW)
        box = [x0, y0, min(width, x + w + GROW) - x0, min(height, y + h + GROW) - y0]
        if high[y0:y0 + box[3], x0:x0 + box[2]].max() < LIT_LEVEL:
            continue  # its level can never reach LIT_LEVEL: no need to follow it frame by frame
        series = np.array([level(v, box) for v in stack])
        if series.max() - series.min() >= min_contrast and series.max() >= LIT_LEVEL:
            spots.append((float(series.max() - series.min()), box, series))
    found = len(spots)
    kept = sorted(spots, key=lambda spot: -spot[0])[:MAX_SPOTS]
    kept.sort(key=lambda spot: (spot[1][0] + spot[1][2] / 2, spot[1][1] + spot[1][3] / 2))
    regions = [{"name": f"spot-{number}", "box": box, "source": "found"} for number, (_, box, _) in enumerate(kept, 1)]
    series = np.array([spot[2] for spot in kept]).T.reshape(len(stack), len(kept))
    return regions, found, series


def classify(t: np.ndarray, values: np.ndarray, min_contrast: float, fps: float | None,
             gaps: list[tuple[float, float]] | None = None) -> tuple[dict[str, Any], list[tuple[float, bool]]]:
    """A region's state and timing from its levels (spec section 6), and its transitions (time, on). Periods that
    span a frame gap are left out of the timing, unless every period does."""
    entry: dict[str, Any] = {"state": "unknown", "level": None, "threshold": None, "onFraction": None, "hz": None,
                             "atLeastHz": None, "periods": None, "periodJitter": None, "dutyCycle": None,
                             "transitions": 0, "color": None, "hue": None}
    if len(values) == 0:
        return entry, []
    lo, hi = float(values.min()), float(values.max())
    entry["level"] = {"min": round(lo, 1), "median": round(float(np.median(values)), 1), "max": round(hi, 1)}
    if len(values) < MIN_FRAMES:
        return entry, []
    if hi - lo < min_contrast:
        entry["state"] = "steady"
        return entry, []
    middle, band = (lo + hi) / 2, HYSTERESIS * (hi - lo)
    on = bool(values[0] >= middle)
    states = np.empty(len(values), bool)
    for index, value in enumerate(values):
        if on and value <= middle - band:
            on = False
        elif not on and value >= middle + band:
            on = True
        states[index] = on
    changes = np.flatnonzero(states[1:] != states[:-1]) + 1
    edges = [(float((t[i - 1] + t[i]) / 2), bool(states[i])) for i in changes]
    entry.update(threshold=round(middle, 1), onFraction=round(float(states.mean()), 4), transitions=len(edges))
    if len(edges) <= 2:
        entry["state"] = "changed"
        return entry, edges
    runs = np.diff(changes)
    lit_runs = runs[states[changes[:-1]]]
    dark_runs = runs[~states[changes[:-1]]]
    if (len(lit_runs) and len(dark_runs) and float(np.median(lit_runs)) <= TOO_FAST_RUN
            and float(np.median(dark_runs)) <= TOO_FAST_RUN):
        entry["state"] = "too-fast"
        entry["atLeastHz"] = round(fps / 3, 3) if fps else None
        return entry, edges
    rising = [moment for moment, lit in edges if lit]
    falling = [moment for moment, lit in edges if not lit]
    marks = rising if len(rising) >= len(falling) else falling
    spans = list(zip(marks, marks[1:]))
    clean = [(a, b) for a, b in spans if not any(a < end and start < b for start, end in gaps or [])]
    spans = clean or spans
    periods = np.array([b - a for a, b in spans])
    period = float(np.median(periods))
    jitter = float(periods.std() / periods.mean()) if len(periods) > 1 else None

    def lit_between(a: float, b: float) -> float:
        return sum(max(0.0, min(b, edges[i + 1][0]) - max(a, edges[i][0])) for i in range(len(edges) - 1)
                   if edges[i][1])

    total = float(periods.sum())
    entry.update(state="blinking" if jitter is None or jitter <= JITTER else "irregular",
                 hz=round(1 / period, 4) if period > 0 else None, periods=len(periods),
                 periodJitter=None if jitter is None else round(jitter, 4),
                 dutyCycle=round(sum(lit_between(a, b) for a, b in spans) / total, 4) if total > 0 else None)
    return entry, edges


def colour(peak: np.ndarray, box: list[int], threshold: float) -> tuple[str, int | None]:
    """The approximate colour of a light at its brightest: the saturation-weighted mean hue of its lit pixels that
    are not clipped white."""
    x, y, w, h = box
    patch = np.ascontiguousarray(peak[y:y + h, x:x + w])
    flat = patch.reshape(-1, 3)
    keep = (flat.max(axis=1) >= threshold) & (flat.min(axis=1) < CLIPPED)
    if not keep.any():
        return "white", None
    hsv = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV_FULL).reshape(-1, 3)[keep].astype(np.float64)
    saturation = hsv[:, 1]
    if saturation.mean() < GREY:
        return "white", None
    angle = hsv[:, 0] * (2 * math.pi / 256)
    hue = math.degrees(math.atan2(float((saturation * np.sin(angle)).sum()),
                                  float((saturation * np.cos(angle)).sum()))) % 360
    return next(name for bound, name in HUES if hue < bound), round(hue)


def overlay(peak: np.ndarray, regions: list[dict[str, Any]]) -> np.ndarray:
    """The peak image with each region's box and name, and a legend strip of the states below it."""
    image = peak.copy()
    font, scale = cv2.FONT_HERSHEY_SIMPLEX, 0.4
    for region in regions:
        x, y, w, h = region["box"]
        cv2.rectangle(image, (x, y), (x + w - 1, y + h - 1), (0, 255, 255), 1)
        (tw, th), _ = cv2.getTextSize(region["name"], font, scale, 1)
        top = max(0, y - th - 4)
        cv2.rectangle(image, (x, top), (x + tw + 4, top + th + 4), (0, 0, 0), -1)
        cv2.putText(image, region["name"], (x + 2, top + th + 1), font, scale, (0, 255, 255), 1, cv2.LINE_AA)
    if not regions:
        return image
    legend = np.zeros((16 * len(regions) + 8, image.shape[1], 3), np.uint8)
    for row, region in enumerate(regions):
        text = f"{region['name']}: {region['state']}"
        if region.get("hz"):
            text += f" {region['hz']:.2f} Hz"
        if region.get("atLeastHz"):
            text += f" >= {region['atLeastHz']:.1f} Hz"
        if region.get("color"):
            text += f" {region['color']}"
        cv2.putText(legend, text, (6, 16 * row + 16), font, scale, (255, 255, 255), 1, cv2.LINE_AA)
    return np.vstack([image, legend])


def watch(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    result = Result("watch", args.run_id)
    camera, device, _ = _start(result, args, cwd, spelled, "watch")
    backend = devices.NAMES.get(device.backend, "msmf")
    requested = {name: value for name, value in (("exposure", args.exposure), ("gain", args.gain),
                                                 ("focus", args.focus)) if value is not None}
    result["settings"] = {"requested": dict(requested, **({"resolution": list(args.resolution)} if args.resolution
                                                           else {})), "before": {}, "readback": {}, "restored": {}}
    result["label"] = args.label
    result["limits"] = {"seconds": args.seconds, "warmup": args.warmup, "frameTimeout": args.frame_timeout}
    given = [{"name": name, "box": list(box), "source": "given"} for name, box in args.region]
    mode = "regions" if given else "auto"
    result["watch"] = {"mode": mode, "seconds": args.seconds, "duration": 0.0, "frames": 0, "fps": None,
                       "maxBlinkHz": None, "minContrast": args.min_contrast}
    result["regions"] = []
    result["timelines"] = []
    result["dropped"] = 0
    times: list[float] = []
    levels: list[list[float]] = []
    stack: list[np.ndarray] = []
    peak: np.ndarray | None = None
    ended = "seconds"
    size: tuple[str, str] | None = None
    life = Lifecycle()
    life.report("opening")
    handle = devices.open_capture(device)
    if handle is None:
        result.problem("camera-unavailable", f"{camera.alias} could not be opened. {devices.access_hint(device)}",
                       "blocked")
        life.report("released")
        return result.finish(report.watch)
    reader = Reader(handle, args.frame_timeout)
    before: dict[str, float] = {}
    result["settings"]["before"] = before
    opened = (int(handle.get(cv2.CAP_PROP_FRAME_WIDTH)), int(handle.get(cv2.CAP_PROP_FRAME_HEIGHT)))
    try:
        configure(handle, args, backend, requested, result, before, life)
        life.report("capturing")
        for _ in range(args.warmup):
            if life.stop_requested() or reader.read()[0] == "timeout":
                break
        failed = 0
        while not (times and times[-1] - times[0] >= args.seconds):
            if reader.hung:
                ended = "timeout"
                break
            if life.stop_requested():
                ended = "stop"
                break
            state, frame = reader.read()
            if frame is None:
                result["dropped"] += 1
                failed += 1
                if state == "timeout" or failed >= FAILED_IN_A_ROW:
                    ended = "timeout" if state == "timeout" else "failed"
                    break
                continue
            failed = 0
            moment = clock()
            if peak is not None and frame.shape != peak.shape:
                size = (f"{peak.shape[1]}x{peak.shape[0]}", f"{frame.shape[1]}x{frame.shape[0]}")
                ended = "size"
                break
            if not times:
                height, width = frame.shape[:2]
                outside = [region["name"] for region in given if region["box"][0] + region["box"][2] > width
                           or region["box"][1] + region["box"][3] > height]
                if outside:
                    result.problem("region-outside", f"Region(s) {', '.join(outside)} do not lie inside the "
                                                     f"{width}x{height} frame.", "blocked")
                    ended = "outside"
                    break
            v = frame.max(axis=2)
            if mode == "auto":
                if (len(stack) + 1) * v.nbytes > FRAME_BUDGET:
                    ended = "budget"
                    break
                stack.append(v)
            else:
                levels.append([level(v, region["box"]) for region in given])
            peak = frame.copy() if peak is None else np.maximum(peak, frame, out=peak)
            times.append(moment)
    except Problem as problem:
        result.fail(problem)
    except Exception as error:  # noqa: BLE001 - any failure still restores and closes the camera
        result.problem("error", f"{type(error).__name__}: {error}", "error")
    finally:
        close(handle, reader, life, result, requested, before, opened if args.resolution else None)
    if ended != "outside" and result["status"] != "error":
        if peak is not None:
            _measure(result, args, mode, given, times, levels, stack, peak, requested)
        _judge(result, ended, len(times), args, camera.alias, size)
    return result.finish(report.watch)


def _measure(result: Result, args: argparse.Namespace, mode: str, given: list[dict[str, Any]], times: list[float],
             levels: list[list[float]], stack: list[np.ndarray], peak: np.ndarray,
             requested: dict[str, float]) -> None:
    count = len(times)
    t = np.asarray(times, np.float64) - times[0]
    duration = float(t[-1])
    fps = (count - 1) / duration if count > 1 and duration > 0 else None
    window = result["watch"]
    window.update(duration=round(duration, 4), frames=count, fps=None if fps is None else round(fps, 3),
                  maxBlinkHz=None if fps is None else round(fps / 2, 3))
    regions = given
    if mode == "auto":
        regions, found, series = find_spots(stack, args.min_contrast)
        window["found"] = found
        if found > MAX_SPOTS:
            result.note("spots-capped", f"{found} spots changed; the {MAX_SPOTS} with the largest change are measured.")
        if not regions:
            result.note("no-change", f"No light changed by {args.min_contrast:g} levels or more and reached half "
                                     "brightness; a steady or dim light needs --region.")
    else:
        series = np.asarray(levels, np.float64).reshape(count, len(regions))
    gaps: list[tuple[float, float]] = []
    if count > 2:
        intervals = np.diff(t)
        typical = float(np.median(intervals))
        if typical > 0:
            gaps = [(float(t[i]), float(t[i + 1])) for i in np.flatnonzero(intervals > GAP * typical)]
        if gaps:
            longest = max(end - start for start, end in gaps)
            result.problem("frame-gaps", f"{len(gaps)} gap(s) in the frame timing, the longest {1000 * longest:.0f} ms "
                                         f"(typical {1000 * typical:.0f} ms): periods across a gap are left out and "
                                         "transitions near one are timed coarsely.", "incomplete")
    entries, timelines = [], []
    for index, region in enumerate(regions):
        entry, edges = classify(t, series[:, index], args.min_contrast, fps, gaps)
        if entry["state"] in LIT and entry["threshold"] is not None:
            entry["color"], entry["hue"] = colour(peak, region["box"], entry["threshold"])
        entries.append({**region, **entry})
        timelines.append({"name": region["name"], "transitions": [{"t": round(moment, 4), "on": lit}
                                                                  for moment, lit in edges[:TRANSITIONS]],
                          "truncated": len(edges) > TRANSITIONS})
    result["regions"] = entries
    result["timelines"] = timelines
    for name, image in (("peak.png", peak), ("overlay.png", overlay(peak, entries))):
        ok, encoded = cv2.imencode(".png", image)
        if not ok:
            raise Problem("write", f"{name} could not be encoded as PNG.")
        result.write_bytes(name, encoded.tobytes())
    rows = ["t," + ",".join(region["name"] for region in regions)]
    rows += [f"{t[i]:.4f}," + ",".join(f"{value:.1f}" for value in series[i]) for i in range(count)]
    result.write("levels.csv", "\n".join(rows) + "\n")
    if "exposure" not in requested:
        result.note("auto-exposure", "Exposure stayed automatic: levels may follow the camera's exposure; --exposure "
                                     "fixes it.")
    if fps:
        result.note("frame-rate-limit", f"At {fps:.1f} fps a blink faster than {fps / 2:.1f} Hz can look slower than it "
                                        "is; too-fast marks lights whose on runs and off runs both last one or two "
                                        "frames.")


def _judge(result: Result, ended: str, frames: int, args: argparse.Namespace, alias: str,
           size: tuple[str, str] | None) -> None:
    if ended == "size" and size:
        result.problem("frame-size-changed", f"The camera switched from {size[0]} to {size[1]} frames after "
                                             f"{result['watch']['duration']:.2f} s; the frames before are measured.",
                       "incomplete")
    elif ended == "budget":
        result.problem("memory-limit", f"An automatic watch holds at most {FRAME_BUDGET // (1024 * 1024)} MiB of frames: "
                                       f"it ended after {result['watch']['duration']:.2f} s of {args.seconds:g} s; "
                                       "give --region or a smaller --resolution to watch longer.", "incomplete")
    elif ended == "stop":
        result.problem("stopped", f"Stopped by VERA after {result['watch']['duration']:.2f} s of {args.seconds:g} s; "
                                  "the frames read so far are measured.", "interrupted")
    elif ended in ("timeout", "failed"):
        how = (f"answered no read within {args.frame_timeout:g} s" if ended == "timeout"
               else f"failed {FAILED_IN_A_ROW} reads in a row")
        if not frames:
            result.problem("camera-unavailable", f"{alias} gave no frame: it {how}.", "blocked")
        else:
            result.problem("frame-timeout" if ended == "timeout" else "frames-missing",
                           f"{alias} {how} after {frames} frames; those are measured.", "incomplete")
    if result["dropped"]:
        result.problem("frames-dropped", f"{result['dropped']} frame read(s) failed.", "incomplete")
