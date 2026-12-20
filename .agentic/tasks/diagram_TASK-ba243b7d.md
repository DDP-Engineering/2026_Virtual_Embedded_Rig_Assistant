# TASK-ba243b7d diagrams

Illustrates `## Design` in `TASK-ba243b7d.md`. The Design text is authoritative.

Node classes: prompt.buildSystemPrompt changed; workbench schema changed; session.updated schema changed; EventsRepository changed; SessionService changed; desktop SessionsHost prompt changed; CLI session host changed; IPC workbench.prompt.preview added; WorkbenchConfigForm Instructions changed; prompt preview added; ReferenceRuntime no class; citations.ts no class.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    form["WorkbenchConfigForm Instructions (Core/Policy)"]:::changed --> yaml[("workbench.yaml agent.prompt_profile")]
    yaml --> schema["shared workbench schema"]:::changed
    preview["prompt preview"]:::added --> ipc["IPC workbench.prompt.preview"]:::added
    ipc --> service["SessionService"]:::changed
    service --> events["EventsRepository promptProfile/hasTurn"]:::changed
    events --> db[("events: session.updated promptProfile")]
    service --> host["desktop SessionsHost.prompt(mode, profile)"]:::changed
    service --> cli["CLI session host prompt"]:::changed
    host --> prompt["buildSystemPrompt(profile)"]:::changed
    cli --> prompt
    service --> runtime["ReferenceRuntime"]
    runtime --> cite["citations.ts repair"]
```

## Sequence

```mermaid
sequenceDiagram
    participant UI as Renderer
    participant S as SessionService
    participant E as events (vera.db)
    participant H as SessionsHost
    participant R as ReferenceRuntime
    UI->>S: send(first message)
    S->>E: promptProfile(id)? none; hasTurn(id)? no
    S->>H: promptProfile() = core
    S->>E: append session.updated {promptProfile: core}
    S->>H: prompt(mode, {profile: core})
    S->>R: start(systemPrompt) and send
    Note over S,E: later turns, retries and Compact now read the recorded profile
```

## State

```mermaid
stateDiagram-v2
    [*] --> Unrecorded: session created
    Unrecorded --> Recorded: first ordinary request (records workbench profile)
    Unrecorded --> LegacyPolicy: has turns from before this change
    Recorded --> Recorded: later turns, retries, compaction, reopen, workbench change
    LegacyPolicy --> LegacyPolicy: every request uses Policy
```
