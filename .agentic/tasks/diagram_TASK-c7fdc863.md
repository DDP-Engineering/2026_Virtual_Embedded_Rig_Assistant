# TASK-c7fdc863 diagrams

Illustrates `## Design` in `TASK-c7fdc863.md`. The Design text is authoritative.

Node map: every helper module and the syft/grype program entries are added; `catalog.yaml` and `packs.yaml` are
changed; `exportyaml.py` is reused as a byte-identical copy of FQA-01's.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    runner["VERA run_program (uses syft, grype)"] ==> cli["supply_chain.py / cli"]:::added
    cli ==> sbom["sbom: walk, enrich, validate, components"]:::added
    sbom ==> esp["espidf: dependencies.lock"]:::added
    esp ==> yaml["exportyaml (copy)"]
    cli ==> tools["tools: argv, offline env, -c config"]:::added
    tools ==> syft["syft 1.57.2"]:::added
    tools ==> grype["grype 0.122.1"]:::added
    cli ==> scan["scan: db status, matches, verdict"]:::added
    cli ==> rep["report"]:::added
    grype -.-> db[("Grype database home")]
    catalog["catalog.yaml / packs.yaml"]:::changed
```

## Sequence

```mermaid
sequenceDiagram
    participant A as Agent
    participant H as supply-chain
    participant S as syft
    participant G as grype
    A->>H: generate --source .
    H->>S: scan dir:<abs> -c cfg -o syft-json/cyclonedx-json/spdx-json (offline env)
    S-->>H: three documents
    H->>H: add dependencies.lock components, write run folder
    A->>H: scan --sbom <run>
    H->>G: db status -o json
    G-->>H: schema, built, checksum
    H->>G: sbom:<copy> -o json --file grype.json (offline env)
    G-->>H: matches
    H-->>A: verdict (stale database never passes)
```

## State

Not drawn: the run states are the same lifecycle as FQA-01 (interrupted, then completed or error).
