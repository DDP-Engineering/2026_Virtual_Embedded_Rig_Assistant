# TASK-6878cb38 diagrams

Illustrates `## Design` in `TASK-6878cb38.md`. The Design text is authoritative.

Node classes: added - `watch.py`; changed - `cli.py` (watch options and checks), `result.py` (BULKY timelines),
`report.py` (watch report), `plugin.yaml` (rules); unchanged - `capture.py` (Reader, _apply, _restore, resolve),
`lifecycle.py`, `devices.py`.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    manifest["plugin.yaml rules"]:::changed -.-> cli
    cli["cli.py: watch options, --region checks"]:::changed --> watch["watch.py: loop, levels, spots, classify, colour"]:::added
    watch --> capture["capture.py: resolve, Reader, _apply, _restore"]
    watch --> life["lifecycle.py: phases, Stop"]
    watch --> result["result.py: timelines bulky"]:::changed
    watch --> report["report.py: watch"]:::changed
    capture --> devices["devices.py: identity, open"]
```

## Sequence

```mermaid
sequenceDiagram
    participant A as Agent
    participant W as camera watch
    participant C as Camera (OpenCV)
    participant V as VERA runner
    A->>W: watch --camera bench-cam --seconds 8 [--region ...]
    W->>C: open by identity, apply manual settings, warm-up reads
    loop until --seconds, Stop, hang or 3 failed reads
        W->>C: read (bounded by --frame-timeout)
        C-->>W: frame
        W->>W: t, levels or v image, peak max
        W->>V: stop file checked
    end
    W->>C: restore controls, restore size, release
    W->>W: find spots (auto), classify, colour, gaps
    W-->>A: result.json, peak.png, overlay.png, levels.csv
```

## State

```mermaid
stateDiagram-v2
    [*] --> unknown: fewer than 8 frames
    [*] --> steady: range below min-contrast
    [*] --> changed: one or two transitions
    [*] --> too_fast: median inner run at most 1.5 frames
    [*] --> blinking: period jitter at most 0.2 or one period
    [*] --> irregular: period jitter above 0.2
```
