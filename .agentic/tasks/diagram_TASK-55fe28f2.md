# TASK-55fe28f2 diagrams

Illustrates `## Design` in `TASK-55fe28f2.md`. The Design text is authoritative.

Node map: `SessionService.masker` = added; `MaskingContextPolicy.prepare` = changed; `maskMessages`, `ContextPolicy.prepare`, `host.masking`, `host.scrub` = reused unchanged.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    runtime["ReferenceRuntime / compactor"] --> prepare["MaskingContextPolicy.prepare"]:::changed
    prepare ==>|once per preparation| masker["SessionService.masker"]:::added
    masker ==> choice["host.masking(agent)"]
    masker ==> scrub["host.scrub"]
    prepare --> messages["maskMessages"]
    prepare --> inner["ContextPolicy.prepare"]
```

## Sequence

Not drawn: the change runs synchronously in one process with two participants.

## State

Not drawn: the design adds no lifecycle, status field or state transition.
