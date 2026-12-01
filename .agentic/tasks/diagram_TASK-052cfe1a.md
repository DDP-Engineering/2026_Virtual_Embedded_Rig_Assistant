# TASK-052cfe1a diagrams

Illustrates `## Design` in `TASK-052cfe1a.md`. The Design text is authoritative.

Node map: every helper module and the clang program entry are added; `catalog.yaml` and `packs.yaml` are changed.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    runner["VERA run_program (uses clang)"] ==> cli["fuzz_tool.py / cli"]:::added
    cli ==> check["check: entry point, main, MCU markers"]:::added
    cli ==> build["build: flags, runtime, build.json, stale"]:::added
    build ==> clang["clang (llvm-mingw / system)"]:::added
    cli ==> run["runner: budgets, wall, corpus limit"]:::added
    run ==> target["fuzz target (project code)"]
    cli ==> cls["classify: findings, frames, class"]:::added
    catalog["catalog.yaml / packs.yaml"]:::changed
```

## Sequence

```mermaid
sequenceDiagram
    participant A as Agent
    participant F as fuzz
    participant C as clang
    participant T as target
    A->>F: build --harness h.c --source m.c
    F->>F: text checks (refuse MCU, main, bad entry)
    F->>C: fixed flags, sources -> target
    A->>F: run --build b --seconds 60 (approval)
    F->>F: hash check (build-stale), fuzz.json interrupted
    F->>T: corpus copy, -max_total_time -timeout -rss_limit_mb ...
    T-->>F: log, artifacts
    F-->>A: finding (type, class, top frame, input)
```

## State

```mermaid
stateDiagram-v2
    [*] --> interrupted: fuzz.json pre-written
    interrupted --> completed: target exited (finding or budget reached)
    interrupted --> limit: corpus files above the limit
    interrupted --> interrupted: Stop or wall deadline
    interrupted --> error: target did not start
```
