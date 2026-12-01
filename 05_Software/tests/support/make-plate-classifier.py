"""A small real ONNX classifier for the edge-inference tests, trained here on rendered plates.

Uses render-inspection-parts.py (same camera, pose and plate) to render a training set of good and defective plates,
trains a softmax regression in numpy on the plate crop (64 x 48 grey, scaled 1/255, mean 0.5, std 0.25) and exports
it with onnx.helper: input `image` [N, 1, 48, 64] float32 (N dynamic) -> Flatten -> MatMul -> Add -> Softmax ->
`probs` [N, 2] (good, defect). Training is test tooling, not a plugin operation.

Writes into --parts (a folder render-inspection-parts.py filled): model.onnx, model-spec.json, examples.json (outputs of
a numpy forward pass of the same weights on the dataset's own preprocessing written out independently), predictions.json
(the numpy prediction of every dataset image), custom-op.onnx, external.onnx (+ weights.bin), fixed-batch.onnx.

Usage: python make-plate-classifier.py --parts <dir>
"""

from __future__ import annotations

import argparse
import importlib.util
import json
from pathlib import Path

import cv2
import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

WIDTH, HEIGHT = 64, 48


def renderer():
    path = Path(__file__).with_name("render-inspection-parts.py")
    spec = importlib.util.spec_from_file_location("render_inspection_parts", path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def features(image: np.ndarray, crop: list[int]) -> np.ndarray:
    """The preprocessing written out on its own (not the plugin's code): crop, grey, area resize, scale, normalise."""
    x, y, w, h = crop
    grey = cv2.cvtColor(image[y:y + h, x:x + w], cv2.COLOR_BGR2GRAY)
    small = cv2.resize(grey, (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA).astype(np.float64)
    return ((small / 255.0 - 0.5) / 0.25).ravel()


def forward(weights: np.ndarray, bias: np.ndarray, x: np.ndarray) -> np.ndarray:
    logits = x @ weights + bias
    logits -= logits.max(axis=-1, keepdims=True)
    exp = np.exp(logits)
    return exp / exp.sum(axis=-1, keepdims=True)


def graph(weights: np.ndarray, bias: np.ndarray, batch: object = "N", domain: str = "") -> onnx.ModelProto:
    nodes = [helper.make_node("Flatten", ["image"], ["flat"]), helper.make_node("MatMul", ["flat", "W"], ["m"]),
             helper.make_node("Add", ["m", "B"], ["logits"]),
             helper.make_node("Softmax", ["logits"], ["probs"], axis=1)]
    if domain:
        nodes[2] = helper.make_node("Mystery", ["m", "B"], ["logits"], domain=domain)
    model = helper.make_model(
        helper.make_graph(nodes, "plate-classifier",
                          [helper.make_tensor_value_info("image", TensorProto.FLOAT, [batch, 1, HEIGHT, WIDTH])],
                          [helper.make_tensor_value_info("probs", TensorProto.FLOAT, [batch, 2])],
                          [numpy_helper.from_array(weights.astype(np.float32), "W"),
                           numpy_helper.from_array(bias.astype(np.float32), "B")]),
        opset_imports=[helper.make_opsetid("", 17)] + ([helper.make_opsetid(domain, 1)] if domain else []),
        producer_name="make-plate-classifier")
    model.ir_version = 9
    return model


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--parts", required=True)
    parts = Path(parser.parse_args().parts)
    render = renderer()
    recipe = json.loads((parts / "recipe.json").read_text(encoding="utf-8"))
    crop = recipe["rois"]["plate"]
    rng = np.random.default_rng(7)
    camera = render.Camera()
    xs, ys = [], []

    def plate(angle: float = 0.0, shift: tuple[float, float] = (0.0, 0.0), diameters=None, empty: bool = False):
        texture = render.canvas(render.BACKGROUND)
        if not empty:
            render.draw_plate(texture, angle, shift, diameters or [8.0] * 4)
        return camera.render(texture, rng)

    for _ in range(40):
        shift = (float(rng.uniform(-1.5, 1.5)), float(rng.uniform(-1.5, 1.5)))
        xs.append(features(plate(float(rng.uniform(-0.4, 0.4)), shift), crop))
        ys.append(0)
    for index in range(40):
        kind = index % 4
        diameters = [8.0] * 4
        if kind == 0:
            diameters[int(rng.integers(4))] = None
        elif kind == 1:
            diameters[int(rng.integers(4))] = float(rng.uniform(5.5, 6.5))
        image = plate(float(rng.uniform(5, 8)) if kind == 2 else 0.0, diameters=diameters, empty=kind == 3)
        xs.append(features(image, crop))
        ys.append(1)
    x, y = np.array(xs), np.array(ys)
    weights, bias = np.zeros((x.shape[1], 2)), np.zeros(2)
    target = np.eye(2)[y]
    for _ in range(600):  # plain gradient descent with L2: deterministic and dependency-free
        probs = forward(weights, bias, x)
        gradient = (probs - target) / len(x)
        weights -= 0.05 * (x.T @ gradient + 1e-3 * weights)
        bias -= 0.05 * gradient.sum(axis=0)
    onnx.save(graph(weights, bias), str(parts / "model.onnx"))
    onnx.save(graph(weights, bias, batch=1), str(parts / "fixed-batch.onnx"))
    onnx.save(graph(weights, bias, domain="com.example.custom"), str(parts / "custom-op.onnx"))
    poisoned = weights.copy()
    poisoned[0, 0] = np.nan
    onnx.save(graph(poisoned, bias), str(parts / "nan.onnx"))
    wide = graph(np.concatenate([weights, weights[:, :1]], axis=1), np.concatenate([bias, bias[:1]]))
    wide.graph.output[0].type.tensor_type.shape.dim[1].dim_param = "K"
    onnx.save(wide, str(parts / "wide-output.onnx"))
    free = helper.make_model(
        helper.make_graph([helper.make_node("GlobalAveragePool", ["image"], ["pooled"]),
                           helper.make_node("Flatten", ["pooled"], ["flat"]),
                           helper.make_node("Softmax", ["flat"], ["probs"], axis=1)], "rgb-mean",
                          [helper.make_tensor_value_info("image", TensorProto.FLOAT, ["N", 3, "H", "W"])],
                          [helper.make_tensor_value_info("probs", TensorProto.FLOAT, ["N", 3])]),
        opset_imports=[helper.make_opsetid("", 17)], producer_name="make-plate-classifier")
    free.ir_version = 9
    onnx.save(free, str(parts / "free-size.onnx"))
    external = graph(weights, bias)
    onnx.save_model(external, str(parts / "external.onnx"), save_as_external_data=True, all_tensors_to_one_file=True,
                    location="weights.bin", size_threshold=0)
    spec = {"format": 1, "kind": "model-spec", "name": "plate-classifier",
            "input": {"name": "image", "layout": "nchw", "color": "gray", "width": WIDTH, "height": HEIGHT,
                      "crop": crop, "scale": 1 / 255, "mean": [0.5], "std": [0.25]},
            "output": {"name": "probs", "kind": "probabilities", "labels": ["good", "defect"]},
            "decision": {"pass": ["good"], "minConfidence": 0.6}}
    (parts / "model-spec.json").write_text(json.dumps(spec, indent=1), encoding="utf-8")
    dataset = json.loads((parts / "dataset.json").read_text(encoding="utf-8"))
    predictions = {}
    for entry in dataset["images"]:
        probs = forward(weights, bias, features(cv2.imread(str(parts / entry["file"])), crop)[None])[0]
        predictions[entry["file"]] = [float(v) for v in probs]
    (parts / "predictions.json").write_text(json.dumps(predictions, indent=1), encoding="utf-8")
    # Reference examples come from the tune split only: the test split stays for the final evaluation.
    tune = {entry["file"] for entry in dataset["images"] if entry["split"] == "tune"}
    picked = [name for name in ("images/good-01.png", "images/good-03.png", "images/small-hole-1.png",
                                "images/rotated-1.png", "images/empty-1.png") if name in tune]
    examples = [{"file": name, "output": predictions[name], "tolerance": 1e-4} for name in picked]
    (parts / "examples.json").write_text(json.dumps({"format": 1, "kind": "model-examples", "examples": examples},
                                                    indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
