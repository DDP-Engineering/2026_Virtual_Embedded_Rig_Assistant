"""The model spec: preprocessing, the output's labels and the decision, checked against the model (spec §3)."""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from .errors import Problem, Refused
from .workspace import PathRefused, regular_file

LIMIT = 64 * 1024
MAX_ELEMENTS = 50_000_000
TOP = {"format", "kind", "name", "input", "output", "decision", "note"}
INPUT = {"name", "layout", "color", "width", "height", "crop", "scale", "mean", "std"}
OUTPUT = {"name", "kind", "labels"}
DECISION = {"pass", "minConfidence"}


@dataclass
class Spec:
    path: Path
    sha256: str
    name: str
    input: dict[str, Any]
    output: dict[str, Any]
    decision: dict[str, Any]
    batch: int | None = None  # a fixed batch size, or None when the model's batch dimension is dynamic

    @property
    def channels(self) -> int:
        return 1 if self.input["color"] == "gray" else 3


def _invalid(message: str) -> Refused:
    return Refused("spec-invalid", message)


def _numbers(value: object, count: int) -> bool:
    return (isinstance(value, list) and len(value) == count
            and all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in value))


def load(cwd: Path, spelled: Path, raw: str) -> Spec:
    try:
        path = regular_file(cwd, raw, "--spec", spelled)
    except PathRefused as error:
        raise Refused("request", str(error)) from error
    data = path.read_bytes()[: LIMIT + 1]
    if len(data) > LIMIT:
        raise _invalid("The model spec is larger than 64 KiB.")
    try:
        document = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as error:
        raise _invalid(f"The model spec is not valid UTF-8 JSON: {error}") from error
    if not (isinstance(document, dict) and document.get("format") == 1 and document.get("kind") == "model-spec"
            and set(document) <= TOP and isinstance(document.get("name"), str)):
        raise _invalid("The model spec needs format 1, kind model-spec, a name, input, output and decision only.")
    inp, out, decision = document.get("input"), document.get("output"), document.get("decision")
    if not (isinstance(inp, dict) and set(inp) <= INPUT and isinstance(inp.get("name"), str)
            and inp.get("layout") in ("nchw", "nhwc") and inp.get("color") in ("gray", "rgb", "bgr")
            and all(isinstance(inp.get(k), int) and 1 <= inp[k] <= 8192 for k in ("width", "height"))):
        raise _invalid("input needs name, layout nchw|nhwc, color gray|rgb|bgr, width and height (1-8192).")
    channels = 1 if inp["color"] == "gray" else 3
    inp.setdefault("scale", 1.0)
    inp.setdefault("mean", [0.0] * channels)
    inp.setdefault("std", [1.0] * channels)
    if not (_numbers([inp["scale"]], 1) and _numbers(inp["mean"], channels) and _numbers(inp["std"], channels)
            and all(v > 0 for v in inp["std"])):
        raise _invalid(f"input.scale is a number, mean and std {channels} number(s) each, std > 0.")
    if "crop" in inp and not (isinstance(inp["crop"], list) and len(inp["crop"]) == 4
                              and all(isinstance(v, int) and v >= 0 for v in inp["crop"])
                              and inp["crop"][2] >= 2 and inp["crop"][3] >= 2):
        raise _invalid("input.crop is [x, y, width, height] in whole pixels.")
    labels = out.get("labels") if isinstance(out, dict) else None
    if not (isinstance(out, dict) and set(out) <= OUTPUT and isinstance(out.get("name"), str)
            and out.get("kind") in ("probabilities", "logits") and isinstance(labels, list)
            and 2 <= len(labels) <= 1000 and all(isinstance(v, str) and v for v in labels)
            and len(set(labels)) == len(labels)):
        raise _invalid("output needs name, kind probabilities|logits and 2-1000 unique labels.")
    if not (isinstance(decision, dict) and set(decision) <= DECISION and isinstance(decision.get("pass"), list)
            and decision["pass"] and all(isinstance(v, str) for v in decision["pass"])
            and set(decision["pass"]) <= set(labels)
            and _numbers([decision.get("minConfidence", 0.0)], 1) and 0 <= decision.get("minConfidence", 0.0) <= 1):
        raise _invalid("decision needs pass (a non-empty list of output labels) and minConfidence 0-1.")
    decision.setdefault("minConfidence", 0.0)
    return Spec(path, hashlib.sha256(data).hexdigest(), document["name"], inp, out, decision)


def match(spec: Spec, session: Any) -> None:
    """Refuse a spec that does not fit the model's input and output; fix the batch size of a fixed-batch model."""
    inputs = session.get_inputs()
    if len(inputs) != 1 or inputs[0].name != spec.input["name"]:
        raise Refused("io-mismatch", f"The model's inputs are {[i.name for i in inputs]}; the spec names one input "
                                     f"{spec.input['name']!r}.")
    shape, kind = inputs[0].shape, inputs[0].type
    if kind != "tensor(float)" or len(shape) != 4:
        raise Refused("io-mismatch", f"The model's input is {kind} of rank {len(shape)}; a float32 image of rank 4 "
                                     "is expected.")
    order = {"nchw": (1, 2, 3), "nhwc": (3, 1, 2)}[spec.input["layout"]]
    wanted = {"channels": spec.channels, "height": spec.input["height"], "width": spec.input["width"]}
    for (name, value), axis in zip(wanted.items(), order):
        if isinstance(shape[axis], int) and shape[axis] != value:
            raise Refused("io-mismatch", f"The model's input {name} is {shape[axis]}; the spec gives {value} "
                                         f"({spec.input['layout']}, {spec.input['color']}).")
    spec.batch = shape[0] if isinstance(shape[0], int) and shape[0] > 0 else None
    check_elements(spec, spec.batch or 1)
    outputs = {o.name: o for o in session.get_outputs()}
    output = outputs.get(spec.output["name"])
    if output is None:
        raise Refused("io-mismatch", f"The model's outputs are {sorted(outputs)}; the spec names "
                                     f"{spec.output['name']!r}.")
    last = output.shape[-1] if output.shape else None
    if isinstance(last, int) and last != len(spec.output["labels"]):
        raise Refused("io-mismatch", f"The model's output has {last} values; the spec lists "
                                     f"{len(spec.output['labels'])} labels.")


def check_elements(spec: Spec, batch: int) -> None:
    """Refuse a run whose input would hold more than MAX_ELEMENTS values."""
    elements = batch * spec.channels * spec.input["height"] * spec.input["width"]
    if elements > MAX_ELEMENTS:
        raise Refused("input-too-large", f"One run would feed {elements} input values (batch {batch}); at most "
                                         f"{MAX_ELEMENTS} are allowed.")


def check_crop(spec: Spec, width: int, height: int) -> None:
    crop = spec.input.get("crop")
    if crop and (crop[0] + crop[2] > width or crop[1] + crop[3] > height):
        raise Refused("io-mismatch", f"input.crop {crop} lies outside the {width}x{height} images.")


def tensor(spec: Spec, image: np.ndarray) -> np.ndarray:
    """One image as the model's input, batch dimension 1."""
    if "crop" in spec.input:
        x, y, w, h = spec.input["crop"]
        image = image[y:y + h, x:x + w]
    colour = spec.input["color"]
    if image.ndim == 2:
        image = image if colour == "gray" else cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
    if image.ndim == 3:
        if colour == "gray":
            image = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        elif colour == "rgb":
            image = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    image = cv2.resize(image, (spec.input["width"], spec.input["height"]), interpolation=cv2.INTER_AREA)
    values = image.astype(np.float32).reshape(spec.input["height"], spec.input["width"], spec.channels)
    values = (values * np.float32(spec.input["scale"]) - np.array(spec.input["mean"], np.float32)) / np.array(
        spec.input["std"], np.float32)
    if spec.input["layout"] == "nchw":
        values = values.transpose(2, 0, 1)
    return values[np.newaxis].astype(np.float32)


def decide(spec: Spec, output: np.ndarray) -> tuple[str | None, float | None, str, str | None]:
    """(class, confidence, verdict, reason) of one output row. A row with a value that is not finite is unknown
    (`invalid-output`); one whose length differs from the labels is a model that does not fit its spec."""
    row = np.asarray(output, np.float64).ravel()
    if row.size != len(spec.output["labels"]):
        raise Problem("io-mismatch", f"The model's output row has {row.size} values; the spec lists "
                                     f"{len(spec.output['labels'])} labels.")
    if not np.isfinite(row).all():
        return None, None, "unknown", "invalid-output"
    if spec.output["kind"] == "logits":
        row = np.exp(row - row.max())
        row = row / row.sum()
    index = int(np.argmax(row))
    label, confidence = spec.output["labels"][index], float(row[index])
    if not math.isfinite(confidence):
        return None, None, "unknown", "invalid-output"
    if confidence < spec.decision["minConfidence"]:
        return label, confidence, "unknown", "low-confidence"
    return label, confidence, "pass" if label in spec.decision["pass"] else "fail", None
