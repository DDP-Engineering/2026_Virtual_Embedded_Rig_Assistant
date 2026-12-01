# TASK-a00f08df diagrams

Illustrates `## Design` in `TASK-a00f08df.md`. The Design text is authoritative.

Node map: added = fit_py, vera_fit; changed = cli, vera_ops; unchanged = kicad_tool, freecadcmd.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    kicad_tool["kicad-tool inspect / export --kind step"] ==> fit_py["freecad_support.fit"]:::added
    cli["freecad_support.cli (fit, freshness)"]:::changed ==> fit_py
    cli --> freecadcmd["freecadcmd --safe-mode"]
    freecadcmd --> vera_ops["worker.vera_ops.dispatch"]:::changed
    vera_ops ==> vera_fit["worker.vera_fit (placement, checks, assembly)"]:::added
```

## Sequence

Not drawn: the flow is the MEC-01 staging sequence with one more operation.

## State

Not drawn: no new lifecycle; verdicts gain unknown.
