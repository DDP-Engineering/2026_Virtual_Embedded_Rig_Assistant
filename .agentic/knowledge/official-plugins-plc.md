# Official plugins: PLC engineering

## Routing

Select for the official `plc-engineering` plugin: PLC requirements, I/O lists, signal-terminal-address-tag mapping,
PLC CPU / I/O module / supply selection from the industrial catalog (categories `plc-cpu`, `plc-io-module`,
`plc-power-supply`), tag tables, IEC 61131-3 Structured Text candidates (UDTs, FB_AnalogIn, FB_Motor, FB_DutyStandby,
FB_AlarmHigh, PRG_Main), 4-20 mA / 0-10 V scaling and invalid values, the ST static check, PLCopen TC6 XML export and
import, candidate approval, `plc-tool`, requests of kind `vera-plc-design` and the output kinds `plc-io-list`,
`plc-hardware`, `plc-tags`, `plc-candidate`, `plc-check`, `plc-approval`. Start at
`05_Software/plugins/plc-engineering/plugin.yaml` and `scripts/plc_support/cli.py`; the contract is spec
`.agentic/specs/REQ-DATA-24a47b35.md`. Focused tests: `05_Software/tests/plugins/plc-engineering.test.ts` (the helper
under a sitecustomize guard that refuses sockets and processes, the plugin's `examples/` as fixtures, core
`checkResult`/`resultFreshness` and the commissioning plugin's io-list loader as independent readers). The model and
catalog files it reads belong to [Electrical model](electrical-model.md); the `commissioning-io-list` contract it
writes is read by `commissioning` in [Industrial communications and commissioning](official-plugins-industrial.md).

## Purpose and boundaries

`plc-engineering` 0.1.0 (ecosystem `automation`, which also offers the `electrical_model` tools; pack `automation`
"PLC and HMI", group "PLC engineering and I/O", default on; activity design; Windows x64 and Linux x64) runs one
program, `plc-tool` (`scripts/plc_tool.py`, PEP 723, standard library only, no `resources`, timeout 120 s). It turns
a design request into a vendor-neutral engineering candidate in one run folder of `electrical-automation-results/`.
It reads the workbench's `electrical-automation-model.json` and one catalog file directly, shape-only (strict model
validation stays `electrical_model`'s), and never writes them. It never contacts a PLC, opens no socket and starts no
process; every command form is `safe`. Vendor engineering tools (TIA Portal, CODESYS, TwinCAT), compilation, runtime
testing and HMI are other plugins' work; they consume these files. Only Structured Text in the declared dialect
`iec-61131-3` is generated; Ladder, FBD, SFC and IL requests are refused.

## Public interface

- `capabilities`: operations, dialects, languages, function kinds (`motor`, `duty-standby`, `analog-alarm`), catalog
  categories and vocabulary, request limits, statement.
- `design --request FILE [--model FILE] [--run-id ID] [--results-dir DIR]`: request (spec 2), model and the catalog
  the request names are checked before anything exists (exit 2 with `request-format`, `request-field`,
  `dialect-unsupported`, `unknown-requirement`, `duplicate-tag`, `unknown-tag`, `signal-field`,
  `function-unsupported`, `function-field`, `model-format`, `unknown-entity`, `catalog-format`, `run-exists`, `path`).
  Then one exclusive run folder: `inputs/design-request.json`, `plc-io-list.json`, `plc-hardware.json`,
  `plc-tags.json`/`.csv`, `program/*.st` (types, gvl, the FBs used, prg_main), `plcopen.xml`,
  `commissioning-io-list.json`, `candidate.json`, `check.json`, `report.md` and `result.json` last. The printed
  document names the run, `resultStatus`, criteria counts, failing and unknown criteria, the hardware, the check
  counts and untraced requirements.
- `check --run DIR`: re-parses the run's ST files against `plc-tags.json`, the request's interlocks and the bodies
  in `plcopen.xml`; replaces `check.json` (atomic) and prints the findings.
- `xml --file FILE`: maps a PLCopen TC6 XML 2.01 file, prints `exchangeStatus`, `unmapped`, `regenerated`
  (header attributes VERA writes itself), `roundTrip` and the mapped summary; writes nothing.
- `approve --run DIR --by ROLE --statement TEXT`: creates `approval.json` (`plc-approval`) with the files' SHA-256,
  the trace and the statement; refused with `check-failed`, `candidate-changed` or `already-approved`.
- Output contracts for PLC-02..06 and commissioning: see the spec section 3 and the skill's `request-format.md`.
  `commissioning-io-list.json` carries `source.plugin` `plc-engineering`, physical signals as DI/DO/AI/AO (object =
  field device ref, terminal ref, IEC address, engineering unit and range) and software tags as SW.

## Invariants

- Every refusal happens before a run folder exists; an existing run id is refused, never overwritten
  (REQ-REL-ca1e3b1f, REQ-SEC-2b08bf5f). check writes only `check.json`, approve only `approval.json`.
- Reconciliation records one criterion per signal and aspect (class, plc, device, terminal, tag, analog range):
  pass when the model agrees, fail when it disagrees, unknown when it holds nothing; PLC io no signal names fail as
  `unused-io` (REQ-FUNC-cbabee56).
- Only confirmed, non-null catalog values in the right unit dimension decide; absent, extracted, null and off-unit
  values are unknown with their reason and never select an item; a group, CPU or supply without an eligible item makes
  the run `incomplete` and its signals unaddressed (REQ-FUNC-afd00177, REQ-DATA-8b17aca8). Choice: fewest modules,
  fewest channels, order code; CPU smallest program memory; supply smallest output current.
- Addresses come only from the request's explicit `addressing`; no address is used twice (REQ-FUNC-fb9d0aa2).
- One driving function per output tag, one duty-standby per motor, no interlock that blocks its own output; JSON
  NaN/Infinity and malformed model or catalog shapes are refused, not crashed on (REQ-REL-ca1e3b1f). A motor's `Start`
  carries its output's interlocks, so a blocked contactor never latches Failed for missing feedback.
- Analog inputs need explicit raw counts, engineering range, invalid thresholds and substitute; FB_AnalogIn and the
  scaling table agree point by point (REQ-FUNC-076f5347).
- The static check reports constructs outside its parser as `unparsed` (status incomplete), never as passed; passing
  is not vendor compilation and does not validate safety functions (REQ-FUNC-469cc8aa, REQ-REL-7aff021a).
- The PLCopen mapper lists every element and attribute it does not map, at the top of its subtree; a DOCTYPE or
  entity declaration is refused by an expat pre-scan in any encoding (REQ-DATA-9faf9540). Only the first header
  elements and unit scalings of `coordinateInfo` are mapped; foreign header attributes are unmapped, not regenerated. Its own export reads back with nothing unmapped (REQ-FUNC-1329fe4f).
- Approval covers only files unchanged since a completed, error-free check, and states the candidate was not compiled
  by a vendor tool, not downloaded to a PLC and not safety-validated (REQ-SEC-c7f4c93c).
- `result.json` is a valid `vera-electrical-result` whose input snapshots are the model entities read, so it turns
  stale when one changes (REQ-DATA-80951df4).

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Request fields, refusals | plc_support/request.py, model.py, spec 2 | plc-engineering.test.ts (refusals) |
| Reconciliation aspects | reconcile.py, spec 3.1 | plc-engineering.test.ts (reconciliation) |
| Selection rules, catalog vocabulary | hardware.py, catalog.py, spec 3.2; core electrical/catalog.ts `categoryParameters` | plc-engineering.test.ts (hardware), core catalog tests |
| Addressing | allocate.py, spec 3.3 | plc-engineering.test.ts (allocation) |
| Generated ST, new function kind | program.py, analog.py, spec 4 | plc-engineering.test.ts (ST, scaling, clean check) |
| Static rules, parser subset | stparse.py, stcheck.py, spec 5 | plc-engineering.test.ts (planted errors, unparsed) |
| PLCopen subset | plcopen.py, spec 6 | plc-engineering.test.ts (PLCopen) |
| Approval | approve.py, spec 7 | plc-engineering.test.ts (approval) |
| Output contracts, result | contracts.py, result.py, spec 3 and 8 | plc-engineering.test.ts (files, commissioning loader, result) |

## Key behaviors

- REQ-DATA-24a47b35 — accept only a valid design request and write the documented output contracts.
- REQ-FUNC-9cbcc4d5 — official package with a standard-library helper whose forms are all safe.
- REQ-SEC-2b08bf5f — no device, socket or process; one new run folder; check and approve write one file each.
- REQ-REL-ca1e3b1f — refuse an invalid request, model or catalog before writing anything.
- REQ-FUNC-cbabee56 — reconcile requested signals with the model's io, terminals, devices and tags.
- REQ-FUNC-fb9d0aa2 — allocate channels and IEC addresses into the signal-terminal-address-tag mapping.
- REQ-FUNC-afd00177 — select CPU, modules and supply on firm catalog requirements with spare.
- REQ-DATA-8b17aca8 — absent, extracted or off-unit catalog values are unknown, never pass.
- REQ-FUNC-faac1a6b — traceable IEC 61131-3 ST in the declared dialect; other dialects and languages refused.
- REQ-FUNC-076f5347 — 4-20 mA / 0-10 V scaling with explicit parameters and invalid values flagged.
- REQ-FUNC-469cc8aa — type, addressing, usage, sequence, interlock and timer errors within the parser domain.
- REQ-REL-7aff021a — ST outside the parser subset is unparsed, not passed.
- REQ-FUNC-1329fe4f — PLCopen TC6 XML export of the mapped subset.
- REQ-DATA-9faf9540 — every PLCopen element outside the subset is listed, without silent loss.
- REQ-FUNC-4545289b — the commissioning io list contract from the I/O list.
- REQ-SEC-c7f4c93c — approval only for unchanged, checked files, as the user states it.
- REQ-DATA-80951df4 — a valid electrical result that turns stale when an input io changes.
- REQ-TEST-bb896d31 — two-pump example with placeholder data.

## Files

- `05_Software/plugins/plc-engineering/plugin.yaml` — manifest, translations, rules.
- `05_Software/plugins/plc-engineering/scripts/plc_tool.py` — PEP 723 entry point.
- `05_Software/plugins/plc-engineering/scripts/plc_support/` — cli, jsonfile, report, request, model, catalog,
  reconcile, hardware, allocate, analog, program, stparse, stcheck, plcopen, contracts, result, approve, design and
  the byte-identical `workspace.py`.
- `05_Software/plugins/plc-engineering/skills/plc-design/` — SKILL.md and request-format.md.
- `05_Software/plugins/plc-engineering/examples/` — two-pump request, model with terminals, fictional PLC catalog.
- `05_Software/plugins/plc-engineering/help/{en,ro,de,fr}.md`, `README.md`.
- `05_Software/tests/plugins/plc-engineering.test.ts` — package, design, hardware, scaling, check, PLCopen,
  contracts, approval and refusals.
