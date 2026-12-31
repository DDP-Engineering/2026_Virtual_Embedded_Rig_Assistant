# Agent tool catalog

## Routing

Select for the list of tools the agent can call, a tool's class, which plugin provides a tool, and
why a tool is or is not offered in a session. Start at
`05_Software/src/libraries/shared/src/tools.ts` (`builtinToolNames`, `delegatedSessionToolNames`), `05_Software/src/libraries/core/src/plugins/tool-modules.ts`
(`loadPluginTools`) and `05_Software/src/libraries/core/src/tools/registry.ts`
(`builtinDefinitions`, `ToolRegistry`); the per-session offering filter is in
`core/src/sessions/service.ts` next to `registry.bind`. Focused test:
`core/src/tools/registry.test.ts`. A single tool's arguments, limits and errors belong to the owner
page named in the catalog; the turn loop that runs the calls is [agent runtime](agent-runtime.md).

## Purpose and boundaries

The default catalog is `builtinToolNames` plus the six delegated-session tools and the seven Desktop browser
tools; a session adds the tools of its loaded plugins and, when the host has workbench memory, `memory_search` and `memory_save`; `ToolRegistry` refuses duplicate names. The registry validates strict zod arguments, runs the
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
| `web_search`, `web_read` | read | core; Web access | [web search](web-search.md) |
| `web_download` | write | core; Web access and a download host | [PDF downloads](pdf-downloads.md) |
| `parts_search` | read | `parts-search` plugin | [parts search](parts-search.md) |
| `run_command` | program | core; hosts with a program host and shell | [plugin program tools](plugins-program-tools.md) |
| `run_program` | program | core; hosts with a program host | [plugin program tools](plugins-program-tools.md) |
| `program_output`, `program_stop` | read | core; hosts with a program host | [plugin program tools](plugins-program-tools.md) |
| `terminal_read` | read | core; hosts with user terminals | [terminals](terminals.md) |
| `memory_search`, `memory_save` | session | core; hosts with workbench memory, not in a review or a delegated child; `memory_save` not in Read-only | [sessions](sessions.md) |
| `plugin_validate` | read | core; hosts with the plugin builder | [plugin builder](plugins-builder.md) |
| `plugin_install` | program | core; hosts with the plugin builder | [plugin builder](plugins-builder.md) |
| `apply_candidate` | write | `kicad-layout` or `freecad` plugin | [official PCB plugins](official-plugins-pcb.md), [mechanical](official-plugins-mechanical.md) |
| `electrical_model` | read | `electrical-model` plugin | [electrical model](electrical-model.md) |
| `electrical_model_change` | write | `electrical-model` plugin | [electrical model](electrical-model.md) |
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

Each plugin declares its tools in `plugin.yaml` (`tools.module`, `tools.names`) and exports them from that
module; a plugin tool cannot take the name of a core, delegated-session, browser or memory tool. The workbench
editor lists the `builtinToolNames` catalog with enable checkboxes, `view_image` only when the selected model
accepts images; plugin tools have their checkboxes in the plugin capabilities.

## Invariants

- A tool is offered only when all of these hold:
  - its name is not in the workbench `tools.disabled`;
  - Web access is on for `web_search`, `web_read` and `web_download`, and the selected web provider
    reads pages for `web_read` (Brave Search does not);
  - `parts_search` additionally needs Web access, the loaded `parts-search` plugin and at least one
    enabled supplier;
  - the session is not Read-only for `write`-class tools and `run_command`;
  - the host composes the capability the tool needs (downloads, parts, help, terminals,
    plugin builder, program host, shell, interactive questions, artifacts);
  - for a plugin tool, the plugin is enabled, the plugins it `requires` are loaded and its package is
    verified against the official catalog (`loadPluginTools`); `wireshark_dumpcap*` additionally needs the
    official `wireshark-dumpcap` plugin and a program host;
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

## Stored credentials

No agent tool returns a stored credential. Plugin credentials (`mqtt`, `wokwi`, `codesys`) reach only the approved run
of the plugin program that declares them, on stdin ([plugin configuration](plugins-configuration.md)).
VERA has no stored logins. SSH, web interface and server logins come from the user in chat or
from files.

## Files

- `05_Software/src/libraries/shared/src/tools.ts` — built-in and delegated-session tool names.
- `05_Software/src/libraries/core/src/tools/registry.ts` — definitions, offering for delegated
  contexts, argument validation and result capping.
- `05_Software/src/libraries/core/src/tools/browser.ts` and `tools/delegated-sessions.ts` — browser
  and delegated-session tool definitions.
- `05_Software/src/libraries/core/src/sessions/service.ts` — per-session offering filter.
- `05_Software/src/apps/desktop/src/main/sessions.ts` — Desktop `disabledTools` (workbench, web and
  parts gating).
- `05_Software/src/libraries/core/src/plugins/tool-modules.ts` — loading and trust of plugin tool modules.
- `05_Software/src/libraries/core/src/tools/registry.test.ts` — catalog parity and registry behavior.
