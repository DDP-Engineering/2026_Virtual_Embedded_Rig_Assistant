# TASK-75986ab9 diagrams

Illustrates `## Design` in `TASK-75986ab9.md`. The Design text is authoritative.

Node map: added = freecad_tool, cli, document, templates, engine, worker_main, ops, fcstd, plugin_yaml; changed = apply_candidate, sessions_host; unchanged = freecadcmd, commit_change.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    plugin_yaml["plugin.yaml (freecadcmd blocked, freecad-tool safe)"]:::added
    freecad_tool["freecad_tool.py"]:::added ==> cli["freecad_support.cli"]:::added
    cli ==> document["freecad_support.document (zip scan)"]:::added
    cli ==> templates["freecad_support.templates (rules)"]:::added
    cli ==> engine["freecad_support.engine (stage, run, kill)"]:::added
    engine ==> freecadcmd["freecadcmd --safe-mode"]
    freecadcmd ==> worker_main["worker.worker_main"]:::added
    worker_main ==> ops["worker inspect/validate/generate/modify/export/compare/reopen/drawing"]:::added
    ops ==> templates
    apply_candidate["core tools/apply-candidate.ts"]:::changed ==> fcstd["core tools/fcstd.ts (Document.xml diff)"]:::added
    apply_candidate --> commit_change["changes.commitChange"]
    sessions_host["desktop main/sessions.ts applyCandidate"]:::changed ==> apply_candidate
```

## Sequence

```mermaid
sequenceDiagram
    participant A as Agent (run_program)
    participant H as freecad-tool
    participant F as freecadcmd --safe-mode
    participant W as worker
    A->>H: modify --model m.FCStd --json changes
    H->>H: paths, request, document scan
    H->>F: start in temp folder (copy, worker, request.json)
    F->>W: run worker_main
    W-->>F: response.json (candidate, diff, checks)
    H->>F: second process: reopen FCStd and STEP
    F-->>H: reopen checks
    H->>H: publish run folder (result.json, state.json)
    A->>A: apply_candidate {run} after approval
```

## State

```mermaid
stateDiagram-v2
    [*] --> refused: arguments, request, document rules
    [*] --> staged
    staged --> failed: FreeCAD error, time limit, Stop (no run folder)
    staged --> published: response read
    published --> applicable: verdict pass and state.json
    published --> [*]: verdict fail
    applicable --> applied: apply_candidate approved, hashes match
    applicable --> [*]: declined or source changed
```
