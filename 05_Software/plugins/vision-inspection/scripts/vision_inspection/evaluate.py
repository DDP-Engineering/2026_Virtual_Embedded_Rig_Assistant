"""One image against a recipe: quality, criteria, verdict, overlay (spec REQ-DATA-945323e2 sections 2 and 4)."""

from __future__ import annotations

import argparse
import hashlib
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import calib, overlay, recipe as recipes, report
from . import images as imageset
from .errors import Refused
from .measure import judge, measure, unit
from .result import Result
from .workspace import PathRefused, regular_file


def quality(grey: np.ndarray) -> dict[str, float]:
    return {"mean": round(float(grey.mean()), 3),
            "sharpness": round(float(cv2.Laplacian(grey, cv2.CV_64F).var()), 3),
            "clipped": round(float(np.count_nonzero((grey == 0) | (grey == 255)) / grey.size), 5)}


def unfit(measured: dict[str, float], limits: dict[str, float | None]) -> list[str]:
    reasons = []
    if measured["mean"] < (limits["minMean"] or 0):
        reasons.append(f"mean {measured['mean']:.1f} < {limits['minMean']:g}")
    if limits["maxMean"] is not None and measured["mean"] > limits["maxMean"]:
        reasons.append(f"mean {measured['mean']:.1f} > {limits['maxMean']:g}")
    if limits["maxClipped"] is not None and measured["clipped"] > limits["maxClipped"]:
        reasons.append(f"clipped {measured['clipped']:.3f} > {limits['maxClipped']:g}")
    if limits["minSharpness"] is not None and measured["sharpness"] < limits["minSharpness"]:
        reasons.append(f"sharpness {measured['sharpness']:.1f} < {limits['minSharpness']:g}")
    return reasons


def grey_of(image: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image


def inspect(recipe: recipes.Recipe, image: np.ndarray) -> dict[str, Any]:
    """The verdicts of one decoded image of the recipe's size; drawing data under `_blobs`."""
    grey = grey_of(image)
    measured = quality(grey)
    reasons = unfit(measured, recipe.quality)
    rows: list[dict[str, Any]] = []
    drawn: dict[str, list] = {}
    for criterion in recipe.criteria:
        row: dict[str, Any] = {"id": criterion.id, "roi": criterion.roi, "measure": criterion.measure,
                               "unit": unit(criterion, recipe.space), "rule": criterion.rule}
        if criterion.to:
            row["to"] = criterion.to
        if reasons:
            row.update(value=None, verdict="unknown", reason="image-quality")
        else:
            outcome = measure(criterion, grey, recipe.rois, recipe.space)
            drawn[criterion.id] = outcome.blobs
            if outcome.reason is not None:
                row.update(value=None, verdict="unknown", reason=outcome.reason)
            else:
                row.update(value=outcome.value, verdict=judge(criterion, outcome.value))
        rows.append(row)
    verdicts = {row["verdict"] for row in rows}
    verdict = "fail" if "fail" in verdicts else "unknown" if "unknown" in verdicts else "pass"
    return {"quality": measured, "unfit": reasons, "criteria": rows, "verdict": verdict, "_blobs": drawn}


def summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
    return {"pass": [row["id"] for row in rows if row["verdict"] == "pass"],
            "fail": [row["id"] for row in rows if row["verdict"] == "fail"],
            "unknown": [{"id": row["id"], "reason": row["reason"]} for row in rows if row["verdict"] == "unknown"]}


def applies(recipe: recipes.Recipe, images: imageset.ImageSet) -> list[tuple[str, str]]:
    """Refuse images of another size, or that the recipe's calibration does not apply to."""
    width, height = imageset.check_sizes(images)
    if (width, height) != (recipe.width, recipe.height):
        raise Refused("size-mismatch", f"The images are {width}x{height}; the recipe {recipe.name} is for "
                                       f"{recipe.width}x{recipe.height}. ROIs and calibration apply to that size only.")
    if recipe.calibration is None:
        return [("uncalibrated", "The recipe has no calibration: lens distortion is not corrected.")]
    return calib.applies(recipe.calibration, images)


def evaluate_image(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    recipe = recipes.load(cwd, spelled, args.recipe)
    try:
        path = regular_file(cwd, args.image, "--image", spelled)
    except PathRefused as error:
        raise Refused("request", str(error)) from error
    item = imageset.Item(path.name, path, hashlib.sha256(path.read_bytes()).hexdigest())
    notes = applies(recipe, imageset.ImageSet("file", path.parent, args.image, [item]))
    image = imageset.decode(item)
    assert image is not None
    result = Result("evaluate-image", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    result.engines(opencv=cv2.__version__, numpy=np.__version__)
    for code, message in notes:
        result.note(code, message)
    outcome = inspect(recipe, image)
    result["inputs"] = {**recipe.inputs, "image": {"path": args.image, "sha256": item.sha256}}
    result["recipe"] = {"name": recipe.name, "units": recipe.units, "space": recipe.space.source}
    result["image"] = {"path": args.image, "sha256": item.sha256, "width": recipe.width, "height": recipe.height,
                       "quality": outcome["quality"]}
    result["criteria"] = outcome["criteria"]
    result["summary"] = summary(outcome["criteria"])
    result["verdict"] = outcome["verdict"]
    if outcome["unfit"]:
        result.problem("image-quality", "The image is outside the recipe's quality limits: "
                                        f"{'; '.join(outcome['unfit'])}. Every criterion is unknown.")
    result.write_bytes("input.png", cv2.imencode(".png", image)[1].tobytes())
    result.write_bytes("overlay.png", overlay.draw(image, recipe, outcome))
    return result.finish(report.evaluate_image)
