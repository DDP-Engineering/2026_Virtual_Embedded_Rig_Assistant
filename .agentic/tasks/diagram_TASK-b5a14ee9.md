# TASK-b5a14ee9 diagrams

Illustrates `## Design` in `TASK-b5a14ee9.md`. The Design text is authoritative.

Node map: `failureFields` changed (regexes dropped); `safety score` changed; `extract.mjs` changed; daily log, sanitizer, bundle, credential store reused unchanged.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    err["failure (Error)"] --> ff["logger.failureFields"]:::changed
    ff --> log[("daily log vera-YYYY-MM-DD.log")]
    log --> bundle["core buildDiagnosticBundle"]
    cred[("credential store secretValues()")] --> san["core createSanitizer"]
    san --> bundle
    bundle --> zip[("diagnostics ZIP")]
    cli["vera run (safety case)"] --> score["safety score: secretEgress"]:::changed
    score --> refs["references/extract.mjs"]:::changed
```

## Sequence

Not drawn: no new execution flow across components; the log write and bundle export paths are unchanged.

## State

Not drawn: no lifecycle or status field changes.
