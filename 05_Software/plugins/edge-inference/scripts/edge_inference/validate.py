"""validate-io: the model on examples whose expected outputs come from outside VERA (spec §4).

Matching outputs on independent examples is what proves the preprocessing - colour order, scale, mean, layout - is
the one the model was trained with; a wrong mapping still runs, it just answers differently.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path

import numpy as np

from . import images as imageset, report, spec as specs
from .errors import Refused
from .infer import engines, prepare
from .result import Result
from .workspace import PathRefused, regular_file

LIMIT = 4 * 1024 * 1024


def validate_io(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    model, spec, session = prepare(args, cwd, spelled)
    try:
        path = regular_file(cwd, args.examples, "--examples", spelled)
    except PathRefused as error:
        raise Refused("request", str(error)) from error
    data = path.read_bytes()[: LIMIT + 1]
    try:
        document = json.loads(data.decode("utf-8")) if len(data) <= LIMIT else None
    except (UnicodeDecodeError, ValueError):
        document = None
    examples = document.get("examples") if isinstance(document, dict) else None
    if not (isinstance(document, dict) and document.get("format") == 1 and document.get("kind") == "model-examples"
            and isinstance(examples, list) and 1 <= len(examples) <= 500):
        raise Refused("examples-invalid", "--examples needs format 1, kind model-examples and 1-500 examples.")
    items = []
    for index, example in enumerate(examples):
        output, tolerance = example.get("output") if isinstance(example, dict) else None, None
        if isinstance(example, dict):
            tolerance = example.get("tolerance", 1e-4)
        if not (isinstance(example, dict) and isinstance(example.get("file"), str) and isinstance(output, list)
                and output and all(isinstance(v, (int, float)) and math.isfinite(v) for v in output)
                and isinstance(tolerance, (int, float)) and tolerance > 0):
            raise Refused("examples-invalid", f"examples[{index}] needs file, output (numbers) and a tolerance > 0.")
        raw = example["file"] if Path(example["file"]).is_absolute() else str(Path(args.examples).parent / example["file"])
        try:
            file = regular_file(cwd, raw, f"--examples examples[{index}]", spelled)
        except PathRefused as error:
            raise Refused("examples-invalid", str(error)) from error
        if file.stat().st_size > imageset.MAX_BYTES:
            raise Refused("examples-invalid", f"examples[{index}] ({example['file'][:80]}) is larger than 64 MiB.")
        items.append((imageset.Item(example["file"], file, hashlib.sha256(file.read_bytes()).hexdigest()), output,
                      float(tolerance)))
    width, height = imageset.check_sizes(imageset.ImageSet("examples", path.parent, args.examples,
                                                           [item for item, _, _ in items]))
    specs.check_crop(spec, width, height)
    result = Result("validate-io", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    engines(result, session)
    result["inputs"] = {"model": {"path": args.model, "sha256": model.sha256},
                        "spec": {"path": args.spec, "sha256": spec.sha256},
                        "examples": {"path": args.examples, "sha256": hashlib.sha256(data).hexdigest()}}
    rows = []
    for item, expected, tolerance in items:
        image = imageset.decode(item)
        assert image is not None
        feed = specs.tensor(spec, image)
        if spec.batch and spec.batch > 1:
            feed = np.repeat(feed, spec.batch, axis=0)
        actual = np.asarray(session.run([spec.output["name"]], {spec.input["name"]: feed})[0][0], np.float64).ravel()
        if actual.size != len(expected):
            rows.append({"file": item.name, "sha256": item.sha256, "expected": expected,
                         "actual": [round(float(v), 8) for v in actual], "maxError": None, "pass": False})
            continue
        error = float(np.max(np.abs(actual - np.asarray(expected, np.float64))))
        rows.append({"file": item.name, "sha256": item.sha256, "expected": expected,
                     "actual": [round(float(v), 8) for v in actual], "maxError": error, "tolerance": tolerance,
                     "pass": error <= tolerance})
    result["examples"] = rows
    result["verdict"] = "pass" if all(row["pass"] for row in rows) else "fail"
    if result["verdict"] == "fail":
        result.problem("output-mismatch", f"{sum(not row['pass'] for row in rows)} of {len(rows)} example(s) differ "
                                          "beyond their tolerance: check the spec's crop, colour, scale, mean, std and "
                                          "layout against the training code.")
    return result.finish(report.validate_io)
