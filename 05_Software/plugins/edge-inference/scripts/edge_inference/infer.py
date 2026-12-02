"""infer-dataset: an ONNX classifier on a labelled image set, with the rates of vision-inspection (spec §4)."""

from __future__ import annotations

import argparse
import hashlib
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import host, images as imageset, labelled, model as models, report, spec as specs
from .errors import Refused
from .result import Result


def method_sha(model: models.Model, spec: specs.Spec) -> str:
    return hashlib.sha256(f"{model.sha256}\n{spec.sha256}".encode()).hexdigest()


def prepare(args: argparse.Namespace, cwd: Path, spelled: Path, threads: int | None = None
            ) -> tuple[models.Model, specs.Spec, Any]:
    model = models.load(cwd, spelled, args.model)
    spec = specs.load(cwd, spelled, args.spec)
    session = models.session(model, threads)
    specs.match(spec, session)
    return model, spec, session


def engines(result: Result, session: Any) -> None:
    import onnx
    import onnxruntime

    result.engines(onnxruntime=onnxruntime.__version__, onnx=onnx.__version__, numpy=np.__version__,
                   opencv=cv2.__version__, provider=session.get_providers()[0])
    result["host"].update(host.describe())


def predict(spec: specs.Spec, session: Any, image: np.ndarray) -> tuple[str | None, float | None, str, str | None, float]:
    """(class, confidence, verdict, reason, engine seconds) of one image; a fixed batch above 1 repeats the image, and
    the engine time is then that of the whole batch."""
    feed = specs.tensor(spec, image)
    if spec.batch and spec.batch > 1:
        feed = np.repeat(feed, spec.batch, axis=0)
    start = time.perf_counter()
    output = session.run([spec.output["name"]], {spec.input["name"]: feed})[0]
    engine = time.perf_counter() - start
    label, confidence, verdict, reason = specs.decide(spec, output[0])
    return label, confidence, verdict, reason, engine


def rows_of(spec: specs.Spec, session: Any, entries: list[dict[str, Any]], deadline: float
            ) -> tuple[list[dict[str, Any]], list[float], bool]:
    """The dataset rows of `entries`, the engine times, and whether the time budget ended the loop early."""
    rows, times = [], []
    for entry in entries:
        if time.monotonic() > deadline:
            return rows, times, True
        image = imageset.decode(entry["_item"])
        assert image is not None
        label, confidence, verdict, reason, engine = predict(spec, session, image)
        times.append(engine)
        row = {key: entry[key] for key in ("file", "label", "split", "defect") if key in entry}
        row.update(sha256=entry["_item"].sha256, verdict=verdict, **{"class": label},
                   confidence=None if confidence is None else round(confidence, 6))
        if reason:
            row["reason"] = reason
        rows.append(row)
    return rows, times, False


def load_set(cwd: Path, spelled: Path, raw: str, split: str, spec: specs.Spec) -> tuple[list[dict[str, Any]], str]:
    entries, images, digest = labelled.load(cwd, spelled, raw)
    chosen = labelled.chosen(entries, split)
    images.items = [entry["_item"] for entry in chosen]
    width, height = imageset.check_sizes(images)
    specs.check_crop(spec, width, height)
    return chosen, digest


def infer_dataset(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    if args.max_seconds <= 0:
        raise Refused("request", "--max-seconds must be positive.")
    model, spec, session = prepare(args, cwd, spelled)
    chosen, digest = load_set(cwd, spelled, args.dataset, args.split, spec)
    result = Result("infer-dataset", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    engines(result, session)
    test = labelled.test_set(chosen)
    method = method_sha(model, spec)
    result["inputs"] = {"model": {"path": args.model, "sha256": model.sha256}, "spec": {"path": args.spec,
                        "sha256": spec.sha256}, "dataset": {"path": args.dataset, "sha256": digest},
                        "split": args.split, "testSet": test, "methodKind": "model", "methodSha256": method}
    result["model"] = {"name": spec.name, "labels": spec.output["labels"], "pass": spec.decision["pass"],
                       "minConfidence": spec.decision["minConfidence"]}
    rows, times, stopped = rows_of(spec, session, chosen, time.monotonic() + args.max_seconds)
    if stopped:
        result.problem("time-limit", f"--max-seconds {args.max_seconds:g} ended the run after {len(rows)} of "
                                     f"{len(chosen)} images; the metrics cover those only.", "incomplete")
    result["engineMeanMs"] = round(1000 * float(np.mean(times)), 4) if times else None
    if spec.batch and spec.batch > 1:
        result.note("fixed-batch", f"The model takes batches of {spec.batch}: each image was repeated to fill one, and "
                                   "engine times are per batch.")
    invalid = [row["file"] for row in rows if row.get("reason") == "invalid-output"]
    if invalid:
        result.problem("invalid-output", f"The model gave values that are not finite for {len(invalid)} image(s), "
                                         f"judged unknown: {', '.join(invalid[:6])}.", "incomplete")
    labelled.conclude(result, rows, test if not stopped else None, "model", method)
    result.note("confidence", "A model's confidence is not a measurement uncertainty; low-confidence images are "
                              "unknown, never accepted.")
    return result.finish(report.infer_dataset)
