# TASK-37c5576a diagrams

Illustrates `## Design` in `TASK-37c5576a.md`. The Design text is authoritative.

## Structure
Changed CLI, host, service. Added menu, web, adapter. Existing settings and workbench.
```mermaid
flowchart LR
CLI --> web --> menu
web --> host --> adapter
adapter --> service
adapter --> settings
adapter --> workbench
classDef changed fill:#fff3cd,stroke:#805500,color:#111
classDef added fill:#d1e7dd,stroke:#165a31,color:#111
class CLI,host,service changed
class menu,web,adapter added
```
## Sequence
```mermaid
sequenceDiagram
CLI->>Host: read
Host->>Service: get
Host-->>CLI: metadata
CLI->>Host: save draft
Host->>Service: guarded save
Host-->>CLI: result
```
## State
```mermaid
stateDiagram-v2
Settings --> Draft
Draft --> Child
Child --> Draft
Draft --> Testing
Testing --> Draft
Draft --> Settings: cancel or save
```
