# TASK-3231ca23 diagrams

Illustrates `## Design` in `TASK-3231ca23.md`. The Design text is authoritative.

Node map: added = fea_py, vera_fea; changed = cli, vera_ops; unchanged = freecadcmd, gmsh, ccx.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    cli["freecad_support.cli (fea)"]:::changed ==> fea_py["freecad_support.fea (request, versions)"]:::added
    cli --> freecadcmd["freecadcmd --safe-mode"]
    freecadcmd --> vera_ops["worker.vera_ops.dispatch"]:::changed
    vera_ops ==> vera_fea["worker.vera_fea (faces, levels, checks)"]:::added
    vera_fea ==> gmsh["Gmsh (FreeCAD bundle)"]
    vera_fea ==> ccx["CalculiX (FreeCAD bundle)"]
```

## Sequence

Not drawn: one FreeCAD process runs the levels in order; the staging sequence of MEC-01 is unchanged.

## State

Not drawn: no new lifecycle.
