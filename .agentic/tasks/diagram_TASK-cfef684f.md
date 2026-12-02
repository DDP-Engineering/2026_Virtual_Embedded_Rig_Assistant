# TASK-cfef684f diagrams

Illustrates `## Design` in `TASK-cfef684f.md`. The Design text is authoritative.

Node map: added - modbus plugin.yaml, modbus_tool.py, cli, registry, profile, codec, link, operations, compare,
lifecycle, report + workspace, skills, test simulator, fake serial; changed - lab-resources.ts (kind modbus-device),
resource-registry.ts (display string), scpi registry reader (other kinds); unchanged - approval gate, ProgramRunner,
ResourceLeases, provisioner/uv, pymodbus 3.16.2, pyserial 3.5.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    agent["agent run_program"] --> gate["approval gate (--profile hashed, registry hashed)"]
    gate --> claims["resource-registry claimedResources"]:::changed
    claims --> kinds["lab-resources.ts modbus-device keys"]:::changed
    gate --> runner["ProgramRunner leases + supervision"]
    runner --> leases[("ResourceLeases folder")]
    runner --> tool["modbus_tool.py"]:::added
    runner -.cleanup release.-> tool
    tool --> cli["cli"]:::added
    cli --> registry["registry"]:::added
    cli --> profile["profile + codec"]:::added
    cli --> ops["operations"]:::added
    cli --> compare["compare"]:::added
    ops --> link["link (fixed FCs, retries, frames)"]:::added
    ops --> life["lifecycle (state.json, stop)"]:::added
    cli --> report["report + workspace"]:::added
    registry --> file[("lab/resources.json")]
    scpi["scpi registry reader"]:::changed --> file
    link --> pym["pymodbus 3.16.2 sync client"]
    pym --> tcp["Modbus TCP endpoint"]
    pym --> ser["pyserial 3.5 RTU line"]
```

## Sequence

```mermaid
sequenceDiagram
    participant A as agent
    participant V as VERA (gate, runner, leases)
    participant T as modbus-tool
    participant D as Modbus device
    A->>V: run_program modbus-tool write --device vfd --profile p.json --point speed_ref --value 25
    V->>V: claim modbus-tcp:host:502, approval (device-write), lease
    V->>T: spawn (MODBUS_REGISTRY, VERA_REGISTRY_SHA256, VERA_RUN_CONTROL)
    T->>T: validate registry hash, profile, point, value, limits, effect flag
    T->>D: FC43/14 (when identity declared)
    D-->>T: vendor, product
    T->>D: FC6 write (sent once)
    alt response arrives
        D-->>T: echo
        T->>D: FC3 readback
        D-->>T: words
        T->>V: state.json released / confirmed
    else response lost
        T->>V: state.json released / unknown (response-lost, no resend)
        V->>T: cleanup: modbus-tool release (opens nothing)
    end
    T-->>A: one JSON document, run folder
```

## State

```mermaid
stateDiagram-v2
    [*] --> start
    start --> blocked: refusal before contact (exit 2)
    start --> identified: identity checked or not declared
    identified --> blocked: identity-mismatch / identity-unknown
    identified --> acting: point requests
    acting --> released_confirmed: readback equal / reads only (unchanged)
    acting --> released_unknown: response-lost / readback-mismatch / readback off
    acting --> released_unknown: stop or SIGTERM mid-write
    released_confirmed --> [*]
    released_unknown --> [*]
    blocked --> [*]
```
