# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

### Added

- Choose the prompt role per session in the composer, and let a delegating agent pick its child's role.
- Add, edit and delete your own prompt roles in Settings → Roles: one Role drop-down shows the selected role's identity and instructions, and Clone copies them; built-in roles stay locked.
- Scheduled tasks: VERA sends a saved prompt in a workbench by itself, once, at an interval or on days.
- Start VERA at sign-in: an option that opens installed VERA in the tray, so that scheduled tasks run after a restart.

### Changed

- Leave FreeCAD out of the Windows offline dependency kit by default, and stop a kit build that reaches GitHub's 2 GiB asset limit.
- codesys 0.1.2, mqtt-tools 0.2.6, wokwi 0.3.1: help, README and skills no longer send the agent to the removed `credential_get`; each program still gets its stored credential on stdin.
- wireshark-tshark 0.13.1: help no longer says the agent can read a login stored in VERA for a remote capture.

### Removed

- The agent's `credential_get` tool, which returned stored MQTT, Wokwi and CODESYS credentials to the model. The plugins still receive them; for any other use, give the login in the chat or name a file. A workbench that turned the tool off shows an unknown-name warning until `credential_get` is removed from `tools.disabled`.

### Fixed

- codesys 0.1.2: the plugin runs again; 0.1.1 refused its own adapter script with `script-modified` because the pinned checksum was not updated.
- Open the last workbench again after VERA quits with its window open, for example from the tray menu.
- Name the provider's address when it cannot be reached, in the chat and in the list of scheduled tasks.
- Keep the maximized window after signing out of Windows while VERA is open or in the tray.
- Give the packages for Windows and Linux VERA's icon instead of Electron's.
- Keep an update of the Linux deb from replacing the AppImage of another program whose terminal started VERA.
- Name DDP Engineering as the company of `vera.exe` and as the publisher in the installed apps of Windows.

## [0.15.0] - 2026-12-21

### Added

- Prefill a new workbench's instructions from AGENTS.md, CLAUDE.md, QWEN.md, GEMINI.md or .github/copilot-instructions.md in the chosen folder, naming the file used.
- Show live model reasoning and the progress of a tool call being written while a reply is still running.
- Set context and output limits for each ticked model of a curated provider, not only its main model.
- Keep the right panel and the transcript working when one of them fails to render, and log the error.
- Say in Files when semantic search is unavailable and how to restore the embedding model.
- Name the scanned pages of a mostly text PDF when the agent reads them, so their missing text is known.
- Review agent memory proposals and manage saved workbench notes in Desktop.
- Clear all saved memory notes and expire pending proposals in the current workbench.
- Open local file links and HTML reports directly from chat.
- Open staged and unstaged patches directly and compare committed Git branches offline.
- Compare two existing commits from local HEAD history offline, excluding uncommitted changes.
- Choose a prompt role per workbench in Edit workbench > Instructions: Core always gives the tool and safety rules, and one of 14 roles (Electronics assistant, System architect, Embedded developer, Tester and others) adds its identity and instructions, with a preview of the resulting system prompt; each session keeps the role of its first request.
- Add Environment context per workbench in Edit workbench > Instructions, on unless the workbench turns it off: a session records this machine's OS, CPU, RAM, folders, Git state and serial ports at its first request and sends them with every request, and each message carries the local date, time and time zone; all of it goes to the chosen model provider.
- Break the latest request down by category in the context dialog, and read and copy the exact system prompt and tool definitions it sent.
- The agent lists and reads the stored MQTT, Wokwi and CODESYS credentials with the new `credential_get` tool, without an approval; logins for SSH, web interfaces and servers come from you in the chat or from files. Plugin programs of every tier, not only official ones, receive the credential they declare.

### Changed

- Ship the app-local Microsoft VC++ runtime 14.52.37029.0 on Windows, replacing 14.51.36247.0.
- Name each setting's unit in its label, as in "Use recommended answers after a timeout (min)"; Interface shows its two settings on one row and Prompt preview uses the WORKBENCH.md font.
- Encrypt saved keys through Electron's asynchronous safeStorage, which Electron 46 keeps; keys saved before still open, and one under a rotated key is sealed again at the next save.
- Update Electron to 45.8.2 (Chromium 156, Node 24.22).
- Update Vite to 8.4.4 with electron-vite 6.0.0 and the React plugin 6.3.1: the desktop builds with Rolldown, in about 0.6 s for the main process.
- Update chokidar to 6.0.1, which watches workbench folders recursively on Windows and macOS, and xmldom to 0.9.12 for office documents and the Wireshark automotive output.
- Update i18next to 27.2.15 and react-i18next to 18.0.4.
- Update esbuild to 0.28.2, pdfkit to 0.21.0, jsdom to 31.3.0 and the better-sqlite3 types to 9.6.0.
- Update TypeScript to 7.1.2, the native compiler: a full typecheck takes about 3 s; the translation check parses through its new API.
- Update lucide-react to 1.94.0; the icons look the same.
- Update Electron to 44.13.3, and Vitest, Tailwind CSS, Playwright Test and electron-builder within their major versions.
- Update patch and minor dependency releases, including React 19.3.1, better-sqlite3 13.2.0, sharp 0.35.6, pdfjs-dist 6.5.438, Transformers.js 4.3.2 and electron-updater 6.8.11.
- Update pi-ai and pi-tui to 1.10.0: fixes for a repeated ChatGPT sign-in, Codex thinking effort and OAuth URL checks, and a faster CLI on long transcripts.
- Update uv, which installs plugin Python environments, to 0.13.17 for its security fixes.
- Tell the model to use workbench memory when it is on, and where to turn it on when it is off.
- Raise the default output limit of LM Studio models and mark the LM Studio API key as optional.
- After two output-limit stops in a row, name Maximum output in the notice; the cut tool call says why.
- Keep documents searchable by keyword when the embedding model is missing or an embedding fails.
- Trim long tool results and command output only by the excess, at whole lines, keeping both ends.
- Size the command output kept for the model from the Tool result size setting.
- Open the first window wide enough that the right panel no longer covers the chat.
- Draw disabled buttons and selects dimmed.
- Keep the message box editable while Stop or a model or mode change settles.
- Start an indexing pass at most 10 s after the first change, even while files keep changing.
- Start faster and do less work per message: lazy Settings, terminal and browser; cached plugins.
- Read less on repeated actions: dictation, `read_doc`, kit wheels, Runs rows, Git view, searches.
- Clarify the 16 Classic sounds and local Cinema WAV imports in Settings help.
- Group the app memory controls under App settings → Data & privacy.
- Align workbench settings across all sections and group the right panel switches in a grid.
- Recreate older `.vera/vera.db` files for the memory schema. This discards stored chat history and indexes.
- Show live Git changes and inline branch or commit comparisons in separate modes beside Chat.
- Prepare the next prompt, model and reasoning level while VERA is replying.
- Group recorded file edits by session turn when their tool call can be linked.
- wokwi 0.3.0, mqtt-tools 0.2.5, codesys 0.1.1: help says the agent can read the stored plugin credential with `credential_get`; plugins get it on stdin.
- wireshark-tshark 0.13.0: `-A` RPCAP credentials ask like any live capture instead of being blocked.
- Move the workbench Memory settings to the end of Edit workbench → Agent and chat and remove the workbench Data & privacy section; App settings → Data & privacy is unchanged.

### Fixed

- Keep keyboard focus on a bookmark button while its change is saved, instead of losing it to the page.
- Show the specific message when a provider key cannot be saved or a workbench database is locked or from another VERA version, instead of a generic error.
- Open a cited line range of a file whose indexing failed or is still pending, instead of refusing it as a stale index.
- Keep non-ASCII command output intact when PowerShell runs in ConstrainedLanguage mode.
- Keep every column and full values of PowerShell tables in command output instead of fitting 120 columns.
- Report a PowerShell command that does not parse as failed instead of exit code 0.
- Run PowerShell commands in a workbench on a network path there, not in the Windows folder.
- Let Python print non-ASCII text in `run_command` instead of failing in the ANSI code page.
- Budget an LM Studio model for the context the server loaded it with, when smaller than the saved one.
- Put the text of queued messages back into the empty message box when Stop withdraws them.
- Link `file:line` references in chat, and stop linking identifiers, numbers, units and versions.
- Show the inline Git comparison of LF files when Git for Windows sets `core.autocrlf=true`.
- Remove the memory proposal card when its turn ends, and say in the status line that VERA waits for its decision.
- Put focus in the message box after Approve, Deny, Save note, Reject, Stop and choosing a session.
- Open the Stop dialog with Escape only from the conversation, not from a picker, field or menu.
- Ask to sign in again when a ChatGPT model has lost its sign-in, instead of an internal error, and mark it unavailable in the model picker.
- Offer the model the memory note limits that saving applies.
- Show the elapsed time and the last lines of output on the card of a running command or program.
- Say on a command or program timeout which limit applied, that background runs suit longer work and that the program may have waited for input.
- Re-enable Run in terminal after input that answered a running command, instead of disabling it for that terminal.
- Keep only the last state of progress redraws, and read CRLF as one line break, in the output the model reads.
- Let the model call a tool it found with `discover_tools` instead of reporting it as unknown.
- Recognise more context-overflow wordings, from llama.cpp and Anthropic among others.
- End a turn after Stop when a tool ignores it, and store each reply with its event in one transaction.
- Bound every program stop on Windows and every quit step, so VERA can always quit and start again.
- Respect the system and global Git line-ending settings, and say when a repository is too large or slow.
- Stop the CLI and the desktop app from undoing each other's settings changes.
- Keep terminal prompt tracking after Ctrl+C and clear a terminal error once the terminal works again.
- End session titles at a word with an ellipsis.
- Exit the CLI cleanly on a second Ctrl+C, a closed terminal or a broken pipe, and when the app goes away.
- Repair plugin installs whose program was deleted, keep a reviewed zip on BUSY, and log untrusted modules.
- Treat a lease of a reused process id as stale, and say when a program's descendants keep running.
- Show a run refused before it started as not started instead of interrupted.
- Mask secrets of 16 characters or more in the CLI as on the desktop, and keep a reply's tail on stream errors.
- Say that the provider cannot be reached when the connection drops during a reply.
- Bound browser proxy waits by silence instead of the whole body, so large page resources load.
- Explain why a chat import is refused, and say when the `@` file picker shows only the first matches.
- Check configuration lists past 64 folders instead of reporting files as missing.
- Name the reason for plugin download failures: an outdated link, no build for this system, or a timeout.
- Show the reason for a failed turn and a failed plugin action in the CLI chat.
- Show sidebar errors above the sessions, and never send the same draft text twice.
- Say "It was not found" instead of an empty operation name for a moved or deleted item.
- Offer the portable Windows ZIP when updating a portable copy of VERA.
- Say a repository with more than 20,000 Git status records is too large instead of "could not be read".
- Limit quitting to about a minute and a half when steps hang, and reopen VERA if it was started again while closing.
- Offer 16,384 output tokens (at most a quarter of the context) for new CLI and custom connections, as for LM Studio.
- Stop reading every enabled plugin three times on each send, and count session messages without loading them.
- End a `run_program` turn on Windows when a timed-out program cannot be stopped, as for commands.
- Start Git reads about 0.3 s faster by reusing the inherited line-ending settings until their file changes.
- Stop re-indexing every keyword-only document on each file save while the embedding model is missing.
- Align the message box and the memory proposal with the chat column instead of spanning a wider area.
- Show the Unstaged, Staged, Changes and Artifacts headings of the Git panel as distinct section bands.
- Put Delete all memory notes on the same row as the note search in Edit workbench → Agent and chat → Memory.
- Say in the plugin credential editor, and on the CLI's error output, when a credential is shorter than 16 characters and so is not masked.
- Start every cut program output, terminal read and Runs preview at a whole line, and keep a log that ends in one long line instead of showing an empty preview; mask the end of a secret that such a cut log starts with.
- Stop pointing a successful run's result to its log when that log is not kept.
- Return non-ASCII text such as `10 µF țintă` intact from Cmd and Git Bash commands on Windows.
- Pass a typed letter that begins a stored secret straight to the terminal, with its colours, when program runs are masked.
- Keep the terminal chat open during a model step with many parallel tool calls, answer an over-long prompt with a message instead of closing the chat, and keep a prompt typed before a model is selected.
- Let Send hold a message while a turn runs with a next-turn model or reasoning level chosen, and send it with that choice when the turn ends.
- Shorten imported chat titles at a word with an ellipsis.
- Describe the output-limit stop correctly in the README: the reply is marked incomplete and Continue finishes it.
- Read the credential file again after a failed read instead of leaving credentials unavailable until restart.
- List new, untracked files under Local changes in the Git panel and open them as added lines; ignored files stay out.
- List every shallower entry before a large folder's contents in `list`, and say when the listing was cut.
- Shorten a single over-long grep match instead of returning no matches, and say how many matches were found and returned.
- On an output-limit stop, tell only the tool call that was being written that it was cut; complete calls are told to run again.
- Mark a tool detail snippet cut at 2,000 characters with the number of characters left out.
- Match `edit` text across mixed CRLF and LF lines, keeping each line's ending.
- Report unknown line counts instead of 0/0 when an edit's diff runs out of time.
- Let `read` continue inside an over-long line, and read a short single-byte text file as text on request.
- Read and edit files that are not UTF-8 as Windows-1252, so `€` and curly quotes arrive intact; citations show them the same way.
- Give `terminal_read` typed commands whole, without the wrap marks the narrow terminal panel inserted.
- Focus the terminal only when it is opened by the user, not on every mount.
- Keep the Runs tab where the user is reading instead of following new output to the bottom.
- Reopen the last workbench and its session after a restart.
- Keep the chat, its search text and open sections, behind Settings, Help and Plugins.
- Keep Send and Stop visible below 1,280 pixels when the right panel is open.
- Keep the transcript at its last line when the right panel opens or closes.
- Confirm a copied message.
- Name the sidebar menu buttons for screen readers.
- Break the New Workbench folder path at folder separators.
- Let the workbench editor fields end under Save, give a long workbench name room to show whole, and put chunk size, overlap and results per search on one row.
- Make Open the default button when an HTML chat link asks for confirmation.
- Import a rewound Claude chat from its surviving branch, and say why a chat cannot be imported.
- Say in Settings that notifications and sounds are not available in the Windows portable build.

### Removed

- Remove privacy masking: the model, documents, Git, run logs, terminals and exports show stored secrets as they are.
- Remove the masking settings: delete the `privacy` block from `settings.json` and from each `.vera/workbench.yaml`.
- Remove the secret refusals: commands, file changes, prompts, memory notes, skills, delegated chats and model tool calls that hold a stored secret run like any other.
- Remove secret redaction from logs, provider errors, events and CLI output; only the diagnostics bundle still replaces stored credential values.
- Remove the short-secret notice of the plugin credential editor and the CLI.
- wireshark-tshark 0.13.0: compact evidence keeps addresses, names, path and filter; it leaves out empty row members.
- wireshark-tshark 0.13.0: captures with embedded decryption secrets are analyzed; media results name path and filter.
- ltspice 1.2.0: results, reports and refusals show titles, option cards, LTspice log lines and paths as written.
- kicad-layout 0.4.0: a failing kicad-cli's message is quoted as kicad-cli wrote it, absolute paths included.
- arduino-cli 0.4.0: results name real paths, and the configuration hash covers the configuration as written.
- circuitpython 0.3.0: settings.toml and secrets.py are inspected, hashed and deployed like any other file.
- wokwi 0.3.0: run output and serial logs are written as wokwi-cli printed them, token included.
- parts-search 0.5.0: supplier answers and errors are returned as the supplier sent them.
- industrial-catalog 0.3.0, electrical-model 0.2.0, power-quality-pfc 0.3.0: http(s) source links are kept as written.
- Remove the local-network block of the web tools: `web_download` and granted Interactive Browser origins reach private, loopback and link-local addresses and local names, and `web_download` sends a `user:password@` of its URL to that host as Basic authentication; `web_read` still fetches through the web provider.
- Remove the credential refusal of URLs: the plugin package index and proxy settings accept a user name and password, arduino-cli 0.4.1 accepts them in `--index-url`, and parts-search 0.5.1 keeps datasheet and product links that carry them.
- Remove the storage choice: without the system's secure encryption, keys, passwords and ChatGPT tokens are saved unencrypted in the profile folder, Settings shows a notice and terminal secret prompts say Unencrypted; replacing a web key in the terminal no longer asks for a confirmation.
- Remove the plugin environment allowlist: plugin programs of every tier get the user's whole environment, like shell commands, without VERA's own state (`VERA`, `VERA_*`, `ELECTRON_*`, `NODE_OPTIONS`); a program whose own variables configure uv gets none of the user's `UV_*`, `PYTHONHOME`, `PYTHONPATH` or `VIRTUAL_ENV`.
- Remove the pattern redaction of logged failures: the daily log keeps an error's first line as written, URLs, tokens and passwords included; the diagnostics bundle still replaces stored credential values, credential-shaped values, values assigned to names such as `password` or `token`, and private folders, also in the log lines it copies.
