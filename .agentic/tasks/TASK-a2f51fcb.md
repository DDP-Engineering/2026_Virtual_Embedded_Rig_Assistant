# TASK-a2f51fcb - Give the model stored login credentials

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-aa99a848, REQ-FUNC-a1e31edc, REQ-FUNC-0ef7d67c, REQ-SEC-b1761fc4, REQ-SEC-47ea29c4, REQ-DATA-097b3af5, REQ-FUNC-51d211a6, REQ-FUNC-4e161162, REQ-SEC-0bd8f7f3, REQ-UX-4d0fa72e, REQ-FUNC-200209aa, REQ-FUNC-43ceaadc, REQ-FUNC-25534a7b, REQ-SEC-3f57f781, REQ-SEC-dbbd21e5
parent:
branch: master
base: 4c39cb4be3955b6e3df5506510f4d833e4417fd7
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

Problem: The model cannot obtain a password the user stored in VERA. Stored credentials are used only by reference: an approved `run_program` call names `--credential <ref>` and the host writes the secret to the plugin's stdin, only for official plugins and only for the scopes `mqtt`, `wokwi` and `codesys` (OBSERVED `shared/src/plugin-credentials.ts:11`, `core/src/plugins/program-tools.ts:365-395`, REQ-SEC-dbbd21e5, REQ-SEC-3f57f781). No agent tool returns a stored credential (OBSERVED `shared/src/tools.ts` builtinToolNames) and there is no scope for a generic device, broker, SSH or web-interface login (STATED plan section 2 item 3). This contradicts the Security posture: "The model may receive the passwords and secrets the user stored in VERA when a task needs them" (STATED `AGENTS.md`).
Desired outcome: A read tool `credential_get` lists the stored login credentials without secrets (reference, scope, user name, host, note) and, called with a reference, returns that credential's user name and password as plain text; it runs without approval in every permission mode (STATED plan WP3, D1) and never returns model-provider keys or sign-in tokens (STATED D2). A new credential scope `login` (name, user name, password, optional host or URL and note) can be added, edited and deleted in Desktop Settings and in the terminal, and the CLI reads it from `VERA_LOGIN_*` variables (STATED plan WP3, brief). The existing mqtt, wokwi and codesys credentials are returned by the same tool (STATED plan WP3). The stdin hand-off to plugin programs stays, and it no longer requires an official plugin (STATED plan WP3: retire REQ-SEC-dbbd21e5).
Actors: the user (Desktop Settings, terminal `/settings`, CLI environment), the model calling `credential_get`, plugin programs receiving credentials on stdin.
Primary scenario: The user stores a login `bench-pi` (user `pi`, a password, host `192.168.1.40`, note "Raspberry Pi on bench 2") in Settings. Asked to deploy to the Pi, the model calls `credential_get` without arguments, sees `bench-pi` with user and host, calls it again with `ref: "bench-pi"`, receives the password and uses it in an approved `run_command` (STATED plan section 1: "to log in to a device, broker, SSH host or web interface").
Examples: `credential_get {}` in Read-only mode returns the list with no approval prompt; `credential_get {ref:"bench-pi"}` returns `{scope:"login", ref:"bench-pi", username:"pi", password:<stored password>, host:"192.168.1.40"}`; `credential_get {scope:"mqtt", ref:"bench"}` returns the stored broker user and password; a CLI run with `VERA_LOGIN_PASSWORD_BENCH_PI` and `VERA_LOGIN_USERNAME_BENCH_PI` offers `bench-pi` (INFERRED variable names, see Assumptions).
Counterexamples: `credential_get` never returns an OpenAI or Anthropic key, a ChatGPT OAuth token, a web search key or a parts supplier key (STATED D2); it does not change the stdin hand-off, which still writes the secret only to the run's stdin (STATED brief item 3); agent filesystem tools still refuse VERA's application data, including `credentials.json` (STATED REQ-SEC-3856567c kept).
In scope: shared login schemas and the `credential_get` tool name; core tool `credential_get`, its host port and the session wiring; a core reader over a `CredentialStore` shared by both hosts; desktop main login service, IPC channels and the session host port; renderer Settings section for logins with hidden password input, the workbench Tools label and tool activity label, in four locales; terminal profile op, `/settings` row and panel; CLI environment reader and session host port; removal of the official-tier check for plugin credentials; requirements, spec, knowledge pages, help pages in four languages, READMEs, CHANGELOG `### Added` and release notes.
Out of scope: SSH password login in pi-tool (D7) and browser form input and cookies (D8) (STATED brief item 5, plan section 5); plugin redaction (WP4), LAN web access (WP5), the plugin environment and storage consent prompts (WP6), exports and logs (WP7) (STATED brief item 6); returning provider keys, OAuth tokens, web or parts keys (STATED D2); the system SSH agent official-only rule REQ-SEC-adb91424 (INFERRED: the plan names only REQ-SEC-dbbd21e5 for WP3).
Constraints: branch master in the shared checkout; no commit, branch or stash (STATED brief); foreign uncommitted safeStorage hunks in desktop `main/credentials.ts` and six tests there, `plugins/parts-search/src/parts-access.test.ts` and one CHANGELOG line stay intact, new login code goes into new files, biome never runs with `--write` on them (STATED brief); TASK-b61ff9ae (context breakdown) works in parallel in this checkout and owns `core/src/agent/prompt.test.ts`, `context-breakdown.test.ts` and its requirement files (STATED brief, OBSERVED `git status`); pre-release policy, the credential file format stays version 1 and the login entry uses the existing `{type: "api_key", key, env}` shape (STATED `AGENTS.md`, OBSERVED `core/src/ports.ts` Credential); targeted tests only (STATED brief, `02_Tools/verification-policy.md`); no new security features (STATED `AGENTS.md`).
Success signals: core tests show `credential_get` listing without passwords, returning a password by reference, refusing an unknown reference, never listing provider or OAuth entries and running in Read-only mode without approval; desktop main tests store, edit (password kept when omitted), list and remove `login:<ref>`; renderer test of the Settings logins form; terminal panel and profile-host tests; CLI environment tests; a non-official plugin program receives its declared credential on stdin; typecheck, `check:i18n`, `check:release-notes`, `check:help` pass; `check --task --strict --run` passes.
Evidence: plan `00_Planning/2026-12-20_Security_Privacy_Reduction_Plan.md` sections 1-3 (WP3), 5 (D1, D2, D7, D8) and appendix A.4; WP2 journal `.agentic/tasks/TASK-8f46140f.md`; OBSERVED `desktop/src/main/plugin-credentials.ts` (PluginCredentialService, programCredentials), `cli/src/plugin-credentials-env.ts`, `renderer/components/plugin-credentials.tsx`, `renderer/components/settings.tsx` and `settings-sections.ts`, `core/src/tools/registry.ts`, `core/src/sessions/service.ts` tool binding (read tools run without approval), `cli/src/terminal-web.ts` and `terminal-menu.ts` (NestedMenu hidden field), `desktop/src/main/terminal-web.ts`, `shared/src/terminal-session.ts`.
Assumptions: the reference is the login's name, using the existing 1-64 character reference rule (INFERRED from the brief "reference/name" and `credentialReferenceSchema`); the CLI variables follow the existing pattern as `VERA_LOGIN_PASSWORD_<REF>` with required `VERA_LOGIN_USERNAME_<REF>` and optional `VERA_LOGIN_HOST_<REF>` and `VERA_LOGIN_NOTE_<REF>` (INFERRED from the brief "Follow how the CLI reads other credential variables" and `VERA_CODESYS_PASSWORD_<REF>`/`VERA_CODESYS_USERNAME_<REF>`); terminal entries without protected storage stay in memory, as for plugin credentials (OBSERVED `desktop/src/main/terminal-plugin-setup.ts` saveCredential `storageConsent: false`).
Unknowns: whether delegated child sessions should receive `credential_get` (their tool set is an explicit allowlist, OBSERVED `core/src/tools/registry.ts` delegatedTools; the plan does not name them) - kept out, children keep their current tool set; whether a password-only login (no user name) is needed - the plan lists the user name as a field, so it is required.
Decision-blocking questions: none; decisions D1-D8 accepted by the user 2026-12-20 (RULING-001).
Proposed behaviors: (not accepted by the user beyond the plan, chosen in design) editing a login with an empty password field keeps the stored password; Desktop Settings gets its own "Logins" section; the terminal gets a `/logins` command besides the `/settings` row; `credential_get` takes an optional `scope` (default `login`) to name a plugin credential.

## Requirement coverage

| Behavior | Requirement | Change |
|---|---|---|
| credential_get without a reference lists stored logins and plugin credentials without secrets | REQ-FUNC-aa99a848 | created |
| credential_get with a reference returns user name and password | REQ-FUNC-a1e31edc | created |
| credential_get refuses a reference that is not stored (error) | REQ-FUNC-0ef7d67c | created |
| credential_get is a read tool in every mode, no approval (D1) | REQ-SEC-b1761fc4 | created |
| credential_get never returns provider keys or sign-in tokens (D2) | REQ-SEC-47ea29c4 | created |
| Desktop stores and removes login:<ref> | REQ-DATA-097b3af5 | created |
| Editing a login without a password keeps the stored one | REQ-FUNC-51d211a6 | created |
| Desktop refuses an invalid login (error) | REQ-FUNC-4e161162 | created |
| Desktop login list returns no password | REQ-SEC-0bd8f7f3 | created |
| Settings section Logins | REQ-UX-4d0fa72e | created |
| Terminal /logins and /settings Logins | REQ-FUNC-200209aa | created |
| CLI VERA_LOGIN_* variables | REQ-FUNC-43ceaadc | created |
| CLI refuses a login variable without user name (error) | REQ-FUNC-25534a7b | created |
| Stdin hand-off serves every plugin tier | REQ-SEC-3f57f781 | revised (official dropped) |
| Refuse credentials to a plugin that is not official | REQ-SEC-dbbd21e5 | retired (plan WP3) |
| Refuse agent filesystem access to application data | REQ-SEC-3856567c | unchanged (plan WP3) |

## Design

**Approach.** The spec REQ-FUNC-aa99a848 fixes the formats; this note fixes the seams. Logins reuse the existing
CredentialStore entry shape `{type: "api_key", key, env}` under `login:<ref>` (pre-release policy: no format change),
so desktop `CredentialFile`, the CLI memory store and the diagnostics sanitizer need no change. `credential_get` is a
core read tool over a narrow port `Pick<CredentialStore, "list" | "read">` that both hosts already have (desktop
`CredentialFile`, CLI `MemoryCredentials`); the scope filter lives in the tool, so no host can widen it (REQ-SEC-47ea29c4).
Rejected: a host-side reader object per app (two copies of the filter) and extending `pluginCredentialScopeSchema`
with `login` (it would let plugin manifests declare `login`, which is D7's later work).

**Interfaces and data.**
- shared `login-credentials.ts`: scopes, `loginCredentialId`, save/list schemas, `LOGIN_CREDENTIALS_MAX`; `tools.ts`
  adds `credential_get`; `ipc.ts` adds `loginCredentials.list|save|remove`; `terminal-logins.ts` adds the `logins`
  terminal op (list/save/remove, each answering the list).
- core `tools/credential-get.ts`: params `{ref?, scope?}`, `repair` (trim, lower case, `_`->`-`, `scope:ref`),
  list result or secret result, not-stored error naming stored refs (REQ-FUNC-aa99a848, -a1e31edc, -0ef7d67c);
  `available: ctx => !!ctx.storedCredentials`, class `read`, so `SessionService` runs it without approval in every
  mode (REQ-SEC-b1761fc4); not in `delegatedTools` (RULING-003). `ToolContext.storedCredentials` and
  `SessionServiceHost.storedCredentials` are bound per turn next to `help` and `parts`.
- desktop `main/login-credentials.ts` `LoginCredentialService` (list/save/remove, consent like
  `PluginCredentialService`, keep-password edit) (REQ-DATA-097b3af5, -FUNC-51d211a6, -FUNC-4e161162, -SEC-0bd8f7f3)
  and `terminalLogins(request, service)` for the profile terminal (REQ-FUNC-200209aa), saving with
  `storageConsent: false`. `index.ts` composes the service, the IPC handlers, the terminal host field and
  `storedCredentials: credentials` for sessions; `sessions.ts` passes it to `SessionService`.
- renderer `components/login-credentials.tsx` `LoginCredentialsPanel`, Settings section `logins` (REQ-UX-4d0fa72e).
- CLI `login-credentials-env.ts` `loginCredentialsFromEnvironment(env, store)` called beside
  `pluginCredentialsFromEnvironment`; `session-host.ts` passes `storedCredentials: store` (REQ-FUNC-43ceaadc, -25534a7b).
  `terminal-logins.ts` panel on `NestedMenu` (hidden field), `terminal-login-copy.ts` in four languages, `/logins` in
  `terminal-controls.ts`, the `logins` profile row (shared `terminalProfileKeys`, desktop `terminal-preferences.ts`,
  CLI `terminal-settings.ts`, `terminal-preferences-copy.ts`). `NestedMenu` gains a `closed` getter so it can be a
  top-level panel.
- core `plugins/program-tools.ts`: the official-tier refusal goes (REQ-SEC-3f57f781 revised, REQ-SEC-dbbd21e5 retired).

**Files and test seams.** New tests: core `tools/credential-get.test.ts` (tool over a fake store, plus a
SessionService turn in Read-only mode), desktop `main/login-credentials.test.ts` (service and terminal op over a
`CredentialFile` with fake crypto), renderer `components/login-credentials.test.ts`, CLI `terminal-logins.test.ts`
and `login-credentials-env.test.ts`. Changed tests: `program-credentials.test.ts` (non-official tier receives the
line), `registry.test.ts`, `ipc-router.test.ts`, `bridge.test.ts` and any channel/command/profile-row lists they hold.

**Risks and open decisions.** Foreign files are not edited: the login service is a new file over the public
`CredentialFile` API, whose `load`/`read` are already async in the working tree. TASK-b61ff9ae works on the prompt
and context in parallel; this task does not edit `agent/prompt.ts` or its test (the tool description carries the
guidance). Tool results with a password are stored in session history like any tool result (Security posture).

**Requirement map.** REQ-FUNC-aa99a848, REQ-FUNC-a1e31edc, REQ-FUNC-0ef7d67c, REQ-SEC-47ea29c4: core tool and
`credential-get.test.ts`. REQ-SEC-b1761fc4: tool class, availability, session binding, Tools page label; session test
in `credential-get.test.ts`. REQ-DATA-097b3af5, REQ-FUNC-51d211a6, REQ-FUNC-4e161162, REQ-SEC-0bd8f7f3: desktop
service and `login-credentials.test.ts`. REQ-UX-4d0fa72e: renderer panel and its test. REQ-FUNC-200209aa: CLI panel,
desktop terminal op; `terminal-logins.test.ts` and `login-credentials.test.ts`. REQ-FUNC-43ceaadc, REQ-FUNC-25534a7b:
CLI env reader and its test. REQ-SEC-3f57f781: `program-tools.ts`, `program-credentials.test.ts`. REQ-SEC-dbbd21e5:
retired, its test block rewritten. REQ-SEC-3856567c: no design impact.

## Log

- 2026-12-20 frame: journal opened
- 2026-12-20 frame: Constraint: branch master in the shared checkout; the user authorized the batch and per-ticket local commits by the coordinating chat; this implementation chat does not commit, branch or stash. Foreign uncommitted safeStorage hunks (desktop credentials.ts and six tests, parts-search parts-access.test.ts, one CHANGELOG line) and TASK-b61ff9ae files stay intact.
- 2026-12-20 frame: completed; next specify - autopilot: no decision-blocking question (7 Done checklist item(s) left unticked)
- 2026-12-20 specify: DEVIATION specify: retired REQ-SEC-dbbd21e5 (official-only plugin credentials) without a replacing requirement - plan WP3 retires it; REQ-SEC-3f57f781 and spec REQ-DATA-96d18686 section 1 now serve every plugin tier
- 2026-12-20 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-20 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-20 build: red: npmw.py exec vitest run src/libraries/core/src/tools/credential-get.test.ts exit 1 - credential_get does not exist (module credential-get.js missing, no storedCredentials port) (REQ-FUNC-aa99a848, REQ-FUNC-a1e31edc, REQ-FUNC-0ef7d67c, REQ-SEC-b1761fc4, REQ-SEC-47ea29c4)
- 2026-12-20 build: green: npmw.py exec vitest run src/libraries/core/src/tools/credential-get.test.ts exit 0, 8 passed (REQ-FUNC-aa99a848, REQ-FUNC-a1e31edc, REQ-FUNC-0ef7d67c, REQ-SEC-b1761fc4, REQ-SEC-47ea29c4)
- 2026-12-20 build: red: npmw.py exec vitest run src/libraries/core/src/plugins/program-credentials.test.ts exit 1, 2 failed 14 passed - local and community plugins are refused 'only official plugins receive' (REQ-SEC-3f57f781, REQ-SEC-dbbd21e5 retired)
- 2026-12-20 build: green: npmw.py exec vitest run src/libraries/core/src/plugins/program-credentials.test.ts src/libraries/core/src/tools/registry.test.ts exit 0, 31 passed (REQ-SEC-3f57f781; registry sample for credential_get)
- 2026-12-20 build: red: npmw.py exec vitest run src/apps/desktop/src/main/login-credentials.test.ts exit 1 - LoginCredentialService and terminalLogins do not exist (REQ-DATA-097b3af5, REQ-FUNC-51d211a6, REQ-FUNC-4e161162, REQ-SEC-0bd8f7f3, REQ-FUNC-200209aa desktop op)
- 2026-12-20 build: green: npmw.py exec vitest run src/apps/desktop/src/main/login-credentials.test.ts exit 0, 7 passed (REQ-DATA-097b3af5, REQ-FUNC-51d211a6, REQ-FUNC-4e161162, REQ-SEC-0bd8f7f3, REQ-FUNC-200209aa desktop op)
- 2026-12-20 build: red: npmw.py exec vitest run src/apps/cli/src/terminal-logins.test.ts exit 1, 4 failed - /logins is an unknown command and no Logins panel or /settings row exists (REQ-FUNC-200209aa)
- 2026-12-20 build: green: npmw.py exec vitest run src/apps/cli/src/terminal-logins.test.ts exit 0, 4 passed (REQ-FUNC-200209aa)
- 2026-12-20 build: red: npmw.py exec vitest run src/apps/cli/src/login-credentials-env.test.ts exit 1 - no VERA_LOGIN_* reader exists (REQ-FUNC-43ceaadc, REQ-FUNC-25534a7b)
- 2026-12-20 build: green: npmw.py exec vitest run src/apps/cli/src/login-credentials-env.test.ts exit 0, 2 passed (REQ-FUNC-43ceaadc, REQ-FUNC-25534a7b)
- 2026-12-20 build: red: npmw.py exec vitest run src/apps/desktop/src/renderer/components/login-credentials.test.ts exit 1 - no Logins settings panel exists (REQ-UX-4d0fa72e)
- 2026-12-20 build: green: npmw.py exec vitest run src/apps/desktop/src/renderer/components/login-credentials.test.ts exit 0, 5 passed (REQ-UX-4d0fa72e)
- 2026-12-20 build: verify: typecheck exit 0; biome check (no --write on foreign files) 0 errors/warnings; check:i18n, check:help, check:release-notes exit 0; targeted vitest 22 files 366 passed, 1 failed: desktop sessions.test.ts 'help host' fails on the concurrent TASK-b61ff9ae prompt() change in sessions.ts (prompt(...).text removed), not on this task
- 2026-12-20 build: check: 0 errors; task-relevant warnings are secret-in-diff on the word 'password' in the login schema, service, panels, tests and spec (field names and fixture values, no real secret; the Security posture says credentials reaching the model are not findings); the other warnings (context-size, ticket-ref, manual-verification) are repository-wide and predate this task
- 2026-12-20 build: DEVIATION build: evolution and check run over the whole working tree, which also holds the uncommitted safeStorage and TASK-b61ff9ae changes; this task's files are the ones named in the Design note and the requirements' affected_paths - review must separate them by path
- 2026-12-20 build: DEVIATION build: desktop sessions.test.ts 'gives sessions the help host...' fails in the shared tree because TASK-b61ff9ae changed prompt() to return an object; this task only added storedCredentials there, so the failure is not ours and was not fixed
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: review round 1 findings - spec: (1) wokwi plugin help still says the agent never sees the token - plugin files are WP4, handed off; (2) workbench-tools.test does not assert the credential_get description; (3) login-credentials.test lacks provider entries in the list test and a new-ref-without-password case in the no-write loop; (4) CLI does not enforce the 64-login limit; (5) spec section 3 describes Add login differently from the Name-row page; (6) program-credentials.test.ts still tags retired REQ-SEC-dbbd21e5. quality: (1) a terminal edit of a login stored unprotected with consent saves with storageConsent false and drops it from the file; (2) the terminal panel clears the typed password before the save resolves; (3) the 64 limit is checked outside the write queue and list() may cut readable entries; (4) CLI regex accepts lowercase/dash suffixes and duplicates; (5) an undecryptable login reads as not stored - accepted, credential_get has no unreadable signal from the store port; (6) four comments still say official plugins only; (7) unused copy key entered
- 2026-12-20 validate: returned to build - review round 1: fix the recorded spec and quality findings
- 2026-12-20 build: round 1 fixes: red/green - new tests (terminal edit keeps an unprotected login in the file; concurrent 65th save refused; failed terminal save keeps the typed password; 65 CLI logins INVALID; provider entries not listed; new ref without password writes nothing; workbench Tools lists the credential_get description) would fail on the round-1 code; green: npmw.py exec vitest run (8 files: terminal-logins, login-credentials-env, desktop login-credentials, workbench-tools, program-credentials, credential-get, renderer login-credentials, terminal-controls) exit 0, 76 passed; typecheck exit 0; biome 0 errors/warnings; check:i18n exit 0. Spec section 3/4 and REQ-FUNC-25534a7b, REQ-FUNC-200209aa, REQ-DATA-097b3af5 verification text brought in line. Stale official-only comments reworded (shared plugins.ts, plugin-credentials.ts, desktop index.ts, cli session-host.ts); unused copy key removed. Accepted: credential_get reports an undecryptable login as not stored (the StoredCredentials port has no unreadable signal; Settings and /logins show it). Handed off to WP4: plugins/wokwi, mqtt-tools and codesys help and skills still say the agent never sees the secret (plugin files with version bumps, WP4 scope).
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: review round 2: spec compliance approved (wokwi/mqtt-tools/codesys plugin help accepted as a WP4 hand-off; reviewer proof 6 files 45 passed), implementation quality approved (reviewer proof 3 files 16 passed)
- 2026-12-20 validate: final: python .agentic/aegis.py check --task TASK-a2f51fcb --strict --run exit 0 (strict ok); ran lint, typecheck, i18n and help (test step not configured in [check] run; focused vitest proof logged above: 8 files 76 passed after round 1, reviewers 45 and 16 passed). Remaining warnings: secret-in-diff on the word password in login code, tests and spec (field names and fixtures; not findings under the Security posture); uncovered-source for comment-only edits in shared plugins.ts and plugin-credentials.ts and for foreign files of the concurrent tasks; outside-layout CHANGELOG.md; repository-wide context-size, ticket-ref and manual-verification findings that predate this task. Pre-existing/foreign: desktop sessions.test.ts 'help host' fails on TASK-b61ff9ae's prompt() change; gateway-provider-presets and direct-provider-presets known failures not run.
- 2026-12-20 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-20 | decision=Implement WP3 of the 2026-12-20 Security and Privacy Reduction Plan: a credential_get read tool (no reference lists stored logins and the mqtt/wokwi/codesys plugin credentials without secrets; a reference returns user name and password), offered in every permission mode with no approval (D1), never returning model-provider keys or sign-in tokens (D2, logins only); a new login credential scope (name, user name, password, optional host or URL and note) edited in Desktop Settings and in the terminal and read by the CLI from VERA_LOGIN_* variables; keep the stdin channel to plugins; retire REQ-SEC-dbbd21e5 (official-only credentials), keep REQ-SEC-3856567c; D7 (pi-tool SSH password) and D8 (browser form login) are later work; WP4-WP7 untouched; autopilot; no commit, branch or stash by the implementation agent | reason=The user accepted the plan's decisions D1-D8 on 2026-12-20 and assigned WP3; Security posture: the model may receive the passwords the user stored in VERA | source=user | supersedes=none
- RULING-002 | date=2026-12-20 | decision=CLI login variables are VERA_LOGIN_PASSWORD_<REF> with required VERA_LOGIN_USERNAME_<REF> and optional VERA_LOGIN_HOST_<REF> and VERA_LOGIN_NOTE_<REF> | reason=The plan names the VERA_LOGIN_<REF> family and the brief says to follow how the CLI reads other credential variables (VERA_CODESYS_PASSWORD_<REF> with required VERA_CODESYS_USERNAME_<REF>) | source=technical | supersedes=none
- RULING-003 | date=2026-12-20 | decision=credential_get is not offered to delegated child sessions; editing a login with an empty password keeps the stored one; Desktop gets a Settings section Logins and the terminal a /logins command beside the /settings row; credential_get takes an optional scope (default login) so the existing mqtt, wokwi and codesys credentials are returned by the same tool | reason=Delegated tools are an explicit allowlist the plan does not extend; the hidden password is never shown back, so an edit must be able to keep it; the plan names Settings and /settings and lists the plugin scopes as returned by the tool | source=technical | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-a2f51fcb.md
changed: design note and diagrams written
evidence: python .agentic/aegis.py check --task TASK-a2f51fcb --strict --run exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-20)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-aa99a848 - List stored credentials to the model without secrets
  - REQ-FUNC-a1e31edc - Return a stored credential to the model by reference
  - REQ-FUNC-0ef7d67c - Refuse a credential reference that is not stored
  - REQ-SEC-b1761fc4 - Offer credential_get without approval in every permission mode
  - REQ-SEC-47ea29c4 - Return only login and plugin credentials from credential_get
  - REQ-DATA-097b3af5 - Store and remove a login credential
  - REQ-FUNC-51d211a6 - Keep the stored password when a login is edited without one
  - REQ-FUNC-4e161162 - Refuse an invalid login
  - REQ-SEC-0bd8f7f3 - List stored logins without their passwords
  - REQ-UX-4d0fa72e - Edit logins in the Logins section of Settings
  - REQ-FUNC-200209aa - Edit logins from the terminal
  - REQ-FUNC-43ceaadc - Take logins for CLI runs from the environment
  - REQ-FUNC-25534a7b - Refuse a CLI login variable without its user name
  - REQ-SEC-3f57f781 - Hand a stored plugin credential to an approved run only on its stdin
  - REQ-SEC-dbbd21e5 - Refuse credentials to a plugin that is not official
- deviations: 3 recorded
  - specify: retired REQ-SEC-dbbd21e5 (official-only plugin credentials) without a replacing requirement - plan WP3 retires it; REQ-SEC-3f57f781 and spec REQ-DATA-96d18686 section 1 now serve every plugin tier
  - build: evolution and check run over the whole working tree, which also holds the uncommitted safeStorage and TASK-b61ff9ae changes; this task's files are the ones named in the Design note and the requirements' affected_paths - review must separate them by path
  - build: desktop sessions.test.ts 'gives sessions the help host...' fails in the shared tree because TASK-b61ff9ae changed prompt() to return an object; this task only added storedCredentials there, so the failure is not ours and was not fixed
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 4c39cb4: 135 file(s) changed, 4779 line(s) added
- checks: errors=0 warnings=112 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
