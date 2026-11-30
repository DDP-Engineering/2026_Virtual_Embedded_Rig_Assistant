"""Labelled image sets: check, evaluate per split, flag a reused test split (spec REQ-DATA-945323e2 sections 3-4)."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import images as imageset
from . import overlay, recipe as recipes, report, stats
from .errors import Refused
from .evaluate import applies, inspect
from .result import Result
from .workspace import PathRefused, regular_file

LIMIT_IMAGES = 2000
LIMIT_BYTES = 4 * 1024 * 1024


def _invalid(message: str) -> Refused:
    return Refused("dataset-invalid", message)


def load(cwd: Path, spelled: Path, raw: str) -> tuple[list[dict[str, Any]], imageset.ImageSet, str]:
    """The entries (with resolved item), the image set and the dataset file's SHA-256."""
    try:
        path = regular_file(cwd, raw, "--dataset", spelled)
    except PathRefused as error:
        raise Refused("request", str(error)) from error
    data = path.read_bytes()[: LIMIT_BYTES + 1]
    if len(data) > LIMIT_BYTES:
        raise _invalid("The dataset is larger than 4 MiB.")
    try:
        document = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as error:
        raise _invalid(f"The dataset is not valid UTF-8 JSON: {error}") from error
    if not (isinstance(document, dict) and document.get("format") == 1 and document.get("kind") == "inspection-dataset"
            and set(document) <= {"format", "kind", "images", "note"}):
        raise _invalid("The dataset needs format 1, kind inspection-dataset and an images list, nothing else.")
    listed = document.get("images")
    if not (isinstance(listed, list) and 1 <= len(listed) <= LIMIT_IMAGES):
        raise _invalid(f"The dataset lists 1-{LIMIT_IMAGES} images.")
    entries, items, seen, contents = [], [], set(), {}
    for index, entry in enumerate(listed):
        where = f"images[{index}]"
        if not (isinstance(entry, dict) and set(entry) <= {"file", "label", "defect", "split", "note"}
                and isinstance(entry.get("file"), str)):
            raise _invalid(f"{where} needs file, label and split, and no other field.")
        if entry.get("label") not in ("good", "defect"):
            raise _invalid(f"{where} ({entry['file'][:80]}) has label {str(entry.get('label'))[:20]!r}; use good or defect.")
        if entry.get("split") not in ("tune", "test"):
            raise _invalid(f"{where} ({entry['file'][:80]}) has split {str(entry.get('split'))[:20]!r}; use tune or test.")
        raw_file = entry["file"] if Path(entry["file"]).is_absolute() else str(Path(raw).parent / entry["file"])
        try:
            file = regular_file(cwd, raw_file, f"--dataset {where}", spelled)
        except PathRefused as error:
            raise _invalid(f"{where}: {error}") from error
        key = str(file).casefold()
        if key in seen:
            raise _invalid(f"{where} names {entry['file'][:80]} a second time.")
        seen.add(key)
        if file.stat().st_size > imageset.MAX_BYTES:
            raise _invalid(f"{where} ({entry['file'][:80]}) is larger than 64 MiB.")
        item = imageset.Item(entry["file"], file, hashlib.sha256(file.read_bytes()).hexdigest())
        if item.sha256 in contents:
            raise _invalid(f"{where} ({entry['file'][:80]}) is the same image as {contents[item.sha256][:80]}: one "
                           "image counted twice, or in both splits, would bias the rates.")
        contents[item.sha256] = entry["file"]
        items.append(item)
        entries.append({**{k: entry[k] for k in ("file", "label", "split") }, **(
            {"defect": entry["defect"]} if isinstance(entry.get("defect"), str) else {}), "_item": item})
    return entries, imageset.ImageSet("dataset", path.parent, raw, items), hashlib.sha256(data).hexdigest()


def test_set(entries: list[dict[str, Any]]) -> str | None:
    hashes = sorted(entry["_item"].sha256 for entry in entries if entry["split"] == "test")
    return hashlib.sha256("\n".join(hashes).encode()).hexdigest() if hashes else None


def earlier_test_runs(base: Path, own: str, test: str, recipe_sha: str) -> list[str]:
    """Run ids of earlier dataset runs in `base` that evaluated the same test images with another recipe."""
    found = []
    for path in sorted(base.glob("*/result.json")):
        if path.parent.name == own:
            continue
        try:
            document = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, ValueError):
            continue
        inputs = document.get("inputs") if isinstance(document, dict) else None
        if (isinstance(inputs, dict) and document.get("kind") == "inspection-result"
                and document.get("operation") == "evaluate-dataset" and document.get("status") == "completed"
                and inputs.get("testSet") == test
                and inputs.get("split") in ("test", "all")
                and (inputs.get("recipe") or {}).get("sha256") != recipe_sha):
            found.append(str(document.get("runId")))
    return found


def evaluate_dataset(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    recipe = recipes.load(cwd, spelled, args.recipe)
    entries, images, digest = load(cwd, spelled, args.dataset)
    chosen = [entry for entry in entries if args.split == "all" or entry["split"] == args.split]
    if not chosen:
        raise _invalid(f"The dataset has no image in split {args.split}.")
    images.items = [entry["_item"] for entry in chosen]
    notes = applies(recipe, images)
    result = Result("evaluate-dataset", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    result.engines(opencv=cv2.__version__, numpy=np.__version__)
    for code, message in notes:
        result.note(code, message)
    test = test_set(chosen)
    result["inputs"] = {**recipe.inputs, "dataset": {"path": args.dataset, "sha256": digest}, "split": args.split,
                        "testSet": test}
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
    result["images"] = rows
    result["metrics"] = {split: stats.metrics([r for r in rows if r["split"] == split])
                         for split in ("tune", "test") if any(r["split"] == split for r in rows)}
    result["criteriaCounts"] = {cid: {"fail": failed_by[cid], "unknown": unknown_by[cid]} for cid in failed_by}
    if test is not None:
        base = result.folder.parent if result.folder is not None else cwd
        reused = earlier_test_runs(base, str(result["runId"]), test, recipe.sha256)
        if reused:
            result.note("test-reused", f"The test images were already evaluated with another recipe in run(s) "
                                       f"{', '.join(reused[:10])}: these test metrics no longer come from images unseen "
                                       "while tuning.")
    result.note("rates", "False accept: defect judged pass; false reject: good judged fail; unknown is never an "
                         "accept. Intervals: Wilson 95 %. A classifier's confidence is not a measurement uncertainty.")
    return result.finish(report.evaluate_dataset)
