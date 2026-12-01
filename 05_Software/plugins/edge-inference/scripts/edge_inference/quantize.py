"""quantize: an int8 candidate of a model, compared with the baseline (spec section 4).

Choosing between the baseline and a candidate is a tuning decision, so it never looks at the test split: the tune
split is divided in alternate images - static quantization calibrates on one half, both models are compared on the
other (dynamic quantization compares on the whole tune split). The test split stays for one final infer-dataset of the
chosen model. The candidate goes into the run folder, never over the model.
"""

from __future__ import annotations

import argparse
import hashlib
import logging
import time
from pathlib import Path
from typing import Any

import numpy as np

from . import images as imageset, labelled, model as models, report, spec as specs
from .errors import Refused
from .infer import engines, method_sha, prepare, rows_of
from .result import Result

CALIBRATION_LIMIT = 200


class _Reader:
    """The calibration data reader ONNX Runtime asks for preprocessed tune images."""

    def __init__(self, spec: specs.Spec, entries: list[dict[str, Any]]) -> None:
        self.spec = spec
        self.entries = iter(entries)

    def get_next(self) -> dict[str, np.ndarray] | None:
        entry = next(self.entries, None)
        if entry is None:
            return None
        image = imageset.decode(entry["_item"])
        assert image is not None
        feed = specs.tensor(self.spec, image)
        if self.spec.batch and self.spec.batch > 1:
            feed = np.repeat(feed, self.spec.batch, axis=0)
        return {self.spec.input["name"]: feed}


def quantize(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from onnxruntime.quantization import CalibrationDataReader, QuantFormat, QuantType, quantize_dynamic, quantize_static

    if args.max_seconds <= 0:
        raise Refused("request", "--max-seconds must be positive.")
    model, spec, session = prepare(args, cwd, spelled)
    entries, images, digest = labelled.load(cwd, spelled, args.dataset)
    tune = [entry for entry in entries if entry["split"] == "tune"]
    if len(tune) < (2 if args.method == "static" else 1):
        raise Refused("dataset-invalid", "Quantization calibrates and compares on the tune split (at least 2 images for "
                                         "static), and the dataset has too few; the test split is never used here.")
    if args.method == "static":
        calibration, held = tune[0::2][:CALIBRATION_LIMIT], tune[1::2]
    else:
        calibration, held = [], tune
    images.items = [entry["_item"] for entry in tune]
    width, height = imageset.check_sizes(images)
    specs.check_crop(spec, width, height)
    result = Result("quantize", args.run_id)
    folder = result.create_folder(cwd, spelled, args.results_dir)
    engines(result, session)
    result["inputs"] = {"model": {"path": args.model, "sha256": model.sha256}, "spec": {"path": args.spec,
                        "sha256": spec.sha256}, "dataset": {"path": args.dataset, "sha256": digest},
                        "methodSha256": method_sha(model, spec)}
    candidate = folder / "model-int8.onnx"
    logging.getLogger().setLevel(logging.ERROR)  # the quantizer's advice to pre-process is not a problem of the run
    if args.method == "static":

        class Reader(_Reader, CalibrationDataReader):
            pass

        quantize_static(str(model.path), str(candidate), Reader(spec, calibration), quant_format=QuantFormat.QDQ,
                        activation_type=QuantType.QUInt8, weight_type=QuantType.QInt8)
        result["calibration"] = {"split": "tune", "images": [entry["file"] for entry in calibration]}
        if len(tune[0::2]) > CALIBRATION_LIMIT:
            result.note("calibration-limit", f"{CALIBRATION_LIMIT} of the tune images calibrate.")
    else:
        quantize_dynamic(str(model.path), str(candidate), weight_type=QuantType.QInt8)
    result.files.append(candidate)
    data = candidate.read_bytes()
    result["method"] = args.method
    result["baseline"] = {"sha256": model.sha256, "bytes": len(model.data)}
    result["candidate"] = {"file": candidate.name, "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)}
    quantized = models.Model(candidate, candidate.name, data, result["candidate"]["sha256"],
                             None, {})
    candidate_session = models.session(quantized)
    specs.match(spec, candidate_session)
    deadline = time.monotonic() + args.max_seconds
    base_rows, base_times, stop_a = rows_of(spec, session, held, deadline)
    cand_rows, cand_times, stop_b = rows_of(spec, candidate_session, held, deadline)
    if stop_a or stop_b:
        result.problem("time-limit", f"--max-seconds {args.max_seconds:g} ended the comparison early; both models are "
                                     "compared on the images the candidate reached.", "incomplete")
        base_rows, base_times = base_rows[:len(cand_rows)], base_times[:len(cand_rows)]
    same = sum(a["verdict"] == b["verdict"] for a, b in zip(base_rows, cand_rows))
    result["comparison"] = {
        "split": "tune",
        "images": [entry["file"] for entry in held[:len(cand_rows)]],
        "baseline": {"metrics": labelled.metrics(base_rows),
                     "engineMeanMs": round(1000 * float(np.mean(base_times)), 4) if base_times else None},
        "candidate": {"metrics": labelled.metrics(cand_rows),
                      "engineMeanMs": round(1000 * float(np.mean(cand_times)), 4) if cand_times else None},
        "agreement": round(same / len(cand_rows), 6) if cand_rows else None,
        "differing": [b["file"] for a, b in zip(base_rows, cand_rows) if a["verdict"] != b["verdict"]],
    }
    result.note("candidate", "Compared on tune images not used for calibration; no test image was inferred. Run "
                             "infer-dataset on the test split once with the model you choose. Latency on this computer "
                             "does not predict a target device.")
    return result.finish(report.quantize)
