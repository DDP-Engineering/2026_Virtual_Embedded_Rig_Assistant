# TASK-be5a6456 diagrams

Illustrates `## Design` in `TASK-be5a6456.md`. The Design text is authoritative.

Node map: changed = `Ingester.ingestOnce`, `selectDocuments`, `Ingester` watcher patterns,
`KnowledgeSearch` path filter, `previewDocuments`, `changedKitWheel`, `Provisioner` install,
`run` command; added = `documentPatternOptions`; unchanged = documents table, search ranking,
`flagDecision`.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    ingest["Ingester.ingestOnce"]:::changed ==> rows[("documents table")]
    rank["search ranking"] --> rows
    options["documentPatternOptions"]:::added
    select["selectDocuments"]:::changed --> options
    watch["Ingester watcher patterns"]:::changed --> options
    filter["KnowledgeSearch path filter"]:::changed --> options
    preview["previewDocuments"]:::changed --> options
    provision["Provisioner install"]:::changed ==> kit["changedKitWheel"]:::changed
    run["run command"]:::changed --> flag["flagDecision"]
```

## Sequence

Not drawn: each change runs inside one existing call with no new participant.

## State

Not drawn: no lifecycle, status field or transition changes.
