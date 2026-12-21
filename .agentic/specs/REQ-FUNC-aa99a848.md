<!--
SPDX-FileCopyrightText: 2026 DDP Engineering
SPDX-License-Identifier: LicenseRef-PolyForm-Noncommercial-1.0.0
-->

# REQ-FUNC-aa99a848 — The credential_get tool

**Retired 2026-12-21** (TASK-abd2880c): `credential_get` was removed at the user's request. Stored plugin credentials
reach only an approved run of the plugin program that declares them (spec REQ-DATA-96d18686 section 1). The text
below describes the removed tool.

Governed REQ-FUNC-aa99a848, REQ-FUNC-a1e31edc, REQ-FUNC-0ef7d67c, REQ-SEC-b1761fc4 and REQ-SEC-47ea29c4.

Stored logins (`login:<ref>`, Settings > Logins, `/logins`, `VERA_LOGIN_*`) were removed on 2026-12-20
(TASK-6b91b3d8); their requirements REQ-DATA-097b3af5, REQ-FUNC-51d211a6, REQ-FUNC-4e161162, REQ-SEC-0bd8f7f3,
REQ-UX-4d0fa72e, REQ-FUNC-200209aa, REQ-FUNC-43ceaadc and REQ-FUNC-25534a7b are retired. Logins for SSH, web
interfaces and similar come from the user in chat or from files. `login:` entries saved before stay in the
credential file untouched; nothing reads them.

## Behavior

`credential_get` is a core read tool. It is offered when the host provides stored credentials (Desktop and CLI
sessions), in every permission mode including Read-only, and runs without an approval request. Delegated child
sessions do not receive it. The user can disable it on the workbench Tools page like every built-in tool.

Arguments: `{ref?: <reference>, scope?: "mqtt" | "wokwi" | "codesys"}`.

- Without `ref`: `{credentials: [{scope, ref, username?}]}` for every readable stored entry of the three scopes, or
  of `scope` when given, in the scope order mqtt, wokwi, codesys and by reference. Wokwi tokens have no user name. No password or token is
  listed. An empty list adds `hint`: plugin credentials are set in each plugin's settings.
- With `ref`: `{scope, ref, username?, password}` for the entry `<scope>:<ref>`. The scope is required, given as
  `scope` or as a `<scope>:` prefix of the reference. For wokwi the token is the `password`.
- A reference without a scope, or a scope that is not one of the three, is refused as invalid arguments naming
  `mqtt`, `wokwi` and `codesys`.
- A reference that is not stored fails with "No <scope> credential <ref> is stored." followed by the stored
  references of that scope, or by where the user adds one when there is none.
- Only ids `mqtt:`, `wokwi:` and `codesys:` with a valid reference and an `api_key` entry with a key are read. Stored
  logins, model-provider keys, OAuth sign-in tokens (ChatGPT), web search keys and parts supplier keys are never
  read.
- Argument repair: a reference is trimmed and lower-cased, `_` becomes `-`, and `mqtt:bench` becomes scope `mqtt`,
  ref `bench` when it names one of the three scopes. Anything else is refused as invalid arguments.

The stdin hand-off to plugin programs (spec REQ-DATA-96d18686 section 1) is unchanged and serves every plugin tier.

## Data / interface

- shared `plugin-credentials.ts`: `pluginCredentialScopeSchema` (`mqtt`, `wokwi`, `codesys`) is the tool's scope;
  `tools.ts` lists `credential_get` among the built-in tool names.
- core `tools/credential-get.ts`: `credentialGetTool`; `ToolContext.storedCredentials` and
  `SessionServiceHost.storedCredentials` are `Pick<CredentialStore, "list" | "read">`.

## Examples

- Store `mqtt:bench` `{key: "pw", env: {username: "probe"}}` and `wokwi:ci` `{key: "tok"}`. `credential_get {}`
  returns `{credentials: [{scope: "mqtt", ref: "bench", username: "probe"}, {scope: "wokwi", ref: "ci"}]}`.
- `credential_get {scope: "mqtt", ref: "bench"}` and `credential_get {ref: "MQTT:BENCH"}` return
  `{scope: "mqtt", ref: "bench", username: "probe", password: "pw"}`.
- `credential_get {ref: "bench"}` and `credential_get {scope: "login", ref: "bench-pi"}` are refused as invalid
  arguments naming mqtt, wokwi and codesys.
- `credential_get {scope: "mqtt", ref: "lab"}` fails "No mqtt credential lab is stored. Stored mqtt references: bench."

## Acceptance

The verification of each governed requirement passes in its linked test; typecheck, `check:i18n` and `check:help`
pass.

## Assumptions and open decisions

- Delegated child sessions keep their current tool set without `credential_get` (task ruling of TASK-a2f51fcb).
- With a reference the scope is required (TASK-6b91b3d8 RULING-002).
