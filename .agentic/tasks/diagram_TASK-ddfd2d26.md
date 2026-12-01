# TASK-ddfd2d26 diagrams

Illustrates `## Design` in `TASK-ddfd2d26.md`. The Design text is authoritative.

Node map: added - opcua plugin.yaml, opcua_tool.py, cli, registry, profile, values, security, link, operations,
browse, subscribe, lifecycle, report + workspace, skills, test server with fault proxy; changed - lab-resources.ts
(kind opcua-server), resource-registry.ts (display string), scpi registry reader (other kinds); unchanged - approval
gate, ProgramRunner, ResourceLeases, provisioner/uv, asyncua 2.1.0.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    agent["agent run_program"] --> gate["approval gate (--profile hashed, registry hashed)"]
    gate --> claims["resource-registry claimedResources"]:::changed
    claims --> kinds["lab-resources.ts opcua-server key"]:::changed
    gate --> runner["ProgramRunner leases + supervision"]
    runner --> tool["opcua_tool.py"]:::added
    runner -.cleanup release.-> tool
    tool --> cli["cli"]:::added
    cli --> registry["registry"]:::added
    cli --> profile["profile + values"]:::added
    cli --> security["security (certs, pins)"]:::added
    cli --> ops["operations (endpoints, read, write, call)"]:::added
    ops --> browse["browse"]:::added
    ops --> sub["subscribe"]:::added
    ops --> link["link (discovery, session checks, one-shot commands)"]:::added
    ops --> life["lifecycle (state.json, stop)"]:::added
    link --> asy["asyncua 2.1.0 client"]
    asy --> srv["OPC UA server (opc.tcp)"]
    registry --> file[("lab/resources.json")]
    scpi["scpi registry reader"]:::changed --> file
```

## Sequence

```mermaid
sequenceDiagram
    participant A as agent
    participant V as VERA (gate, runner, leases)
    participant T as opcua-tool
    participant S as OPC UA server
    A->>V: run_program opcua-tool write --server skid --profile p.json --point speed --value 25 --acknowledge-effect
    V->>V: claim opcua:host:4840, approval (device-write), lease
    V->>T: spawn (OPCUA_REGISTRY, VERA_REGISTRY_SHA256, VERA_RUN_CONTROL)
    T->>T: validate registry hash, profile, certificates, value, limits, effect flag, time budget
    T->>S: GetEndpoints (discovery channel, no session)
    S-->>T: endpoints
    T->>T: policy+mode offered? application URI? certificate = pin?
    T->>S: OpenSecureChannel (pinned cert), CreateSession, ActivateSession (Anonymous)
    T->>S: Read NamespaceArray, then DataType + UserAccessLevel
    T->>S: Write (sent once)
    alt response arrives (Good)
        S-->>T: Good
        T->>S: Read Value (readback once)
        T->>V: state.json released / confirmed
    else response lost
        T->>V: state.json released / unknown (response-lost, no resend, no readback)
        V->>T: cleanup: opcua-tool release (opens nothing)
    end
    T-->>A: one JSON document, run folder
```

## State

```mermaid
stateDiagram-v2
    [*] --> start
    start --> blocked: refusal before contact (exit 2)
    start --> discovered: GetEndpoints
    discovered --> blocked: endpoint-not-offered / identity-mismatch / server-certificate-changed
    discovered --> identified: session open, namespaces resolved
    discovered --> failed: authentication-rejected
    identified --> blocked: namespace-missing / type-mismatch / not-writable
    identified --> acting: node requests
    acting --> released_unchanged: browse / read / subscribe end
    acting --> reconnecting: subscription connection lost
    reconnecting --> acting: new session, subscription again (gap)
    reconnecting --> released_unchanged: reconnects exhausted (connection-lost)
    acting --> released_confirmed: readback equal
    acting --> released_unknown: response-lost / readback-mismatch / readback off / call
    released_unchanged --> [*]
    released_confirmed --> [*]
    released_unknown --> [*]
    blocked --> [*]
    failed --> [*]
```
