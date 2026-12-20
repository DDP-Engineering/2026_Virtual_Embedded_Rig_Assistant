# TASK-6b91b3d8 - Remove stored logins; SSH and web logins come from the user or files

stage: done
type: change
interaction: autopilot
requirements: REQ-DATA-097b3af5, REQ-FUNC-51d211a6, REQ-FUNC-4e161162, REQ-FUNC-200209aa, REQ-FUNC-43ceaadc, REQ-FUNC-25534a7b, REQ-SEC-0bd8f7f3, REQ-UX-4d0fa72e, REQ-FUNC-aa99a848, REQ-FUNC-a1e31edc, REQ-FUNC-0ef7d67c, REQ-SEC-47ea29c4, REQ-SEC-b1761fc4, REQ-UX-99837616
parent:
branch: master
base: 7e5cb85b3487f034b8996de34070e16d2cb0bae3
opened: 2026-12-20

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

Problem: VERA stores general logins (`login:<ref>`: name, user name, password, host, note) that the user edits in Settings > Logins, in the terminal with `/logins`, or gives the CLI as `VERA_LOGIN_<REF>` variables, and the model reads them with `credential_get` (OBSERVED, commit 231d5791). The user finds the separate Logins page misplaced and unneeded: "for the login to ssh, web interface etc - the logins must be from user, or file, etc. We don't have to have a separate page for settings." (STATED)
Desired outcome: VERA no longer stores, edits, imports or hands out general logins. Logins for SSH, web interfaces and similar come from the user in chat or from files the user points to. Plugin credentials (MQTT, Wokwi, CODESYS) stay as they are, edited in each plugin's settings and still returned by `credential_get` (STATED by the user's choice "All stored logins").
Actors: desktop user; terminal (CLI) user; the model calling `credential_get`.
Primary scenario: the user opens Settings and finds no Logins section; `/logins` is not a terminal command; the CLI ignores `VERA_LOGIN_*`; `credential_get` lists only plugin credentials and refuses a `login` scope.
Examples: a workbench needing SSH to the bench Raspberry Pi: the user gives the password in chat or names a file, and the agent uses it from there. `credential_get` with no reference lists `mqtt:bench`, `wokwi:ci` and `codesys:plc` only.
Counterexamples: MQTT broker logins in the MQTT plugin's settings keep working and keep reaching the model through `credential_get`.
In scope: remove the Settings > Logins section, the `loginCredentials.*` IPC channels, the desktop login service, `/logins` and the Logins row in terminal settings, `VERA_LOGIN_*` loading in the CLI, the `login` scope of `credential_get`; their tests, locale keys, help sections, knowledge, README mentions and the wireshark-tshark plugin's mention of stored logins; retire the login-only requirements and reword the credential_get requirements to plugin credentials only.
Out of scope: deleting `login:*` entries already stored on a machine (STATED: the user chose "Leave them"); plugin credential storage and UI; the CHANGELOG history of the unreleased entry beyond rewording it to what ships.
Constraints: on master with other people's uncommitted work in shared files (sessions.ts, index.ts, locales, ipc-router.test.ts, bridge.test.ts); touch only the login parts. Targeted tests only. CLAUDE.md security posture: no new masking or restriction.
Success signals: tsc -b clean; targeted tests of credential_get, settings sections, terminal settings and IPC channel lists green; no source reference to `loginCredentials`, `terminalLogins`, `VERA_LOGIN_` or the `login` credential scope remains; check:i18n and check:help green.
Evidence: inventory of 23 source files, 5 whole test files, locales x4, help x4, 16 requirements (subagent report, 2026-12-20).
Assumptions: none beyond the user's two answers.
Unknowns: none blocking. With `login` gone `credential_get` has no default scope; RULING-002 settles it.
Decision-blocking questions: none left; both were answered by the user (remove all stored logins; leave stored entries).
Proposed behaviors: (accepted through RULING-002) `credential_get` with a reference requires a scope from the plugin scopes; an unknown or missing scope is refused with the list of valid scopes.

## Requirement coverage

| Behavior | Requirement | Change |
| --- | --- | --- |
| credential_get lists plugin credentials only, without secrets | REQ-FUNC-aa99a848 | revised |
| credential_get returns a plugin credential by scope and reference | REQ-FUNC-a1e31edc | revised |
| credential_get refuses a missing or unknown scope and an unstored reference | REQ-FUNC-0ef7d67c | revised |
| credential_get never reads stored logins or provider, OAuth, web search and parts keys | REQ-SEC-47ea29c4 | revised |
| credential_get offered without approval in every mode | REQ-SEC-b1761fc4 | unchanged, re-verified |
| unencrypted-storage notice on every remaining credential editor | REQ-UX-99837616 | revised (Logins removed) |
| store, edit, refuse, terminal, CLI and Settings logins | REQ-DATA-097b3af5, REQ-FUNC-51d211a6, REQ-FUNC-4e161162, REQ-FUNC-200209aa, REQ-FUNC-43ceaadc, REQ-FUNC-25534a7b, REQ-SEC-0bd8f7f3, REQ-UX-4d0fa72e | retired |

## Design

Deletion, with three non-trivial seams:

- credential_get scope: `credentialScopeSchema` (login plus plugin scopes) lives in shared `login-credentials.ts`, which goes. The tool switches to `pluginCredentialScopeSchema` (mqtt, wokwi, codesys); `params` gains a refinement that a `ref` needs a `scope` (given or from the `<scope>:` prefix through `repair`), with a message naming the three scopes (RULING-002). The login-only `host`/`note` output and `LOGIN_SOURCES` go; the empty hint and the not-stored text point to the plugin's Configuration.
- Terminal: `"logins"` leaves `TerminalProfileKey`, the `terminalLoginsCall` union member, the desktop profile-terminal case and the CLI `/logins` command and `/settings` row; the CLI `terminal-menu.ts` helpers that commit 231d5791 added stay only if other callers use them.
- Desktop: the Settings `logins` section, `LoginCredentialsPanel`, `LoginCredentialService`, the three IPC channels and their mock go; `storedCredentials` wiring for sessions stays (plugin credentials).
- Stored `login:*` entries are not read, migrated or deleted (RULING-001).
- Docs: help settings/getting-started/permissions/plugins x4, CHANGELOG and release notes reworded to what ships, knowledge agent-tools, headless-cli, plugins-configuration, project context, READMEs and the wireshark-tshark plugin's README and skill.

## Log

- 2026-12-20 frame: journal opened
- 2026-12-20 frame: completed; next specify - scope recorded (autopilot); user answers in chat (7 Done checklist item(s) left unticked)
- 2026-12-20 specify: DEVIATION specify: 8 login requirements retired (REQ-DATA-097b3af5, REQ-FUNC-51d211a6, REQ-FUNC-4e161162, REQ-FUNC-200209aa, REQ-FUNC-43ceaadc, REQ-FUNC-25534a7b, REQ-SEC-0bd8f7f3, REQ-UX-4d0fa72e) - the user removed stored logins (RULING-001)
- 2026-12-20 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-20 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-20 build: red: vitest run core tools/credential-get.test.ts exit 1, 3 of 8 fail - logins still listed and read, login hint (REQ-FUNC-aa99a848, REQ-FUNC-0ef7d67c, REQ-SEC-47ea29c4)
- 2026-12-20 build: green: vitest run core tools/credential-get.test.ts, registry.test.ts exit 0, 23 passed (REQ-FUNC-aa99a848, REQ-FUNC-a1e31edc, REQ-FUNC-0ef7d67c, REQ-SEC-47ea29c4, REQ-SEC-b1761fc4)
- 2026-12-20 build: green: vitest run core credential-get, registry; desktop ipc-router, bridge, profile-terminal, terminal-preferences; cli terminal-controls exit 0 (110 passed); renderer session/workspace -t Settings exit 0 (6 passed); tsc -b exit 0; check:help and check:i18n green; biome clean on changed files (3 pre-existing useTemplate notes in cli terminal-controls.ts)
- 2026-12-20 build: build note: deleted apps/desktop/src/main/login-credentials.test.ts carried an uncommitted 6+/3- edit by someone else; it tested the removed service, so it goes with it
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: quality review round 1 (approved) follow-ups: unused NestedMenu.field initial parameter removed; context.ts and service.ts comments say plugin credentials; credential-get.test checks the registry's missing-scope message and a provider id under mqtt; green: credential-get, terminal-controls 37 passed; tsc -b exit 0
- 2026-12-20 validate: spec review round 1 fixes: comments in context.ts and service.ts (done with the quality follow-ups), plugins-configuration.md spec link, CHANGELOG plugin line, chatgpt:x case in credential-get.test (REQ-SEC-47ea29c4); green: credential-get.test 9 passed
- 2026-12-20 validate: final proof: vitest run credential-get, registry, ipc-router, bridge, profile-terminal, terminal-preferences, terminal-controls exit 0 (111 passed); renderer workspace -t Settings 6 passed earlier this stage; tsc -b exit 0; check:help, check:i18n green
- 2026-12-20 validate: DEVIATION validate: targeted proof instead of check --strict --run over the full suite - project rule: targeted tests only. check warnings are uncovered-source from other people's uncommitted work in the same tree and retired requirements naming deleted files
- 2026-12-20 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-20 | decision=Remove every stored-login path (Settings Logins, loginCredentials IPC, /logins, VERA_LOGIN_*, credential_get login scope); leave existing login:* entries in the store untouched | reason=User answers: 'All stored logins' and 'Leave them' | source=user | supersedes=none
- RULING-002 | date=2026-12-20 | decision=credential_get keeps its shape; with a reference, scope is required and limited to the plugin scopes (mqtt, wokwi, codesys); no default scope | reason=The former default was login; a silent default to a plugin scope would guess | source=technical | supersedes=none
- RULING-003 | date=2026-12-20 | decision=NestedMenu.closed in CLI terminal-menu.ts stays; its unused initial field parameter is removed | reason=closed is read for the Web access menu (terminal-settings.ts layout?.closed, terminal-preview.ts); removing it would change how /web closes, outside this task | source=technical | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-6b91b3d8.md
changed: stored logins removed; credential_get reads plugin credentials only and needs a scope with ref
evidence: both reviewers approved (round 2); 111 targeted tests; tsc -b exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-20)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-DATA-097b3af5 - Store and remove a login credential
  - REQ-FUNC-51d211a6 - Keep the stored password when a login is edited without one
  - REQ-FUNC-4e161162 - Refuse an invalid login
  - REQ-FUNC-200209aa - Edit logins from the terminal
  - REQ-FUNC-43ceaadc - Take logins for CLI runs from the environment
  - REQ-FUNC-25534a7b - Refuse a CLI login variable without its user name
  - REQ-SEC-0bd8f7f3 - List stored logins without their passwords
  - REQ-UX-4d0fa72e - Edit logins in the Logins section of Settings
  - REQ-FUNC-aa99a848 - List stored plugin credentials to the model without secrets
  - REQ-FUNC-a1e31edc - Return a stored plugin credential to the model by reference
  - REQ-FUNC-0ef7d67c - Refuse a credential reference that is not stored
  - REQ-SEC-47ea29c4 - Return only plugin credentials from credential_get
  - REQ-SEC-b1761fc4 - Offer credential_get without approval in every permission mode
  - REQ-UX-99837616 - Show a notice where credentials are saved without encryption
- deviations: 2 recorded
  - specify: 8 login requirements retired (REQ-DATA-097b3af5, REQ-FUNC-51d211a6, REQ-FUNC-4e161162, REQ-FUNC-200209aa, REQ-FUNC-43ceaadc, REQ-FUNC-25534a7b, REQ-SEC-0bd8f7f3, REQ-UX-4d0fa72e) - the user removed stored logins (RULING-001)
  - validate: targeted proof instead of check --strict --run over the full suite - project rule: targeted tests only. check warnings are uncovered-source from other people's uncommitted work in the same tree and retired requirements naming deleted files
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 7e5cb85: 192 file(s) changed, 7917 line(s) added
- checks: errors=0 warnings=127 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
