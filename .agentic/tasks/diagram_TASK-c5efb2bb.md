# TASK-c5efb2bb diagrams

Illustrates `## Design` in `TASK-c5efb2bb.md`. The Design text is authoritative.

Node classes: added - the edge-inference package, shared `labelled.py`, the classifier generator; changed -
vision-inspection `dataset.py` and `compare.py` (use labelled.py); unchanged - `images.py`, `workspace.py`,
`errors.py`, ONNX Runtime.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    cli["edge_inference.cli"]:::added --> model["model.py: checks + CPU session"]:::added
    cli --> spec["spec.py: spec, I/O match, pre/postprocess"]:::added
    cli --> infer["infer.py"]:::added
    cli --> validate["validate.py"]:::added
    cli --> bench["benchmark.py + host.py"]:::added
    cli --> quant["quantize.py"]:::added
    infer --> labelled["labelled.py (shared)"]:::added
    quant --> infer
    compare["compare.py (shared)"]:::changed --> labelled
    vids["vision-inspection dataset.py"]:::changed --> labelled
    model --> ort["ONNX Runtime CPU"]
```

## Sequence

```mermaid
sequenceDiagram
    participant A as Agent
    participant E as edge-infer
    participant O as ONNX Runtime
    A->>E: quantize --model m.onnx --spec s.json --dataset d.json
    E->>E: check model (domains, external data, size), spec vs I/O
    E->>O: quantize_static with a reader over the even tune images
    O-->>E: model-int8.onnx in the run folder
    loop baseline, candidate on the odd tune images (test split never inferred)
        E->>O: run each preprocessed image
    end
    E-->>A: metrics, agreement, sizes, latency
```

## State

Not drawn: no lifecycle beyond the run status of the shared result document.
