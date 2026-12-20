# TASK-b61ff9ae diagrams

Illustrates `## Design` in `TASK-b61ff9ae.md`. The Design text is authoritative.

Node classes: prompt.buildSystemPrompt changed; context-breakdown added; runtime changed; SessionService changed;
usageEventSchema changed; session reducer no class (foldUsage unchanged); IPC session.context.prompt added;
desktop main changed; UsageMeter changed; prompt viewer added; ContextPolicy no class; gateway no class.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    host["desktop main prompt()"]:::changed --> prompt["prompt.buildSystemPrompt (+sections)"]:::changed
    host --> service["SessionService"]:::changed
    service --> runtime["ReferenceRuntime.run"]:::changed
    runtime --> policy["ContextPolicy.prepare"]
    runtime --> breakdown["contextBreakdown"]:::added
    runtime --> gateway["LlmGateway.stream"]
    runtime -- "usage.updated + breakdown" --> schema["usageEventSchema"]:::changed
    schema --> reducer["session reducer foldUsage"]
    runtime -- "requestPrepared" --> service
    ipc["IPC session.context.prompt"]:::added --> service
    reducer --> meter["UsageMeter Summary/Breakdown"]:::changed
    meter --> viewer["prompt text viewer"]:::added
    viewer --> ipc
```

## Sequence

```mermaid
sequenceDiagram
    participant R as ReferenceRuntime
    participant S as SessionService
    participant DB as events (vera.db)
    participant UI as Desktop renderer
    R->>R: ContextPolicy.prepare(view)
    R->>R: contextBreakdown(view, sections, contextTokens)
    R->>S: requestPrepared(system, sections, tools)
    R->>S: usage.updated {..., breakdown}
    S->>DB: record usage.updated
    S-->>UI: session event (folded into usage.breakdown)
    UI->>S: session.context.prompt(sessionId)
    S-->>UI: {system, sections, tools} or null
```

## State

```mermaid
stateDiagram-v2
    [*] --> NoText: VERA starts / session opened
    NoText --> HasText: requestPrepared in this process
    HasText --> HasText: next request replaces it
    HasText --> [*]: session deleted or workbench closed
    NoText --> [*]: session deleted or workbench closed
```
