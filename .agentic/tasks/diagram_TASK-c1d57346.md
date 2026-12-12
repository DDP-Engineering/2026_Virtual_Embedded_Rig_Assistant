# TASK-c1d57346 diagrams

Illustrates `## Design` in `TASK-c1d57346.md`. The Design text is authoritative.

## Structure

Changed CLI, rows and host. Added labels. Existing SettingsService.
```mermaid
flowchart LR
CLI --> labels
CLI --> rows --> host --> SettingsService
classDef changed fill:#fff3cd,stroke:#805500,color:#111
classDef added fill:#d1e7dd,stroke:#165a31,color:#111
class CLI,rows,host changed
class labels added
```

## Sequence

```mermaid
sequenceDiagram
CLI->>Host: settings profile
Host->>SettingsService: get
Host-->>CLI: rows
CLI->>Host: setSetting with observed value
Host->>SettingsService: guarded update
Host-->>CLI: saved or conflict
```

## State

```mermaid
stateDiagram-v2
[*] --> Regular: /settings
[*] --> Advanced: /advanced
Regular --> Choice: Enter
Choice --> Regular: Save or cancel
Advanced --> Override: Enter
Override --> Advanced: Save or cancel
```
