# TASK-d06f5186 diagrams

## Structure

Changed: shared sound catalog and Notifications selector. Added: Cinema source assets.
Reused: existing preview and alert player.

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    Catalog["Notification sound catalog"]:::changed --> Selector["Notifications selector"]:::changed
    Selector --> Player["Preview and alert player"]
    Player ==>|reads the selected WAV| Cinema["Seven Cinema samples"]:::added
```

## Sequence

Not drawn: Cinema reuses the established preview and notification sequence.

## State

Not drawn: the existing Settings draft and playback states apply to every Cinema entry.
