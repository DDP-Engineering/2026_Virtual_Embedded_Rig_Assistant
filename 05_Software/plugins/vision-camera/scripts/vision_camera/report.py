"""report.md of each run: what was done, on which camera and images, with which result (spec REQ-DATA-2be517ef §4).

The report repeats result.json in readable form; result.json stays the record. Device names and paths are data and
are written inside code spans.
"""

from __future__ import annotations

from typing import Any


def _code(value: Any) -> str:
    text = str(value).replace("`", "'").replace("\n", " ")
    return f"`{text}`"


def _number(value: float | None, digits: int) -> str:
    return "-" if value is None else f"{value:.{digits}f}"


def _head(document: dict[str, Any], title: str) -> list[str]:
    tool = document["tool"]
    engines = ", ".join(f"{key} {value}" for key, value in tool.items() if key not in ("name", "version"))
    lines = [f"# {title}", "",
             f"- Run: {_code(document['runId'])}, {document['started']} - {document['ended']}",
             f"- Status: **{document['status']}**, verdict: **{document['verdict']}**",
             f"- Tool: vision-camera {tool['version']}" + (f" ({engines})" if engines else ""),
             f"- Host: {document['host']['platform']}, Python {document['host']['python']}"]
    camera = document.get("camera")
    if camera:
        lines.append(f"- Camera: {_code(camera.get('alias'))} = {_code(camera.get('name'))} "
                     f"({_code(camera.get('resource'))}), backend {camera.get('backend')} index {camera.get('index')}, "
                     f"path {_code(camera.get('path'))}")
    return lines


def _tail(document: dict[str, Any]) -> list[str]:
    lines: list[str] = []
    if document["problems"]:
        lines += ["", "## Problems", ""] + [f"- **{item['code']}**: {item['message']}" for item in document["problems"]]
    if document["notes"]:
        lines += ["", "## Notes", ""] + [f"- {item['code']}: {item['message']}" for item in document["notes"]]
    return lines + [""]


def inspect(document: dict[str, Any]) -> str:
    lines = _head(document, "Camera inspection")
    fmt = document.get("stream")
    if fmt:
        lines += ["", "## Negotiated format", "",
                  f"{fmt['width']} x {fmt['height']} at {fmt['fps']} fps, FourCC {fmt.get('fourcc')}, API {fmt['api']}"]
    if document.get("resolutions"):
        lines += ["", "## Resolutions", "", "| Requested | Read back | Frame | Supported |", "|---|---|---|---|"]
        for entry in document["resolutions"]:
            frame = "x".join(map(str, entry["frame"])) if entry["frame"] else "none"
            lines.append(f"| {entry['requested'][0]}x{entry['requested'][1]} | {entry['readback'][0]}x"
                         f"{entry['readback'][1]} | {frame} | {'yes' if entry['supported'] else 'no'} |")
    if document.get("controls"):
        lines += ["", "## Controls (as the backend reports them)", "", "| Control | Value |", "|---|---|"]
        lines += [f"| {name} | {value:g} |" for name, value in document["controls"].items()]
    return "\n".join(lines + _tail(document))


def capture(document: dict[str, Any]) -> str:
    lines = _head(document, "Camera capture")
    fmt = document.get("stream")
    frames = document.get("frames", [])
    if fmt:
        lines.append(f"- Format: {fmt['width']} x {fmt['height']}, {fmt['fps']} fps, FourCC {fmt.get('fourcc')}")
    lines.append(f"- Frames: {len(frames)} of {document['limits']['frames']} saved, {document.get('dropped', 0)} "
                 f"failed read(s), physical state {document.get('physical')}")
    settings = document.get("settings") or {}
    if settings.get("requested"):
        lines += ["", "## Settings", "", "| Control | Requested | Before | Read back | Restored |", "|---|---|---|---|---|"]
        names = sorted(set(settings.get("before", {})) | set(settings.get("requested", {})) - {"resolution"})
        for name in names:
            cells = [settings.get(key, {}).get(name, "") for key in ("requested", "before", "readback", "restored")]
            lines.append(f"| {name} | " + " | ".join(str(cell) for cell in cells) + " |")
    if frames:
        lines += ["", "## Frames", "", "| File | t (s) | Mean | Sharpness | Clipped | Flags |", "|---|---|---|---|---|---|"]
        for frame in frames:
            lines.append(f"| {frame['file']} | {frame['t']} | {frame['mean']} | {frame['sharpness']} | "
                         f"{frame['clipped']} | {', '.join(frame['flags'])} |")
    lines += ["", "The frames stay in this folder; VERA uploads nothing."]
    return "\n".join(lines + _tail(document))


def target(document: dict[str, Any]) -> str:
    entry = document["target"]
    page = entry["page"]
    lines = _head(document, "Chessboard calibration target") + [
        "", f"- Board: {entry['squares'][0]} x {entry['squares'][1]} squares of {entry['squareMm']:g} mm "
            f"({entry['inner'][0]} x {entry['inner'][1]} inner corners), {entry['boardMm'][0]:g} x "
            f"{entry['boardMm'][1]:g} mm",
        f"- Page: {page['name']} {page['orientation']}, {page['widthMm']:g} x {page['heightMm']:g} mm",
        "", "Print target.svg at 100 % (no \"fit to page\"), glue it flat to a rigid board, measure one square with a "
            "caliper and give that value to `camera calibrate --square-mm`."]
    return "\n".join(lines + _tail(document))


def calibrate(document: dict[str, Any]) -> str:
    lines = _head(document, "Camera calibration")
    entry = document.get("calibration")
    if entry:
        k = entry["cameraMatrix"]
        lines += ["", "## Result", "",
                  f"- Usable: **{'yes' if entry['usable'] else 'no'}**",
                  f"- Image: {entry['image']['width']} x {entry['image']['height']} px, {entry['views']} views, "
                  f"coverage {entry['coverage']:.0%}",
                  f"- RMS reprojection error: {entry['rms']:.4f} px",
                  f"- fx {k[0][0]:.3f}, fy {k[1][1]:.3f}, cx {k[0][2]:.3f}, cy {k[1][2]:.3f} px "
                  f"(standard deviations {', '.join(f'{n} {v:g}' for n, v in entry['stdDeviations'].items())})",
                  f"- Distortion: {', '.join(f'{value:.6g}' for value in entry['distortion'])}"]
        lines += ["", "## Views", "", "| File | RMS (px) |", "|---|---|"]
        lines += [f"| {view['file']} | {view['rms']:.4f} |" for view in document.get("perView", [])]
    if document.get("rejected"):
        lines += ["", "## Not used", ""] + [f"- {item['file']}: {item['reason']}" for item in document["rejected"]]
    return "\n".join(lines + _tail(document))


def validate(document: dict[str, Any]) -> str:
    lines = _head(document, "Calibration validation on independent views")
    summary = document.get("summary")
    if summary:
        lines += ["", "## Summary", "",
                  f"- Views: {summary['views']}, worst RMS {summary['rmsMax']:.4f} px (limit "
                  f"{document['inputs']['maxRms']:g} px)",
                  f"- Planar error on held-out corners: worst {_number(summary['planarMaxMm'], 4)} mm "
                  f"({_number(summary['planarMaxPx'], 3)} px), RMS {_number(summary['planarRmsMm'], 4)} mm (tolerance "
                  + (f"{document['inputs']['tolerance']['mm']:g} mm)" if "mm" in document["inputs"]["tolerance"]
                     else f"{document['inputs']['tolerance']['px']:g} px)")]
    lines += ["", "## Views", "", "| File | Detected | RMS (px) | Planar max (mm) | Planar RMS (mm) | Pass |",
              "|---|---|---|---|---|---|"]
    for view in document.get("views", []):
        if view["detected"]:
            planar = view.get("planar") or {}
            lines.append(f"| {view['file']} | yes | {view['rms']:.4f} | {_number(planar.get('max'), 4)} | "
                         f"{_number(planar.get('rms'), 4)} | {'yes' if view['pass'] else 'no'} |")
        else:
            lines.append(f"| {view['file']} | no | | | | |")
    return "\n".join(lines + _tail(document))


def undistort(document: dict[str, Any]) -> str:
    lines = _head(document, "Undistorted images")
    lines += ["", f"- Alpha: {document['inputs']['alpha']:g}, valid region {document.get('validRoi')}",
              f"- Images: {len(document.get('images', []))} in undistorted/"]
    return "\n".join(lines + _tail(document))


def _cell(value: Any, digits: int) -> str:
    return "-" if value is None else f"{value:.{digits}f}"


def watch(document: dict[str, Any]) -> str:
    lines = _head(document, "Camera watch")
    window = document.get("watch") or {}
    fmt = document.get("stream")
    if fmt:
        lines.append(f"- Format: {fmt['width']} x {fmt['height']}, {fmt['fps']} fps reported, FourCC {fmt.get('fourcc')}")
    lines.append(f"- Window: {window.get('frames', 0)} frames over {_cell(window.get('duration'), 2)} s of "
                 f"{window.get('seconds')} s, {_cell(window.get('fps'), 1)} fps measured (blinks up to "
                 f"{_cell(window.get('maxBlinkHz'), 1)} Hz resolvable), regions {window.get('mode')}"
                 + (f", {window['found']} spot(s) found" if "found" in window else "")
                 + f", physical state {document.get('physical')}")
    settings = document.get("settings") or {}
    if settings.get("readback"):
        lines.append("- Settings read back: " + ", ".join(f"{name} {value:g}" for name, value in settings["readback"].items()))
    regions = document.get("regions") or []
    if regions:
        lines += ["", "## Lights", "",
                  "| Region | State | Hz | Duty | Jitter | Transitions | Colour | Level min / median / max | Box |",
                  "|---|---|---|---|---|---|---|---|---|"]
        for region in regions:
            level = region.get("level") or {}
            hz = _cell(region.get("hz"), 2) if region.get("atLeastHz") is None else f">= {region['atLeastHz']:.1f}"
            lines.append(f"| {region['name']} | {region['state']} | {hz} | {_cell(region.get('dutyCycle'), 2)} | "
                         f"{_cell(region.get('periodJitter'), 2)} | {region.get('transitions', 0)} | "
                         f"{region.get('color') or '-'} | {_cell(level.get('min'), 0)} / {_cell(level.get('median'), 0)}"
                         f" / {_cell(level.get('max'), 0)} | {region['box']} |")
        lines += ["", "Transitions are in result.json (`timelines`), the levels per frame in levels.csv; overlay.png "
                      "shows the regions on the peak image."]
    return "\n".join(lines + _tail(document))
