"""Segmentation, objects and the seven measures (spec REQ-DATA-945323e2 section 2).

Objects are the 8-connected components of a ROI's segmented mask with at least `minAreaPx` pixels. Areas use each
object's pixel count times the mapping's local area scale at its centroid (a contour polygon would lose about half a
pixel all around a small hole); centroids come from the components; angles from the minimum-area rectangle of the
largest object's outline mapped to the plane. A measure that needs an object and finds none, or whose largest object
touches the ROI border, is unknown - never a pass.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any

import cv2
import numpy as np

from .plane import Space
from .recipe import NEEDS_OBJECT, Criterion


@dataclass
class Blob:
    pixels: int
    centroid: tuple[float, float]  # image pixels
    outline: np.ndarray  # image pixels, N x 2
    touches: bool


@dataclass
class Outcome:
    value: Any = None
    reason: str | None = None
    blobs: list[Blob] = field(default_factory=list)


def segment(grey: np.ndarray, settings: dict[str, Any]) -> np.ndarray:
    image = cv2.GaussianBlur(grey, (settings["blur"], settings["blur"]), 0) if settings["blur"] else grey
    if settings["method"] == "otsu":
        threshold, _ = cv2.threshold(image, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    else:
        threshold = settings["threshold"]
    above = image > threshold
    if above.all() or not above.any() or float(image[above].mean()) - float(image[~above].mean()) < settings["minContrast"]:
        # No two populations of grey levels: a uniform background or noise holds no object.
        return np.zeros(image.shape, np.uint8)
    mask = above if settings["polarity"] == "bright" else ~above
    return mask.astype(np.uint8)


def blobs(grey: np.ndarray, rect: tuple[int, int, int, int], settings: dict[str, Any]) -> list[Blob]:
    x, y, w, h = rect
    mask = segment(grey[y:y + h, x:x + w], settings)
    count, labels, stats, centroids = cv2.connectedComponentsWithStats(mask, connectivity=8)
    found = []
    for label in range(1, count):
        left, top, width, height, area = (int(v) for v in stats[label])
        if area < settings["minAreaPx"]:
            continue
        piece = (labels[top:top + height, left:left + width] == label).astype(np.uint8)
        contours, _ = cv2.findContours(piece, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        outline = max(contours, key=len).reshape(-1, 2).astype(np.float64) + (x + left, y + top)
        touches = left == 0 or top == 0 or left + width == w or top + height == h
        found.append(Blob(area, (float(centroids[label][0]) + x, float(centroids[label][1]) + y), outline, touches))
    return sorted(found, key=lambda blob: blob.pixels, reverse=True)


def _largest(found: list[Blob], space: Space) -> tuple[Blob | None, str | None]:
    if not found:
        return None, "no-object"
    if found[0].touches:
        return found[0], "object-cut"
    if not space.inside(space.map(found[0].outline)):
        return found[0], "outside-reference"
    return found[0], None


def _area(blob: Blob, space: Space) -> float:
    return blob.pixels * space.area_scale(blob.centroid)


def _angle(blob: Blob, space: Space) -> float:
    box = cv2.boxPoints(cv2.minAreaRect(space.map(blob.outline).astype(np.float32)))
    edges = [box[1] - box[0], box[2] - box[1]]
    long = max(edges, key=lambda edge: float(np.hypot(*edge)))
    angle = math.degrees(math.atan2(float(long[1]), float(long[0])))
    return angle - 180.0 if angle > 90.0 else angle + 180.0 if angle <= -90.0 else angle


def measure(criterion: Criterion, grey: np.ndarray, rois: dict[str, tuple[int, int, int, int]],
            space: Space) -> Outcome:
    rect = rois[criterion.roi]
    if criterion.measure == "mean":
        x, y, w, h = rect
        return Outcome(round(float(grey[y:y + h, x:x + w].mean()), 3))
    found = blobs(grey, rect, criterion.segment)
    if criterion.measure == "count":
        inside = [blob for blob in found if not blob.touches]
        if any(not space.inside(space.map(blob.outline)) for blob in inside):
            return Outcome(None, "outside-reference", inside)
        return Outcome(len(inside), blobs=inside)
    if criterion.measure == "area":
        if any(not space.inside(space.map(blob.outline)) for blob in found):
            return Outcome(None, "outside-reference", found)
        return Outcome(round(sum(_area(blob, space) for blob in found), 4), blobs=found)
    blob, reason = _largest(found, space)
    shown = [blob] if blob is not None else []
    if reason is not None:
        return Outcome(None, reason, shown)
    assert blob is not None
    if criterion.measure == "diameter":
        return Outcome(round(2.0 * math.sqrt(_area(blob, space) / math.pi), 4), blobs=shown)
    if criterion.measure == "angle":
        return Outcome(round(_angle(blob, space), 4), blobs=shown)
    centre = space.map(np.array([blob.centroid]))[0]
    if criterion.measure == "position":
        return Outcome([round(float(centre[0]), 4), round(float(centre[1]), 4)], blobs=shown)
    assert criterion.measure == "distance" and criterion.to is not None
    other, reason = _largest(blobs(grey, rois[criterion.to], criterion.segment), space)
    if reason is not None or other is None:
        return Outcome(None, reason or "no-object", shown + ([other] if other else []))
    far = space.map(np.array([other.centroid]))[0]
    return Outcome(round(float(np.hypot(*(far - centre))), 4), blobs=shown + [other])


def judge(criterion: Criterion, value: Any) -> str:
    rule = criterion.rule
    if "equals" in rule:
        return "pass" if value == rule["equals"] else "fail"
    if "nominal" in rule:
        if criterion.measure == "position":
            error = math.hypot(value[0] - rule["nominal"][0], value[1] - rule["nominal"][1])
        else:
            error = abs(value - rule["nominal"])
        return "pass" if error <= rule["tolerance"] else "fail"
    low, high = rule.get("min", -math.inf), rule.get("max", math.inf)
    return "pass" if low <= value <= high else "fail"


def unit(criterion: Criterion, space: Space) -> str | None:
    length = space.unit
    return {"area": f"{length}2", "diameter": length, "position": length, "distance": length, "angle": "deg",
            "count": None, "mean": "grey"}[criterion.measure]


def needs_object(criterion: Criterion) -> bool:
    return criterion.measure in NEEDS_OBJECT
