# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

### Changed

- An available update shows a banner that opens Settings > Updates; before it was visible only on that page.
- Open Workbench on a folder that is not a workbench yet opens New Workbench with that folder chosen.
- While a turn waits for an approval the composer says so instead of "VERA is working".
- Only values of 16 or more characters count as secrets: a key such as `ollama` no longer blocks saving a provider.
- Commands and terminal tabs get the user's whole environment (tokens, proxies); only VERA's own variables are left out.
- Stop also withdraws the messages still waiting for delivery, so they are not sent with the next prompt.
- Settings > Advanced: Show advanced settings is saved at once and no longer leaves the page unsaved.
- The Files Git view also finds Git through PATH, after the installer's own locations.
- `grep` and `glob` leave out what Git ignores (build output, vendored trees) unless the search names that folder.
- Always allow accepts commands whose `-f`, `-c` or `-e` are ordinary options, such as `openocd -f` and `avrdude -c`.
- The agent can read and search the files `web_download` saved.
- New Workbench and Edit workbench offer the folder's own documents as the row `.` (pattern `*`).
- Send and Approve are green like the other primary actions; the two hint lines under them are gone.
- Leaving Settings returns to the conversation that was open, not to the workbench overview.
- Stop on a session also stops the sessions it delegated to.
- A server address without a path, such as `http://localhost:11434`, gets `/v1` when the connection is saved.

### Fixed

- Bulleted and numbered lists in replies show their bullets and numbers again.
- A citation of one line (`file.c#L17`) is verified and opens like the range `file.c#L17-L17`.
- A file tab shown again loads the file anew when it changed meanwhile, for example after the agent's edit.
- Escape no longer closes the workbench editor while it has unsaved edits.
- New Workbench names the workbench after the folder chosen last, until a name is typed.
- The right panel and its placeholder text no longer show on the start page and in Settings.
- The Files Git view also finds Git for Windows installed for the current user only.
- A new provider's form no longer shows the hint about keeping a saved key.
- A `settings.json` with an unknown or invalid key no longer stops VERA: it is repaired, the original kept.
- A plugin argument with a colon after a folder name (`--fqbn arduino:avr:uno`) is no longer refused on Windows.
- A reply cut by Stop or an error stays in what the model sees, so "continue" goes on from it.
- Streaming no longer copies the whole conversation for every token, which slowed long sessions.
- `write` and `edit` try again when the file is briefly locked and name an open file instead of a raw error.
- Always allow and other workbench saves no longer reload the conversation in the middle of a turn.
- Scrolling up while a reply streams stays where you scrolled; following resumes at the end.
- A file shown beside Chat follows the file while the agent or another program changes it.
- A connection name that is already used says so instead of "The operation conflicts with the current state".
- Deleting a session also deletes the images attached to its messages from `.vera/attachments/`.
- A citation in a reply that is still arriving no longer shows as a warning.
- Enter confirms a recorded keyboard shortcut; Escape in a session rename only cancels the rename.
- A maximized window opens maximized again.
- The Files tree shows files the agent or a command created without a click into the window.
- An Office document that is not indexed says so instead of opening as a hex dump.
- A PDF that is not indexed keeps its page when its tab is shown again.
- Pasting spreadsheet cells into the message box pastes their text, not a picture of them.
- Plugin programs receive the proxy variables and SDK locations (`JAVA_HOME`, `ZEPHYR_BASE`, `IDF_PATH`).
- The renderer no longer registers one event listener per subscription (MaxListeners warning).

## [0.6.0] - 2026-12-03

### Added

- Diagnostic capture in Edit workbench > Advanced: records one workbench's turns, tool calls and runs as a local ZIP.
- Settings > Advanced > Extended logging (off by default) writes structured diagnostic lines to the daily log.
- Keep output of successful runs (on by default) can reduce the log of a run that exits with code 0 to one line.
- The daily log notes each turn and run with its ids, result, duration and exit code, and window or process failures.

### Changed

- A reply cut at the model's output limit stops at once and says it is incomplete; VERA no longer continues it by itself.
- A turn in which the model gives no answer at all (only reasoning or nothing) ends with an error that says so.
- Going to the top of a long session mounts its history in chunks: 2,000 messages in 3.3 s, not up to 4.8 s.

### Fixed

- Text typed while a session reloads (right after a model change) stays in the message box instead of being lost.
- A PDF page that leaves view while it is drawn no longer reports an unhandled error in the window.
