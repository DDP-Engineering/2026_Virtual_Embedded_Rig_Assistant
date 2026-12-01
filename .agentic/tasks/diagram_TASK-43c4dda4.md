# TASK-43c4dda4 diagrams

Illustrates `## Design` in `TASK-43c4dda4.md`. The Design text is authoritative.

Node map: added - plc-engineering plugin.yaml, plc_tool.py, cli, request, model, catalog, reconcile, hardware,
allocate, program/analog, stparse/stcheck, plcopen, contracts, result, approve, report, examples, skills; changed -
catalog.yaml, packs.yaml (new automation pack), core units.ts (memory), core catalog.ts (PLC vocabulary); unchanged -
electrical model file, catalog files, commissioning-tool, electrical_model tool.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    agent["agent run_program"] --> tool["plc_tool.py (all forms safe)"]:::added
    tool --> cli["cli"]:::added
    cli --> req["request"]:::added
    cli --> mdl["model (read)"]:::added
    cli --> cat["catalog (read)"]:::added
    mdl --> rec["reconcile"]:::added
    cat --> hw["hardware"]:::added
    hw --> alloc["allocate"]:::added
    alloc --> prog["program + analog (ST)"]:::added
    prog --> chk["stparse + stcheck"]:::added
    prog --> xml["plcopen"]:::added
    alloc --> con["contracts (io list, tags, commissioning)"]:::added
    rec --> res["result (vera-electrical-result)"]:::added
    cli --> appr["approve"]:::added
    modelfile[("electrical-automation-model.json")] --> mdl
    catfile[("electrical-automation-catalogs/*.json")] --> cat
    units["core units.ts + catalog.ts vocabulary"]:::changed -.same names.-> cat
    con -.commissioning-io-list.-> comm["commissioning-tool validate"]
    res -.freshness.-> em["electrical_model results"]
    packs["catalog.yaml + packs.yaml"]:::changed --> tool
```

## Sequence

```mermaid
sequenceDiagram
    participant U as User
    participant A as Agent
    participant T as plc-tool
    participant W as Workbench files
    U->>A: requirements for the two-pump station
    A->>W: writes design request (with the user)
    A->>T: design --request
    T->>W: reads request, model, catalog
    T->>W: creates run folder: io list, hardware, tags, ST, plcopen.xml, check, result
    T-->>A: summary, criteria, check counts
    U->>W: edits an ST file (optional)
    A->>T: check --run
    T->>W: replaces check.json
    U->>A: approves the candidate (role, statement)
    A->>T: approve --run --by --statement
    T->>W: creates approval.json (refused if changed or failing)
```

## State

```mermaid
stateDiagram-v2
    [*] --> Idle0
    Idle0 --> StartDuty10: auto and level >= start
    Idle0 --> Fault90: auto and level invalid
    StartDuty10 --> Running20: duty running
    StartDuty10 --> Switch30: duty failed
    Running20 --> Idle0: level <= stop (alternate duty)
    Running20 --> Switch30: duty failed
    Switch30 --> StartDuty10: standby available
    Switch30 --> Fault90: both failed
    StartDuty10 --> Fault90: level invalid
    Running20 --> Fault90: level invalid
    Fault90 --> Idle0: reset and level valid
    note right of Idle0: leaving auto returns every state to 0; an unknown state goes to 90
```
