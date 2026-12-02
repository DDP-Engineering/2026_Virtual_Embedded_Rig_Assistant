"""Per-frame quality measures and the flags that make a capture incomplete (spec REQ-DATA-2be517ef section 4).

The levels are of the 8-bit grey image: mean level, sharpness as the variance of the Laplacian (scale-dependent, so a
frame is called blurred only against the median of its own run) and the fraction of pixels at 0 or 255.
"""

from __future__ import annotations

import statistics
from typing import Any

import cv2
import numpy as np

DARK = 25.0
BRIGHT = 230.0
CLIPPED = 0.2
BLURRED = 0.25
BLUR_MIN_FRAMES = 3


def grey(image: np.ndarray) -> np.ndarray:
    if image.ndim == 2:
        return image
    if image.shape[2] == 4:
        return cv2.cvtColor(image, cv2.COLOR_BGRA2GRAY)
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)


def eight_bit(image: np.ndarray) -> np.ndarray:
    if image.dtype == np.uint8:
        return image
    if image.dtype == np.uint16:
        return (image >> 8).astype(np.uint8)
    return np.clip(image, 0, 255).astype(np.uint8)


def measure(image: np.ndarray) -> dict[str, Any]:
    level = eight_bit(grey(image))
    mean = float(level.mean())
    sharpness = float(cv2.Laplacian(level, cv2.CV_64F).var())
    clipped = float(np.count_nonzero((level == 0) | (level == 255)) / level.size)
    flags = []
    if mean < DARK:
        flags.append("dark")
    if mean > BRIGHT:
        flags.append("bright")
    if clipped > CLIPPED:
        flags.append("clipped")
    return {"mean": round(mean, 2), "sharpness": round(sharpness, 2), "clipped": round(clipped, 4), "flags": flags}


def flag_blur(frames: list[dict[str, Any]]) -> None:
    """Flag frames whose sharpness is below a quarter of the median of the run's well-exposed frames (at least three):
    a dark or saturated frame has little texture whatever its focus, so it is judged by its exposure flag only."""
    exposed = [frame for frame in frames if not frame["flags"]]
    if len(exposed) < BLUR_MIN_FRAMES:
        return
    median = statistics.median(frame["sharpness"] for frame in exposed)
    for frame in exposed:
        if median > 0 and frame["sharpness"] < BLURRED * median:
            frame["flags"].append("blurred")
