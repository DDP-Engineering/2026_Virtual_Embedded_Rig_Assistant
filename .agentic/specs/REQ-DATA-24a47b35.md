# REQ-DATA-24a47b35 — PLC design request, output contracts, static check and PLCopen exchange

## Behavior

`plc-tool` (plugin `plc-engineering`) turns a PLC design request into a vendor-neutral engineering candidate: an I/O
list reconciled with the electrical project model, a CPU/module/supply selection from an industrial catalog, a tag
table, IEC 61131-3 Structured Text, a PLCopen TC6 XML file, the commissioning io list and an electrical result. It is a
standard-library PEP 723 script; it opens no socket, starts no process and never talks to a PLC (REQ-SEC-2b08bf5f).
Every call prints one JSON document (`kind` `plc-tool-result`, format 1, `status` ok|refused|error, `errors`,
`warnings`; exit 0, 2, 3) cut to 11000 UTF-16 units from the end of its long lists (`omittedFromOutput`); the files
keep everything. Passing the static check is not vendor compilation and does not validate a safety function; the
PLCopen file is an exchange format in the mapped subset, not a guarantee of equivalence between environments.

### 1 Operations

| Operation | Arguments | Effect |
|---|---|---|
| `capabilities` | | operations, dialect, languages, function kinds, catalog vocabulary, limits |
| `design` | `--request FILE [--model FILE] [--run-id ID] [--results-dir DIR]` | checks (2), then creates one new run folder (3) |
| `check` | `--run DIR` | re-checks the run's current ST files (5); replaces `check.json` only. A folder without `candidate.json` is hand-written ST: its `program/*.st` (else `*.st`, at most 64, UTF-8) are checked without a tag table, interlocks or exchange file, the result (`check` {status, counts, statement, handwritten true, files [{path, sha256}]}, `findings`) is printed and nothing is written; a folder without `.st` files is `run-format` |
| `xml` | `--file FILE` | maps a PLCopen file (6); writes nothing |
| `approve` | `--run DIR --by ROLE --statement TEXT` | records the user's approval (7); creates `approval.json` only |

`--model` defaults to `electrical-automation-model.json`, `--results-dir` to `electrical-automation-results`. Run ids:
1-64 of `A-Za-z0-9._-`, letter or digit at both ends, no device name; default `<UTC stamp>-plc-<4 hex>`. Paths follow
the byte-identical `workspace.py` (inside the working directory, anywhere in Bypass, results never in `.vera`). ROLE is 1-80
characters, TEXT 1-500, without control characters. An existing run folder is refused (`run-exists`).

### 2 The design request (`kind` `vera-plc-design`, format 1, at most 1 MiB)

Unknown fields anywhere are refused (`request-field`). Names (`tag`, function `id`) are IEC identifiers
`[A-Za-z][A-Za-z0-9_]{0,31}` without `__`, not a keyword; all tag names are unique case-insensitively
(`duplicate-tag`). JSON `NaN`, `Infinity` and numbers beyond the float range are refused with the file's format code.

| Field | Content |
|---|---|
| `name` | 1-120 characters |
| `plc` | model ID of the PLC `device` (`unknown-entity` when missing or not a device) |
| `dialect` | `iec-61131-3`; anything else `dialect-unsupported` |
| `languages` | optional, `["st"]` only; `ld`, `fbd`, `sfc`, `il` are `dialect-unsupported` |
| `requirements` | 1-200 `{id, text}`; id `[A-Za-z0-9][A-Za-z0-9._-]{0,31}`, unique |
| `hardware` | `catalog` (workbench path of a `vera-industrial-catalog` file, `catalog-format` otherwise), `spare` % 0-100, `supplyVoltage` V, `cycleTime` ms > 0, `networks` [text] 0-8, `programMemory` kB or null, `isolation` text or null, `supply` true/false (select a power supply) |
| `addressing` | `digitalInputs`, `digitalOutputs`, `analogInputs`, `analogOutputs`, `memory` (byte offsets 0-65535) and `analogStride` 1 or 2 (address units per analog word) |
| `signals` | 1-1024 physical signals (2.1) |
| `software` | 0-512 software tags `{tag, type BOOL|INT|REAL, access read|write, unit?, range?, requirements, description?}` |
| `functions` | 0-64 (2.2) |
| `interlocks` | 0-128 `{id, output, blockedBy [tag 1-8], requirements}`: `output` is a DO or software BOOL tag, each blocker a BOOL tag |

2.1 Signal: `tag`, `class` DI|DO|AI|AO, `io` (model ID of an `io` object, optional: a signal the model lacks yet),
`device` (model ID of the field object, optional), `terminal` (model ID of a `terminal`, optional), `requirements`
(1-16 declared ids, `unknown-requirement`), `description`; DI/DO need `voltage` V; DO needs `current` A; DI/AI may
have `response` ms; `isolation` overrides the hardware default. AI/AO need `range` (`4-20 mA`, `0-20 mA`, `0-10 V`,
`+/-10 V`), `raw {min, max}` (INT counts, min < max), `engineering {min, max, unit}` (min < max); AI also `underRange`
<= raw.min and `overRange` >= raw.max (INT counts) and `substitute` (`hold` or a number). Missing scaling fields are
refused (`signal-field`).

2.2 Function kinds (`function-unsupported` otherwise); every tag a function or interlock names must be declared
(`unknown-tag`) with the stated class or type (`function-field`). An output tag (motor `run`, alarm `output`) has one
driving function, a motor belongs to at most one duty-standby, and an interlock never blocks its own output
(`function-field`).
- `motor` {id, requirements, run DO or BOOL SW, feedback DI or BOOL SW?, fault DI or BOOL SW?, feedbackTime s (with
  feedback), manual BOOL SW?, reset BOOL SW?}
- `duty-standby` {id, requirements, motors [2 motor function ids], level AI, startLevel, stopLevel (engineering
  units, stop < start), auto BOOL SW, reset BOOL SW}
- `analog-alarm` {id, requirements, input AI, high, hysteresis >= 0, output DO or BOOL SW}

### 3 The run folder

`design` checks the request, model and catalog before anything exists (exit 2, no folder), then creates
`<results-dir>/<run-id>/` exclusively and writes, in this order, `inputs/design-request.json` (the request bytes),
the files below and `result.json` last. All JSON files are format 1, UTF-8, LF.

| File | Kind | Content |
|---|---|---|
| `plc-io-list.json` | `plc-io-list` | `plc` {id, ref}, `rows` [{tag, class, address, slot, channel, module (order code), dataType, rawTag?, terminal {id, ref}?, device {id, ref}?, io {id, ref}?, voltage?, current?, range?, scaling?, requirements, description}], `software` [{tag, type, address, access, unit?, range?}], `unusedModelIo` [{id, ref}], `scaling` (4) |
| `plc-hardware.json` | `plc-hardware` | `catalog` {id, version, path, sha256}, `cpu`, `supply`, `groups` [{key {class, voltage?, range?, isolation?}, signals, spare, requiredChannels, selection {item, orderCode, modules, channels, slots} or null, eligible, unknown [{item, orderCode, reasons}], eliminated [{item, orderCode, reasons}], evidence}], `slots` [{slot, orderCode, role}] |
| `plc-tags.json` / `plc-tags.csv` | `plc-tags` | `tags` [{name, type, address or null, scope global, class or SW, requirements, comment}] |
| `program/*.st` | | IEC 61131-3 ST: `types.st`, `gvl.st`, one file per FB used, `prg_main.st` |
| `plcopen.xml` | | PLCopen TC6 XML 2.01 (6) |
| `commissioning-io-list.json` | `commissioning-io-list` | `source` {plugin plc-engineering, document request name, revision run id}; `objects` [{ref, id, kind, description}] of the PLC, field devices and terminals; `io` [{tag, signal DI/DO/AI/AO/SW, object, terminal?, plc address, unit?, range?}] |
| `candidate.json` | `plc-candidate` | `statement`, `files` [{path, sha256}], `trace` [{requirement, text, signals, software, functions, interlocks, pous}], `untraced` |
| `check.json` | `plc-check` | (5) |
| `report.md` | | summary, criteria, hardware, scaling, check counts and the statement |
| `result.json` | `vera-electrical-result` | (8) |

The statement in `candidate.json`, `report.md` and `approval.json`: "Engineering candidate. Not compiled by a vendor
tool, not downloaded to a PLC and not safety-validated."

3.1 Reconciliation (REQ-FUNC-cbabee56). For a signal with `io`, one criterion per aspect, subject the io ID:
`class` (io attribute `signal` vs class), `plc` (the io is `contains`-ed by `plc`), `device` (inputs: a `signals`
relation device->io; outputs: `controls` io->device; vs the request's `device`, or taken from the model when the
request names none), `terminal` (a `connects` terminal->io; vs the request's `terminal`, or taken from the model when
exactly one), `tag` (the `tag` object `tag-of` the io: its `ref`, else `name`, vs the signal tag, case-insensitive),
and for AI/AO `range` (the field device attribute `output`, spaces ignored, vs `range`). Verdict pass when equal, fail
when the model holds another value, unknown when the model holds none. A signal without `io` gives criterion
`model-io` unknown. Every io `contains`-ed by `plc` that no signal names is listed in `unusedModelIo` and gives a
criterion `unused-io` fail.

3.2 Hardware (REQ-FUNC-afd00177, REQ-DATA-8b17aca8). Catalog items are read by family `category`: `plc-cpu`,
`plc-io-module`, `plc-power-supply`. Only `status: confirmed`, non-null values count; a value is converted with the
electrical unit table (V, mV, kV; A, mA, kA; ms, s; B, kB, MB; 1). Absent -> reason `absent`, extracted -> `extracted`,
null -> `unknown-value`, another dimension -> `unit`. Attributes (`signalType`, `signalRange`, `isolation`,
`networks`; comma-separated lists, compared case- and space-insensitively) count as the item's stated data. Signals
group by class, voltage (DI/DO), range (AI/AO) and isolation. A module is eligible for a group when: `signalType`
equals the class; DI `inputVoltage` = voltage, DO `outputVoltage` = voltage and `outputCurrent` >= the largest signal
current, AI/AO `signalRange` lists the range; `isolation` equals the required isolation (when not null); DI
`inputDelay` / AI `conversionTime` + 2 x cycleTime <= the smallest signal `response` (when any); `channels` >= 1.
Required channels = ceil(count x (1 + spare/100)); modules = ceil(required / channels). Choice: fewest modules, then
fewest channels in total, then order code. A failing confirmed value eliminates; otherwise a missing value makes the
item unknown, never eligible. CPU (`plc-cpu`): `supplyVoltage` = hardware.supplyVoltage, `networks` lists every
requested network, `programMemory` >= the request (when not null), `maxModules` >= the module count; choice: smallest
programMemory, then maxModules, then order code. Supply (only when `supply`): `plc-power-supply` with `outputVoltage` =
supplyVoltage and `outputCurrent` >= (sum of the selected items' `supplyCurrent`) x (1 + spare/100); an unknown
supplyCurrent makes the supply criterion unknown and selects none. A group, CPU or supply without an eligible item
gives criterion fail (all eliminated) or unknown, and run status `incomplete`. Slots: CPU 0, then modules by class DI,
DO, AI, AO in group order from slot 1, then the supply as slot `PS`.

3.3 Allocation (REQ-FUNC-fb9d0aa2). Within each class, signals in request order fill the class's modules channel by
channel; spare channels stay at the end. Global channel g of a class: DI `%IX<digitalInputs + g div 8>.<g mod 8>`, DO
`%QX...` with digitalOutputs, where each module occupies ceil(channels/8) bytes; AI `%IW<analogInputs + g x
analogStride>`, AO `%QW` with analogOutputs. An AI/AO signal `T` gets the raw tag `T_Raw` (INT) at the address and the
engineering tag `T` (REAL, no address). Software BOOL tags take `%MX<memory + i div 8>.<i mod 8>`; INT tags `%MW` and
REAL tags `%MD` follow the BOOL bytes: with analogStride 2 at byte addresses from the first even byte, INT advancing 2
and REAL 4; with analogStride 1 at word numbers `%MW` and then double-word numbers `%MD`, each from the next free one
and advancing 1. A signal of a class without a selection gets address null and slot null.

### 4 Program candidate and scaling (REQ-FUNC-faac1a6b, REQ-FUNC-076f5347)

Files: `types.st` (`ST_Motor` {Run, Running, Failed : BOOL}, `ST_Analog` {Value : REAL; Invalid : BOOL}), `gvl.st`
(`VAR_GLOBAL` with every physical and raw tag `AT` its address, engineering and software tags, one `<id>_Status :
ST_Motor` per motor function and one `<tag>_Status : ST_Analog` per AI), `fb_analog_in.st` (FB_AnalogIn), `fb_motor.st`
(FB_Motor with a TON feedback supervision), `fb_duty_standby.st` (FB_DutyStandby, states 0 idle, 10 start duty, 20
running, 30 switch over, 90 fault, ELSE -> 90; leaving auto returns to 0; alternation at each stop; an invalid level
goes to 90; reset leaves 90), `fb_alarm_high.st` (FB_AlarmHigh: alarm at >= high, cleared at <= high - hysteresis,
raised while the input is invalid) and `prg_main.st` (PRG_Main: one instance per AI and function, then the outputs, each
interlocked output assigned `... AND NOT <blocker>` per blocker; a motor's `Start` carries the interlocks of its `run`
output as well, so a blocked motor does not latch Failed for missing feedback). Each section carries a `// REQ: <ids>` comment.
FB_AnalogIn: Raw < UnderRange or Raw > OverRange sets Invalid and keeps the last Value (`hold`) or sets the substitute;
otherwise Invalid is FALSE and Value = EngMin + (Raw - RawMin) x (EngMax - EngMin) / (RawMax - RawMin), limited to
EngMin..EngMax. The `scaling` table per AI: points `underRange - 1`, `underRange`, `raw.min`, mid (`(min + max) div
2`), `raw.max`, `overRange`, `overRange + 1`, each {raw, value (null for hold), invalid}.

### 5 Static check (REQ-FUNC-469cc8aa, REQ-REL-7aff021a)

Parser subset: comments `(* *)` and `//`; `TYPE` with `STRUCT` or an enumeration `(A, B := n, ...)` (values count
up from the previous one; an optional base type and initial value are read); `VAR_GLOBAL`, `FUNCTION_BLOCK`, `PROGRAM` with
`VAR_INPUT`, `VAR_OUTPUT`, `VAR_IN_OUT`, `VAR`, `VAR_TEMP` sections (qualifiers RETAIN, CONSTANT ignored) (`name [, name...] [AT %addr] : type [:= literal];`, AT
with one name only; an enumeration value is a literal); statements: assignment, IF/ELSIF/
ELSE, CASE with integer or enumeration labels and ELSE, FB calls with `name := expr` parameters, RETURN, empty; expressions with OR,
XOR, AND/&, comparisons, + - * / MOD, unary NOT and -, literals (TRUE, FALSE, integers, reals, `T#` times, typed
`INT#`, enumeration values `A` or `E#A`), member access and the conversion functions `INT_TO_REAL`, `REAL_TO_INT`, `INT_TO_DINT`, `DINT_TO_REAL`,
`DINT_TO_INT`, `ABS`. Types: BOOL, INT, DINT, REAL, TIME, WORD, DWORD, the STRUCTs, enumerations and FBs read, TON, TOF, TP, R_TRIG and
F_TRIG. An enumeration value is a plain name only where no variable of that name is declared; a value of two
enumerations, or an unknown `E#A`, is `undeclared`. Anything
else is an `unparsed` finding with file and line; the statement (or POU when its header is not understood) is skipped
and the status is `incomplete`.

| Code | Severity | Rule |
|---|---|---|
| `type-mismatch` | error | assignment, FB parameter or condition of an incompatible type (INT->DINT->REAL widening allowed; literals fit numeric types) |
| `address-type` | error | `%?X` on a non-BOOL, `%?W` on other than INT/WORD, `%?D` on other than DINT/REAL/DWORD |
| `address-unknown` / `address-mismatch` | error | an AT tag absent from the tag table / at another address than the table |
| `address-duplicate` | error | two declarations at one address |
| `input-write` | error | an assignment to a `%I` variable |
| `undeclared` | error | a name in no scope |
| `state-unhandled` | error | a CASE variable assigned a constant with no branch |
| `no-reset` | error | no assignment of the initial state (declared initial value, else 0) outside its own branch |
| `interlock-missing` | error | an assignment to an interlocked output that is neither FALSE nor has `NOT <blocker>` as a top-level AND term for every blocker |
| `timer-multiple-calls` / `timer-not-called` | error | a TON/TOF/TP instance called more than once / read but never called |
| `state-unreachable`, `case-no-else`, `unused`, `input-unread`, `output-unwritten`, `analog-invalid-unhandled`, `exchange-stale` | warning | a branch never assigned, CASE without ELSE, a declaration never used, an input never read, an output never written, an FB_AnalogIn `Invalid` never read, an ST body in `plcopen.xml` that differs from its file (design again before exchanging it) |

`check.json` (`plc-check`): `statement`, `status` completed|incomplete, `files` [{path, sha256}] (the candidate files
of `candidate.json` as checked), `counts` {errors, warnings, unparsed}, `findings` [{code, severity, file, line,
message}] (at most 2000).

### 6 PLCopen TC6 XML 2.01 (REQ-FUNC-1329fe4f, REQ-DATA-9faf9540)

Export: namespace `http://www.plcopen.org/xml/tc6_0201`; `fileHeader` (companyName VERA, productName plc-engineering,
productVersion, creationDateTime), `contentHeader` (name, `coordinateInfo` with unit scalings), `types/dataTypes`
(STRUCT -> `baseType/struct/variable`), `types/pous` (`pouType` program|functionBlock, `interface` with
`inputVars`, `outputVars`, `localVars`, `body/ST/xhtml` holding the body text), `instances/configurations/
configuration/resource` with `task` (name MainTask, interval `PT<cycleTime>S`, priority 1, `pouInstance` Main of
PRG_Main) and `globalVars` (with `address`). Types: elementary as empty elements, others `derived name`.
Import (`xml`): at most 8 MiB; a DOCTYPE or entity declaration in any encoding is refused by the expat pre-scan
(`xml-format`), as is a root that is not `project` in that namespace. Only the first `fileHeader` and `contentHeader`
are mapped; of `coordinateInfo` only the `fbd`, `ld` and `sfc` scalings with `x` and `y` of 1. Mapped: the elements above, `initialValue/simpleValue`, `inOutVars`, `tempVars`, ST bodies in an XHTML `p`
or `xhtml` element. Every other element, every attribute not mapped and every attribute in another namespace is listed
in `unmapped` [{path, kind element|attribute|body, name, reason}] once at the top of its subtree; LD, FBD, SFC and IL
bodies are `body` entries; `fileHeader` attributes of the TC6 schema whose values differ from the export's are listed
in `regenerated`, attributes in another namespace in `unmapped`. Status
`completed` with an empty unmapped list, else `incomplete`. The mapped subset is exported again and read back:
`roundTrip` is `equal` or lists the differences.

### 7 Approval (REQ-SEC-c7f4c93c)

`approve` reads `candidate.json` and `check.json`. Refused, recording nothing: `check-failed` when check status is not
completed or errors > 0; `candidate-changed` when a candidate file's SHA-256 differs from `check.json`; `already-
approved` when `approval.json` exists. Otherwise it creates `approval.json` (`plc-approval`): `by` (role as stated),
`statement` (as stated), `at`, `scope` (the statement of 3), `files` [{path, sha256}], `trace`, `check` {sha256,
counts}. It is a record of what the user stated, not a signature.

### 8 Electrical result (REQ-DATA-80951df4)

`result.json`: producer {plugin plc-engineering, operation design, engine {plc-tool, version}}, method {id
plc-engineering-design, title}, `preliminary` true, model {path, sha256}, catalog {id, version}, `inputs` the
snapshots of the PLC device, the signals' io, field devices, terminals and tag objects and the relations read,
`files` the request and the catalog with SHA-256, `criteria` (3.1, 3.2, `requirement-traced` per requirement, and
`static-check` pass when no error), `intermediate` (signals and required channels per class), `summary` (one row per
io signal: tag, class, address, slot/channel, terminal, device), `limits` (the statement and the parser domain),
status `completed`, or `incomplete` (3.2, or unparsed ST).

## Open decisions

- Vendor dialects (Siemens SCL, TwinCAT ST extensions) and LD/FBD/SFC are not generated; PLC-02..04 own them.
- No program-memory estimate: the request states the requirement or null (not evaluated).
- Compact CPUs with onboard I/O are not modelled; I/O comes from modules.
