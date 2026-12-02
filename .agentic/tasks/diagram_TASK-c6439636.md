# TASK-c6439636 diagrams

Illustrates `## Design` in `TASK-c6439636.md`. The Design text is authoritative.

Node map: added = plc_test_tool, prepare, simulate, interpreter, evaluate, results, testrun; changed = codesys_cli,
adapter, registry, lab_resources; unchanged = plc_engineering_run, codesys_runtime_py.

## Structure

```mermaid
flowchart LR
    classDef added fill:#e1f5ee,stroke:#0f6e56
    classDef changed fill:#faeeda,stroke:#854f0b
    classDef removed stroke-dasharray:4 3
    plan[("vera-plc-test-plan")] ==> prepare["plc_test_support.prepare"]:::added
    plc_engineering_run[("plc-engineering run folder")] ==> prepare
    plc_test_tool["plc_test_tool.py"]:::added ==> prepare
    prepare ==> prepared[("prepared-plan.json")]
    prepared ==> simulate["plc_test_support.simulate"]:::added
    simulate ==> interpreter["plc_test_support.interpreter"]:::added
    prepared ==> testrun["codesys_support.testrun"]:::added
    codesys_cli["codesys_support.cli"]:::changed ==> testrun
    testrun ==> registry["codesys_support.registry"]:::changed
    testrun ==> adapter["vera_codesys.py"]:::changed
    lab_resources["shared lab-resources.ts"]:::changed
    testrun ==> codesys_runtime_py["codesys_support.runtime"]
    simulate ==> observations[("plc-test-observations")]
    testrun ==> observations
    observations ==> evaluate["plc_test_support.evaluate"]:::added
    evaluate ==> results["plc_test_support.results"]:::added
```

## Sequence

```mermaid
sequenceDiagram
    participant Agent
    participant VERA
    participant PT as plc-test-tool
    participant CT as codesys-tool
    participant CS as CODESYS adapter
    Agent->>VERA: plc-test-tool prepare --plan --application
    VERA->>PT: run (safe)
    PT-->>Agent: prepared run, preparedSha256
    Agent->>VERA: codesys-tool test --target --build --plan
    VERA->>CT: approved device-write, lease codesys-runtime
    CT->>CT: refuse output-write, injection-not-reserved
    CT->>CS: one launch, pinned script
    CS->>CS: per scenario reset cold, start, write, wait, read
    CS-->>CT: response or progress.jsonl
    CT-->>Agent: observations.json
    Agent->>VERA: plc-test-tool evaluate --prepared --observations
    VERA->>PT: run (safe)
    PT-->>Agent: test-results.json, junit.xml, report.md
```

## State

```mermaid
stateDiagram-v2
    [*] --> not_started
    not_started --> running: scenario begins (cold start)
    running --> executed: every step done
    running --> aborted: error, stop or timeout
    running --> stopped_at_fail: expect unsatisfied
    not_started --> skipped: backend lacks a step kind
    executed --> passed: every expect satisfied
    stopped_at_fail --> failed
    aborted --> incomplete
    not_started --> incomplete: run ended before it
    skipped --> [*]
    passed --> [*]
    failed --> [*]
    incomplete --> [*]
```
