# TASK-bfe819dc diagrams

The [design](TASK-bfe819dc.md#design) defines this renderer prototype.

## Structure

The CLI dispatcher changes. ConsoleHost, terminalCommand and runPreview are new. Electron, Pi and the headless host retain their existing responsibilities.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    console["ConsoleHost"]:::added ==> electron["Electron as Node"]
    electron --> index["index.ts"]:::changed
    index ==> headless["Headless CLI host"]
    index ==> chat["terminalCommand"]:::added
    chat ==> preview["runPreview"]:::added
    preview ==> renderer["Pi TuiMainScreen and Editor"]
```

## Sequence

```mermaid
sequenceDiagram
    actor Engineer
    participant C as terminalCommand
    participant P as runPreview
    participant S as Pi TuiMainScreen
    Engineer->>C: chat
    C->>C: Check both terminal streams
    C->>P: Start offline preview
    P->>S: Start terminal and focus editor
    Engineer->>S: Submit draft
    S->>P: onSubmit
    loop Sample replay
        P->>S: Request render
    end
    Engineer->>S: Ctrl+C
    S->>P: Close request
    P->>S: Stop and restore terminal
    P-->>C: Return
```

## State

```mermaid
stateDiagram-v2
    [*] --> Editing: interactive startup
    Editing --> Replaying: submit draft
    Replaying --> Editing: sample ends or Esc
    Editing --> Closed: exit or failure
    Replaying --> Closed: exit or failure
    Closed --> [*]: restore shell
```
