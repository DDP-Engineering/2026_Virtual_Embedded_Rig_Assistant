<!--
SPDX-FileCopyrightText: 2026 DDP Engineering
SPDX-License-Identifier: LicenseRef-PolyForm-Noncommercial-1.0.0
-->

# REQ-FUNC-aa99a848 — Stored logins and the credential_get tool

Governs REQ-FUNC-aa99a848, REQ-FUNC-a1e31edc, REQ-FUNC-0ef7d67c, REQ-SEC-b1761fc4, REQ-SEC-47ea29c4,
REQ-DATA-097b3af5, REQ-FUNC-51d211a6, REQ-FUNC-4e161162, REQ-SEC-0bd8f7f3, REQ-UX-4d0fa72e, REQ-FUNC-200209aa,
REQ-FUNC-43ceaadc and REQ-FUNC-25534a7b.

## Behavior

### 1 The login credential

A login is a credential the user stores for the model to sign in to a device, broker, SSH host or web interface. It
has a name, which is its reference (1-64 lowercase letters, digits and dashes, a letter or digit at both ends, the
plugin credential reference rule), a user name, a password, and optionally a host or URL and a note.

It is stored in the CredentialStore under id `login:<ref>` as
`{type: "api_key", key: <password>, env: {username: <user name>, host?: <host>, note?: <note>}}`. An empty host or
note is not stored. At most 64 logins are stored; saving a 65th new reference is INVALID, replacing a stored one is
not. The credential file format is unchanged.

Limits, all without control characters: user name 1-256 characters, password 1-1024, host 0-2048, note 0-1024.

### 2 Desktop

Desktop main owns logins through `LoginCredentialService` (`apps/desktop/src/main/login-credentials.ts`), over the
same `CredentialFile` as the plugin credentials:

- `loginCredentials.list` `{}` -> `{credentials: [{ref, username?, host?, note?, storage, keyUnreadable?}],
  secureStorage}`: the `login:` entries sorted by reference, at most 64. A saved entry that cannot be decrypted on
  this computer is listed by reference with `keyUnreadable: true` and no user name. The password is never returned.
- `loginCredentials.save` `{ref, username, password?, host?, note?, storageConsent?}` -> `{status: "saved" |
  "consent-required"}`. A save without `password` keeps the password of the stored login and replaces user name,
  host and note; without a stored login it is INVALID. Without secure storage and without a choice it returns
  `consent-required` and stores nothing, as for plugin credentials; `storageConsent: false` keeps the login in
  memory for this run.
- `loginCredentials.remove` `{ref}` -> `{}`.
- An invalid request is INVALID and stores nothing; a failed write keeps its error (the credentials-file message) or
  is INTERNAL. A change notifies `settings.changed`.

Settings has a section **Logins** (`logins`), after Web access. It lists each login with its user name, host, note
and storage (or the unreadable marker), each with **Edit** and **Remove**. The form has Name, User name, Password
(an `<input type="password">`), Host or URL and Note, and **Save**. Edit puts name, user name, host and note into the
form, leaves the password empty and says that an empty password keeps the stored one; **Cancel** leaves editing.
The renderer never receives a password.

### 3 Terminal

The terminal command `/logins` and the **Logins** row of `/settings` (profile scope, value `/logins`) open a panel.
It lists the logins (`ref · user name · host`) and **Add login**. A login opens a page with Name (shown, not
editable), User name, Password, Host or URL, Note, **Save**, **Remove** and **Back**; **Add login** opens the same page
with an empty, editable Name row first and no Remove. The password is typed into a
hidden field rendered as dots; it never passes through the composer or the command history. Remove asks for
confirmation. Profile protocol call:

```text
{op: "logins", request: {action: "list"}}                          -> login list (as loginCredentials.list)
{op: "logins", request: {action: "save", login: {ref, username, password?, host?, note?}}} -> login list
{op: "logins", request: {action: "remove", ref}}                   -> login list
```

Desktop saves a terminal login with `storageConsent: false`: encrypted where protected storage is available,
otherwise in memory only, as for plugin credentials entered in the terminal. An edit of a login the user already
stored unprotected (with consent in Settings) keeps it in the file (`storageConsent: true`). A failed save keeps the
typed password on the page.

### 4 CLI

When a CLI session starts, `VERA_LOGIN_PASSWORD_<REF>` with the required `VERA_LOGIN_USERNAME_<REF>` and the
optional `VERA_LOGIN_HOST_<REF>` and `VERA_LOGIN_NOTE_<REF>` become a memory-only `login:<ref>` entry, where `<REF>`
is the reference upper-cased with `-` as `_` (`VERA_LOGIN_PASSWORD_BENCH_PI` is `bench-pi`); only names of
1-64 upper-case letters, digits and `_` after the prefix count. An empty password variable is ignored. A password
without a non-empty user name, a control character in any of the variables, an invalid reference or more than 64
logins is INVALID and the session does not start. The existing `VERA_MQTT_*`, `VERA_WOKWI_TOKEN_*` and
`VERA_CODESYS_*` variables are unchanged.

### 5 The credential_get tool

`credential_get` is a core read tool. It is offered when the host provides stored credentials (Desktop and CLI
sessions), in every permission mode including Read-only, and runs without an approval request. Delegated child
sessions do not receive it. The user can disable it on the workbench Tools page like every built-in tool.

Arguments: `{ref?: <reference>, scope?: "login" | "mqtt" | "wokwi" | "codesys"}`.

- Without `ref`: `{credentials: [{scope, ref, username?, host?, note?}]}` for every readable stored entry of the four
  scopes, or of `scope` when given, in the scope order login, mqtt, wokwi, codesys and by reference. `host` and
  `note` exist only for logins; wokwi tokens have no user name. No password or token is listed. An empty list adds
  `hint`, naming where the user adds logins (Settings > Logins, `/logins` in the terminal, `VERA_LOGIN_*` for the CLI).
- With `ref`: `{scope, ref, username?, password, host?, note?}` for the entry `<scope>:<ref>`, `scope` defaulting to
  `login`. For wokwi the token is the `password`.
- A reference that is not stored fails with "No <scope> credential <ref> is stored." followed by the stored
  references of that scope, or by where the user adds one when there is none.
- Only ids `login:`, `mqtt:`, `wokwi:` and `codesys:` with a valid reference and an `api_key` entry with a key are
  read. Model-provider keys, OAuth sign-in tokens (ChatGPT), web search keys and parts supplier keys are never read.
- Argument repair: a reference is trimmed and lower-cased, `_` becomes `-`, and `mqtt:bench` becomes scope `mqtt`,
  ref `bench` when it names one of the four scopes. Anything else is refused as invalid arguments.

The stdin hand-off to plugin programs (spec REQ-DATA-96d18686 section 1) is unchanged and serves every plugin tier.

## Data / interface

- shared `login-credentials.ts`: `credentialScopeSchema` (`login`, `mqtt`, `wokwi`, `codesys`), `loginCredentialId`,
  `LOGIN_CREDENTIALS_MAX` (64), `loginCredentialSaveSchema`, `loginCredentialListSchema`; `tools.ts` adds
  `credential_get` to the built-in tool names.
- shared `terminal-logins.ts`: `terminalLoginsCall`, part of `terminalCallSchema`.
- core `tools/credential-get.ts`: `credentialGetTool`; `ToolContext.storedCredentials` and
  `SessionServiceHost.storedCredentials` are `Pick<CredentialStore, "list" | "read">`.

## Examples

- Store `login:bench-pi` `{key: "s3cret", env: {username: "pi", host: "192.168.1.40", note: "bench 2"}}` and
  `mqtt:bench` `{key: "pw", env: {username: "probe"}}`. `credential_get {}` returns
  `{credentials: [{scope: "login", ref: "bench-pi", username: "pi", host: "192.168.1.40", note: "bench 2"},
  {scope: "mqtt", ref: "bench", username: "probe"}]}`.
- `credential_get {ref: "bench-pi"}` returns
  `{scope: "login", ref: "bench-pi", username: "pi", password: <the stored password>, host: "192.168.1.40", note: "bench 2"}`.
- `credential_get {ref: "BENCH_PI"}` returns the same; `credential_get {ref: "mqtt:bench"}` returns the broker login.
- `credential_get {ref: "lab"}` fails "No login credential lab is stored. Stored login references: bench-pi."
- Desktop save `{ref: "bench-pi", username: "root"}` keeps `s3cret`, sets the user name `root` and drops host and
  note.

## Acceptance

The verification of each governed requirement passes in its linked test; typecheck, `check:i18n` and `check:help`
pass.

## Assumptions and open decisions

- The CLI variable names extend the existing `VERA_<SCOPE>_PASSWORD_<REF>` pattern (task ruling).
- Delegated child sessions keep their current tool set without `credential_get` (task ruling).
