# Official plugins: PLC engineering, CODESYS and PLC tests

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

Select for the official `codesys` plugin: an installed CODESYS Development System (discovery under Program Files,
`codesys/environment.json` pin, profiles, scripting), `codesys-tool`, the fixed adapter script
`scripts/codesys_scripts/vera_codesys.py`, inspect/import/export/build on project copies, CODESYS build diagnostics,
`build.json` (`codesys-build`), PLCopen import into CODESYS, registry kind `codesys-runtime`, and login, download,
start and stop on a lab soft PLC. Start at `05_Software/plugins/codesys/plugin.yaml` and
`scripts/codesys_support/cli.py`; the contract is spec `.agentic/specs/REQ-DATA-8443e166.md`. Focused tests:
`05_Software/tests/plugins/codesys.test.ts` (a CODESYS.exe stand-in from `05_Software/tests/support/fake-codesys/`,
fixture `tests/fixtures/codesys/pump-station.project`, plc-tool's plcopen.xml; a real-install block runs when
`VERA_TEST_CODESYS_PROJECT` names a real project). The registry kind lives in shared `lab-resources.ts`
([bench resources](plugins-bench-resources.md)).

Select for the official `plc-testing` plugin: PLC application test plans (`vera-plc-test-plan`: set, wait, expect
with within/hold, restart cold), `plc-test-tool` prepare/simulate/evaluate, prepared plans bound by hash
(`plc-test-prepared`, `plan-stale`), the scan simulator of the generated ST, `plc-test-observations`, JUnit and
requirement traceability, and `codesys-tool test` (the CODESYS backend, registry `injection: simulated-io`). Start at
`plc_test_support/cli.py` and codesys `testrun.py`; spec `.agentic/specs/REQ-DATA-1c345177.md`. Focused tests: `05_Software/tests/plugins/plc-testing.test.ts` (guarded
helper on plc-tool's two-pump design and the plugin's example plan) and the "plc-testing plans" block of
`codesys.test.ts` (stand-in rules standing in for the PLC program).

## Purpose and boundaries

`plc-engineering` 0.1.1 (ecosystem `automation`; pack `automation`
"PLC and HMI", group "PLC engineering and I/O", default on; activity design; Windows x64 and Linux x64) runs one
program, `plc-tool` (`scripts/plc_tool.py`, PEP 723, standard library only, no `resources`, timeout 120 s). It turns
a design request into a vendor-neutral engineering candidate in one run folder of `electrical-automation-results/`.
It reads the workbench's `electrical-automation-model.json` and one catalog file directly, shape-only (strict model
validation stays `electrical_model`'s), and never writes them. It never contacts a PLC, opens no socket and starts no
process; every command form is `safe`. Vendor engineering tools (TIA Portal, CODESYS, TwinCAT), compilation, runtime
testing and HMI are other plugins' work; they consume these files. Only Structured Text in the declared dialect
`iec-61131-3` is generated; Ladder, FBD, SFC and IL requests are refused.

`codesys` 0.1.2 (ecosystem `automation`; pack `automation` group "CODESYS engineering and lab runtime (Windows)",
default off; activities build and testing; Windows x64 only) runs one program, `codesys-tool` (`scripts/codesys_tool.py`,
PEP 723, standard library only, timeout 3600 s, env `CODESYS_ENVIRONMENT` and `CODESYS_REGISTRY`, `resources
{option: --target, kinds: [codesys-runtime], grace: 10, cleanup: [release], cleanupTimeout: 30}`). It drives the
user's CODESYS 3.5.19 up to below 3.6 (standard distribution only) through one fixed adapter script and never runs
agent-written code. Engineering calls work on a copy of the project in their own run folder of
`electrical-automation-results/` and never reach a runtime; runtime calls act only on a declared lab soft PLC. It
installs nothing, starts no service and never adopts an imported copy as the user's project.

`plc-testing` 0.1.1 (ecosystem `automation`; pack `automation` group "PLC application tests", default on; activity
testing; Windows x64 and Linux x64) runs one program, `plc-test-tool` (`scripts/plc_test_tool.py`, PEP 723, standard
library only, timeout 3600 s, every form safe, no `resources`). It reads one plc-engineering run folder, or a folder of
hand-written Structured Text, and never contacts a PLC, opens no socket and starts no process. Soft-PLC runs are codesys's `test` (device-write). No
TIA Portal, TwinCAT or field-I/O HIL backend yet; they would write the same observations.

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

- `codesys-tool capabilities` (operations, risks, supported range, script SHA-256, limits) and `discover` (installs
  with version, executable, profiles, scripting, supported, deferredInstallation; the selection; exit 2 with its
  refusal). Neither starts a process.
- `inspect|import|export|build --project F.project [--timeout 10-3000] [--run-id] [--results-dir]`; `import --xml X
  [--replace]` (PLCopen TC6 2.00/2.01); `build [--application NAME]`. Results: `objects`, `devices` (type, id, version,
  available), `libraries`, `applications`; `imported`, `replaced`, `skipped`, `preserved`, `lost`, `unmapped`,
  `conflicts`; `exported`, `notExported`; `diagnostics` {severity, text, object, position}, `bootApplication`,
  `build.json` {format 1, kind `codesys-build`, application, project, projectSha256, bootApplication {path, sha256},
  environment, diagnosticCounts, statement}.
- `login|download|start|stop --target ALIAS --build DIR [--credential REF] [--timeout 10-600]`: `target`, `build`,
  `credential {ref}`, `runtime` {deviceName, typeName, address, applicationState, bootCrc, matchesBuild},
  `lifecycle`; `release --target ALIAS` (cleanup). The device user arrives on stdin (scope `codesys`).
- Exit codes 0 pass, 1 fail, 2 blocked, 3 incomplete/error. Codes: `codesys-absent`, `executable-missing`,
  `profile-missing`, `scripting-unavailable`, `version-unsupported`, `environment-ambiguous`, `environment-not-found`,
  `environment-format`, `script-modified`, `installation-incomplete`, `api-incompatible`, `project-format`,
  `xml-format`, `import-conflict`, `object-lost`, `import-errors`, `device-description-missing`, `build-errors`,
  `build-invalid`, `build-changed`, `target-unknown`, `gateway-unknown`, `credential-missing`, `credential-mismatch`, `target-identity-mismatch`,
  `runtime-running`, `application-mismatch`, `identity-mismatch`, `licence-missing`, `access-denied`,
  `runtime-unavailable`, `stopped`, `timeout`, `script-no-response`, `script-error`.

- `plc-test-tool capabilities` (step kinds, backends, limits); `prepare --plan F --application DIR` (exit 0 status
  `prepared`; `preparedSha256`, scenarios, stimulus tags, untested requirements; warning `candidate-changed`);
  `simulate --prepared DIR [--timeout 1-3500]`; `evaluate --prepared DIR --observations F`. Each writes a new run
  folder (`prepared-plan.json`, or `observations.json`, `test-results.json`, `junit.xml`, `report.md`) with
  `result.json`. Exit 0 pass, 1 fail, 2 blocked, 3 incomplete; refusal codes in spec section 1.
- `codesys-tool test --target T --build D --plan P [--gvl GVL_Resource] [--credential R] [--timeout 10-3500]`
  (device-write): `plan`, `observations` (path), `observationsStatus`; refusals `prepared-format`, `output-write`,
  `injection-not-reserved`, `application-mismatch` and those of login; `runtime-error` (exit 3) when a runtime
  call fails during the plan.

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

- codesys: discovery reads only the file system; every refusal that needs no CODESYS (paths, pin, registry, build
  record, script hash, XML DOCTYPE) comes before the run folder and before any launch (REQ-FUNC-508726b2).
- CODESYS starts at most once per call, only with the profile, `--noUI` and `--runscript` naming its copy of the
  shipped script whose SHA-256 equals `SCRIPT_SHA256`; nothing is retried (REQ-SEC-74d11a3a, REQ-REL-f1af3883).
- The user's project file is never opened by CODESYS; CODESYS writes compile info, `.opt`, `.~u` and caches next to
  the copy (REQ-FUNC-02bfd2c4).
- An import keeps every earlier object (`object-lost` otherwise) and never replaces without `--replace`
  (REQ-FUNC-cd2b3c0a, REQ-FUNC-3a98e9af). A build never logs in or downloads (REQ-FUNC-26da324a).
- Download needs an unchanged passing build and the declared device name and leaves the application stopped; start
  needs the runtime's boot application CRC (upload_file) to equal the build's `.crc` (REQ-FUNC-e837134a,
  REQ-FUNC-af904396). The target is the gateway scan's device with the declared name and type. The adapter never adds
  or removes gateways (`gateway-unknown`, REQ-FUNC-fbc7971f); the device user reaches CODESYS only in the child
  environment and never a file or stdout (REQ-SEC-0787c32a); a first connection that waits on the CODESYS GUI ends at
  the deadline with the setup hint (REQ-REL-096e9e54).
- A stop request or the deadline kills CODESYS's process tree (taskkill /T /F) and ends `incomplete`; an interrupted
  download, start, stop or test leaves the physical state `unknown` (REQ-REL-2b64df9a).

- plc-testing: every refusal precedes the run folder; a set writes only plc-tags.json tags of class DI/AI/SW with an
  %I or %M address or, in a hand-written application, %I/%M globals and globals no POU writes; outputs never (REQ-SEC-8b1b06a1); the prepared plan is re-derived from its plan copy and the
  application before simulate and evaluate and must equal prepared-plan.json, else `plan-stale` (REQ-REL-e5841024).
- The simulator runs the one PROGRAM per scan on simulated time (TON on that time), each scenario from a cold start;
  a restart keeps the last %I values and resets %M; anything outside the subset (VAR_IN_OUT, VAR_TEMP too) is
  `program-unsupported`, never guessed (REQ-FUNC-9f3dd79c, REQ-REL-8cd28bdd). A simulator pass is not a timing test (REQ-FUNC-634190e1).
- Verdicts come from the samples alone: failed at the first unsatisfied expect, passed only when every step ran; a
  short hold is incomplete (REQ-FUNC-8e1fe64d). Stop and --timeout end incomplete with reports (REQ-REL-a054e482); a
  Windows Stop of the unsupervised simulate kills it without a result.json.
- codesys-tool test: only on `injection: simulated-io` targets; set tags checked against the application's own
  plc-tags.json and its file hashes (`output-write`, `plan-stale`); cold reset and start per scenario, never a force; each step goes to `<run>/progress.jsonl`, so a stop or deadline still writes observations
  (REQ-SEC-a1374c9c, REQ-FUNC-a8c1275d, REQ-REL-c7ef9db7).

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Request fields, refusals | plc_support/request.py, model.py, spec 2 | plc-engineering.test.ts (refusals) |
| Reconciliation aspects | reconcile.py, spec 3.1 | plc-engineering.test.ts (reconciliation) |
| Selection rules, catalog vocabulary | hardware.py, catalog.py, spec 3.2; 05_Software/plugins/industrial-catalog/src/catalog.ts `categoryParameters` | plc-engineering.test.ts (hardware), 05_Software/plugins/industrial-catalog/src/catalog.test.ts |
| Addressing | allocate.py, spec 3.3 | plc-engineering.test.ts (allocation) |
| Generated ST, new function kind | program.py, analog.py, spec 4 | plc-engineering.test.ts (ST, scaling, clean check) |
| Static rules, parser subset | stparse.py, stcheck.py, spec 5 | plc-engineering.test.ts (planted errors, unparsed) |
| PLCopen subset | plcopen.py, spec 6 | plc-engineering.test.ts (PLCopen) |
| Approval | approve.py, spec 7 | plc-engineering.test.ts (approval) |
| Output contracts, result | contracts.py, result.py, spec 3 and 8 | plc-engineering.test.ts (files, commissioning loader, result) |
| codesys discovery, pin | codesys_support/discovery.py, spec 2 | codesys.test.ts (discovery) |
| codesys launch, stop, timeout | engine.py, spec 3 and 8 | codesys.test.ts (stop and timeout) |
| codesys adapter script | codesys_scripts/vera_codesys.py, `SCRIPT_SHA256` in `__init__.py`, the stand-in | codesys.test.ts, real block with VERA_TEST_CODESYS_PROJECT |
| codesys engineering results | engineering.py, plcopen.py, spec 4-5 | codesys.test.ts (engineering) |
| codesys runtime, registry | runtime.py, registry.py, shared lab-resources.ts, spec 6-7 | codesys.test.ts (runtime), lab-resources.test.ts |
| plc-testing plan format, prepare, staleness | plc_test_support/plan.py, prepare.py, application.py, spec 2-4 | plc-testing.test.ts (prepare, staleness) |
| Simulator subset, time model | interpreter.py, simulate.py, spec 5 | plc-testing.test.ts (simulate, planted defects) |
| Verdicts, JUnit, trace | evaluate.py, results.py, values.py, spec 6-7 | plc-testing.test.ts (evaluate) |
| CODESYS test backend | codesys_support/testrun.py, vera_codesys.py run_plan, registry.py, spec 9 | codesys.test.ts (plc-testing plans) |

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

- REQ-DATA-8443e166 — codesys-tool operations, documents, pin, request/response and registry kind.
- REQ-FUNC-f8a6c2c0 — discover installs and select the pinned or only environment without a process.
- REQ-FUNC-508726b2 — refuse absent CODESYS, executable, profile or scripting before any process.
- REQ-FUNC-4b3128f0 — refuse an unsupported version or an incompatible scripting API.
- REQ-FUNC-d681d877 — refuse a CODESYS whose own installation is unfinished.
- REQ-SEC-74d11a3a — only the shipped fixed adapter script, hash-checked.
- REQ-FUNC-02bfd2c4 — inspect a copy: objects, devices with descriptions, libraries, applications.
- REQ-FUNC-650e1735 — build refused when a device description is missing.
- REQ-FUNC-cd2b3c0a — import PLCopen XML without deleting earlier objects.
- REQ-FUNC-3a98e9af — import name conflicts refused unless replace.
- REQ-FUNC-7415f5e1 — export with the objects left out listed.
- REQ-FUNC-26da324a — build with traceable diagnostics and a hash-bound record, never online.
- REQ-SEC-ea583bc0 — distinct risk rules and the runtime reservation.
- REQ-FUNC-e837134a — identity-bound download to the declared lab runtime, left stopped.
- REQ-FUNC-af904396 — start only the build's application; login and stop separate.
- REQ-REL-2b64df9a — stop and timeout kill the process tree, no retry.
- REQ-REL-f1af3883 — licence, access and unavailable runtime after one launch.
- REQ-SEC-0787c32a — the stored device user reaches only the approved call's CODESYS process.
- REQ-FUNC-fbc7971f — never create gateways; gateway-unknown with the GUI step.
- REQ-REL-096e9e54 — a first connection ends at the deadline with the setup hint.
- REQ-PLAT-33f4a0b3 — Windows x64 only.
- REQ-TEST-d85f46c7 — CODESYS.exe stand-in independent of the adapter.

- plc-testing: REQ-DATA-1c345177, REQ-FUNC-7076c09d, REQ-SEC-8b1b06a1, REQ-FUNC-2677eee0, REQ-REL-e5841024,
  REQ-FUNC-9f3dd79c, REQ-REL-8cd28bdd, REQ-FUNC-634190e1, REQ-FUNC-8e1fe64d, REQ-REL-a054e482, REQ-FUNC-ec001af1,
  REQ-FUNC-3e8e5324, REQ-FUNC-a8c1275d, REQ-SEC-a1374c9c, REQ-REL-c7ef9db7, REQ-TEST-23cb3bec (see Invariants).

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

- `05_Software/plugins/codesys/plugin.yaml`, `README.md`, `help/{en,ro,de,fr}.md`, skills `codesys-engineering` and
  `codesys-runtime`, `examples/` (environment pin, lab registry entry).
- `05_Software/plugins/codesys/scripts/codesys_tool.py`; `codesys_support/` (cli, report, lifecycle, discovery, engine,
  plcopen, engineering, registry, runtime and the byte-identical `workspace.py`); `codesys_scripts/vera_codesys.py`.
- `05_Software/tests/plugins/codesys.test.ts`; `tests/support/fake-codesys/` (`fake_codesys.py`, `make_exe.py`);
  `tests/fixtures/codesys/` (stand-in project, README).

- `05_Software/plugins/plc-testing/plugin.yaml`, `README.md`, `help/{en,ro,de,fr}.md`, skill `plc-test-plans`,
  `examples/two-pump-tests.json`; `scripts/plc_test_tool.py`; `scripts/plc_test_support/` (cli, common, plan,
  application, prepare, values, interpreter, simulate, lifecycle, evaluate, results and the byte-identical
  `stparse.py` and `workspace.py`); `05_Software/tests/plugins/plc-testing.test.ts`; codesys
  `codesys_support/testrun.py`.
