# TASK-b01d14b4 diagrams

Illustrates `## Design` in `TASK-b01d14b4.md`. The Design text is authoritative.

Node classes: added - the vision-inspection package and its modules, shared `calib.py`, the parts renderer; changed -
vision-camera `calibration.py` (imports the moved functions); unchanged - `images.py`, `workspace.py`, OpenCV.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    cli["vision_inspection.cli"]:::added --> recipe["recipe.py"]:::added
    recipe --> plane["plane.py"]:::added
    recipe --> calib["calib.py (shared, byte-identical)"]:::added
    cli --> evaluate["evaluate.py"]:::added
    evaluate --> measure["measure.py"]:::added
    evaluate --> overlay["overlay.py"]:::added
    cli --> dataset["dataset.py + stats.py"]:::added
    dataset --> evaluate
    cli --> compare["compare.py"]:::added
    evaluate --> images["images.py (shared)"]
    camcal["vision-camera calibration.py"]:::changed --> calib2["vision-camera calib.py (copy)"]:::added
    results[("vision-results/run-id")]:::added
    evaluate --> results
```

## Sequence

```mermaid
sequenceDiagram
    participant A as Agent
    participant V as vision-inspect
    participant R as recipe/plane
    participant E as evaluate
    A->>V: evaluate-dataset --recipe r.json --dataset d.json --split test
    V->>R: load recipe, calibration, plane reference (refuse on any fault)
    V->>V: load dataset, hash images, scan earlier test runs
    loop each image
        V->>E: size + calibration check, undistort, quality
        E->>E: per criterion: ROI, segment, objects, value, rule, verdict
    end
    V->>V: confusion, false accept/reject + Wilson CI, test-reused note
    V-->>A: result.json, report.md, overlays of wrong or unknown images
```

## State

Not drawn: the change adds no lifecycle or status field beyond the verdicts, which the spec tabulates.
