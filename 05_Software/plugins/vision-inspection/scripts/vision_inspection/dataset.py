"""Labelled image sets: check, evaluate per split, flag a reused test split (spec REQ-DATA-945323e2 sections 3-4)."""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import images as imageset
from . import labelled, overlay, recipe as recipes, report
from .evaluate import applies, inspect
from .result import Result

def evaluate_dataset(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    recipe = recipes.load(cwd, spelled, args.recipe)
    entries, images, digest = labelled.load(cwd, spelled, args.dataset)
    chosen = labelled.chosen(entries, args.split)
    images.items = [entry["_item"] for entry in chosen]
    notes = applies(recipe, images)
    result = Result("evaluate-dataset", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    result.engines(opencv=cv2.__version__, numpy=np.__version__)
    for code, message in notes:
        result.note(code, message)
    test = labelled.test_set(chosen)
    result["inputs"] = {**recipe.inputs, "dataset": {"path": args.dataset, "sha256": digest}, "split": args.split,
                        "testSet": test, "methodKind": "recipe", "methodSha256": recipe.sha256}
    result["recipe"] = {"name": recipe.name, "units": recipe.units, "space": recipe.space.source}
    rows, failed_by, unknown_by = [], {c.id: 0 for c in recipe.criteria}, {c.id: 0 for c in recipe.criteria}
    for number, entry in enumerate(chosen, 1):
        image = imageset.decode(entry["_item"])
        assert image is not None
        outcome = inspect(recipe, image)
        row = {key: entry[key] for key in ("file", "label", "split", "defect") if key in entry}
        row.update(sha256=entry["_item"].sha256, verdict=outcome["verdict"],
                   failed=[c["id"] for c in outcome["criteria"] if c["verdict"] == "fail"],
                   unknown=[c["id"] for c in outcome["criteria"] if c["verdict"] == "unknown"])
        for cid in row["failed"]:
            failed_by[cid] += 1
        for cid in row["unknown"]:
            unknown_by[cid] += 1
        correct = (entry["label"] == "good" and row["verdict"] == "pass") or (
            entry["label"] == "defect" and row["verdict"] == "fail")
        if not correct:
            # Numbered: images of two folders may share a name.
            name = f"overlays/{number:04d}-{Path(entry['file']).stem}.png"
            result.write_bytes(name, overlay.draw(image, recipe, outcome))
            row["overlay"] = name
        rows.append(row)
    result["criteriaCounts"] = {cid: {"fail": failed_by[cid], "unknown": unknown_by[cid]} for cid in failed_by}
    labelled.conclude(result, rows, test, "recipe", recipe.sha256)
    return result.finish(report.evaluate_dataset)
