# TASK-43c4dda4 - PLC-01 plc-engineering plugin: PLC requirements, I/O engineering and program candidates (#137)

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-24a47b35, REQ-FUNC-9cbcc4d5, REQ-SEC-2b08bf5f, REQ-REL-ca1e3b1f, REQ-FUNC-cbabee56, REQ-FUNC-fb9d0aa2, REQ-FUNC-afd00177, REQ-DATA-8b17aca8, REQ-FUNC-faac1a6b, REQ-FUNC-076f5347, REQ-FUNC-469cc8aa, REQ-REL-7aff021a, REQ-FUNC-1329fe4f, REQ-DATA-9faf9540, REQ-FUNC-4545289b, REQ-SEC-c7f4c93c, REQ-DATA-80951df4, REQ-TEST-bb896d31
parent:
branch: feature/125-industrial-comms
base: 5d85bad630eb0b0482830b2ca2f64f58d9237dd5
opened: 2026-12-01

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [ ] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [ ] knowledge pages of changed components current with the reviewed code
- [ ] project and environment context reconciled with the candidate
- [ ] requirements re-read: status, prose, verification, paths and links true
- [ ] manual or inspection verification recorded where applicable
- [ ] explicit review approved, when enabled
- [ ] final `check --strict --run` result logged truthfully after the last edit
- [ ] remaining warnings and pre-existing failures explained
- [ ] `report` appended

## Frame

Problem: VERA has no PLC engineering step between the electrical project model and the vendor PLC tools. OBSERVED
(`05_Software/plugins/` at 5d85bad6): the PWR-00 model (`electrical-automation-model.json`, shared
`electrical-model.ts`) already has `io`, `tag`, `sensor`, `actuator`, `terminal` and `device` objects and `signals`,
`controls`, `tag-of`, `connects` relations; the industrial catalog (PWR-01) has category `plc-io-module`
(`channels`, `inputVoltage`, attribute `signalType`); `commissioning` (IND-03) reads a `commissioning-io-list`
contract that nothing produces yet. Nothing turns PLC requirements into an I/O list, a module selection, tags and
IEC 61131-3 program candidates (STATED ticket PLC-01 #137).

Desired outcome (STATED ticket PLC-01 unless marked):
- An official plugin `plc-engineering` translates requirements into functions, states, sequences and the I/O list.
- It selects CPU and modules on signals, voltages, isolation, required times, memory, network, supply and spare,
  with verifiable catalog data.
- It generates candidate tags, UDT/FB and Structured Text in the declared dialect; Ladder/FBD/SFC only for formats
  actually demonstrated. It includes 4-20 mA / 0-10 V scaling, invalid/out-of-range handling and the
  signal-terminal-address-tag mapping, with explicit sensor/actuator parameters.
- Static analysis checks types, addressing, usage, states, reset/restart, interlocks and timers within the parser's
  domain; passing it is not vendor compilation and does not validate safety functions. PLCopen XML is an exchange
  format in the mapped subset, not a guarantee of equivalence across environments.
- Parent brief 2026-12-01 (STATED): reuse the PWR-00 model, quantities and provenance and the PWR-01 catalog, no
  parallel model; vendor tools (PLC-02 TIA, PLC-03 CODESYS, PLC-04 TwinCAT) are out of scope; produce vendor-neutral
  outputs (I/O list, tag table, IEC 61131-3 candidates, PLCopen XML) with clean contracts; where natural, produce the
  commissioning `commissioning-io-list`; safe/read-only, writing only into the workbench; no registry kind.

Actors: the user (states requirements, approves candidate files), the agent (writes the design request with the
user, runs `plc-tool`, reads the model with `electrical_model`), VERA's runner (approval per manifest rule), the
later PLC-02..06 and commissioning plugins that consume the files.

Primary scenario: a two-pump station (duty/standby alternation, manual/auto, tank level 4-20 mA, run feedback and
fault per pump, high-level alarm) is described in a design request that names model entities. `plc-tool design`
reads the model and a catalog, reconciles the requested signals with the model's io, terminals, sensors and tags,
allocates channels and addresses, selects CPU, modules and supply with spare, and writes one run folder with the I/O
list, hardware selection, tag table, ST candidates, PLCopen XML, commissioning io list, static check, report and a
`vera-electrical-result`. `check` re-checks edited ST; `xml` reads a PLCopen file and lists what it cannot map;
`approve` records the user's approval of the unchanged, checked candidate files.

Examples: STATED PLC-01-A..D. A: a two-pump automation yields an I/O list and module selection reconciled with the
schematic/terminals and requirements. B: the candidate and static rules detect planted type/addressing/sequence
errors and handle invalid analog data. C: XML exchange keeps the supported subset; uncovered extensions/dialects are
reported without silent loss. D: candidates are validated/approved as files with traceability to requirements; never
sent to a PLC or declared safety-validated.
Example needing a value the user has not given: the spare share (`S %`) and raw counts of a 4-20 mA input (`Rmin`,
`Rmax`) are request parameters, never defaults.

Counterexamples: STATED - no download to a PLC; no claim of vendor compilation or safety validation; no Ladder/FBD/SFC
generated without a demonstrated adapter; no silent loss in XML exchange; unknown catalog values never pass.

In scope: the package (manifest with ro/de/fr translations, README, skills, help en/ro/de/fr, PEP 723 standard-library
helper `plc-tool` with a support package and the byte-identical `workspace.py`), the design request format, the
output contracts (plc-io-list, plc-hardware, plc-tags, ST files, PLCopen XML subset, commissioning-io-list, check,
approval, electrical result), example request/model/catalog with placeholder data, catalog registration, a new
`automation` pack, prepare-plugins list, knowledge pages, project plugin count, focused tests.

Out of scope: vendor engineering tools and compilation (STATED parent brief: PLC-02/03/04); PLC testing in a
runtime (PLC-05) and HMI (PLC-06) (STATED umbrella); online PLC access, downloads, forcing (STATED ticket D, parent
brief); Ladder/FBD/SFC generation (STATED ticket: only for demonstrated adapters - none exists); changes to core
electrical engines or the commissioning plugin beyond a justified alignment (STATED parent brief).

Constraints: L3/L4 (OBSERVED project.md) - helper writes only workbench run folders, through the runner; L8 - ST and
XML are data, never executed; L10 - all formats version 1; standard library only (parent brief "standard library if
possible"); LF writes; placeholder fixtures; Windows and Linux portable Python.

Success signals: focused tests prove A-D on the example data: reconciliation criteria pass on the consistent model
and fail on planted model mismatches; planted ST errors produce their codes; analog scaling table matches an
independent computation including invalid ranges; an XML with vendor extensions and LD bodies lists every unmapped
element; approval refuses changed or failing candidates and states it is not a PLC download nor safety validation;
the result.json passes core `checkResult` and becomes stale when an input io changes.

Evidence: OBSERVED files read: ticket PLC-01.md and 00-PLC-Umbrella.md; shared electrical-model.ts,
industrial-catalog.ts; core electrical/model.ts (relationRules), results.ts (resultFreshness), catalog.ts
(categoryParameters plc-io-module); tests/fixtures/electrical-model/two-pump-panel.json; commissioning plugin
(plugin.yaml, inputs.py, workspace.py, cli.py, jsonfile.py, report.py, examples/io-list.json, README, skill);
packs.yaml, catalog.yaml, prepare-plugins.test.ts; knowledge electrical-model.md.

Assumptions: INFERRED from the result schema and knowledge page "Plugin helpers read the model and write results into
their own run folders": a helper may write a `vera-electrical-result` into `electrical-automation-results/<run-id>/`.

Unknowns: real vendor catalog data for PLC modules (none in the repo; examples use fictional placeholder items, so A
is proven on placeholder data only); acceptance of the generated ST/PLCopen by CODESYS/TIA/TwinCAT (needs PLC-02..04);
runtime behaviour of the ST (needs PLC-05).

Decision-blocking questions: none (autopilot; recommended options recorded as rulings).

Proposed behaviors (not accepted until specify):
- plc-tool reads the model and catalog files directly (no second store) and records their SHA-256.
- One dialect `iec-61131-3` (IEC 61131-3 ST, CODESYS-compatible subset); any other dialect is refused.
- Every form is safe: no socket, no subprocess, writes only an exclusive run folder.

## Requirement coverage

| Behavior | Requirement | Frame source |
|---|---|---|
| Request format and output contracts (spec) | REQ-DATA-24a47b35 | outcome: vendor-neutral outputs with clean contracts |
| Package, safe forms, help, catalog, automation pack | REQ-FUNC-9cbcc4d5 | in scope: package; ruling 2 |
| No socket/process/PLC; exclusive run folder | REQ-SEC-2b08bf5f | constraints L3/L4; ticket D |
| Invalid request/model/catalog refused before writing | REQ-REL-ca1e3b1f | challenge: failure cases |
| Reconcile signals with model io/terminals/devices/tags | REQ-FUNC-cbabee56 | ticket A |
| Signal-terminal-address-tag allocation | REQ-FUNC-fb9d0aa2 | ticket text: mapping |
| CPU/module/supply selection with spare | REQ-FUNC-afd00177 | ticket text: selection; A |
| Unknown catalog values never pass; incomplete run | REQ-DATA-8b17aca8 | counterexample: unknown never passes |
| ST candidates in the declared dialect, others refused | REQ-FUNC-faac1a6b | ticket text: ST in declared dialect; ruling 3 |
| 4-20 mA / 0-10 V scaling and invalid handling | REQ-FUNC-076f5347 | ticket B; text: scaling |
| Static check rules | REQ-FUNC-469cc8aa | ticket B; text: static analysis |
| ST outside the parser subset reported unparsed | REQ-REL-7aff021a | ticket text: parser domain |
| PLCopen export of the subset | REQ-FUNC-1329fe4f | ticket C |
| PLCopen import lists unmapped content | REQ-DATA-9faf9540 | ticket C: no silent loss |
| commissioning-io-list produced | REQ-FUNC-4545289b | parent brief; ruling 4 |
| Approval of unchanged checked files, statement | REQ-SEC-c7f4c93c | ticket D |
| Electrical result with freshness | REQ-DATA-80951df4 | parent brief: reuse model provenance |
| Two-pump placeholder example | REQ-TEST-bb896d31 | constraints: placeholder fixtures |


## Design

**Approach**: one standard-library PEP 723 script `plc-tool` with a support package `plc_support` (ruling 1),
like `commissioning`: `design` = load request (2) -> load model and catalog read-only -> reconcile (3.1) -> select
hardware (3.2) -> allocate (3.3) -> generate ST (4) -> static check (5) -> export PLCopen (6) -> contracts -> result
(8), all computed in memory and then written into one exclusively created run folder, `result.json` last. `check`,
`xml`, `approve` are small operations on the same modules. Rejected: a core TypeScript tool like the PWR engines -
the parent brief asks for the helper pattern, and a helper keeps the ST parser and XML mapper out of the app.
Interfaces and data: inputs are the request (spec 2), `electrical-automation-model.json` (read shape-only: kind,
format, objects, relations; strict validation stays VERA's `electrical_model`) and one catalog file; outputs are the
spec 3 files. Errors: `Refused` (exit 2, no folder) for every request/model/catalog problem (REQ-REL-ca1e3b1f);
a failure after the folder exists removes nothing and returns status error (exit 3) with the partial folder named.
No state outside run folders; `check.json` is replaced atomically (write aside + rename), `approval.json` is created
with `open('x')` (REQ-SEC-c7f4c93c).
Files and test seams: `plugins/plc-engineering/` plugin.yaml, README, help/{en,ro,de,fr}.md, skills/plc-design
(SKILL.md + request-format.md), examples/ (two-pump-request.json, two-pump-model.json, plc-catalog.json),
scripts/plc_tool.py and plc_support/: __init__, cli, jsonfile, workspace (byte copy), request, model, catalog,
reconcile, hardware, allocate, analog, program, stparse, stcheck, plcopen, contracts, result, approve, report.
Registration: catalog.yaml (official + metadata), packs.yaml (new `automation` pack, ruling 2),
prepare-plugins.test.ts list. Core (ruling 5): units.ts adds memory B/kB/MB; catalog.ts vocabulary adds plc-cpu,
plc-power-supply and plc-io-module parameters read by plc-tool. Tests: tests/plugins/plc-engineering.test.ts runs
plc-tool under a socket/process guard on a temp workbench copied from examples; it uses @vera/core checkResult and
resultFreshness for 8, and the commissioning plugin's `validate` on a small plan for REQ-FUNC-4545289b.
Risks and open decisions: XML parsing uses xml.etree with DOCTYPE refused (no entity expansion, no external
entities); ST/XML are data, never executed (L8). Fictional catalog data proves the algorithm, not real modules
(UNKNOWN in frame). Compact CPUs with onboard I/O and vendor dialects stay open (spec).
Requirement map: REQ-DATA-24a47b35 request.py/design flow, file writers; REQ-FUNC-9cbcc4d5 manifest, catalog, pack,
help, skills; REQ-SEC-2b08bf5f cli + workspace.py, guard test; REQ-REL-ca1e3b1f request.py/model.py/catalog.py
refusals; REQ-FUNC-cbabee56 reconcile.py; REQ-FUNC-fb9d0aa2 allocate.py; REQ-FUNC-afd00177 hardware.py;
REQ-DATA-8b17aca8 catalog.py value reader (confirmed/extracted/null/unit); REQ-FUNC-faac1a6b program.py;
REQ-FUNC-076f5347 analog.py (scaling table) + FB_AnalogIn; REQ-FUNC-469cc8aa stparse.py + stcheck.py;
REQ-REL-7aff021a stparse Unparsed recovery; REQ-FUNC-1329fe4f plcopen.export; REQ-DATA-9faf9540 plcopen.read with
consumed-node tracking; REQ-FUNC-4545289b contracts.py; REQ-SEC-c7f4c93c approve.py; REQ-DATA-80951df4 result.py;
REQ-TEST-bb896d31 examples/.


## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-01 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-01 build: red: npx vitest run tests/plugins/plc-engineering.test.ts exit 1 - 16 of 17 fail because plc-tool and the package do not exist (all 18 task requirements; the guard probe passes)
- 2026-12-01 build: green: npx vitest run tests/plugins/plc-engineering.test.ts exit 0, 17 passed (all 18 task requirements)
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: inspection (REQ-TEST-bb896d31): read examples/two-pump-request.json, two-pump-model.json and plc-catalog.json - manufacturer 'Example Automation (fictional)', source license 'Fictional placeholder data ... no real product', model project and source marked as a fictional VERA verification fixture, request name '(fictional example)'; no real person, customer or product data
- 2026-12-01 validate: review round 1: spec - UTF-16 DOCTYPE bypass, coordinateInfo content silently mapped, foreign fileHeader attributes in regenerated, untested %MW/%MD and model-terminal paths, spec nits (unknown-tag, SW BOOL motor roles, plc-io-module vocabulary); quality - conflicting output drivers silently dropped, interlock not gating FB_Motor start (false Failed latch), malformed catalog/model crash exit 3, NaN accepted, missing commas in calls accepted
- 2026-12-01 validate: returned to build - review round 1 findings: DOCTYPE via expat, coordinateInfo and fileHeader mapping, conflicting drivers, interlock start gating, malformed input refusals, NaN, call commas, missing tests
- 2026-12-01 build: green: round-1 fixes - npx vitest run tests/plugins/plc-engineering.test.ts exit 0, 19 passed (new: UTF-16 DOCTYPE, header/coordinateInfo unmapped, conflicting drivers, self-blocking interlock, unknown-tag, NaN, model attributes shape, %MW/%MD, model terminal, start gating)
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 2: spec approved; quality - 1e400 overflows to infinity past parse_constant (substitute, software range); nit trailing comma in calls
- 2026-12-01 validate: returned to build - round 2: reject non-finite floats at JSON load; trailing comma in calls
- 2026-12-01 build: green: round-2 fix - parse_float rejects non-finite numbers, trailing comma in calls unparsed; plc-engineering.test.ts exit 0, 19 passed (1e400 refusal added)
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 3: quality approved; spec - integers beyond the float range crash with exit 3 instead of the spec's refusal
- 2026-12-01 validate: returned to build - round 3: refuse integers beyond the float range at JSON load
- 2026-12-01 build: green: round-3 fix - parse_int rejects integers beyond the float range; plc-engineering.test.ts exit 0, 19 passed (1e400 and a 401-digit integer refused)
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: DEVIATION validate: four review rounds instead of the brief's 1-2 - each later round closed a small input-hardening finding (UTF-16 DOCTYPE, non-finite and oversized numbers) with a test; accepted, cost only review time
- 2026-12-01 validate: post-review whitespace-only Biome format of examples/two-pump-request.json (the strict lint flagged it); JSON content unchanged; plc-engineering + prepare-plugins tests exit 0, 20 passed
- 2026-12-01 validate: DEVIATION validate: strict check exit 1 only from failures already on master - lint in 11 unrelated files (6 plugin profile JSONs of ble-tools/bus-tools/gdb-debug, 5 desktop sources) and the unused i18n key errors.providerOffline; accepted per the parent brief, none touches this task's files
- 2026-12-01 validate: final: python .agentic/aegis.py check --task TASK-43c4dda4 --strict --run exit 1; lint FAIL (11 pre-existing unrelated files), typecheck ok, i18n FAIL (pre-existing errors.providerOffline), help ok; warnings: uncovered-source on help/de,fr,ro (translations of help/en.md, which REQ-FUNC-9cbcc4d5 covers) and repository-wide context-size/ticket-ref warnings not from this task
- 2026-12-01 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=plc-tool is a standard-library PEP 723 helper (like commissioning) that reads electrical-automation-model.json and electrical-automation-catalogs/<id>.json directly and writes a vera-electrical-result plus its files into electrical-automation-results/<run-id>/; no core TS tool and no second model or catalog store | reason=parent brief asks for the helper pattern and reuse of PWR-00/PWR-01; the result schema already lets plugin helpers write run folders whose freshness core derives | source=technical | supersedes=none
- RULING-002 | date=2026-12-01 | decision=New pack 'automation' (name 'PLC and HMI') with group 'PLC engineering and I/O'; manifest ecosystem automation | reason=PLC-02..06 will join this pack; ecosystem automation already gates the electrical_model tools (electricalModelEcosystems) | source=technical | supersedes=none
- RULING-003 | date=2026-12-01 | decision=One declared dialect iec-61131-3 (ST subset accepted by CODESYS V3 and PLCopen ST bodies); other dialects refused; no LD/FBD/SFC generation | reason=ticket allows LD/FBD/SFC only for demonstrated adapters, none exists; one dialect keeps the parser domain honest | source=technical | supersedes=none
- RULING-004 | date=2026-12-01 | decision=PLC-01 writes commissioning-io-list (source.plugin plc-engineering) next to its own plc-io-list; the commissioning plugin is not changed | reason=the contract's source.plugin is free text and its fields map 1:1 from the I/O list; IND-03's cross-category demo connects without a change | source=technical | supersedes=none
- RULING-005 | date=2026-12-01 | decision=Add the memory dimension (B, kB, MB) to the core electrical unit table and the plc-cpu / plc-power-supply categories (plus plc-io-module parameters) to the catalog vocabulary, read by plc-tool | reason=programMemory needs a unit core can read, and industrial_catalog check should report missing PLC parameters; one unit engine and one vocabulary instead of a parallel table in the plugin | source=technical | supersedes=none
- RULING-006 | date=2026-12-01 | decision=plc-io-module vocabulary in core categoryParameters lists channels and supplyCurrent read by plc-tool (inputVoltage dropped from the list, since DO, AI and AO modules have none); plc-cpu and plc-power-supply added | reason=the check view would otherwise report inputVoltage missing on every output and analog module; review round 1 asked to record the removal | source=technical | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-43c4dda4.md
changed: new plugin plc-engineering (plc-tool + 18 support modules, examples, help, skill), catalog/packs/prepare-plugins registration, core units memory + PLC catalog vocabulary, plc-engineering.test.ts
evidence: check --strict --run exit 1 (pre-existing lint/i18n only); plc-engineering 19 + prepare-plugins + commissioning tests exit 0 (35 passed)
issues: pre-existing lint (11 unrelated files) and i18n errors.providerOffline; not proven: vendor tool acceptance (PLC-02..04), soft-PLC run (PLC-05), real catalog data, native Ubuntu
spec_compliance: approved
implementation_quality: approved
review_round: 4

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/125-industrial-comms
- requirements:
  - REQ-DATA-24a47b35 - Accept only a strictly valid format-1 PLC design request and write the documented output contracts
  - REQ-FUNC-9cbcc4d5 - Ship the official plc-engineering package with a standard-library helper whose command forms are safe
  - REQ-SEC-2b08bf5f - Never contact a device or start a process and write only one new run folder
  - REQ-REL-ca1e3b1f - Refuse an invalid design request, model or catalog before writing anything
  - REQ-FUNC-cbabee56 - Reconcile requested signals with the model's io, terminals, sensors, actuators and tags
  - REQ-FUNC-fb9d0aa2 - Allocate channels and IEC addresses into the signal-terminal-address-tag mapping
  - REQ-FUNC-afd00177 - Select CPU, I/O modules and supply on firm catalog requirements with spare
  - REQ-DATA-8b17aca8 - Treat absent, extracted or off-unit catalog values as unknown, never as pass
  - REQ-FUNC-faac1a6b - Generate traceable IEC 61131-3 Structured Text candidates in the declared dialect
  - REQ-FUNC-076f5347 - Scale 4-20 mA and 0-10 V inputs with explicit parameters and flag invalid values
  - REQ-FUNC-469cc8aa - Detect type, addressing, usage, sequence, interlock and timer errors in ST within the parser domain
  - REQ-REL-7aff021a - Report ST outside the parser subset as unparsed instead of passing it
  - REQ-FUNC-1329fe4f - Export the candidate as PLCopen TC6 XML in the mapped subset
  - REQ-DATA-9faf9540 - List every PLCopen element outside the mapped subset without silent loss
  - REQ-FUNC-4545289b - Write the commissioning io list contract from the I/O list
  - REQ-SEC-c7f4c93c - Record approval only for unchanged, checked candidate files as the user states it
  - REQ-DATA-80951df4 - Write a valid electrical result that turns stale when an input io changes
  - REQ-TEST-bb896d31 - Ship a two-pump example with placeholder data
- deviations: 2 recorded
  - validate: four review rounds instead of the brief's 1-2 - each later round closed a small input-hardening finding (UTF-16 DOCTYPE, non-finite and oversized numbers) with a test; accepted, cost only review time
  - validate: strict check exit 1 only from failures already on master - lint in 11 unrelated files (6 plugin profile JSONs of ble-tools/bus-tools/gdb-debug, 5 desktop sources) and the unused i18n key errors.providerOffline; accepted per the parent brief, none touches this task's files
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=4
- diff vs task base 5d85bad: 63 file(s) changed, 8199 line(s) added
- checks: errors=0 warnings=50 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
