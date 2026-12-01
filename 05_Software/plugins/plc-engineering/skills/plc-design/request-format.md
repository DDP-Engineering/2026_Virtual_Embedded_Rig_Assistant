# The plc-tool design request and its outputs

## Request (`kind` `vera-plc-design`, format 1, at most 1 MiB)

Unknown fields are refused. Tag and function names are IEC identifiers (a letter, then up to 31 letters, digits or
`_`, no `__`, no keyword), unique ignoring letter case; plc-tool also reserves `<tag>_Raw`, `<tag>_Status`,
`<function>_Status` and `fb<name>`.

| Field | Content |
|---|---|
| `name` | 1-120 characters |
| `plc` | model ID of the PLC device |
| `dialect` | `iec-61131-3` |
| `languages` | optional, `["st"]` |
| `requirements` | `[{id, text}]`, 1-200 |
| `hardware` | `catalog` (workbench path), `spare` % 0-100, `supplyVoltage` V, `cycleTime` ms, `networks` [text], `programMemory` kB or null, `isolation` text or null, `supply` true/false |
| `addressing` | `digitalInputs`, `digitalOutputs`, `analogInputs`, `analogOutputs`, `memory` (byte offsets), `analogStride` 1 or 2 |
| `signals` | `{tag, class DI/DO/AI/AO, io?, device?, terminal?, requirements, description?}`; DI/DO `voltage` V, DO `current` A, DI/AI `response` ms (optional), `isolation` (overrides hardware); AI/AO `range` (`4-20 mA`, `0-20 mA`, `0-10 V`, `+/-10 V`), `raw {min, max}`, `engineering {min, max, unit}`; AI `underRange`, `overRange`, `substitute` |
| `software` | `{tag, type BOOL/INT/REAL, access read/write, unit?, range?, requirements, description?}` |
| `functions` | `motor {id, requirements, run, feedback?, fault?, feedbackTime s, manual?, reset?}`, `duty-standby {id, requirements, motors [2], level, startLevel, stopLevel, auto, reset}`, `analog-alarm {id, requirements, input, high, hysteresis, output}` |
| `interlocks` | `{id, output, blockedBy [tags], requirements}` |

Refusal codes (exit 2, nothing written): `request-format`, `request-field`, `dialect-unsupported`,
`unknown-requirement`, `duplicate-tag`, `unknown-tag`, `signal-field`, `function-unsupported`, `function-field`,
`model-format`, `unknown-entity`, `catalog-format`, `run-exists`, `path`.

## Catalog vocabulary read by plc-tool

| Category | Parameters (confirmed values decide) | Attributes |
|---|---|---|
| `plc-cpu` | programMemory kB, maxModules 1, supplyVoltage V, supplyCurrent A | networks (comma list) |
| `plc-io-module` | channels 1, inputVoltage V (DI), outputVoltage V and outputCurrent A (DO), inputDelay ms (DI), conversionTime ms (AI), supplyCurrent A | signalType (DI, DO, AI, AO), signalRange (comma list), isolation |
| `plc-power-supply` | outputVoltage V, outputCurrent A | |

## Outputs in the run folder (all format 1)

| File | Kind | Read by |
|---|---|---|
| `plc-io-list.json` | `plc-io-list` | vendor PLC plugins, electrical documentation |
| `plc-hardware.json` | `plc-hardware` | vendor PLC plugins (hardware configuration) |
| `plc-tags.json`, `plc-tags.csv` | `plc-tags` | vendor PLC plugins, HMI/SCADA |
| `program/*.st` | IEC 61131-3 ST | vendor PLC plugins, plc testing |
| `plcopen.xml` | PLCopen TC6 XML 2.01 | vendor PLC plugins (import) |
| `commissioning-io-list.json` | `commissioning-io-list` | commissioning |
| `candidate.json`, `check.json`, `approval.json` | `plc-candidate`, `plc-check`, `plc-approval` | the user, plc testing |
| `result.json` | `vera-electrical-result` | `electrical_model` (results view, freshness) |
