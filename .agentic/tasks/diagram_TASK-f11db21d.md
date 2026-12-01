# TASK-f11db21d diagrams

Illustrates `## Design` in `TASK-f11db21d.md`. The Design text is authoritative.

Node map: added - commissioning plugin.yaml, commissioning_tool.py, cli, jsonfile, inputs, plan, bindings, run,
evidence, report, workspace copy, skills, examples, test fixtures; changed - catalog.yaml, packs.yaml (new group);
unchanged - approval gate, ProgramRunner, modbus-tool, opcua-tool, their rules and leases.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    agent["agent run_program"] --> gate["approval gate"]
    gate --> ctool["commissioning_tool.py (all forms safe)"]:::added
    ctool --> cli["cli"]:::added
    cli --> plan["plan (schema, references)"]:::added
    cli --> inputs["inputs (io-list, application, hmi, registry, profiles)"]:::added
    cli --> bind["bindings (IO/stimulus checks, command)"]:::added
    cli --> run["run (folder, gate, attempts, holds, NCs, stop, sign-off)"]:::added
    run --> ev["evidence (binding, verdicts)"]:::added
    run --> report["report (json, md, trimming)"]:::added
    gate --> sib["modbus-tool / opcua-tool (device-read / device-write)"]
    bind -.printed command.-> agent
    sib -.result.json.-> ev
    catalog["catalog.yaml + packs.yaml"]:::changed --> ctool
```

## Sequence

```mermaid
sequenceDiagram
    participant A as Agent
    participant C as commissioning-tool
    participant G as Approval gate
    participant M as modbus-tool
    A->>C: start --plan (validate, freeze inputs)
    C-->>A: run folder, steps
    A->>C: prepare --step S-03
    C-->>A: gate passed, argv "modbus-tool write ...", effect
    A->>G: run_program modbus-tool write (device-write)
    G-->>A: user approves (effect acknowledged)
    A->>M: write, readback
    M-->>A: result.json (status, lifecycle.physical)
    A->>C: record --step S-03 --evidence result.json
    C-->>A: verdict, hold or NC
    A->>C: report, then signoff (user-stated)
```

## State

```mermaid
stateDiagram-v2
    [*] --> notRun
    notRun --> prepared: prepare (gate passed)
    prepared --> pass: record / confirm
    prepared --> fail: record (NC opened)
    prepared --> blocked: record (interrupted, hold if physical unknown)
    notRun --> skipped: skip
    prepared --> awaitingConfirmation: record pass + confirm required
    awaitingConfirmation --> pass: confirm pass
    awaitingConfirmation --> fail: confirm fail
    fail --> prepared: prepare --retest
    blocked --> prepared: prepare --retest (hold cleared)
    pass --> [*]
    prepared --> notRun: stop (reason stopped)
```
