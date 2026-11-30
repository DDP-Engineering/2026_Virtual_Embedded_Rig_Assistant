"""The overlay of an evaluated image: ROIs and measured objects coloured by verdict, and a legend strip below the
image with one line per criterion (labels beside the ROIs would overlap where ROIs are close)."""

from __future__ import annotations

from typing import Any

import cv2
import numpy as np

COLOURS = {"pass": (60, 170, 60), "fail": (40, 40, 220), "unknown": (0, 165, 255), None: (160, 160, 160)}
ORDER = {"fail": 3, "unknown": 2, "pass": 1, None: 0}
FONT = cv2.FONT_HERSHEY_SIMPLEX


def _label(image: np.ndarray, text: str, origin: tuple[int, int], colour: tuple[int, int, int], scale: float) -> None:
    """Text on a dark box, so it reads on any background."""
    thickness = max(1, round(scale * 1.6))
    (width, height), base = cv2.getTextSize(text, FONT, scale, thickness)
    x, y = origin
    y = max(height + 2, y)
    cv2.rectangle(image, (x - 2, y - height - 2), (x + width + 2, y + base), (25, 25, 25), -1)
    cv2.putText(image, text, (x, y), FONT, scale, colour, thickness, cv2.LINE_AA)


def _value(row: dict[str, Any]) -> str:
    value = row["value"]
    if value is None:
        return f"unknown ({row.get('reason')})"
    if isinstance(value, list):
        value = "(" + ", ".join(f"{v:.3f}" for v in value) + ")"
    elif isinstance(value, float):
        value = f"{value:.3f}"
    return f"{value} {row['unit'] or ''}".strip()


def draw(image: np.ndarray, recipe: Any, outcome: dict[str, Any]) -> bytes:
    canvas = image.copy() if image.ndim == 3 else cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
    scale = max(0.45, canvas.shape[1] / 2200)
    line = max(1, round(scale * 2))
    worst: dict[str, str | None] = {name: None for name in recipe.rois}
    for row in outcome["criteria"]:
        for roi in (row["roi"], row.get("to")):
            if roi and ORDER[row["verdict"]] > ORDER[worst[roi]]:
                worst[roi] = row["verdict"]
        for blob in outcome["_blobs"].get(row["id"], []):
            contour = np.round(blob.outline).astype(np.int32).reshape(-1, 1, 2)
            cv2.drawContours(canvas, [contour], -1, COLOURS[row["verdict"]], line, cv2.LINE_AA)
    for name, (x, y, w, h) in recipe.rois.items():
        cv2.rectangle(canvas, (x, y), (x + w, y + h), COLOURS[worst[name]], line)
        _label(canvas, name, (x + 2, y - 4), COLOURS[worst[name]], scale)
    rows = outcome["criteria"]
    step = round(26 * scale) + 6
    legend = np.full((step * (len(rows) + 1) + 8, canvas.shape[1], 3), 25, np.uint8)
    _label(legend, f"{recipe.name}: {outcome['verdict']}", (8, step), COLOURS[outcome["verdict"]], scale * 1.2)
    for index, row in enumerate(rows):
        roi = row["roi"] + (f" -> {row['to']}" if row.get("to") else "")
        _label(legend, f"{row['verdict']:<7}  {row['id']} [{roi}] {row['measure']}: {_value(row)}",
               (8, step * (index + 2)), COLOURS[row["verdict"]], scale)
    return cv2.imencode(".png", np.vstack([canvas, legend]))[1].tobytes()
