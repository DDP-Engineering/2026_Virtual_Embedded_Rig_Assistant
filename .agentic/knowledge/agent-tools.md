# Agent tool catalog

## Routing

Select for the list of tools the agent can call, a tool's class, which plugin provides a tool, and
why a tool is or is not offered in a session. Start at
`05_Software/src/libraries/shared/src/tools.ts` (`builtinToolNames`, `delegatedSessionToolNames`,
`pluginToolProviders`) and `05_Software/src/libraries/core/src/tools/registry.ts`
(`builtinDefinitions`, `ToolRegistry`); the per-session offering filter is in
`core/src/sessions/service.ts` next to `registry.bind`. Focused tests: `shared/src/tools.test.ts` and
`core/src/tools/registry.test.ts`. A single tool's arguments, limits and errors belong to the owner
page named in the catalog; the turn loop that runs the calls is [agent runtime](agent-runtime.md).

## Purpose and boundaries

The catalog is `builtinToolNames` plus the six delegated-session tools and the seven Desktop browser
tools; `ToolRegistry` refuses duplicate names. The registry validates strict zod arguments, runs the
tool and returns JSON capped at the session's Tool result size. SessionService and the host decide
which registered tools a session is offered; [file tools](file-tools.md) owns the registry
mechanics and result capping.

## Public interface

Class decides scheduling and approval: `read` calls run in parallel (except `view_image`, which needs images), every other class runs alone in
source order, and `write` and `program` calls pass the approval gate.

| Tool | Class | Provided by | Owner page |
|---|---|---|---|
| `read`, `list`, `glob`, `grep` | read | core | [file tools](file-tools.md) |
| `view_image` | read | core; image-capable models only | [file tools](file-tools.md) |
| `parse_log`, `decode_register` | read | core | [file tools](file-tools.md) |
| `write`, `edit` | write | core | [file tools](file-tools.md), [changes](changes.md) |
| `artifact_save` | session | core | [artifacts](artifacts.md) |
| `artifact_list` | read | core | [artifacts](artifacts.md) |
| `todo` | session | core | [plan](plan.md) |
| `ask_user` | session | core; hosts with interactive questions | [sessions](sessions.md) |
| `search_docs`, `read_doc` | read | core | [document search](document-search.md) |
| `load_skill` | read | core | [skills](skills.md) |
| `help` | read | core; hosts with help | [help](help.md) |
| `credential_get` | read | core; hosts with stored credentials | this page (Stored credentials) |
| `web_search`, `web_read` | read | core; Web access | [web search](web-search.md) |
| `web_download` | write | core; Web access and a download host | [PDF downloads](pdf-downloads.md) |
| `parts_search` | read | `parts-search` plugin | [parts search](parts-search.md) |
| `run_command` | program | core; hosts with a program host and shell | [plugin program tools](plugins-program-tools.md) |
| `run_program` | program | core; hosts with a program host | [plugin program tools](plugins-program-tools.md) |
| `program_output`, `program_stop` | read | core; hosts with a program host | [plugin program tools](plugins-program-tools.md) |
| `terminal_read` | read | core; hosts with user terminals | [terminals](terminals.md) |
| `plugin_validate` | read | core; hosts with the plugin builder | [plugin builder](plugins-builder.md) |
| `plugin_install` | program | core; hosts with the plugin builder | [plugin builder](plugins-builder.md) |
| `apply_candidate` | write | `kicad-layout` or `freecad` plugin | [official PCB plugins](official-plugins-pcb.md), [mechanical](official-plugins-mechanical.md) |
| `electrical_model` | read | `electrical` or `automation` ecosystem plugins | [electrical model](electrical-model.md) |
| `electrical_model_change` | write | `electrical` or `automation` ecosystem plugins | [electrical model](electrical-model.md) |
| `industrial_catalog` | read | `industrial-catalog` plugin | [electrical model](electrical-model.md) |
| `industrial_catalog_import` | write | `industrial-catalog` plugin | [electrical model](electrical-model.md) |
| `electrical_network`, `protection_coordination` | write | `electrical-network`, `protection-coordination` plugins | [network and protection](electrical-model-network-protection.md) |
| `motor_drives`, `power_quality`, `lighting_design` | write | `motor-drives`, `power-quality-pfc`, `lighting-design` plugins | [drives, PFC and lighting](electrical-model-drives-pfc-lighting.md) |
| `wireshark_capture` | read | `wireshark-tshark` plugin | [official communication plugins](official-plugins-communication.md) |
| `wireshark_derive`, `wireshark_import` | session | `wireshark-tshark` plugin | [official communication plugins](official-plugins-communication.md) |
| `wireshark_dumpcap` | session | `wireshark-dumpcap` plugin | [official communication plugins](official-plugins-communication.md) |
| `wireshark_dumpcap_start` | program | `wireshark-dumpcap` plugin | [official communication plugins](official-plugins-communication.md) |
| `session_launch`, `session_send`, `session_configure`, `session_status`, `session_wait`, `session_stop` | session | core; owning parent sessions | [sessions](sessions.md) |
| `browser_open`, `browser_snapshot`, `browser_follow`, `browser_scroll`, `browser_tabs`, `browser_switch`, `browser_close` | session | Desktop browser runtime | [browser runtime](browser-runtime.md) |

`pluginToolProviders` maps each plugin-provided tool to its plugin id; `officialPluginToolNames`
lists the tools of official plugins (`apply_candidate`, `parts_search` and the five `wireshark_*`
tools). The workbench editor lists the same `builtinToolNames` catalog with enable checkboxes.

## Invariants

- A tool is offered only when all of these hold:
  - its name is not in the workbench `tools.disabled`;
  - Web access is on for `web_search`, `web_read` and `web_download`, and the selected web provider
    reads pages for `web_read` (Brave Search does not);
  - `parts_search` additionally needs Web access, the loaded `parts-search` plugin and at least one
    enabled supplier;
  - the session is not Read-only for `write`-class tools and `run_command`;
  - the host composes the capability the tool needs (downloads, parts, help, stored credentials, terminals,
    `applyCandidate`, plugin builder, program host, shell, interactive questions, artifacts);
  - an electrical tool's plugin is loaded (`electricalToolOffered`); a Wireshark tool needs the
    official capture plugin and a program host, and `wireshark_dumpcap*` is never offered to a
    delegated child;
  - a `requiresImages` tool (`view_image`) needs a model that accepts images;
  - a tool's live availability predicate (browser grants and opt-ins, `ask_user`, `artifact_list`)
    holds at dispatch and again at execution.
- The `session_*` tools are offered only to a session that owns a delegation context. A delegated
  child is offered only `read`, `list`, `glob`, `grep`, `parse_log`, `decode_register`,
  `search_docs`, `read_doc`, `write`, `edit`, `run_command`, `run_program`, `program_output` and
  `program_stop`, without `write`-class tools and `run_command` when it is Read-only.
- `builtinToolNames` and `builtinDefinitions` stay in one-to-one correspondence; registry parity tests
  enforce it.
- Tool descriptions travel only in the tool schemas, not in the system prompt.

## Key behaviors

- `REQ-FUNC-72e17b0f` — zod tool definitions convert to provider schemas and validate arguments.
- `REQ-FUNC-19936eec` — image tools are offered only to image-capable models.
- The catalog, class and provider of every tool are as listed above (no req).
- `REQ-FUNC-aa99a848` / `REQ-FUNC-a1e31edc` / `REQ-FUNC-0ef7d67c` / `REQ-SEC-b1761fc4` / `REQ-SEC-47ea29c4` —
  `credential_get` lists and reads stored logins and plugin credentials, needs no approval, and reads nothing else.
- `REQ-DATA-097b3af5` / `REQ-FUNC-51d211a6` / `REQ-FUNC-4e161162` / `REQ-SEC-0bd8f7f3` / `REQ-UX-4d0fa72e` /
  `REQ-FUNC-200209aa` / `REQ-FUNC-43ceaadc` / `REQ-FUNC-25534a7b` — the login scope in Desktop, the terminal and the CLI.

## Stored credentials

Spec REQ-FUNC-aa99a848. `credential_get` (`core/src/tools/credential-get.ts`, class `read`) is offered when the host
binds `SessionHost.storedCredentials` (Desktop: the credential file; CLI: the in-memory store). It needs no approval in
any permission mode and is not offered to delegated children. Without `ref` it lists the stored entries of the scopes
`login`, `mqtt`, `wokwi` and `codesys` (scope, ref, user name, and host and note for logins; no secret). With `ref` and an
optional `scope` (default `login`) it returns that entry's user name and password or token as plain text. Model-provider
keys, ChatGPT sign-in tokens, web and parts keys are never read. A login is stored as `login:<ref>` =
`{type:"api_key", key: password, env:{username, host?, note?}}` (shared `login-credentials.ts`). Desktop main
`LoginCredentialService` (`main/login-credentials.ts`) backs the `loginCredentials.*` IPC channels, the Settings > Logins
section (`renderer/components/login-credentials.tsx`) and the terminal `logins` call (`/logins`, CLI
`terminal-logins.ts`); an edit without a password keeps the stored one. The CLI reads `VERA_LOGIN_PASSWORD_<REF>` with
the required `VERA_LOGIN_USERNAME_<REF>` and optional `VERA_LOGIN_HOST_<REF>` and `VERA_LOGIN_NOTE_<REF>`
(`apps/cli/src/login-credentials-env.ts`). Focused tests: `credential-get.test.ts`, desktop `login-credentials.test.ts`
(main and renderer), CLI `terminal-logins.test.ts` and `login-credentials-env.test.ts`.

## Files

- `05_Software/src/libraries/shared/src/tools.ts` — catalog names, delegated and plugin tool maps.
- `05_Software/src/libraries/core/src/tools/registry.ts` — definitions, offering for delegated
  contexts, argument validation and result capping.
- `05_Software/src/libraries/core/src/tools/browser.ts` and `tools/delegated-sessions.ts` — browser
  and delegated-session tool definitions.
- `05_Software/src/libraries/core/src/sessions/service.ts` — per-session offering filter.
- `05_Software/src/libraries/core/src/tools/credential-get.ts`, `shared/src/login-credentials.ts`,
  `apps/desktop/src/main/login-credentials.ts`, `renderer/components/login-credentials.tsx`,
  `apps/cli/src/terminal-logins.ts` and `login-credentials-env.ts` — `credential_get` and the login scope.
- `05_Software/src/apps/desktop/src/main/sessions.ts` — Desktop `disabledTools` (workbench, web and
  parts gating).
- `05_Software/src/libraries/shared/src/tools.test.ts`, `core/src/tools/registry.test.ts` — catalog
  parity and registry behavior.
