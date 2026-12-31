# Application data and settings contract

## Data and API
Schema version 1 holds installationId UUID, language system/en/ro/de/fr, theme system/light/dark or one of the named palettes (soft-crt, ivory-terminal, sage-terminal, dos-classic, cobalt-89, program-desk-92, field-console, silverline-light, silverline-dark, glacier, night-orbit),
textScale 0.75/0.875/1/1.125/1.25/1.5, chatFontSize/codeFontSize 10/12/14/16/20/24 (default 14), defaultModel nullable validated providerId/modelId reference, providers {openai:{model?},chatgpt?,custom:[at most 100 non-secret endpoint configurations]}, updates {mode off/notify/download, channel latest/beta; default notify/latest},
recentWorkbenches {folder,id,name,lastOpened,pinned?} entries kept until explicitly removed (no count limit). Further optional fields: shell, interactiveBrowser, partsSearch, keyboardShortcuts, dictationRecordingMode and plugins {index?,proxy?,catalog?,channel?,kit?}; their owning component pages describe them. Optional `advanced` (an unvalidated map of Advanced values; saves are validated per key against the shared registry, null clears) and `showAdvanced` are absent by default. Provider writes use strict providers.save/remove channels and the main credential store; see [provider contract](REQ-SEC-fe4d5c4c.md). The general settings patch excludes providers. defaultModel accepts null or a validated model reference, split at the first slash. Recent folder existence is derived at read time; workbench lifecycle owns order and removal: opening a listed workbench updates it in place, a new one goes first, and a move swaps it with its nearest neighbour of the same pinned state (TASK-c99ca08c). Optional sessionOrder maps a workbench id to the session ids in the order the user arranged; only the internal service patch writes it (the public settings patch rejects it), and main applies it to session.list.
Settings hold no `privacy` block; loading drops a stored one and a patch carrying one is invalid.
Optional strict dictation preferences hold a nullable model id and a supported spoken-language code or `auto`. Dedicated dictation IPC verifies model selection and applies internal partial settings updates. With the preference absent, automatic spoken language and no model selection apply.
Required strict `notifications` holds `turnCompletion` (`never`, `background`, or `always`), booleans
`approvalRequests` and `questionRequests`, plus optional `sound` (`off`, a bundled Classic ID, or an
imported `local:` ID followed by the clip’s 64 lowercase hexadecimal SHA-256 digits). The selected
ID is stored in settings. Imported PCM WAV files are copied into the active profile’s
`notification-sounds/` directory.
Defaults are `background`, `true`, `true` and `off`. The general
settings patch accepts each field independently and merges it with the saved preferences. Changes emit a field-less settings change.
The defaults are system language/theme, scale 1. Mutable patches omit installationId/schemaVersion.
Strict patches reject unknown/immutable fields, including secret-bearing provider keys. The stored settings schema is strict too: an unknown key makes the file invalid. Nested patches merge, other values replace.
app.settings.get({}) and app.settings.update(patch) return {settings}. Settings are never read-only.
No-op patches return the snapshot without writing or emitting. Successful changed saves emit
settings.changed after persistence. Updates after shutdown reject DENIED; malformed patches reject INVALID.

## Web access preferences

The current schema requires webAccess {enabled:boolean, provider:exa|tavily|brave, authentication:anonymous|api-key}, default enabled anonymous Exa; Brave requires API-key mode. General app.settings.update rejects this authority field; dedicated web.access.save/removeKey serialize persistence alongside credentials. web.access.get returns preferences/keys:{exa,tavily,brave}/secureStorage, each key metadata containing only keyConfigured/storage. Test/remove require provider id; test results identify that provider. Keys use isolated web:<provider> slots with existing security/consent. Removing the active Brave key disables access; other providers select anonymous. No migration or compatibility branch is introduced.

## Persistence and recovery
PathProvider provides userData/settings/logs; Clock supplies Date and asynchronous retry delay.
FileAccess supplies optional UTF-8 read (absence only) and atomic write.
The only valid schemaVersion is 1; the development compatibility policy never increments it.
A file that is not valid is repaired at load: text that is not JSON gives the defaults, unknown keys are
dropped, a top-level setting with an invalid value takes its default and any other schemaVersion becomes 1.
The file as found is kept as `settings.json.damaged` and the repaired settings replace it. A file that
cannot be read makes load reject: the desktop logs app.startup.failed and exits, and the CLI run fails.
There are no migrations or read-only mode.
Updates serialize, merge against the latest successful state, and recover the queue after failures.
A failed save changes neither the current state nor events. Shutdown denies new updates and drains
accepted work. First load completes before renderer creation.
Host atomic writes use exclusive UUID temporary files in the same directory, flush and close,
then rename; EPERM/EBUSY/EACCES retries use 20 asynchronous waits of 10 ms, then cleanup.
The previous target is never deleted before rename. Settings objects returned to callers are detached.

## Host paths and logs
A regular vera.portable marker beside process.execPath selects the executable directory/data
before app.whenReady and the instance lock. Desktop portable selection takes priority over explicit
user-data-dir. A terminal with an explicit --data selects that profile even with a portable marker. Without a marker an explicit user-data-dir is used for isolated tests.
The selected portable or explicit override directory is created recursively before Electron setPath,
app readiness and the instance lock. Existing contents are preserved; real creation errors propagate
without falling back to installed or override storage. Installed mode uses Electron userData
without an override or eager directory creation. App metadata reports the same marker decision.
Logger writes timestamp (ISO UTC), level (debug/info/warn/error), message and optional data.
UTC dates determine filenames; a serialized asynchronous queue preserves order and retains the
newest matching vera-YYYY-MM-DD.log files up to the resolved Log retention (default seven,
REQ-FUNC-4a030008); nothing is pruned while the retention cannot be read yet. Other files remain. flush exposes I/O failures
and the queue recovers for later entries; host error logging cannot crash IPC.
Log content is written as given; JSON syntax stays intact. `logFailureDetails` records a failure's name, code, HTTP
status and the first line of its message as written (URLs and credentials included), cut to 512 characters,
and its cause alike; no stack, and no message when the failure carries an HTTP status (REQ-FUNC-85cdd296).

## Acceptance
Unit tests cover defaults/UUIDs, invalid and other-version files, interrupted rename/retry exhaustion,
strict patches, concurrent updates and shutdown, portable selection,
log rotation/levels. Native Electron update-to-dark survives restart on both
Windows and Ubuntu; mock settings preserve the same shape and event semantics.
UI and credential/provider configuration are routed through their current component pages. [LLM gateway](REQ-FUNC-05ee1ae5.md) owns model requests; update execution has its own seam.
