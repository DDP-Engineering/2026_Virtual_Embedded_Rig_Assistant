# TASK-09e7f23e diagrams

Illustrates `## Design` in `TASK-09e7f23e.md`. The Design text is authoritative.

Node map: added - codesys plugin.yaml, codesys_tool.py, cli, discovery, engine, engineering, runtime, registry,
plcopen, vera_codesys.py, fake-codesys stand-in; changed - shared lab-resources.ts (kind codesys-runtime),
catalog.yaml, packs.yaml; unchanged - VERA runner/leases, plc-engineering outputs, CODESYS itself.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    agent["agent run_program"] --> runner["VERA runner (rules, leases, stop)"]
    runner --> tool["codesys_tool.py"]:::added
    tool --> cli["cli"]:::added
    cli --> disc["discovery (Program Files, pin)"]:::added
    cli --> eng["engineering (inspect/import/export/build)"]:::added
    cli --> rt["runtime (login/download/start/stop)"]:::added
    eng --> xml["plcopen pre-read"]:::added
    rt --> reg["registry codesys-runtime"]:::added
    eng --> engine["engine (launch once, stop/timeout, tree kill)"]:::added
    rt --> engine
    engine --> exe["CODESYS.exe --noUI --runscript"]
    exe --> script["vera_codesys.py (fixed)"]:::added
    plc[("plc-engineering plcopen.xml")] --> xml
    lab["shared lab-resources.ts"]:::changed -.kind.-> reg
    packs["catalog.yaml + packs.yaml"]:::changed --> tool
    fake["tests/support/fake-codesys"]:::added -.stands in for.-> exe
```

## Sequence

```mermaid
sequenceDiagram
    participant A as Agent
    participant V as VERA runner
    participant T as codesys-tool
    participant C as CODESYS.exe + vera_codesys.py
    participant R as Lab runtime
    A->>V: codesys-tool build --project p.project (safe)
    V->>T: run
    T->>T: discover, check script hash, copy project, request.json
    T->>C: one launch --noUI --runscript
    C-->>T: response.json (diagnostics, boot app)
    T-->>A: build.json with project and boot-app SHA-256
    A->>V: codesys-tool download --target lab --build DIR (device-write)
    V->>V: approval, reserve codesys-runtime lease
    V->>T: run with VERA_RUN_CONTROL
    T->>T: verify build hashes and registry hash
    T->>C: one launch
    C->>R: device name check, login Never (download), logout
    C-->>T: response (application identity)
    T-->>A: pass, application stopped
```

## State

```mermaid
stateDiagram-v2
    [*] --> Built: build pass (build.json)
    Built --> Downloaded: download (identity bound, app stopped)
    Built --> Built: build-changed / target mismatch refused
    Downloaded --> Running: start (identity matches)
    Running --> Downloaded: stop
    Downloaded --> Unknown: stop request or timeout while acting
    Running --> Unknown: stop request or timeout while acting
    Unknown --> Downloaded: login shows matching app stopped
```
