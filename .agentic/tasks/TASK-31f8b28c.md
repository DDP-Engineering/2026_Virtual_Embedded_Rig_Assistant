# TASK-31f8b28c - CODESYS runtime binding on the real CODESYS 3.5.22 online API (PLC-03 #139, criterion C)

stage: done
type: change
interaction: autopilot
requirements: REQ-DATA-8443e166, REQ-FUNC-e837134a, REQ-FUNC-af904396, REQ-SEC-ea583bc0, REQ-TEST-d85f46c7, REQ-SEC-0787c32a, REQ-FUNC-fbc7971f, REQ-REL-096e9e54
parent:
branch: feature/125-industrial-comms
base: 6e03f9e9ed5e0fe585ca53d2c624cc2f27627c0c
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

Problem: codesys-tool's runtime operations cannot work on a real CODESYS. OBSERVED (TASK-09e7f23e Log, probes on
CODESYS 3.5.22.50 / ScriptEngine 4.2.0.0, 2026-12-01): the online device has no `device_name` and the online
application no `application_identity`, so every runtime call refuses `api-incompatible`; `online.gateways` is empty
under --noUI; `online.create_online_device(...).connect()` on the running Control Win V3 x64 blocked 600 s (an
interactive first-connection prompt: certificate trust and/or initial device user).

Desired outcome (STATED parent brief 2026-12-01, relaying the user): login/download/start/stop work on the real
CODESYS Control Win V3 so PLC-03-C can be proven; binding redesigned on what 3.5.22.50 offers; rulings for gateway,
device user, identity; operations stay separate with own approvals, no download after build; prove build, login,
download, start, running state, stop, logout on the real runtime with a scratch project; leave the application
stopped, the runtime running, no CODESYS.exe; opt-in real-runtime test; pause cleanly on a user action and report it.

Actors: the user (first-connection steps in the CODESYS GUI, device user, stores the credential in VERA), the agent,
VERA's runner and credential store, CODESYS 3.5.22.50, the Control Win V3 x64 runtime (console process, TCP 11740,
gateway 127.0.0.1:1217).

Primary scenario: registry entry names gateway `Gateway-1` and the runtime's device name; `login --target softplc
--build DIR --credential softplc` scans through the gateway, finds the address by the declared host and port,
checks the scanned device name and type, logs in with the device user from VERA's credential store, reads the
application state and the runtime's boot-application `.crc` (upload_file) and compares it with the build's `.crc`;
download, start and stop follow as separate approved calls.

Examples: OBSERVED scan result through a probe gateway: device_name T5PT556, type_name "CODESYS Control Win V3 x64",
device_id type 4096 id 4, address 030D.1000.2DDC.7F00.0001 (find_address_by_ip 127.0.0.1:11740). Counterexample: no
user, no trusted certificate -> refused quickly, never a 600 s hang.

In scope: script runtime path, runtime.py, registry entry fields, a `codesys` plugin credential scope (shared, IPC,
desktop main/renderer, CLI env, program-tools), manifest credentials option, stand-in online API rewrite, tests incl.
opt-in real-runtime test, spec/requirements/knowledge.

Out of scope: creating device users or trusting certificates by VERA (STATED parent brief: never create users without
the user's path); changing the runtime's security configuration; starting or stopping the runtime process.

Constraints: credentials never in repo, results, output, argv or logs (STATED); a persisting change to the user's
CODESYS settings only through an explicit approved step or the user (STATED; OBSERVED add_new_gateway persists: a
second session saw the probe gateway, which was then removed); L7 secrets in the host store only.

Success signals: stand-in tests modelled on the real API pass (scan identity, .crc binding, credential delivery, quick
refusal on first-connection prompts, download failure unknown); real-runtime opt-in test passes once the user
completes the first-connection steps and stores the credential.

Evidence: OBSERVED probes probe5-probe10 (scratch): IScriptGateways add_new_gateway/remove_gateway/find_with_name,
IScriptGateway perform_network_scan/find_address_by_ip, IScriptOnlineDevice connect/upload_file/
set_credentials_for_initial_user, online.set_specific_credentials(device, user, password), system.script_prompt_handling
(SuppressPrompts, LogPrompts, ForwardUnknownPrompts, AlwaysForwardPrompts), IScriptOnlineApplication login/logout/
start/stop/application_state/set_timeout. OBSERVED plugin credential scopes mqtt/wokwi (shared plugin-credentials.ts,
program-tools.ts credentialInput, desktop PluginCredentialService, CLI plugin-credentials-env.ts).

Assumptions: INFERRED the 600 s hang is the GUI's first-connection dialog (certificate or initial user) forwarded under
--noUI; the boot application on a Control Win runtime is `PlcLogic/<Application>/<Application>.crc` (UNKNOWN until
read).

Unknowns: the runtime file path of the `.crc`; whether SuppressPrompts makes connect fail fast; behaviour with a
trusted certificate and a device user.

Decision-blocking questions: none for the build (autopilot); the real proof waits on the user's GUI steps.

Proposed behaviors: see rulings; credentials via a new `codesys` scope delivered on stdin and handed to CODESYS only
in the child environment of that run.

## Requirement coverage

| Behavior | Requirement | Frame source |
|---|---|---|
| Registry fields, device user scope, request flow (spec 6-7 revised) | REQ-DATA-8443e166 (revised) | brief decisions 1-3 |
| Download bound to scan identity and boot CRC | REQ-FUNC-e837134a (revised) | brief decision 3 |
| Start/login/stop on the CRC binding | REQ-FUNC-af904396 (revised) | brief decisions 3-4 |
| Rules incl. credentials option | REQ-SEC-ea583bc0 (revised) | brief decision 2 |
| Stand-in answers like the real API | REQ-TEST-d85f46c7 (revised) | brief decision 3 |
| Device user delivery, never written | REQ-SEC-0787c32a | brief decision 2 |
| Never create gateways; gateway-unknown | REQ-FUNC-fbc7971f | brief decision 1 |
| First connection ends at deadline with hint | REQ-REL-096e9e54 | probes 9, 11, 12 |

## Design

Skipped as a separate note: the spec sections 6-7 and the rulings fix the shape; the change stays in the existing
seams (script runtime path, runtime.py, registry.py, engine.py secrets, shared plugin-credentials scope, the stand-in).

## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-01 design: skipped; next build - spec REQ-DATA-8443e166 sections 6-7 and RULING-001..006 fix the design; existing seams only
- 2026-12-01 build: DEVIATION build: code and tests for the redesign were written before the specify/design records (probes drove them) - test-first order not kept
- 2026-12-02 build: green: vitest codesys + lab-resources + plugin-credentials (cli, main, renderer) + program-credentials + ipc-router + bridge + plugins + prepare-plugins + program-resources + scpi-instruments exit 0 - 166 passed, 4 skipped; typecheck exit 0; check:help ok; check:i18n only the pre-existing errors.providerOffline; real CODESYS engineering block (VERA_TEST_CODESYS_PROJECT) exit 0
- 2026-12-02 build: real runtime evidence (2026-12-02): adapter build of the scratch real.project writes application.app + application.crc; adapter login --target softplc (gateway Gateway-1, deviceName T5PT556) refused gateway-unknown in 14 s, physical unchanged, no CODESYS.exe left, Control Win V3 PID 46160 still running; real cycle blocked on the user's one-time CODESYS GUI setup (gateway, certificate trust, device user) and a stored device user
- 2026-12-02 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-02 validate: review round 1: spec - REQ-DATA-96d18686 lacks the codesys scope, spec s3 lists dropped members, s8 says user-management credentials unsupported; quality - stdin read not UTF-8/limit-safe and wrong-ref code, device check by name only (scan address 000D vs routed lookup address differ on the real runtime, so refuse an ambiguous scan instead and record the limit), inherited VERA_CODESYS_DEVICE_* env could bypass --credential
- 2026-12-02 validate: returned to build - review round 1 findings
- 2026-12-02 build: green (round 1 fixes): npx vitest run tests/plugins/codesys.test.ts exit 0 - 24 passed, 2 opt-in skipped (UTF-8 stdin incl. non-ASCII password, credential-mismatch, inherited env ignored, duplicate device and type mismatch refused)
- 2026-12-02 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-02 validate: returned to build - round 2: REQ-SEC-0787c32a verification says credential-missing for a wrong reference; code says credential-mismatch
- 2026-12-02 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-02 validate: DEVIATION validate: three review rounds instead of 1-2 - round 3 only confirmed a one-line requirement text fix (quality approved in round 2, no code change after)
- 2026-12-02 validate: final: python .agentic/aegis.py check --task TASK-31f8b28c --strict --run exit 1; typecheck ok, help ok; lint only the 11 pre-existing files (display-documents.ts, history.ts, plugins.tsx, safe-history.test.ts, web-access.ts, six fixture JSONs) after Biome formatting of this task's index.ts and two credential tests; i18n only the pre-existing errors.providerOffline; evolution unavailable (no anchor taken for this task)
- 2026-12-02 validate: DEVIATION validate: strict check exit 1 only on pre-existing lint/i18n failures; no anchor was taken, so evolution could not run (recorded limitation); the real runtime cycle (PLC-03-C) is not proven - it waits on the user's one-time CODESYS GUI setup and a device user
- 2026-12-02 validate: DEVIATION validate: real-runtime cycle not run - user skipped the GUI setup; covered by the stand-in, a real scan of T5PT556 and the real engineering block; focused vitest rerun 96 passed, 2 skipped (opt-in real blocks)
- 2026-12-02 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=Gateway: the adapter never creates or removes CODESYS gateways; the registry entry names an existing gateway, and gateway-unknown tells the user to add it once in the CODESYS GUI (Gateway-1, localhost:1217), which the GUI also offers on first device connection | reason=add_new_gateway persists into the user's CODESYS settings (observed); the user's first-connection GUI steps are needed anyway, so this is the least invasive option that works | source=technical | supersedes=none
- RULING-002 | date=2026-12-01 | decision=Device user: a new plugin credential scope codesys (username and password, like mqtt) delivered on stdin through the manifest credentials option --credential; codesys-tool passes it to the CODESYS child only in its environment for that run, the script calls online.set_specific_credentials; VERA never creates users, never trusts certificates and never stores credentials outside the host credential store | reason=reuses the existing host credential store path (REQ-DATA-96d18686); the brief forbids inventing or storing credentials | source=technical | supersedes=none
- RULING-003 | date=2026-12-01 | decision=Identity: the target is identified by a gateway network scan at the address find_address_by_ip(host, port) of the registry entry, comparing the scanned device_name and type_name with deviceName and the runtime type; the application by comparing the runtime's boot application .crc (online device upload_file) with the build's .crc whose SHA-256 build.json records; the non-existent device_name/application_identity members are dropped | reason=the only identity data 3.5.22.50 scripting exposes (observed) | source=technical | supersedes=none
- RULING-004 | date=2026-12-01 | decision=First-connection prompts never block: the script sets system.script_prompt_handling to SuppressPrompts and online application timeouts, so an untrusted certificate or a missing device user ends refused (device-setup-required) instead of hanging; the per-call timeout still kills the process tree | reason=observed 600 s hang on connect under --noUI | source=technical | supersedes=none
- RULING-005 | date=2026-12-01 | decision=Registry entry codesys-runtime gains host and port (default 127.0.0.1 and 11740) used for find_address_by_ip; address becomes optional (an explicit address overrides the lookup) | reason=the device address of a Control Win runtime derives from its IP and is not something a user types; host/port are | source=technical | supersedes=none
- RULING-006 | date=2026-12-01 | decision=First-connection prompts cannot be refused fast: on 3.5.22.50 connect blocks under --noUI even with SuppressPrompts and credential fallback None, and register_trusts_certificate is no longer supported; the runtime call's deadline (default 120 s) ends it incomplete timeout with a hint to trust the device certificate and create the device user once in the CODESYS GUI | reason=observed in probes 11-12 (connect killed at 180 s and 150 s) | source=technical | supersedes=RULING-004
- RULING-007 | date=2026-12-02 | decision=Close without the real Control Win login/download/start/stop proof; PLC-03-C stays open on #139 and the opt-in real runtime block remains for a later run | reason=the user chose not to do the one-time CODESYS GUI setup (gateway, certificate, device user) now | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-31f8b28c.md
changed: runtime login/download/start/stop rebuilt on the 3.5.22.50 online API, codesys credential scope, scan identity, boot CRC binding
evidence: focused vitest 96 passed/2 skipped; review round 3 approved; real scan found T5PT556
issues: real soft-PLC cycle unproven (user skipped setup); boot CRC location and boot application on download unknown
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-02)

- stage: validate; type: change; branch: feature/125-industrial-comms
- requirements:
  - REQ-DATA-8443e166 - codesys-tool operations, documents, fixed script protocol and runtime registry kind
  - REQ-FUNC-e837134a - Download only an unchanged passing build to the declared lab runtime whose identity matches
  - REQ-FUNC-af904396 - Start only the application whose identity matches the build; login and stop as separate operations
  - REQ-SEC-ea583bc0 - Classify engineering and runtime operations with distinct risk rules
  - REQ-TEST-d85f46c7 - Test codesys-tool against a CODESYS stand-in independent of the adapter
  - REQ-SEC-0787c32a - Hand a stored CODESYS device user only to the approved runtime call's CODESYS process
  - REQ-FUNC-fbc7971f - Never create a CODESYS gateway; refuse an unknown gateway with the GUI step
  - REQ-REL-096e9e54 - End a first runtime connection that waits on the CODESYS GUI at the deadline with the setup hint
- deviations: 3 recorded
  - build: code and tests for the redesign were written before the specify/design records (probes drove them) - test-first order not kept
  - validate: three review rounds instead of 1-2 - round 3 only confirmed a one-line requirement text fix (quality approved in round 2, no code change after)
  - validate: strict check exit 1 only on pre-existing lint/i18n failures; no anchor was taken, so evolution could not run (recorded limitation); the real runtime cycle (PLC-03-C) is not proven - it waits on the user's one-time CODESYS GUI setup and a device user
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base 6e03f9e: 51 file(s) changed, 1120 line(s) added
- checks: errors=0 warnings=71 notes=45
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
