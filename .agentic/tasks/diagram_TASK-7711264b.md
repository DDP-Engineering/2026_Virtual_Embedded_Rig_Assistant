# TASK-7711264b diagrams

## Structure

Changed components are terminal-controls and profile-terminal. New components are the
setup panel and the setup handler. PluginStore and PluginCredentialService are reused.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    cli["terminal-controls"]:::changed ==> panel["setup panel"]:::added
    panel ==> host["profile-terminal"]:::changed
    host ==> setup["setup handler"]:::added
    setup ==> store["PluginStore"]
    setup ==> credentials["PluginCredentialService"]
```

## Sequence

```mermaid
sequenceDiagram
    participant Operator
    participant Terminal
    participant Host
    participant PluginStore
    Operator->>Terminal: Select source
    Terminal->>Host: Review
    Host->>PluginStore: Verify package
    PluginStore-->>Host: Package and digest
    Host-->>Terminal: Review summary
    Operator->>Terminal: Confirm
    Terminal->>Host: Apply matching review
    Host->>PluginStore: Install by digest
```

## State

```mermaid
stateDiagram-v2
    [*] --> Picker
    Picker --> Review
    Review --> Applying: Confirm
    Review --> Picker: Cancel
    Applying --> [*]: Success
    Applying --> Picker: Changed package
    Picker --> Configuration
    Configuration --> HiddenInput
    HiddenInput --> Configuration: Save or cancel
```