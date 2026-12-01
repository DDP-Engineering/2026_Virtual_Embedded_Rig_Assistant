# TASK-09e7f23e - CODESYS engineering adapter and reference test runtime (PLC-03 #139)

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-8443e166, REQ-FUNC-f8a6c2c0, REQ-FUNC-508726b2, REQ-FUNC-4b3128f0, REQ-SEC-74d11a3a, REQ-FUNC-02bfd2c4, REQ-FUNC-650e1735, REQ-FUNC-cd2b3c0a, REQ-FUNC-3a98e9af, REQ-FUNC-7415f5e1, REQ-FUNC-26da324a, REQ-SEC-ea583bc0, REQ-FUNC-e837134a, REQ-FUNC-af904396, REQ-REL-2b64df9a, REQ-REL-f1af3883, REQ-PLAT-33f4a0b3, REQ-TEST-d85f46c7, REQ-FUNC-d681d877
parent:
branch: feature/125-industrial-comms
base: b24b54f995355038ddd391f2587b13aae86a60d2
opened: 2026-12-01

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [x] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [x] knowledge pages of changed components current with the reviewed code
- [x] project and environment context reconciled with the candidate
- [x] requirements re-read: status, prose, verification, paths and links true
- [x] manual or inspection verification recorded where applicable
- [x] explicit review approved, when enabled
- [x] final `check --strict --run` result logged truthfully after the last edit
- [x] remaining warnings and pre-existing failures explained
- [x] `report` appended

## Frame

Problem: VERA cannot take a PLC candidate into a vendor engineering tool or onto a test runtime. OBSERVED
(`05_Software/plugins/` at b24b54f9): `plc-engineering` (PLC-01) writes vendor-neutral `plcopen.xml` (TC6 2.01) and
`program/*.st` candidates and states "not compiled, not downloaded"; no plugin drives CODESYS, and PLC-05 needs a
CODESYS runtime path (STATED umbrella: "Testarea de referinta PLC-05 foloseste CODESYS").

Desired outcome (STATED ticket PLC-03 #139 unless marked):
- An official plugin `codesys`: a Windows engineering adapter through the public scripting of the installed version
  and profile; inspect, object import/export, build, diagnostics, and a lab application/simulator for testing.
- Adapter scripts are fixed and validated, never IronPython/Python supplied by the agent. Projects, libraries, device
  descriptions and the runtime are identified separately; OEM rights/licences and distribution differences are
  checked, without promising every derived vendor distribution.
- Login/download/start/stop on the test runtime are distinct operations with distinct approvals; application and
  target are bound by identity/hash; nothing downloads automatically after a build.
- Parent brief 2026-12-01 (STATED): discover an installed CODESYS Development System (version, profile, CODESYS.exe,
  scripting availability) and refuse clearly when absent or incompatible; drive it only via `--runscript`/`--noUI`/
  profile; cancel cleanly without leftover processes/handles and never retry automatically; consume PLC-01 outputs;
  unmapped objects never deleted on XML exchange; test with a stand-in for the CODESYS executable with fault modes
  (incompatible version, missing licence, conflict, cancel, runtime unavailable), independent of adapter code.

Actors: the user (installs CODESYS and a lab runtime, declares the runtime in lab/resources.json, approves runtime
operations), the agent (runs `codesys-tool`), VERA's runner (rule-based approvals, resource reservation, stop/kill
supervision), CODESYS Development System (runs the fixed script), the runtime (CODESYS Control Win SL as lab target),
PLC-05 (consumes build/download records).

Primary scenario: the agent runs `discover` (finds CODESYS 3.5.x, its profile, scripting); `inspect` on a project
(objects, devices with device-description identity, libraries, applications); `import` of a plc-engineering
`plcopen.xml` into a copy of the project; `build` of the copy with diagnostics and a boot-application hash; `export`
to PLCopen XML. Separately and with their own approvals: `login` (read the runtime's identity and application
state), `download` of exactly that built application to the declared lab runtime, `start`, `stop`.

Examples: STATED PLC-03-A..D. A: a real project goes through inspect/import/build/export with traceable sources and
diagnostics in the pinned environment. B: incompatible API/version/device description refused; unmapped objects not
deleted in XML exchange. C: the fixture application runs on the test runtime through approved operations;
login/download/start/stop not hidden under build. D: conflict, cancel, missing licence/access and runtime unavailable
give the right result, no leftover processes/handles, no automatic retry.

Counterexamples: STATED - build never downloads; no agent-supplied script; no Linux/Wine promise for the engineering
host; no promise for every OEM derivative; no install/download of CODESYS by the session (parent brief).

In scope: the package (manifest with ro/de/fr, README, skills, help en/ro/de/fr, PEP 723 standard-library helper
`codesys-tool` with support package, byte-identical `workspace.py`/`lifecycle.py` copies, the fixed adapter script),
a lab registry kind for the runtime if needed, catalog/pack/prepare-plugins registration, knowledge pages, project
plugin count, a CODESYS stand-in under `tests/support/`, fixtures under `tests/fixtures/codesys/`, focused tests.

Out of scope: installing or downloading CODESYS/Control Win SL (STATED parent brief); TIA/TwinCAT (PLC-02/04);
PLC testing logic (PLC-05); hardware PLCs (STATED "no hardware"); forcing, online change, safety bypass and raw
vendor commands (STATED plan section 4: excluded from the first delivery).

Constraints: L3/L4/L8/L10 (OBSERVED project.md); Windows x64 availability for the engineering adapter (STATED plan
section 4); credentials never in argv/manifest/logs (STATED plan section 4); LF writes; placeholder fixtures.

Success signals: focused tests through the stand-in prove discovery refusals, fixed-script integrity, inspect/
import/build/export documents, no-delete import, identity-bound download/start, distinct risk rules per operation,
fault modes with no leftover child process and a single CODESYS start per call. Criteria needing a real CODESYS or
runtime stay unproven and are reported so.

Evidence: OBSERVED ticket PLC-03.md, 00-PLC-Umbrella.md (`F:/ProjectsDDP/VERA_Electrical_Automation_Plugins_Tickets`);
plugins modbus (plugin.yaml, cli.py, lifecycle.py, registry.py, report.py, workspace.py), ltspice plugin.yaml,
plc-engineering plugin.yaml/plcopen.py, arduino-cli test (stand-in wrapper pattern); shared plugins.ts
(programSchema: find/uses/optional/resources), plugin-settings.ts, lab-resources.ts; spec REQ-DATA-f2cbfc23 sections
3-6 (resources, leases, supervision, tree kill after grace); core process-tree.ts (taskkill /T on Windows).
OBSERVED: no `C:/Program Files/CODESYS*` on this machine (parent brief).

Assumptions: INFERRED from CODESYS's documented installation layout (UNKNOWN until proven on a real install):
`%ProgramFiles%/CODESYS <a.b.c.d>/CODESYS/Common/CODESYS.exe`, profiles as `CODESYS/Profiles/<name>.profile.xml`,
scripting stubs in `CODESYS/ScriptLib`; scripting objects `projects`, `online`, `device_repository`,
`OnlineChangeOption`, `ScriptProject.import_xml/export_xml`, `ScriptApplication.build/generate_code/
create_boot_application`, `ScriptOnlineApplication.login/start/stop/logout`.

Unknowns: the exact behaviour of these API calls on a real CODESYS 3.5 SP19+ install (export conflict callbacks,
login without download, exit codes of `--noUI --runscript`); licence messages of Control Win SL in demo mode; how a
real runtime reports its identity. All stay unproven until a user installs CODESYS.

Decision-blocking questions: none (autopilot; recommended options recorded as rulings).

Proposed behaviors (not accepted until specify):
- codesys-tool discovers CODESYS itself under `%ProgramFiles%` (no manifest find program: probing CODESYS.exe for a
  version would start the IDE); a workbench pin `codesys/environment.json` chooses version and profile.
- One fixed adapter script shipped in the package, copied with a per-run JSON request; its SHA-256 is checked
  before every launch and recorded.
- Every CODESYS operation works on a copy of the project inside the run folder; the user's project is never written.
- Runtime targets are a lab registry kind; login device-read, download/start/stop device-write.

## Requirement coverage

| Behavior | Requirement | Frame source |
|---|---|---|
| Operations, documents, pin, request/response, registry kind | REQ-DATA-8443e166 | ticket, parent brief 3a-3d |
| Discover installs and select the pinned environment | REQ-FUNC-f8a6c2c0 | parent brief 3a |
| Refuse absent CODESYS/exe/profile/scripting | REQ-FUNC-508726b2 | parent brief 3a |
| Refuse unsupported version / incompatible API | REQ-FUNC-4b3128f0 | PLC-03-B, parent brief 3a |
| Only the fixed shipped script | REQ-SEC-74d11a3a | ticket, parent brief 3b |
| Inspect objects, devices, libraries, applications | REQ-FUNC-02bfd2c4 | PLC-03-A |
| Missing device description refused at build | REQ-FUNC-650e1735 | PLC-03-B |
| Import without deleting unmapped objects | REQ-FUNC-cd2b3c0a | PLC-03-B |
| Import name conflict | REQ-FUNC-3a98e9af | PLC-03-D (conflict) |
| Export with not-exported list | REQ-FUNC-7415f5e1 | PLC-03-A/B |
| Build with diagnostics and bound identity, never online | REQ-FUNC-26da324a | PLC-03-A/C |
| Distinct risk rules and runtime reservation | REQ-SEC-ea583bc0 | PLC-03-C, parent brief 3c |
| Identity-bound download | REQ-FUNC-e837134a | ticket, PLC-03-C |
| Start/login/stop separate and identity-bound | REQ-FUNC-af904396 | PLC-03-C |
| Stop/timeout cleanly, no retry | REQ-REL-2b64df9a | PLC-03-D, parent brief 3d |
| Licence/access/runtime faults, no retry | REQ-REL-f1af3883 | PLC-03-D |
| Windows x64 only | REQ-PLAT-33f4a0b3 | plan section 4 |
| Stand-in independent of adapter | REQ-TEST-d85f46c7 | parent brief 3 |
| Unfinished CODESYS installation refused | REQ-FUNC-d681d877 | real CODESYS 3.5.22.50 run (build) |

## Design

**Approach.** One standard-library PEP 723 helper `codesys-tool` in the modbus shape (cli/report/lifecycle/workspace)
plus one fixed IronPython-compatible adapter script. CPython owns every decision that needs no CODESYS (discovery,
pin, argument and path checks, XML pre-read, build-record binding, registry, process supervision); the script owns
only what needs the scripting API and answers through a JSON response (REQ-SEC-74d11a3a, RULING-005). Each call is
one CODESYS launch on a project copy in its own run folder (RULING-003, REQ-REL-2b64df9a). Rejected: a manifest find
program for CODESYS.exe (version probe would start the IDE, RULING-001); several scripts (more hashes to pin).

**Interfaces and data.** Spec REQ-DATA-8443e166: operations/exit codes (s1), discovery + pin `codesys/environment.json`
via `$CODESYS_ENVIRONMENT` (s2), request/response through `$VERA_CODESYS_REQUEST` (s3), copies (s4), engineering
results incl. `build.json` (s5), registry kind `codesys-runtime` via `$CODESYS_REGISTRY` (s6), runtime records (s7),
faults/stop/timeout (s8). The script checks needed API names first and refuses `api-incompatible`
(REQ-FUNC-4b3128f0). Engineering forms are unsupervised (VERA kills the tree on stop); runtime forms reserve the
target and are supervised with `release` cleanup (REQ-SEC-ea583bc0). `.work/` is removed after each run.

**Files and test seams.**
- `plugins/codesys/`: plugin.yaml (rules, settings pin + registry, resources), README, help x4, skills
  `codesys-engineering`, examples (pin, registry entry). `scripts/codesys_tool.py`; `codesys_support/`: `__init__`
  (versions, pinned script hash), `cli`, `report`, `workspace` (byte copy), `lifecycle` (modbus's, own docstring),
  `discovery`, `engine` (launch, poll stop/deadline, tree kill, response read), `plcopen` (XML pre-read),
  `engineering` (inspect/import/export/build), `registry`, `runtime` (login/download/start/stop).
  `scripts/codesys_scripts/vera_codesys.py`.
- shared `lab-resources.ts` (+test): kind `codesys-runtime`, key; core `resource-registry.ts` and scpi
  `OTHER_KINDS` if they enumerate kinds (as opcua did).
- Registration: `catalog.yaml`, `packs.yaml` (automation pack, group "CODESYS"), `prepare-plugins.test.ts`.
- Tests: `tests/plugins/codesys.test.ts`; stand-in `tests/support/fake-codesys/` (`fake_codesys.py` + fake
  `scriptengine`), packed into `CODESYS.exe` from pip's distlib `t64.exe` launcher + appended zip (real exe on
  Windows; a shebang script elsewhere); fixture project `tests/fixtures/codesys/pump-station.project` (JSON the
  stand-in reads; opaque bytes to the tool). Every REQ attaches to codesys.test.ts.

**Risks and open decisions.** Real API names/semantics are UNKNOWN (spec s3, s7); fail-closed API probe limits the
damage. Application identity on a real runtime is UNKNOWN. A plugin cannot use VERA's PreparedChange, hence copies.
Credentials for runtime user management are not supported (access-denied).

**Requirement map.** DATA-8443e166 spec as a whole; FUNC-f8a6c2c0/508726b2/4b3128f0 discovery.py before any
process; SEC-74d11a3a engine.py hash check + fixed argv; FUNC-02bfd2c4/650e1735/cd2b3c0a/3a98e9af/7415f5e1/26da324a
engineering.py + script; SEC-ea583bc0 plugin.yaml rules/resources; FUNC-e837134a/af904396 runtime.py + script;
REL-2b64df9a engine.py; REL-f1af3883 script codes mapped in runtime.py; PLAT-33f4a0b3 manifest + discovery;
TEST-d85f46c7 tests/support/fake-codesys.

## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-01 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-01 build: DEVIATION build: the helper was implemented before its package test, driven by a stand-in smoke run (scratch smoke.py, all operations) - test-first order not kept; codesys.test.ts asserts every requirement afterwards
- 2026-12-01 build: discovery: CODESYS 3.5.22.50 (profile CODESYS V3.5 SP22 Patch 5) was installed on this machine at 22:14 during the task; layout matches the inferred one (Common/CODESYS.exe, Profiles/*.profile.xml, ScriptLib); --noUI runs refuse with 'incomplete deferred plug-in installations' until an admin start; Control Win V3 service installed but stopped (not started by this task). Profile must be passed as --profile="<name>" in the raw command line; Windows re-sets ProgramFiles in every child, so tests use the VERA_CODESYS_PROGRAM_FILES seam
- 2026-12-01 build: green: npx vitest run tests/plugins/codesys.test.ts tests/plugins/plc-engineering.test.ts tests/packaging/prepare-plugins.test.ts src/libraries/shared/src/lab-resources.test.ts tests/plugins/scpi-instruments.test.ts exit 0 - 94 passed, 2 skipped (all 18 requirements); npm run typecheck exit 0
- 2026-12-01 build: real CODESYS 3.5.22.50 (profile CODESYS V3.5 SP22 Patch 5, ScriptEngine 4.2.0.0) after the user's admin start: probes confirmed the engineering API (import_xml with ImportReporter/ConflictResolve, export_xml, build, generate_code, create_boot_application writes .app+.crc, get_message_objects) and showed get_messages returns strings, export writes TC6 2.00, set_gateway_and_address needs a gateway GUID, and the online objects lack device_name and application_identity; script, stand-in and spec aligned
- 2026-12-01 build: green (real tool): VERA_TEST_CODESYS_PROJECT=<scratch real.project> npx vitest run tests/plugins/codesys.test.ts exit 0 - 21 passed incl. real inspect/build/export/import; manual real runs: import of plc-engineering plcopen.xml imported 7 DUT/POU, preserved all earlier objects, CODESYS rejected the PLCopen configuration 'Config' (fail import-errors); conflict refused naming 7 objects; --replace replaced exactly 7, preserved 17, lost none; login refused api-incompatible before connecting
- 2026-12-01 build: DEVIATION build: runtime operations (login/download/start/stop) proven only against the stand-in - on CODESYS 3.5.22.50 they refuse api-incompatible before connecting because the identity members the design relies on do not exist; the Control Win V3 service is installed but stopped and was not started (no system change); PLC-03-C stays unproven
- 2026-12-01 build: check: errors 0; warnings are pre-existing (context sizes, other journals) or uncovered-source on plugin docs, help, examples and catalog.yaml, as for sibling plugins
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: inspection REQ-PLAT-33f4a0b3: discovery.py installs() returns [] and select() refuses codesys-absent when os.name != 'nt', before reading ProgramFiles; manifest platforms [windows-x64] asserted in codesys.test.ts
- 2026-12-01 validate: inspection REQ-TEST-d85f46c7: tests/support/fake-codesys/fake_codesys.py and make_exe.py import only the standard library (no codesys_support or codesys_tool reference; also asserted in codesys.test.ts); faults api-missing, licence-missing, access-denied, runtime-unavailable, hang, lose-object, export-skip, build-error, incomplete-install each exercised
- 2026-12-01 validate: real runtime (Control Win V3 x64 console process started by the user, TCP 11740, gateway 1217): not contacted. Reflection probes of CODESYS 3.5.22.50 (no connection) show online.gateways empty under --noUI (connecting needs add_new_gateway, which persists into the user's CODESYS settings), IScriptOnlineDevice has connect/disconnect/upload_file/create_user_management/set_credentials_for_initial_user but no device name, IScriptOnlineApplication has login/logout/start/stop/application_state/source_download but no application identity. PLC-03-C on the real runtime stays unproven: needs a configured gateway, identity via the runtime boot application .crc (upload_file) and device-user credentials through a host credential scope
- 2026-12-01 validate: review round 1: spec - capabilities.verified and README proof status stale, preserved count semantics with --replace untested; quality - VERA runner passes no ProgramFiles so discovery finds nothing (use known-folder API, rebuild CODESYS folder variables), a failing download login classified refused/unchanged, plus minors (.work leftover, physical on pre-launch refusals, build.json application name, real-test import code, spec wording)
- 2026-12-01 validate: returned to build - review round 1 findings
- 2026-12-01 build: green (round 1 fixes): VERA_TEST_CODESYS_PROJECT=<scratch real.project> npx vitest run codesys, prepare-plugins, lab-resources, plc-engineering exit 0 - 71 passed; the real-CODESYS block now runs with the runner's allow-listed environment (known-folder discovery, CODESYS started without ProgramFiles/ProgramData)
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 2: both approved; known limits kept: emit trims by re-rendering (as siblings), codesys-runtime key does not normalise leading zeros, Linux SIGTERM path unreachable (Windows only), stop test cannot separate taskkill /T from the distlib launcher's job object, build.json not signed (download/start/stop approvals guard the runtime)
- 2026-12-01 validate: final: python .agentic/aegis.py check --task TASK-09e7f23e --strict --run exit 1; typecheck ok, help ok; lint exit 1 only in the 11 pre-existing unrelated files (display-documents.ts, history.ts, plugins.tsx, safe-history.test.ts, web-access.ts and six fixture JSONs), i18n exit 1 only for the pre-existing unused key errors.providerOffline; remaining warnings pre-existing or uncovered-source on plugin docs/help/examples
- 2026-12-01 validate: DEVIATION validate: strict check exits 1 on lint and i18n failures already on the base branch (11 unrelated files, errors.providerOffline) - accepted per the parent brief; nothing from this task is flagged
- 2026-12-01 validate: completed; next done

## Rulings

- RULING-001 | date=2026-12-01 | decision=codesys-tool discovers CODESYS itself under %ProgramFiles%/CODESYS <a.b.c.d>/ (CODESYS/Common/CODESYS.exe, CODESYS/Profiles/*.profile.xml, CODESYS/ScriptLib) without starting it; the manifest declares no find program for CODESYS.exe; an optional workbench pin codesys/environment.json selects version and profile | reason=VERA's provisioner probes a find program by running its version args, which would start the CODESYS IDE; Program Files is admin-writable only, so no agent-editable file can name an arbitrary executable | source=technical | supersedes=none
- RULING-002 | date=2026-12-01 | decision=Supported range CODESYS Development System 3.5.19.0 up to below 3.6 (standard CODESYS distribution only); OEM derivatives and other install folders are refused as not discovered | reason=minimum-version-over-legacy rule; the ticket promises no derived vendor distribution; nothing can be proven without an install | source=technical | supersedes=none
- RULING-003 | date=2026-12-01 | decision=Every CODESYS run opens a copy of the project inside its own exclusive run folder (CODESYS writes compile info and lock files next to a project); import/build never write the user's project; adopting the imported copy is the user's step | reason=plan section 4: candidate creation and application are distinct; no overwrite without base hash; simplest safe path for a plugin helper | source=technical | supersedes=none
- RULING-004 | date=2026-12-01 | decision=Add the lab registry kind codesys-runtime (alias, gateway, address, runtime control-win or control-linux, expected deviceName, optional note), key codesys:<gateway>:<address>; runtime operations reserve it through manifest resources with release cleanup | reason=minimum that gives the platform's reservation (conflict), stop/grace/tree-kill supervision and approval display; same path as modbus-device/opcua-server; PLC-05 reuses it | source=technical | supersedes=none
- RULING-005 | date=2026-12-01 | decision=One fixed IronPython-2.7-compatible adapter script (scripts/codesys_scripts/vera_codesys.py) dispatches on the operation in a per-run JSON request named by the VERA_CODESYS_REQUEST environment variable; its SHA-256 is pinned in the support package and checked before every launch | reason=ticket: fixed and validated scripts, no agent-supplied code; one file keeps the hash check simple | source=technical | supersedes=none
- RULING-006 | date=2026-12-01 | decision=Pack group 'CODESYS engineering and lab runtime (Windows)' in the automation pack with default false | reason=same as LTspice: a Windows-only adapter for a vendor tool the user installs | source=repository | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-09e7f23e.md
changed: round 1 fixes: known-folder discovery and CODESYS folder env, download-login failure as fail/unknown, .work cleanup, physical unchanged on pre-launch refusal, build.json application check, verified text, README/help proof status, spec/req wording, tests
evidence: check --strict --run exit 1 (pre-existing lint/i18n only); vitest codesys+prepare-plugins+lab-resources+plc-engineering 71 passed incl. real CODESYS 3.5.22.50 block; scpi-instruments, program-resources passed; typecheck ok
issues: PLC-03-C unproven on the real runtime (no identity members in 3.5.22.50 scripting, no configured gateway, device user needed); runtime ops stand-in only; plc-engineering's PLCopen configuration rejected by CODESYS on import
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/125-industrial-comms
- requirements:
  - REQ-DATA-8443e166 - codesys-tool operations, documents, fixed script protocol and runtime registry kind
  - REQ-FUNC-f8a6c2c0 - Discover CODESYS installations and select the pinned environment without starting CODESYS
  - REQ-FUNC-508726b2 - Refuse when CODESYS, its profile or scripting is absent
  - REQ-FUNC-4b3128f0 - Refuse an unsupported CODESYS version or an incompatible scripting API
  - REQ-SEC-74d11a3a - Drive CODESYS only through the shipped fixed adapter script
  - REQ-FUNC-02bfd2c4 - Inspect a project copy: objects, devices with device descriptions, libraries and applications
  - REQ-FUNC-650e1735 - Refuse to build when a device description is missing from the repository
  - REQ-FUNC-cd2b3c0a - Import PLCopen XML into a project copy without deleting unmapped objects
  - REQ-FUNC-3a98e9af - Refuse an import whose objects conflict with existing objects unless replace is requested
  - REQ-FUNC-7415f5e1 - Export a project copy to PLCopen XML and list what was not exported
  - REQ-FUNC-26da324a - Build a project copy with traceable diagnostics and a bound application identity, never going online
  - REQ-SEC-ea583bc0 - Classify engineering and runtime operations with distinct risk rules
  - REQ-FUNC-e837134a - Download only an unchanged passing build to the declared lab runtime whose identity matches
  - REQ-FUNC-af904396 - Start only the application whose identity matches the build; login and stop as separate operations
  - REQ-REL-2b64df9a - Stop or time out CODESYS cleanly without leftover processes and without retrying
  - REQ-REL-f1af3883 - Report missing licence, denied access and unavailable runtime without retrying
  - REQ-PLAT-33f4a0b3 - Offer the codesys plugin on Windows x64 only
  - REQ-TEST-d85f46c7 - Test codesys-tool against a CODESYS stand-in independent of the adapter
  - REQ-FUNC-d681d877 - Refuse a CODESYS whose own installation is unfinished
- deviations: 3 recorded
  - build: the helper was implemented before its package test, driven by a stand-in smoke run (scratch smoke.py, all operations) - test-first order not kept; codesys.test.ts asserts every requirement afterwards
  - build: runtime operations (login/download/start/stop) proven only against the stand-in - on CODESYS 3.5.22.50 they refuse api-incompatible before connecting because the identity members the design relies on do not exist; the Control Win V3 service is installed but stopped and was not started (no system change); PLC-03-C stays unproven
  - validate: strict check exits 1 on lint and i18n failures already on the base branch (11 unrelated files, errors.providerOffline) - accepted per the parent brief; nothing from this task is flagged
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base b24b54f: 62 file(s) changed, 4646 line(s) added
- checks: errors=0 warnings=63 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
