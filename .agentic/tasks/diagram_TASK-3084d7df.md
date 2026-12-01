# TASK-3084d7df diagrams

Illustrates `## Design` in `TASK-3084d7df.md`. The Design text is authoritative.

Node map: every helper module is added (new plugin); `catalog.yaml` and `packs.yaml` are changed; VERA's runner and
edit tool are reused unchanged.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    runner["VERA run_program"] ==> cli["static_analysis.py / cli"]:::added
    cli ==> compdb["compdb: entries, scope, allow-list"]:::added
    cli ==> driver["driver: layout / --query-driver"]:::added
    cli ==> engine["engine: clang-tidy per unit"]:::added
    engine ==> yaml["exportyaml: LLVM YAML reader"]:::added
    cli ==> findings["findings: fingerprints, baseline, suppressions, fixes"]:::added
    cli ==> out["sarif + report"]:::added
    out ==> run[("firmware-quality-results/run-id")]
    findings -.-> edit["VERA edit tool (agent applies a ready candidate)"]
    catalog["catalog.yaml / packs.yaml"]:::changed
```

## Sequence

```mermaid
sequenceDiagram
    participant A as Agent
    participant H as static-analysis
    participant G as gcc (only with --query-driver)
    participant T as clang-tidy 23.1.6
    A->>H: analyze --compile-db build
    H->>H: rebuild arguments, scope units
    opt matching --query-driver glob
        H->>G: -E -v -x c - (empty input)
        G-->>H: Target, header search list
    end
    H->>H: manifest.json state interrupted
    loop each unit (thread pool, timeout)
        H->>T: --config-file --export-fixes source -- args
        T-->>H: exit code, export YAML
        H->>H: rewrite manifest
    end
    H-->>A: summary JSON, exit 0/1/3
```

## State

```mermaid
stateDiagram-v2
    [*] --> interrupted: run folder created
    interrupted --> completed: every in-scope unit analysed
    interrupted --> incomplete: a unit failed, timed out, unsupported or over the limit
    interrupted --> interrupted: Stop / timeout / crash (stays)
    completed --> [*]
    incomplete --> [*]
```
