"""report: Markdown and HTML over power-profiler runs (spec REQ-DATA-dd3e4fe1 section 7, REQ-FUNC-93ac5faa)."""

from __future__ import annotations

import html
import math
from pathlib import Path
from typing import Any

from . import capfile

COLUMNS = 1000


def svg(capture: capfile.Capture, title: str) -> str:
    """Current versus time as a min/max envelope over at most 1000 columns; gaps stay empty."""
    t, current = capture.t, capture.current
    t0, t1 = t[0], t[-1]
    width, height, pad = 800, 240, 30
    bins: list[tuple[float, float] | None] = [None] * COLUMNS
    for time, value in zip(t, current):
        if value is None:
            continue
        index = min(COLUMNS - 1, int((time - t0) / (t1 - t0) * COLUMNS)) if t1 > t0 else 0
        low_high = bins[index]
        bins[index] = (value, value) if low_high is None else (min(low_high[0], value), max(low_high[1], value))
    values = [v for pair in bins if pair for v in pair]
    lo, hi = (min(values), max(values)) if values else (0.0, 1.0)
    if not hi > lo:
        hi = lo + (abs(lo) or 1.0)

    def y(value: float) -> float:
        return pad + (hi - value) / (hi - lo) * (height - 2 * pad)

    lines = []
    for index, pair in enumerate(bins):
        if pair is None:
            continue
        x = pad + index / COLUMNS * (width - 2 * pad)
        lines.append(f'<line x1="{x:.1f}" y1="{y(pair[1]):.1f}" x2="{x:.1f}" y2="{max(y(pair[0]), y(pair[1]) + 0.5):.1f}"/>')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}">'
            f'<title>{html.escape(title)}</title><rect width="100%" height="100%" fill="white"/>'
            f'<g stroke="#0f6e56" stroke-width="0.8">{"".join(lines)}</g>'
            f'<g font-family="sans-serif" font-size="11" fill="#333">'
            f'<text x="{pad}" y="16">{html.escape(title)}</text>'
            f'<text x="{pad}" y="{height - 8}">{t0:.6g} s</text><text x="{width - pad - 60}" y="{height - 8}">{t1:.6g} s</text>'
            f'<text x="2" y="{pad + 4}">{hi:.4g} A</text><text x="2" y="{height - pad}">{lo:.4g} A</text></g></svg>\n')


PREFIXES = ((1.0, ""), (1e-3, "m"), (1e-6, "u"), (1e-9, "n"))


def value(entry: Any, unit: str) -> str:
    """A quantity with the prefix an engineer reads it in (12.5 mA, not 0.0125 A)."""
    if isinstance(entry, dict):
        entry = entry.get("value", entry.get("mean"))
    if entry is None:
        return "withheld" if unit in ("J", "C") else "unknown"
    if isinstance(entry, (int, float)) and math.isfinite(entry):
        scale, prefix = next(((s, p) for s, p in PREFIXES if abs(entry) >= s), PREFIXES[0 if entry == 0 else -1])
        return f"{entry / scale:.4g} {prefix}{unit}"
    return f"{entry} {unit}"


def plain(entry: Any, unit: str) -> str:
    return "unknown" if entry is None else f"{entry:.4g} {unit}"


def summary_lines(document: dict[str, Any]) -> list[str]:
    operation = document.get("operation")
    lines = [f"- operation `{operation}`, status **{document.get('status')}**"]
    meter = document.get("meter") or {}
    if meter and (meter.get("model") or meter.get("serial")):
        named = " ".join(str(part) for part in (meter.get("model"), meter.get("serial")) if part)
        profile = f", profile {meter.get('profile')} ({meter.get('profileStatus')})" if meter.get("profile") else ""
        lines.append(f"- meter {named} ({meter.get('source')}){profile}")
    elif meter:
        lines.append("- meter: imported (the file names no instrument)")
    if document.get("firmware"):
        firmware = document["firmware"]
        lines.append(f"- firmware {firmware.get('path')} sha256 {str(firmware.get('sha256'))[:16]}..., build id {firmware.get('buildId')}")
    timebase = document.get("timebase") or {}
    if timebase:
        rate = timebase.get("rate")
        lines.append(f"- timebase {timebase.get('clock')} clock, {f'{rate:.6g}' if isinstance(rate, (int, float)) else rate} Hz, "
                     f"{timebase.get('samples')} samples, "
                     f"uniform {timebase.get('uniform')}; gaps {len(document.get('gaps') or [])}, overflow {document.get('overflow')}")
    metrics = document.get("metrics") or {}
    if metrics:
        current, charge, energy = (metrics.get(name) or {} for name in ("current", "charge", "energy"))
        lines.append(f"- current mean {value(current.get('mean'), 'A')}, RMS {value(current.get('rms'), 'A')}, "
                     f"peak {value(current.get('max'), 'A')}")
        if metrics.get("energySource") == "none":
            energy_text = "energy not computed (no voltage in the capture)"
        else:
            energy_text = (f"energy {value(energy, 'J')} ({plain(energy.get('mWh'), 'mWh')}; source "
                           f"{metrics.get('energySource')})")
        lines.append(f"- charge {value(charge, 'C')} ({plain(charge.get('mAh'), 'mAh')}), {energy_text}")
    statistics = document.get("statistics") or {}
    if statistics:
        energy = statistics.get("energy") or {}
        charge = statistics.get("charge") or {}
        lines.append(f"- {statistics.get('complete')} of {statistics.get('events')} events complete; energy per event mean "
                     f"{value(energy.get('mean'), 'J') if energy else 'not computed'}, charge per event mean {value(charge.get('mean'), 'C')}; "
                     f"sync {(document.get('sync') or {}).get('method')}")
    for name, state in ((document.get("states") or {}).get("states") or {}).items():
        lines.append(f"- state `{name}`: {plain(state.get('seconds'), 's')}, mean current {value(state.get('meanCurrent'), 'A')}")
    if document.get("comparison"):
        comparison = document["comparison"]
        lines.append(f"- classification **{comparison.get('classification')}**, attribution: {comparison.get('attribution')}")
    if document.get("estimate"):
        life = document["estimate"]["life"]
        lines.append(f"- battery life about {life['days']:g} days (range {life['minDays']:g} to {life['maxDays']:g} days; "
                     f"{life['hours']:g} h, {life['years']:g} years)")
        for assumption in document["estimate"].get("assumptions") or []:
            lines.append(f"- assumption: {assumption}")
    for problem in document.get("problems") or []:
        lines.append(f"- problem `{problem.get('code')}`: {problem.get('message')}")
    for note in document.get("notes") or []:
        lines.append(f"- note `{note.get('code')}`: {note.get('message')}")
    return lines


def markdown(title: str, runs: list[tuple[str, dict[str, Any], str | None]]) -> str:
    out = [f"# {title}", ""]
    for path, document, image in runs:
        out += [f"## [{path}]({path}/result.json)", "", *summary_lines(document)]
        if image:
            out += ["", f"![current]({image})"]
        out.append("")
    return "\n".join(out)


def page(title: str, runs: list[tuple[str, dict[str, Any], str | None]]) -> str:
    body = [f"<h1>{html.escape(title)}</h1>"]
    for path, document, image in runs:
        items = "".join(f"<li>{html.escape(line[2:])}</li>" for line in summary_lines(document))
        body.append(f'<h2><a href="{html.escape(path)}/result.json">{html.escape(path)}</a></h2><ul>{items}</ul>')
        if image:
            body.append(f'<img src="{html.escape(image)}" alt="current versus time">')
    return ("<!doctype html><html><head><meta charset=\"utf-8\"><title>" + html.escape(title) + "</title></head><body>"
            + "".join(body) + "</body></html>\n")


def runs_of(folders: list[tuple[Path, str]]) -> list[tuple[Path, str, dict[str, Any]]]:
    """Each run's result.json with every artifact checked against its recorded SHA-256."""
    out = []
    for folder, shown in folders:
        document, _ = capfile.read_result(folder, f"--run {shown}")
        for item in document.get("artifacts") or []:
            if isinstance(item, dict) and isinstance(item.get("path"), str):
                capfile.member(folder, item["path"], document, f"--run {shown}", capfile.CSV_LIMIT)
        out.append((folder, shown, document))
    return out
