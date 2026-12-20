# TASK-f9b5342b diagrams

Illustrates `## Design` in `TASK-f9b5342b.md`. The Design text is authoritative.

Node classes: environment/machine.ts added; shared machine.ts added; workbench schema changed; session.updated schema changed; EventsRepository changed; SessionService changed; ReferenceRuntime userMessage changed; prompt.buildSystemPrompt changed; context breakdown changed; desktop SessionsHost changed; CLI session host changed; IPC workbench.prompt.preview changed; WorkbenchPromptProfile changed; ProcessHost no class.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    ui["WorkbenchPromptProfile (Environment context checkbox)"]:::changed --> yaml[("workbench.yaml agent.environment_context")]
    yaml --> schema["shared workbench schema"]:::changed
    ui --> ipc["IPC workbench.prompt.preview (environment)"]:::changed
    ipc --> service["SessionService prepareEnvironment / promptChoices / promptPreview"]:::changed
    desktop["desktop SessionsHost ordinary preparation"]:::changed --> service
    cli["CLI session host send"]:::changed --> service
    service --> machine["core environment/machine.ts collect / immediate / render / localTimeLine"]:::added
    machine --> ph["ProcessHost port: git, PowerShell"]
    machine --> fs["node:os, sysfs"]
    service --> events["EventsRepository promptChoices"]:::changed
    events --> db[("session.updated promptProfile, environmentContext, environment")]:::changed
    service --> prompt["buildSystemPrompt machine section"]:::changed
    prompt --> breakdown["context breakdown: machine = Environment"]:::changed
    service --> runtime["ReferenceRuntime userMessage + localTime"]:::changed
    runtime --> transcript[("messages: model copy with time line")]
    shared["shared machine.ts schema"]:::added --> events
```

## Sequence

```mermaid
sequenceDiagram
    participant H as Host (desktop/CLI)
    participant S as SessionService
    participant M as machine.ts
    participant R as Runtime
    participant G as Model gateway
    H->>S: prepareEnvironment(id)
    alt first request would record "on" and nothing staged
        S->>M: collect() (Git and serial in parallel, 5 s each)
        M-->>S: snapshot (late or failed parts unavailable)
        S->>S: stage snapshot in memory
    end
    H->>S: send(id, text)
    S->>S: promptChoices(id, record): record profile, environmentContext, snapshot
    S->>R: start(system prompt with Machine block, localTime)
    R->>R: model copy = time line + text; event keeps text
    R->>G: request
    Note over S,G: later turns and reopen read the recorded choice and snapshot; nothing is collected again
```

## State

```mermaid
stateDiagram-v2
    [*] --> Unrecorded: session created
    Unrecorded --> Staged: prepareEnvironment with setting on
    Staged --> Unrecorded: setting turned off before the first request (staged snapshot discarded)
    Unrecorded --> RecordedOff: first request, setting off
    Unrecorded --> RecordedOn: first request, setting on (parent or immediate snapshot)
    Staged --> RecordedOn: first request records the staged snapshot
    Legacy: turn or choices without environmentContext
    Legacy --> RecordedOff: resolves to off, nothing recorded
    RecordedOn --> RecordedOn: later turns, Compact now, reopen
    RecordedOff --> RecordedOff: setting changes do not apply
```
