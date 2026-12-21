from __future__ import annotations

import hashlib
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import onnx

from .errors import Refused
from .workspace import PathRefused, regular_file

LIMIT_BYTES = 512 * 1024 * 1024
DOMAINS = {"", "ai.onnx", "ai.onnx.ml", "com.microsoft"}
PROVIDER = "CPUExecutionProvider"


@dataclass
class Model:
    path: Path
    shown: str
    data: bytes
    sha256: str
    proto: Any
    info: dict[str, Any] = field(default_factory=dict)


def _graphs(graph: Any):
    yield graph
    for node in graph.node:
        for attribute in node.attribute:
            if attribute.type == onnx.AttributeProto.GRAPH:
                yield from _graphs(attribute.g)
            elif attribute.type == onnx.AttributeProto.GRAPHS:
                for sub in attribute.graphs:
                    yield from _graphs(sub)


def _tensors(graph: Any):
    for sub in _graphs(graph):
        yield from sub.initializer
        for node in sub.node:
            for attribute in node.attribute:
                if attribute.type == onnx.AttributeProto.TENSOR:
                    yield attribute.t
                elif attribute.type == onnx.AttributeProto.TENSORS:
                    yield from attribute.tensors


def _value(info: Any) -> dict[str, Any]:
    kind = info.type.tensor_type
    dims = []
    for dim in kind.shape.dim:
        dims.append(dim.dim_value if dim.HasField("dim_value") else (dim.dim_param or "?"))
    return {"name": info.name, "type": onnx.TensorProto.DataType.Name(kind.elem_type).lower(), "shape": dims}


def load(cwd: Path, spelled: Path, raw: str, option: str = "--model") -> Model:
    try:
        path = regular_file(cwd, raw, option, spelled)
    except PathRefused as error:
        raise Refused("request", str(error)) from error
    if path.stat().st_size > LIMIT_BYTES:
        raise Refused("model-invalid", f"{option} is larger than 512 MiB.")
    data = path.read_bytes()
    try:
        proto = onnx.load_model_from_string(data)
    except Exception as error:  # noqa: BLE001
        raise Refused("model-invalid", f"{option} '{raw[:120]}' is not an ONNX model: {str(error)[:160]}") from error
    if not proto.graph.node:
        raise Refused("model-invalid", f"{option} '{raw[:120]}' holds no graph.")
    if any(tensor.data_location == onnx.TensorProto.EXTERNAL for tensor in _tensors(proto.graph)):
        raise Refused("model-invalid", f"{option} keeps tensors in external files; only a self-contained model is "
                                       "read (re-save it with all tensors inside).")
    nodes = [node for graph in _graphs(proto.graph) for node in graph.node]
    custom = sorted({f"{node.domain}:{node.op_type}" for node in nodes if node.domain not in DOMAINS})
    if custom:
        raise Refused("custom-op", f"{option} uses operators of domains ONNX Runtime does not ship: "
                                   f"{', '.join(custom[:10])}. Custom operator libraries are not loaded.")
    initialisers = {tensor.name for tensor in proto.graph.initializer}
    info = {
        "sha256": hashlib.sha256(data).hexdigest(),
        "bytes": len(data),
        "irVersion": proto.ir_version,
        "producer": f"{proto.producer_name} {proto.producer_version}".strip(),
        "opsets": {(opset.domain or "ai.onnx"): opset.version for opset in proto.opset_import},
        "operators": dict(sorted(Counter(node.op_type for node in nodes).items())),
        "inputs": [_value(i) for i in proto.graph.input if i.name not in initialisers],
        "outputs": [_value(o) for o in proto.graph.output],
        "metadata": {prop.key: prop.value[:200] for prop in proto.metadata_props},
    }
    return Model(path, raw, data, info["sha256"], proto, info)


def session(model: Model, threads: int | None = None) -> Any:
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.log_severity_level = 3
    if threads:
        options.intra_op_num_threads = threads
    try:
        return ort.InferenceSession(model.data, sess_options=options, providers=[PROVIDER])
    except Exception as error:  # noqa: BLE001
        raise Refused("model-unsupported", f"ONNX Runtime cannot open the model on the CPU: {str(error)[:300]}") from error
