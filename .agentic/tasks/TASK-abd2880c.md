# TASK-abd2880c - Remove the credential_get agent tool

stage: done
type: change
interaction: autopilot
requirements: REQ-FUNC-aa99a848, REQ-FUNC-a1e31edc, REQ-FUNC-0ef7d67c, REQ-SEC-b1761fc4, REQ-SEC-47ea29c4
parent:
branch: master
base: 9b199ced62a1248e969dce9087edc395f7c15a7a
opened: 2026-12-21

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

Problem: STATED: the user asked what the credentials tool is and whether it can be removed, then chose removal. OBSERVED: `credential_get` returns stored MQTT, Wokwi and CODESYS secrets to the model without an approval; since the stored logins were removed (TASK-6b91b3d8) it serves only these three plugins, which receive the same secret on stdin without it.
Desired outcome: No session offers `credential_get`. A stored plugin secret reaches only an approved run of the plugin program that declares it.
Actors: The agent in Desktop and CLI sessions; the engineer who stores plugin credentials.
Primary scenario: mqtt:bench is stored; the agent runs mqtt-tool with `--credential bench`; the program gets the login on stdin and the model never sees it.
Examples: The Workbench Tools page no longer lists the tool; plugin help no longer says the agent can read the credential.
Counterexamples: A login the user types in the chat or names in a file still reaches the model.
In scope: STATED (options shown to the user): the tool, its wiring and tests, the five requirements, help and texts in four languages, the texts of the plugins that mention it or stored logins (codesys, mqtt-tools, wokwi, wireshark-tshark), the AGENTS.md rule and the SSH plan.
Out of scope: The credential store, provider keys, plugin credential forms and CLI variables, the stdin hand-off (REQ-SEC-3f57f781, spec REQ-DATA-96d18686 section 1).
Constraints: Pre-release policy: no compatibility code. Changed plugins raise their version. Work on `master` as the repository rules say.
Success signals: No product file names the tool; plugin credential tests pass unchanged; static checks pass.
Evidence: OBSERVED: core/src/tools/credential-get.ts and core/src/plugins/program-tools.ts share only the credential store; `git grep credential_get`.
Assumptions: INFERRED: a `workbench.yaml` that disables the tool stays valid (`tools.disabled` takes any name) and shows the existing unknown-name warning.
Unknowns: none
Decision-blocking questions: none
Proposed behaviors: none

## Requirement coverage

| Requirement | Change | Proof |
|---|---|---|
| REQ-FUNC-aa99a848 | retired: the tool is removed | core tools/registry.test.ts: the catalog converts without it |
| REQ-FUNC-a1e31edc | retired: the tool is removed | core tools/registry.test.ts: the catalog converts without it |
| REQ-FUNC-0ef7d67c | retired: the tool is removed | core tools/registry.test.ts: the catalog converts without it |
| REQ-SEC-b1761fc4 | retired: the tool is removed | core tools/registry.test.ts: the catalog converts without it |
| REQ-SEC-47ea29c4 | retired: the tool is removed | core tools/registry.test.ts: the catalog converts without it |
| REQ-SEC-3f57f781 (not changed) | the stdin hand-off keeps working (mqtt, wokwi) | core plugins/program-credentials.test.ts |

## Design

- Approach: delete `credential-get.ts` and its test, the registry entry, the name in shared `builtinToolNames`, and the port `StoredCredentials` / `storedCredentials` in ToolContext, SessionService, Desktop and CLI hosts. Nothing else uses that port.
- Renderer: drop the tool's action entry and description; an old transcript that holds a call shows it like any unknown tool.
- Plugins codesys, mqtt-tools, wokwi and wireshark-tshark: remove the sentence from help, README, skill and manifest; raise the versions.
- Rules: AGENTS.md Security posture and law L7 say how stored secrets are used. Spec REQ-FUNC-aa99a848 is marked retired.
- Requirement map: all five requirements are retired; REQ-SEC-3f57f781 (stdin hand-off) has no design impact.


## Log

- 2026-12-21 frame: journal opened
- 2026-12-21 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-21 specify: DEVIATION specify: five requirements retired and none added - the change only removes behavior; REQ-DATA-96d18686 already states who receives a stored credential
- 2026-12-21 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-21 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-21 build: focused proof: vitest 10 files 123/123 (registry, program-credentials, workbench-tools, desktop sessions and plugin-credentials, cli plugin-credentials-env, core session service, cli-session, i18n, help); plugins mqtt-tools and wokwi pass; codesys 25 failures, the same 25 on base 9b199ced (script-modified: SCRIPT_SHA256 not updated by efe351e3), pre-existing and out of scope; typecheck, lint, i18n, help, release-notes, plugin-catalogue exit 0
- 2026-12-21 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-21 validate: returned to build - review round 1: help permissions.md (4 languages) and wireshark-tshark help (4 languages) still say the agent reads stored credentials; journal names the wrong hand-off requirement
- 2026-12-21 build: fix round 1: permissions help (en, ro, de, fr) and wireshark-tshark help (en, ro, de, fr; plugin 0.13.1) corrected; paraphrase search over help, plugins, locales finds no remaining promise; journal names REQ-SEC-3f57f781 for the hand-off; help, registry, program-credentials 36/36, wireshark-tshark 22 passed 3 skipped; i18n, help, release-notes, plugin-catalogue exit 0
- 2026-12-21 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-21 validate: user authorization: local commits after validated implementation are authorized by AGENTS.md (Implementation branch and commits); no push
- 2026-12-21 validate: final: check --task TASK-abd2880c --strict --run exit 0; static checks; focused tests as logged; 25 codesys failures pre-existing on base (stale SCRIPT_SHA256), out of scope
- 2026-12-21 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-21 | decision=Remove the credential_get tool from VERA, including requirements, help, plugin texts and the AGENTS.md rule that the model may receive stored secrets | reason=It serves only three plugins that already receive their secret on stdin; user chose 'Sterge-o' on 2026-12-21 | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-abd2880c.md
changed: 64 files
evidence: check --strict --run exit 0; reviews approved round 2
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-21)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-FUNC-aa99a848 - List stored plugin credentials to the model without secrets
  - REQ-FUNC-a1e31edc - Return a stored plugin credential to the model by reference
  - REQ-FUNC-0ef7d67c - Refuse a credential reference that is not stored
  - REQ-SEC-b1761fc4 - Offer credential_get without approval in every permission mode
  - REQ-SEC-47ea29c4 - Return only plugin credentials from credential_get
- deviations: 1 recorded
  - specify: five requirements retired and none added - the change only removes behavior; REQ-DATA-96d18686 already states who receives a stored credential
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 9b199ce: 90 file(s) changed, 1296 line(s) added
- checks: errors=0 warnings=82 notes=40
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
