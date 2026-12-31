# Plugin configuration and credentials

## Routing

Select for declared parameters (`settings`), the plugin page's Configuration section and Needs
configuration, plugin credentials (the `credentials` declaration, the stdin hand-off, the MQTT, Wokwi
and CODESYS forms, the CLI environment variables) and the SSH agent socket. Start at shared `plugin-settings.ts` and
`plugin-credentials.ts`, core `plugins/configuration.ts`, desktop `main/plugin-credentials.ts` and renderer
`plugin-configuration.tsx`. [Plugin program tools and approvals](plugins-program-tools.md) owns the
run_program prepare and apply steps that read a credential; [Plugins page and Runs tab](plugins-ui.md)
owns the status block that shows Needs configuration. [Plugins](plugins.md) is the index of the plugin pages.

## Purpose and boundaries

The profile terminal command `/plugins configure <id>` resolves settings from the verified plugin in the bound workbench. It lists parameter states and collects secret entries in a hidden panel outside the composer. The host checks the package hash and declaration before saving via PluginCredentialService or PartsAccessService. The credential file holds the entry encrypted when protected storage is available and marked unprotected otherwise.

Plugin credentials (spec REQ-DATA-96d18686 §1): a program that declares `credentials {option, scope}` (scope `mqtt`,
`wokwi` or `codesys`) receives the stored credential `<scope>:<ref>` a call names with `option`, as one JSON line on stdin,
whatever the plugin's tier. No agent tool returns them ([agent tools](agent-tools.md)).
Prepare refuses a host without `ProgramHost.credentials`, a repeated option, an invalid
reference or a credential that is not stored; apply loads the enabled plugins again (a disabled plugin is undeclared and
nothing is read), reads the credential and passes it as `RunRequest.input`; a not-stored message names the plugin's
Configuration on the Plugins page and the CLI variable. Desktop main stores the credentials through one
`PluginCredentialService(scope)` (`apps/desktop/src/main/plugin-credentials.ts`) behind the IPC channels
`pluginCredentials.list|save|remove {scope, ...}`: the MQTT credentials form (scope `mqtt`: reference, optional
username, password), the Wokwi tokens form (scope `wokwi`: reference and token, no username) and the CODESYS device
users form (scope `codesys`: reference, required username, password), all rendered by
`renderer/components/plugin-credentials.tsx` inside the
Configuration section of mqtt-tools, wokwi and codesys (with Replace, which puts a stored reference into the form); each list
returns only its own scope's references and storage. The CLI (`apps/cli/src/plugin-credentials-env.ts`) takes `VERA_MQTT_PASSWORD_<REF>`/`VERA_MQTT_USERNAME_<REF>`,
`VERA_WOKWI_TOKEN_<REF>` and `VERA_CODESYS_PASSWORD_<REF>` with the required `VERA_CODESYS_USERNAME_<REF>` into
memory-only entries. Both hosts carry the MQTT or CODESYS username in the approved helper input.
Schemas live in `shared/src/plugin-credentials.ts`. Neither changes a program's environment; only the wokwi helper
itself puts the token into the one wokwi-cli child it starts.

Declared parameters (REQ-DATA-af8807e1, REQ-FUNC-cbdb46ac, REQ-UX-efe126c0, REQ-UX-05e0ed17): plugin.yaml `settings`
(optional, at most 32; shared `plugin-settings.ts`) names each parameter with a description - `secret` + scope (mqtt,
wokwi, codesys, parts), `workbench-file` + workbench-relative path (`*` = one folder level, dot folders skipped, 64 matches),
optional `format` (`lab-resources` through core `parseRegistry`, `json` parsed) and `optional`, or a read-only `value`.
An invalid entry is a `field` issue. The renderer sends the declarations of the listed issue-free plugins (key =
`installedKey`) to `plugins.configuration`; core `settingStates` (`plugins/configuration.ts`) answers stored with
references (supplier ids for parts) or missing, present/missing/invalid with the first problem through PathGuard
(256 KiB, regular file, not ignored) in the open workbench or unchecked without one, and value. Main reads references
from the three `PluginCredentialService`s and configured supplier keys from `PartsAccessService.get()`; a workbench id
that is not the open one is CONFLICT. `configurationNeeds` (missing secret, missing non-optional file, invalid file)
feeds `programReadiness` (Needs configuration unless a program is unavailable, also before programs are checked) and
the status block's Configuration check "Needs configuration: <names>". `renderer/components/plugin-configuration.tsx` lists each parameter with
its state and embeds `PluginCredentialsPanel` (mqtt, wokwi, codesys) or `PartsAccessPanel` (parts); both forms invalidate
`["plugin-configuration"]` after a change, and Check again re-asks for workbench files.

SSH agent socket: every plugin program gets the user's SSH_AUTH_SOCK with the rest of the user's environment
(REQ-SEC-f5c114de). The manifest's `sshAgent: true` is a declaration only; it gates nothing, and no key or
password passes through VERA.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Declared parameters, Configuration section, Needs configuration | shared `plugin-settings.ts`, `ipc.ts`, core `plugins/configuration.ts`, `resource-registry.ts` (`parseRegistry`), desktop `main/index.ts` (`plugins.configuration`), renderer `plugin-configuration.tsx`, `plugin-credentials.tsx`, `parts-access.tsx`, `plugin-library.ts`, `plugins.tsx`, `mocks/mockApi.ts` | `shared/src/plugin-settings.test.ts`, `core/src/plugins/configuration.test.ts`, `store.test.ts`, `plugin-library.test.ts`, `plugins.test.ts`, `plugin-credentials.test.ts` |

## Key behaviors

- `REQ-DATA-e6b1fa1a` / `REQ-SEC-3f57f781` / `REQ-SEC-9976af2e` / `REQ-FUNC-00c788bb` /
  `REQ-FUNC-ba0396c0` — the credentials declaration, the stdin hand-off for every plugin tier, revocation by disabling,
  unresolvable references, the runner's input.
- `REQ-SEC-1ffb429b` / `REQ-UX-4b90fed2` / `REQ-FUNC-f250eee7` — desktop credential storage and the plugin's Configuration
  form, CLI environment credentials.
