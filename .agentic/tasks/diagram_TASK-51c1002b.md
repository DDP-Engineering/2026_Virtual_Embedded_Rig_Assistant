# TASK-51c1002b diagrams

Illustrates `## Design` in `TASK-51c1002b.md`. The Design text is authoritative.

Node map: added = DiagnosticsHub, observeGateway, DiagnosticProjector, CaptureRecorder, bundle builder,
sanitizer, capture panel, sidebar marker, capture folder; changed = SessionService (observeEvent),
ProgramRunner (record ids, observe, keepLog), Logger (batched drain), SessionsHost (wiring); unchanged =
workbench database, run logs and records folder, daily log folder, LlmGateway.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    service["SessionService.observeEvent"]:::changed ==> hub["DiagnosticsHub"]:::added
    gateway["observeGateway(LlmGateway)"]:::added ==> hub
    runner["ProgramRunner observe / keepLog"]:::changed ==> hub
    process["renderer and process failures"] ==> hub
    sessions["SessionsHost"]:::changed -.-> service
    sessions -.-> gateway
    hub --> projector["DiagnosticProjector"]:::added
    hub ==> logger["Logger batched drain"]:::changed
    logger ==> daily[("logs/vera-YYYY-MM-DD.log")]
    hub ==> recorder["CaptureRecorder"]:::added
    recorder ==> capture[(".vera/diagnostics/ID/")]:::added
    runner ==> runs[(".vera/runs/ID.log + .json")]
    panel["Capture panel + sidebar marker"]:::added -- "diagnostics.capture.* IPC" --> hub
    hub ==> bundle["buildDiagnosticBundle + sanitizer"]:::added
    bundle --> db[("workbench vera.db")]
    bundle --> runs
    bundle --> daily
    bundle --> capture
    bundle ==> zip[["local ZIP"]]
```

## Sequence

```mermaid
sequenceDiagram
    participant UI as Capture panel
    participant Hub as DiagnosticsHub
    participant Parent as Parent session
    participant Child as Delegated session
    participant Runner as ProgramRunner
    participant Rec as CaptureRecorder
    UI->>Hub: diagnostics.capture.start(workbenchId, minutes)
    Hub->>Rec: new recorder, capture.json, deadline timer
    Parent->>Hub: turn.started, tool.started(session_launch)
    Child->>Hub: model.request.started/ended (requestId)
    Child->>Runner: run_command (toolCallId, turnId)
    Runner->>Hub: run.started / run.ended (exitCode 3)
    Child->>Hub: tool.ended (modelChars, modelExitCode, runId)
    Hub->>Rec: push (synchronous, bounded queue)
    Rec-->>Rec: drain: one append per batch
    UI->>Hub: diagnostics.capture.stop
    Hub->>Rec: close, flush, capture.json (counts, reason)
    UI->>Hub: diagnostics.capture.export(excerpts)
    Hub->>Hub: timeline + vera.db + run records + app log -> sanitize -> ZIP
    Hub-->>UI: exported: true
```

## State

```mermaid
stateDiagram-v2
    [*] --> Active: start (15-240 min)
    Active --> Stopped: stop (user)
    Active --> Stopped: deadline (expired)
    Active --> Stopped: 32 MiB timeline (limit)
    Active --> Stopped: VERA quits (shutdown)
    Active --> Interrupted: process ends without stop
    Interrupted --> Stopped: next status read marks interrupted, incomplete
    Stopped --> Exported: export ZIP (exportedAt)
    Exported --> Exported: export again
    Stopped --> [*]: pruned after 5 newer captures
```
