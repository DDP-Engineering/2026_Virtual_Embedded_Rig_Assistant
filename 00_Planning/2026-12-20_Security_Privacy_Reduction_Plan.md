# Reducing VERA's security and privacy features

Analysis of 2026-12-20. Nothing in the product has been changed; this document proposes work
packages, and its decisions (section 5) were accepted on 2026-12-20. Delete it once the batch is implemented.

## 1. Premise

- VERA's data protection is the choice of model. Sensitive work uses on-premises models; with online
  models the user knows that what VERA sends (files, help pages, tool output) is no longer private.
- Security and privacy are therefore not VERA features. VERA does not hide secrets, paths or
  identifiers from the model, the user's own screen or the user's own exports.
- The model must be able to obtain the passwords and secrets the user stored in VERA when it needs
  them, for example to log in to a device, broker, SSH host or web interface.

What is **not** privacy, and stays (section 4): permission modes and approvals, device-safety risk rules,
workbench confinement, integrity checks and the renderer's isolation from Node. These protect the user's
hardware, files and installation from the agent's mistakes; they do not hide data from the model.

## 2. What blocks the model today

1. **Agent masking is on by default.** `maskingDefaults = { display: false, runs: false, agent: true,
   exports: true }` (`05_Software/src/libraries/shared/src/privacy.ts:12`). Every stored secret of 16
   characters or more becomes `[REDACTED]` in prompts, history, tool results, terminal reads, knowledge
   and help text. The model's own streamed text and tool arguments are scrubbed too
   (`core/src/sessions/masking.ts`, `core/src/llm/providers.ts:939-1039`).
2. **Refusals ignore the masking switch.** They still apply when the user turns agent masking off.
   - A `run_program` or file change whose request contains a known secret fails before approval with
     "protected credential data" (`core/src/sessions/service.ts:2492-2498`, REQ-SEC-b9d4244f).
   - Desktop main refuses a prompt, answer, session creation, attachment, plan review or settings
     update that contains a stored secret (`apps/desktop/src/main/index.ts`, `containsSecret`).
   - The same refusals exist in the profile terminal (`profile-terminal.ts:561-611`) and the CLI
     (`apps/cli/src/session-host.ts:456,462`).
   - Delegated launches, memory proposals and memory tool arguments are refused or scrubbed (REQ-SEC-589af804).
   - A tool call that contains a curated provider key raises INVALID (`core/src/llm/providers.ts:747,988-998`).
3. **No tool returns a stored credential.** Credentials are used only by reference. The model passes
   `--credential bench`, and after approval the host writes the secret to the plugin's stdin (mqtt,
   wokwi, codesys; REQ-SEC-3f57f781). Scopes are fixed to `mqtt|wokwi|codesys`
   (`shared/src/plugin-credentials.ts:11`). There is no scope for a generic login.
4. **Built-in web paths cannot reach the bench network.** `web_download` and the agent browser refuse
   private and loopback addresses and local names: 10/8, 172.16/12, 192.168/16, `*.local`, `*.lan`,
   single-label hosts (`core/src/web/provider.ts:38-96`, `core/src/web/download-transfer.ts:43-114`,
   `desktop/src/main/browser/network.ts`). A device's web UI or REST API is reachable only through
   `run_command` with `curl`.
5. **Plugin programs get an allow-listed environment.** `core/src/plugins/runner.ts:259,422-454` keeps
   only a fixed set of variables. Vendor toolchain, license-server and token variables are dropped,
   unlike shell commands, which already inherit the whole environment (REQ-SEC-f0170107).
6. **Plugins redact their own results.**
   - wireshark-tshark: the agent-mask hook, address and identifier removal, `[redacted]` paths and
     filters in media results, and a refusal of captures that hold decryption secrets.
   - ltspice, arduino-cli and kicad-layout: absolute paths become file names or placeholders.
   - circuitpython: never hashes or copies `settings.toml` and `secrets.py`.
   - Smaller items in wokwi, parts-search and industrial-catalog.
   - pi-tool: SSH logs in by key only, never with a password.

Size of the masking system alone: about 65 non-test source files, about 3,500 LOC in dedicated
files plus call sites, about 120 test files that mention masking, 4 e2e specs (`agent-masking`,
`display-masking`, `privacy-settings`, `run-masking`) and about 70 requirements that name it
(appendix A).

## 3. Work packages

Each package changes active requirements and security rules, so each one runs through AEGIS (CLAUDE.md:
"a fix that contradicts an active requirement ... uses AEGIS"). WP0 is documentation and runs directly.

### WP0 - Update the governing texts (direct, first) - DONE 2026-12-20

The implementation packages would otherwise contradict the project's own rules.

Done as listed below, with three differences:
- `QWEN.md` has the same Security posture section and was updated with the other two files.
- **L6 is unchanged.** It points to the Network egress table, so it stays true once WP5 updates that table.
- **The "Privacy masking has four areas" note in `project.md` stays until WP1.** It describes code
  that still exists. Laws L7 and the security decision now state the target and say that the masking
  still in the code is being removed.
- The last package that lands removes that "being removed" sentence from `AGENTS.md`, `CLAUDE.md`,
  `QWEN.md` and L7.

- **`AGENTS.md` and `CLAUDE.md`, "Security posture":**
  - Drop "scrubbing of stored secrets" and "the network egress list" from the protections to keep.
  - State the new rule: VERA hides nothing from the model, the user's screen or the user's exports.
  - Keep the rule against adding hardening.
- **`.agentic/context/project.md`:**
  - Rewrite **L7**: secrets live in the credential store, encrypted at rest when the OS allows it;
    the model may receive them; VERA does not scrub them from sessions, events, the renderer or exports.
  - Amend **L6**: LAN and loopback destinations are allowed for `web_download` and the browser; no
    telemetry still holds.
  - Remove the "Privacy masking has four areas" note.
- **`.agentic/knowledge/`** (about 35 files mention masking or redaction): update them inside each
  WP's AEGIS task, not here.
- My memory note "security-not-overdone" is to be updated to the new premise.

### WP1 - Remove the masking system (all four areas and its settings)

Removes agent, Display, Program runs and exports masking together; they share one resolver and one
settings block, so keeping three of the four areas has no point.

- **Core:**
  - Delete `core/src/sessions/masking.ts` and the resolver `core/src/settings/masking.ts`.
  - Remove the `maskContent`/`masker` wiring in `sessions/service.ts`.
  - Remove `maskOutput` and the stream scrubbers in `llm/providers.ts` and `llm/gateway.ts`.
  - Remove `ToolDefinition.mask` (`tools/context.ts:80`) and `maskText` in `tools/text-page.ts`,
    `help.ts`, `artifact-list.ts`, `documents.ts` and `knowledge/search.ts`.
  - Remove the masking in delegation (`tools/delegated-sessions.ts`, `sessions/delegation-monitor.ts`),
    in `agent/citations.ts`, and `maskQuestion*` in `shared/src/session-questions.ts`.
  - Remove `ArtifactMaskingConflict` (`artifacts/store.ts:257-354`).
- **Desktop main:**
  - `events.ts` `sanitize*`, and `index.ts` `projectEvent` and `sessionContent`.
  - `display-documents.ts` masking; delete `display-bytes.ts`.
  - `run-presentation.ts`, `program-statuses.ts`.
  - `terminals.ts`: `maskAgentOutput` and `maskUserOutput`, the split-secret holding, and the
    partial VT prefix holding.
  - `session-export.ts`, `artifacts.ts`, `terminal-export.ts` (the masking-choice CONFLICT),
    `workbench-memory.ts`.
  - Git diff, history and branch review projections.
- **CLI:**
  - `session-output.ts`, `terminal-context.ts`.
  - The `maskAgent` row and `confirmMaskOff` in `terminal-settings.ts` and
    `terminal-preferences-copy.ts`.
  - `desktop/src/main/terminal-preferences.ts:35-67`.
- **Renderer:**
  - Delete `privacy-controls.tsx`, `privacy-settings.tsx`, `workbench-privacy.tsx` and their tests.
  - Remove the masking reload hooks (`viewer-context.tsx:1149`, `git-review.tsx:350`) and the
    `privacy.*` strings in four locales.
  - Rename or remove the Settings "Data & privacy" page if nothing else stays on it (notification
    sound).
- **Schemas:**
  - Remove `appPrivacySchema` and `workbenchPrivacySchema` and their use in `shared/src/settings.ts`
    and `shared/src/workbench.ts`.
  - Under the pre-release policy, a `settings.json` or `workbench.yaml` that still holds `privacy`
    becomes invalid. Add one CHANGELOG line saying to delete that block.
- **Tests and requirements:**
  - Delete the four e2e specs.
  - Retire or amend the requirements in appendix A.1 and A.2.
  - Help pages in four languages: remove the privacy settings sections.

### WP2 - Remove secret refusals and the known-secret registry

- **Unconditional refusals:**
  - `service.ts:2492-2498` (program and change requests).
  - `service.ts:716-723,830-834` (delegation).
  - `sessions/memory.ts` (secret-bearing proposals).
  - `providers.ts:747` (provider key in a tool call).
- **`containsSecret` call sites:**
  - Desktop: `index.ts`, `profile-terminal.ts`, `terminal-settings.ts`, `workbench-memory.ts`,
    `provider-discovery.ts:103`, `terminal-export.ts` and `terminal-import.ts`.
  - CLI: `session-host.ts` and `documents.ts`.
- **The registry:**
  - `registerSecret`, `scrub`, `knownSecrets`, `redactionRevision` and `sanitize` in
    `desktop/src/main/credentials.ts:87-122` and `cli/src/host-ports.ts:27-42`.
  - `core/src/llm/scrub.ts`, `stream-scrub.ts`, `message-scrub.ts`, and `secretMinLength`, with the
    "shorter than 16 characters" notices in the credential editor and CLI.
  - The scrubbing of provider errors (`llm/errors.ts`), IPC errors and the logger
    (`desktop/src/main/logger.ts`) goes with the registry, depending on D3.
- **Requirements:** appendix A.3.

### WP3 - Let the model read stored credentials

This adds behavior, so it has a full AEGIS frame and a spec.

- **New tool `credential_get`:**
  - Without an argument, it lists the stored login credentials: reference, scope, user name and an
    optional host.
  - With a reference, it returns the user name and the secret as plain text.
  - It is offered in every permission mode, as a read tool with no approval (D1).
- **New credential scope `login`:**
  - Fields: name, user name, password, and an optional host or URL and a note.
  - Edited in Settings (Desktop) and in `/plugins` or `/settings` (terminal).
  - In the CLI it comes from `VERA_LOGIN_<REF>` variables.
  - The existing `mqtt`, `wokwi` and `codesys` credentials are returned by the same tool.
- **Kept:** the by-reference stdin channel. It works and costs nothing; the model can still pass
  `--credential bench`.
- **Out of scope:** provider API keys and ChatGPT OAuth tokens (D2).
- **Retired:** REQ-SEC-dbbd21e5, "Refuse credentials to a plugin that is not official". It is an
  official-only restriction, and the model can now pass the value itself anyway.
- **Unchanged:** the application-data refusal REQ-SEC-3856567c. Credentials reach the model through
  the tool, and `credentials.json` is encrypted with safeStorage, so a raw read would be useless.

### WP4 - Remove privacy redaction in official plugins

Each changed plugin raises its `plugin.yaml` version; `npm run test:plugins` runs for this package.

| Plugin | Remove | Requirements |
|---|---|---|
| wireshark-tshark | `maskCaptureOutput`/`maskNetworking` and the `mask` hook (`src/model-output.ts:193-366`, `tool.ts:37-59`); identifier nulling in compact mode (`network-projection.ts:28-31,102-105`, `network-profiles.ts:148-175`, D5); `[redacted]` path and filter in media results; refusal of captures with a Decryption Secrets Block (`network-capture.ts:37-85`, `capture-file-transform.ts:42-48`); the blocked `tshark * <credentials> *` rule (`plugin.yaml:74`), reclassified like other captures | SEC-22b9e089, SEC-4c92a247, SEC-9f2b4752, SEC-610a4027 (amend: keep bounded on-request payload, drop masked addresses), SEC-4e0621b6 (amend: keep the Lua script rule), DATA-9e60f1c1 (amend) |
| ltspice | `scrub`/`redact` of absolute paths (`netlist.py:50-51,118-120`, `engine.py:139-151`) | SEC-91ca52fe |
| arduino-cli | `<arduino-home>`/`<staging>` placeholders (`environment.py:193-198,266-269`, 11 call sites) | none found; check the plugin's requirements |
| kicad-layout | path stripping in `drc.py:30-32` | check the plugin's requirements |
| circuitpython | treat `settings.toml` and `secrets.py` as ordinary files: hash, list, copy (`inspection.py`, `deploy.py`) | check the plugin's requirements |
| wokwi | `redact.py` and its use in `run.py`; keep the token on stdin and in the child's environment | SEC-046ce69f |
| parts-search | echo redaction of supplier keys in results (`src/configured.ts:402-414`) | SEC-2ccecd75 (amend: keys stay in the credential store; results and errors are not redacted) |
| industrial-catalog | dropping of links whose query names a key, token or password (`catalog.ts:48,66-68`) | SEC-07040413 |
| raspberry-pi-linux | optional password login for pi-tool from a `login` credential (D7) | SEC-0513894a (amend) |

Kept, because they are not privacy:
- wireshark's payload-only-on-request (it bounds context size);
- the OPC UA private-key design (no code to remove);
- the mqtt and codesys stdin channel;
- the offline and reproducible environments of the platformio, zephyr, freecad and gdb-debug plugins.

### WP5 - Let web tools reach the bench network

- Allow private, loopback and link-local addresses, and local names, for `web_download` and for
  origins the user grants in the agent browser.
  - Code: `core/src/web/provider.ts:38-96`, `core/src/web/download-transfer.ts`,
    `desktop/src/main/download-transfer.ts` and `desktop/src/main/browser/network.ts`.
  - Remove the DNS public-address check and the IP pinning that exists only for that check.
  - Allow `user:pass@` in URLs given to `web_download`.
- `web_search` and `web_read` are fetched by the remote provider. Keep one simple URL syntax check
  there; a LAN URL simply fails at the provider.
- Allow credentials in plugin index and proxy URLs (`shared/src/settings.ts:38-42`, SEC-0bc97768).
- **Not in this package:** the agent browser stays GET/HEAD-only and strips `set-cookie`. A login to a
  device web UI also needs form input, which is a new browser feature; see section 5. Until then,
  device APIs are reached by `web_download` or `run_command`.
- **Requirements:** SEC-1ae1db7c, SEC-e857b89c, SEC-6c43bda5, SEC-6cf2d0e1 (amend), SEC-0bc97768.
- **Docs:** update the Network egress table in `.agentic/knowledge/system-runtime.md`.

### WP6 - Simplify program environments and credential storage prompts

- **Plugin program environment:**
  - Replace the allowlist in `core/src/plugins/runner.ts:259,422-454` with the shell rule: the user's
    whole environment minus VERA's own state (`VERA*`, `ELECTRON_*`, `NODE_OPTIONS`), then the
    program's declared variables, `PYTHONUTF8=1` and `NO_COLOR=1`.
  - Plugins that build a reproducible environment themselves keep doing so.
  - Requirement: amend SEC-f5c114de.
- **Credential storage prompts:**
  - When the OS offers no encryption, save in plain text with a visible notice instead of asking for
    consent each time. Requirements: SEC-47e726a7, SEC-ddb16bb1, SEC-2361cc1e (amend), and the consent
    part of SEC-cd819f3a.
  - Drop the extra confirmation before replacing a web key in the terminal (SEC-bf8ce9cc).
  - Hidden input when typing a secret stays: it is ordinary UX and costs nothing.
  - safeStorage encryption, where available, stays.

### WP7 - Exports, imports, logs and diagnostics

- Session, artifact and terminal exports write what the session holds; WP1 removed their masking.
  - Keep the destination checks (no overwrite into the runtime or profile folders, SEC-f894fc2d).
    They protect data, not privacy.
  - Amend SEC-17075aa1, SEC-6ae68b15 and SEC-9f2e42da: no scrubbing. A terminal import still
    creates only inert text and replays no commands.
- Logs follow D3.
- **The diagnostics bundle stays sanitized.** It is the one VERA output made to be sent to someone
  other than the user and their chosen model provider. That matches the remaining posture rule: a
  change that sends data beyond the user's machine and model provider is the exception.
  - Without the live registry, `core/src/diagnostics/sanitize.ts` reads the stored credential values
    when the bundle is built, and keeps its pattern rules (private keys, bearer tokens, `password=`).
  - Requirement: amend SEC-e7d03547.

## 4. What stays, and why

| Kept | Reason |
|---|---|
| Permission modes, approvals, typed confirmations for irreversible commands, Bypass confirmation | They stop the agent's mistakes on files and hardware, not data flow to the model |
| Device risk rules of every plugin (flash, eFuse, option bytes, bus writes, bench registries, identity checks, port reservations) | Hardware safety; roughly 200 of the 433 security requirements |
| Workbench confinement (L3) and the application-data refusal | They keep the agent inside the workbench and keep VERA's own state from being corrupted |
| Hash and signature checks (catalog, downloads, models, helpers, approved files) | Integrity against corrupt or changed files |
| Electron isolation (CSP, no Node in renderer, navigation and permission denial, single window) | It stops rendered documents and web pages from running code on the machine |
| safeStorage encryption of `credentials.json` | Free; does not hide anything from the model once WP3 exists |
| No telemetry (L6), ONNX telemetry off, local spellchecker dictionaries | Not a restriction on the model; removing them would add outbound traffic |
| Generic OS notification text (SEC-99eec32c) | Shows on the lock screen, not to the model; no cost |
| Provider route and key binding (SEC-a7aade23, SEC-8c64ad8c, SEC-c8d0ae29, no redirects) | Stops sending one provider's key to another host; does not limit the model |

## 5. Decisions

The user accepted every recommendation below on 2026-12-20; they are decided.

| # | Question | Decision |
|---|---|---|
| D1 | Does `credential_get` need an approval? | No. It is a read tool, offered in every mode, Read-only included. |
| D2 | Should `credential_get` also return model-provider API keys and ChatGPT tokens? | No. They are not login secrets for the bench. Logins only. |
| D3 | Keep redacting stored secrets from VERA's local log files? | Remove. Logs stay on the machine; the diagnostics bundle (WP7) covers sharing. |
| D4 | LAN access for both `web_download` and the agent browser? | Yes, both. |
| D5 | Wireshark compact mode | Keep it as a size mode, without removing addresses and names. |
| D6 | Plugin programs inherit the full user environment? | Yes, like shell commands. |
| D7 | SSH password login in pi-tool in this batch? | Later, as its own work package once the `login` scope exists. |
| D8 | Browser form input and cookies for device web UIs | Separate feature after this batch; not a removal. |

## 6. Order and validation

1. WP0 (direct).
2. WP1, then WP2. WP2 deletes the registry WP1 stops using.
3. WP3, which needs WP2 so the returned secret is not refused or scrubbed.
4. WP4, WP5, WP6 and WP7, in any order.
- Per package: the focused tests of the changed files, plus `npm run test:plugins` for WP4.
- The full suite runs once after the last package (`02_Tools/verification-policy.md`).
- CHANGELOG and `05_Software/release-notes/unreleased.yaml` get entries for every user-visible change.

## Appendix A - Requirements affected

**A.1 Masking feature, retire:**
- SEC-01bc890a, SEC-07759d7a, SEC-0634fcfa, SEC-8c40250d, SEC-d911282c, SEC-d707ed8d, SEC-96d0e13d,
  SEC-a4fbf2c9, SEC-65cfbdc5, SEC-6ae68b15
- FUNC-2bd4a3a4, FUNC-7ddb3926, FUNC-8bcce7ee, FUNC-a1040001, FUNC-a1040002, FUNC-c07a945e,
  FUNC-dd416ac8, FUNC-dd574280, FUNC-656d2343
- DATA-13eeeac5, DATA-9b9ac01e, DATA-ff418cb1
- NFR-ff6ac468
- UX-65f41205, UX-a57996c8
- REL-53b7d5ce

**A.2 Mention masking in passing, amend the text only:**
- SEC-5ac0eca4, SEC-17075aa1, SEC-25008e88
- FUNC-038c9b9b, FUNC-0278c7ba, FUNC-0dfa01fd, FUNC-1038fc3b, FUNC-1b882a4b, FUNC-33be17de,
  FUNC-39617f81, FUNC-4af886f8, FUNC-8c00fdea, FUNC-a8ca0721, FUNC-acaeb296, FUNC-ae546455,
  FUNC-c2f1bd6c, FUNC-c76b4c8f, FUNC-db6bacf7, FUNC-ea2dfb26
- DATA-9a415426, DATA-bded1703
- UX-16e08c34, UX-e0e51891, UX-f3baa0e6
- Each implementing task checks the others the grep listed (FUNC-05ee1ae5, FUNC-103979aa,
  FUNC-565e908d, FUNC-5410f307, FUNC-b5c2fe1e, FUNC-fa8f52db, PLAT-83f14f47, REL-380ee422,
  REL-a7a7dfad, REL-b434edc8, SEC-bb7ede2f, SEC-c4553379, SEC-f67c1f73). Some of them use "mask" in
  another sense.

**A.3 Secret refusals and registry:**
- Retire: SEC-b9d4244f, SEC-589af804, SEC-1f2e8558.
- Amend or retire with D3: SEC-cf3aa5a4, SEC-4a030009, SEC-647da472.
- Amend: SEC-2361cc1e.

**A.4 By package:**
- WP3: SEC-dbbd21e5 (retire).
- WP4: SEC-22b9e089, SEC-4c92a247, SEC-9f2b4752, SEC-046ce69f, SEC-91ca52fe, SEC-07040413, and amend
  SEC-610a4027, SEC-4e0621b6, SEC-2ccecd75, SEC-0513894a.
- WP5: SEC-1ae1db7c, SEC-e857b89c, SEC-6c43bda5, SEC-0bc97768, and amend SEC-6cf2d0e1.
- WP6: amend SEC-f5c114de, SEC-47e726a7, SEC-ddb16bb1, SEC-cd819f3a; retire SEC-bf8ce9cc.
- WP7: amend SEC-e7d03547 and SEC-9f2e42da.

About 75 requirements change: about 40 are retired and about 35 amended. The other roughly 360
security requirements are device safety, confinement, integrity or approvals, and stay.
