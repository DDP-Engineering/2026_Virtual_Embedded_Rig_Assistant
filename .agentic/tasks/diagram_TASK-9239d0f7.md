# TASK-9239d0f7 diagrams

Illustrates `## Design` in `TASK-9239d0f7.md`. The Design text is authoritative.

Node map: `lineCounts` added; `applyChange`, `recoverChanges`, `changeSummary`, `markdownExport`, `ChangesTab`,
`events_schema`, `changes_schema`, `session_state` changed; `diagnostics_events` changed (pass-through);
`changes_table` unchanged.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    lineCounts["lineCounts (core)"]:::added
    applyChange["changes.ts apply"]:::changed ==> lineCounts
    recoverChanges["changes.ts recovery"]:::changed ==> lineCounts
    changeSummary["SessionService.changeSummary"]:::changed ==> lineCounts
    changes_table[("changes table diff")] --> recoverChanges
    changes_table --> changeSummary
    applyChange --> events_schema["change.recorded schema"]:::changed
    recoverChanges --> events_schema
    events_schema --> session_state["session-state changes"]:::changed
    events_schema --> diagnostics_events["diagnostics events"]:::changed
    changeSummary --> changes_schema["changeSummarySchema"]:::changed
    changes_schema --> ChangesTab["changes-tab.tsx"]:::changed
    changes_schema --> markdownExport["export.ts Markdown"]:::changed
```

## Sequence

Not drawn: each producer computes its counts in one call within one process; no new cross-process flow.

## State

Not drawn: no lifecycle or status field changes; `diffIncomplete` is a fact of a recorded change.
