# plc-engineering

PLC requirements, I/O engineering and program candidates. One program, `plc-tool`, a PEP 723 script that uses the
Python standard library only, which VERA installs with its own uv. It never contacts a PLC, opens no socket and starts
no process; every command form is `safe`.

## How a design works

1. The design request (`kind: vera-plc-design`) names the requirements, the physical signals (with the model io,
   field device and terminal IDs and explicit sensor/actuator parameters), software tags, functions (`motor`,
   `duty-standby`, `analog-alarm`), interlocks, the hardware requirements and the addressing.
2. `design` reads the request, the electrical model (`electrical-automation-model.json`) and one industrial catalog,
   and refuses before any folder exists when one of them is invalid or a reference is unknown.
3. Reconciliation: one criterion per signal and aspect (class, PLC, field device, terminal, tag name, analog range):
   pass, fail (the model disagrees) or unknown (the model holds nothing). Model io of the PLC that no signal uses are
   listed and fail.
4. Hardware: per signal group (class, voltage or range, isolation) the module with the fewest modules after the
   spare share, then a CPU (network, program memory, module count, supply voltage) and optionally a supply (summed
   consumption with spare), each decided only on confirmed catalog values with the cited source. An unmet group
   makes the run `incomplete`.
5. Allocation: channels in request order and IEC addresses from the explicit addressing (`%IX`, `%QX`, `%IW`, `%QW`,
   software tags `%MX`, `%MW`, `%MD`).
6. Program: `types.st`, `gvl.st`, the function blocks used (FB_AnalogIn with 4-20 mA / 0-10 V scaling and invalid
   handling, FB_Motor, FB_DutyStandby, FB_AlarmHigh) and PRG_Main, each section commented with its requirements; the
   same POUs as `plcopen.xml`.
7. The static check runs on the candidate; `candidate.json` lists the files with their SHA-256 and the requirement
   trace; `result.json` is a `vera-electrical-result` whose input snapshots make it stale when the model changes.

## Operations

| Operation | Risk | What it does |
|---|---|---|
| `capabilities` | safe | dialect, function kinds, catalog vocabulary, limits |
| `design --request R [--model M] [--run-id ID] [--results-dir D]` | safe | the candidate in a new run folder |
| `check --run DIR` | safe | re-checks the run's ST files, replaces check.json; for a folder of hand-written ST (no candidate.json) checks its `program/*.st` or `*.st` without a tag table and writes nothing |
| `xml --file F` | safe | maps a PLCopen file, lists what is unmapped, writes nothing |
| `approve --run DIR --by ROLE --statement TEXT` | safe | approval.json for unchanged files with a passing check |

## Output contracts

See `skills/plc-design/request-format.md`. The commissioning io list (`commissioning-io-list.json`) follows the
commissioning plugin's contract with `source.plugin` `plc-engineering`: physical signals as DI/DO/AI/AO with object,
terminal, address, unit and range, software tags as SW.

## Limits

- Structured Text in the IEC 61131-3 dialect only; Ladder, FBD and SFC are not generated.
- The static check covers the parser subset only and is neither a vendor compilation nor a safety validation.
- PLCopen XML is an exchange format in the mapped subset (data types, POUs with ST bodies, global variables, one
  configuration, resource and task); `xml` lists everything else.
- Compact CPUs with onboard I/O are not modelled.
- The example catalog and model are fictional placeholders. Not yet compiled in TIA Portal, CODESYS or TwinCAT, and
  not run in a soft PLC.
