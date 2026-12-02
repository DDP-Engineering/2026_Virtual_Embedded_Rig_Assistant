---
name: plc-design
description: How to turn PLC requirements into a plc-tool design request (vera-plc-design) and run design, check, xml and approve - I/O list reconciled with the electrical model, CPU/module/supply selection from the industrial catalog, tags, IEC 61131-3 Structured Text, PLCopen XML and the commissioning io list. Use when the user asks for a PLC I/O list, a module selection, PLC tags, a PLC program, a check of Structured Text or a PLCopen import or export.
---
# plc-design

plc-tool reads three workbench files and never contacts a PLC: the design request (`kind` `vera-plc-design`,
format 1), the electrical model (`electrical-automation-model.json`) and one industrial catalog. An example of all
three ships in the plugin's `examples/`; `request-format.md` next to this file lists every field.

## 1 Read before you write

- Read the model with `electrical_model` (view summary, then objects of type device, io, terminal, sensor, actuator,
  tag and the relations). Find the PLC `device`, its io objects (`contains`), what signals each io (`signals`), what
  each output controls (`controls`), the terminals (`connects`) and the tag objects (`tag-of`).
- Check the catalog with `industrial_catalog` (view check): the CPUs, I/O modules and supplies need the categories
  `plc-cpu`, `plc-io-module`, `plc-power-supply` and confirmed values (see the vocabulary in `request-format.md`).
  Never type values from memory; a value the user has not confirmed stays extracted and is unknown to plc-tool.

## 2 Write the request with the user

- `requirements`: the user's own requirements, each with an id. Do not invent one; ask.
- `signals`: one per physical signal, naming the model `io`, `device` and `terminal` IDs. Every analog input needs
  explicit scaling: `raw {min, max}` counts, `engineering {min, max, unit}`, `underRange`, `overRange` and
  `substitute` (`hold` or a number). Ask for the module's raw counts and the transmitter's range; never assume them.
- `software`: commands, modes and setpoints an HMI or a commissioning test writes (BOOL, INT, REAL). Commissioning
  stimuli go to these tags, never to inputs or outputs.
- `functions`: `motor` (run, feedback, fault, feedbackTime, manual, reset), `duty-standby` (two motors, level,
  startLevel, stopLevel, auto, reset), `analog-alarm` (input, high, hysteresis, output).
- `interlocks`: an output and the BOOL tags that must block it.
- `hardware`: catalog path, spare %, supply voltage, cycle time, required networks, program memory (or null),
  isolation (or null) and whether to select a supply. `addressing`: explicit base offsets and the analog stride (2 for
  byte addressing, 1 for word indices).
- `dialect` is `iec-61131-3`. Ladder, FBD and SFC are refused: no adapter has been demonstrated for them.

## 3 Run

- `plc-tool design --request FILE [--run-id ID]`: refuses an invalid request, model reference or catalog with exit 2
  and writes nothing. Otherwise one new run folder in `electrical-automation-results/` holds `plc-io-list.json`,
  `plc-hardware.json`, `plc-tags.json`/`.csv`, `program/*.st`, `plcopen.xml`, `commissioning-io-list.json`,
  `candidate.json`, `check.json`, `report.md` and `result.json`.
- Report the criteria that fail or are unknown: a reconciliation mismatch is a disagreement between the request and
  the model (fix one of them with the user, `electrical_model_change` for the model); an unknown hardware group
  names the catalog values that are missing or unconfirmed. A run with an unmet group is `incomplete`.
- After the user edits ST files: `plc-tool check --run DIR` (also for a folder of hand-written ST, 3a). Report errors with file and line. `unparsed` means the
  code is outside the parser subset and was not checked; say so. `exchange-stale` means plcopen.xml no longer matches
  the ST files; run design again before exchanging the XML.
- `plc-tool xml --file FILE`: maps a PLCopen file from another tool and lists everything unmapped (vendor data,
  Ladder/FBD/SFC bodies, documentation); tell the user what would be lost.
- `plc-tool approve --run DIR --by ROLE --statement TEXT`: only when the user says they approve, with the role and
  words they give. It is refused for changed files or a failing check.

## 3a Hand-written Structured Text

`design` needs the electrical model, a catalog and logic within its function kinds (motor, duty-standby,
analog-alarm). For anything else - a new project without a model or catalog, sequences, start/stop push buttons,
permissives, delayed faults - write the ST yourself as files in one folder (`<project>/program/*.st`: types, GVLs,
FBs, PRG) and check them with `plc-tool check --run <project>`. It checks the folder's `program/*.st` (or `*.st`)
within the parser subset, without a tag table or interlocks, and writes nothing. The subset: STRUCT and enumeration
types, `a, b : BOOL;` declarations, VAR_GLOBAL with `AT %I/%Q/%M`, FUNCTION_BLOCK, one PROGRAM, IF, CASE with integer
or enumeration labels, TON, TOF, TP, R_TRIG, F_TRIG; no FUNCTION, loops, arrays or pointers (those are `unparsed`,
never passed). Keep the code in that subset when you can, so `plc-testing` can simulate it. Write the I/O list and
tag table as files next to it.

## 4 What to say

The candidate is an engineering draft: not compiled by a vendor tool, not downloaded to a PLC and
not safety-validated. Passing the static check is not vendor compilation. The PLCopen file is an exchange format in the
mapped subset, not a guarantee that another environment behaves the same. The vendor plugins (TIA Portal, CODESYS,
TwinCAT) import and compile it; plc testing runs it.
