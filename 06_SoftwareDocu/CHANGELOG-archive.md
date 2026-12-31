# Changelog archive

Releases older than the latest one, moved here by `02_Tools/release/set-version.mjs`, newest first.
The current changelog is `CHANGELOG.md` in the repository root.

## [0.16.1] - 2026-12-28

### Changed

- `set-version` writes the new version into the README badge and Status section.
- The offline guide and help page name the AppImage's FUSE 2 need, the real kit size and the `vera-cli` command.
- `vera-cli run` ends with exit code 1 when it denied a request for lack of `--approve` and of a terminal.

### Fixed

- Desktop `web_download` follows HTTPS redirects instead of ending with "Redirect was cancelled".
- Stop puts a withdrawn queued message back into the message box also when a newer draft is there.
- The Linux deb declares `libasound2` and `libgbm1`, which the binary needs to start.
- The README names the current version, Electron 45 and `vera-cli`.
- A document whose file was saved again with the same content stays findable in document search.
- On Windows, document patterns and the search path filter ignore letter case, like glob and grep.
- A dependency kit without a readable `kit.json` fails the wheel check instead of passing it.

## [0.16.0] - 2026-12-26

### Added

- Choose the prompt role per session in the composer, and let a delegating agent pick its child's role.
- Add, edit and delete your own prompt roles in Settings → Roles: one Role drop-down shows the selected role's identity and instructions, and Clone copies them; built-in roles stay locked.
- Scheduled tasks: VERA sends a saved prompt in a workbench by itself, once, at an interval or on days.
- Start VERA at sign-in: an option that opens installed VERA in the tray, so that scheduled tasks run after a restart.
- Branch a session from one of your messages or after a reply; the original and the files stay as they are.

### Changed

- Open very long sessions faster.
- Leave FreeCAD out of the Windows offline dependency kit by default, and stop a kit build that reaches GitHub's 2 GiB asset limit.
- Include sigrok in the offline dependency kits; its package can be downloaded now.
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
- Quit VERA also when the installation of a downloaded update fails; it stayed open without its services.
- Name DDP Engineering as the company of `vera.exe` and as the publisher in the installed apps of Windows.
- Show a changed plugin at once on the Plugins page; a list still loading could bring back its old state.
- Offer the model `load_skill` and `run_program` from the first request; it used shell commands in their place.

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

## [0.14.0] - 2026-12-16

### Added

- Choose from 16 classic notification sounds or import local WAV clips into Cinema.

### Changed

- Simplify the Bypass confirmation and show technical details on demand.
- Offer the alternate tab opening mode in the Files context menu.
- Group sources and compact the conversation list in Import chats.
- Update the Interactive Browser, Electron, and the release build toolchain, including browser security fixes.

## [0.13.0] - 2026-12-14

### Added

- Choose separate tabs or a reusable preview when opening files, with a workbench override.
- Opt in to suggested next steps for new chats, with a workbench override and an inline suggestion you can insert with Tab.
- Keep the computer awake while VERA is running and allow the display to turn off.
- Optionally keep VERA running in the system tray when closing its window on Windows or Linux.
- Import local Claude Code and Codex chats into a selected workbench from Settings.

### Changed

- Group appearance preferences into Interface, Tabs and chat, and Text size.
- Combine Changes and Artifacts and show Files, Changes and artifacts, Plan and Terminal by default.
- Delete the `interface.right_panel_tabs` entry in `.vera/workbench.yaml` if it contains `artifacts`.

## [0.12.1] - 2026-12-13

### Added

- Keep reviewed evaluator scores by release and compare them with the original and previous measurements.
- Measure interactive terminal responsiveness, navigation and streaming offline on Windows and Linux.

### Changed

- Load long Desktop conversations faster and keep navigation responsive while older messages appear.

### Fixed

- Keep Ctrl+Home at the first message while Desktop loads older messages in a long conversation.
- Update cross-spawn and ws to address security advisories in runtime dependencies.

## [0.12.0] - 2026-12-12

### Added

- Configure web search, manage masked API keys and set browser access in terminal settings.
- Browse release notes and hotkeys, scroll chats, reload resources and import VERA JSON in the terminal.
- Inspect context, compact session history and export local Markdown or JSON transcripts from the terminal.
- Configure providers and switch workbenches, create, resume, rename and archive sessions from the terminal.
- Review, install, trust and configure plugins and set up their programs in the interactive terminal.

- Browse, inspect, enable and disable plugins, tools and skills in the terminal's active workbench.

- Customize the terminal status line by profile, workbench or session and inspect context and recorded usage with `/status`.

- Profile terminals can edit scoped settings, model and permission defaults, and session permissions.

- Find terminal commands as you type a slash and the first letters of their names.
- Select terminal session models and reasoning, inspect tools, and answer approvals and questions from the keyboard.

- Terminal chat supports browser sign-in with a ChatGPT subscription on Windows and Linux.

- Terminal chat keeps follow-up messages in one workbench session and supports cancelling an active turn.

- The CLI opens an interactive offline terminal preview with `chat` on Windows and Linux.

### Changed

- Hide Desktop-only options in both terminal settings menus and remove the Ctrl+C hint from the chat footer.

- Split shared terminal preferences in `/settings` from scoped `/advanced` controls and honor profile language on startup.

- Toggle workbench tools directly with Space in the terminal's `/tools` checklist.
- Label terminal command results, separate open panels and indent plugin review fields.
- Show only `/exit` in terminal help and suggestions while accepting `/quit` as an alias.

- Terminal workbench chat uses the Desktop profile, saved provider connections, credentials, tools, plugins and skills.

- Usage and Limits gives the model name more room and keeps the turn and tool counters compact.

### Fixed

- Terminal menus handle extended Space, ignore repeated confirmations and keep Web access input on arrow keys.
- Terminal menus move one row per arrow press on terminals that also report key releases.

## [0.11.0] - 2026-12-11

### Added

- Windows and Linux desktop packages include the headless VERA command-line tool.

### Changed

- Session rows omit dates, and the sidebar fits more sessions and workbenches.
- Files can refresh a filename search after an external change.
- Large folders open with less work per file.
- Chat looks up a file mention once typing pauses.

### Fixed

- Workbench creation detects folders containing only CSV or TSV files.
- Indexing settings explain invalid chunk overlap before a workbench is created.
- renode 0.3.2: A brief Windows file lock no longer drops the simulation checkpoint needed after a stop.

## [0.10.0] - 2026-12-10

### Added

- Usage and Limits shows the last observed OpenAI API request and token rate limits.
- Usage and Limits shows MiniMax M Plan usage and reset times for both quota windows.

### Changed

- The chat context ring opens Usage and Limits, with recorded session tokens and a ChatGPT usage link.
- Usage and Limits puts the model first and fits more statistics without scrolling.
- The right panel defaults to Files when switching workbenches, if the tab is enabled.

### Fixed

- Typing stays responsive while several sessions with long tool histories run in parallel.

## [0.9.0] - 2026-12-09

### Added

- Glacier and Night Orbit add light teal and dark violet themes with matching terminal palettes.
- Silverline Light and Silverline Dark add two black-and-white TV-inspired themes.
- Field Console adds an olive frame and a green phosphor desktop and terminal palette.
- DOS Classic, Cobalt ’89 and Program Desk ’92 add three retro desktop and terminal palettes.
- Ivory Terminal and Sage Terminal add two light retro palettes, with a compact theme selector.
- Soft CRT brings a muted green retro palette to the interface and terminal.
- The performance evaluator can measure typing latency while replies stream in long sessions.

### Changed

- Interface language and theme share one row in Appearance when space allows.
- Update mode, channel and Check now share a row when space allows.
- Minimal chat shows only an expandable Error indicator for failed commands.

### Fixed

- The chat context indicator shows the input budget used, with total window usage still available in details.
- Diagnostic summaries separate tool errors, process exits, timeouts, global errors and approval outcomes.
- Diagnostic ZIP export can select or clear all excerpts and accepts the full selection.
- Refreshing workbench plugins detects file changes made during an earlier scan.

## [0.8.0] - 2026-12-08

### Changed

- The main Help button opens one reusable tab alongside Chat.
- Diagnostic exports include timestamped context usage and compaction.
- VERA asks the agent to verify edits and report what it checked.
- Edit workbench > Advanced can change how much of WORKBENCH.md is sent to the model.
- The agent starts with a compact tool set and discovers other authorized tools when needed.
- Document search and reads give the agent citations ready to copy.
- The agent explains missing values, requested estimates and conflicting sources.
- VERA asks the agent to leave conflicts unresolved unless the evidence establishes which source applies.
- VERA asks the agent to stop searching once the applicable workbench evidence answers the question.
- VERA asks the agent to verify that cited passages support the requested device, revision and conditions.

### Fixed

- Notification and privacy controls sit beside their labels and wrap when space is limited.
- Git status reads linked worktrees with per-worktree configuration enabled.
- OpenAI reasoning models retain encrypted reasoning across requests in the same session.
- Diagnostic capture aligns its start controls and the run list in its export.
- VERA repairs repeated Markdown heading markers in chat citations backed by a document tool.
- VERA asks the agent to copy and verify complete document citations from tool results.

## [0.7.0] - 2026-12-05

### Added

- Chat shows elapsed wait time until the first reply fragment or tool activity.
- Official plugin tools load from verified packages when enabled in the workbench.
- electrical-model 0.1.0: Install and enable the electrical model and its tools as a plugin.
- industrial-catalog 0.2.3: The catalog tools ship in the plugin and require electrical-model.
- electrical-network 0.3.2: The network tools ship in the plugin and require electrical-model.
- protection-coordination 0.2.1: The protection tools ship in the plugin and require electrical-model.
- motor-drives 0.3.1: The drive tools ship in the plugin and require electrical-model.
- power-quality-pfc 0.2.2: The PFC tools ship in the plugin and require electrical-model.
- lighting-design 0.2.2: The lighting tools ship in the plugin and require electrical-model.
- kicad-layout 0.3.3: The plugin ships its own candidate application tool.
- freecad 0.3.2: The plugin ships its own candidate application tool.
- parts-search 0.4.3: The supplier tools and adapters ship in the plugin.
- wireshark-tshark 0.12.2: The analysis tools ship in the plugin.
- wireshark-dumpcap 0.3.2: The capture tools ship in the plugin.
- hil-testing 0.2.5: Plan preparation and execution ship in the plugin.

### Changed

- Use VERA dialogs and explicit Save and Cancel for Dictation, Skills, delegated Full Access and the plugin catalog.
- Use snake_case keys in `.vera/workbench.yaml`. Delete and recreate files with camelCase keys or rename them by hand.
- Run on chat code blocks reuses the active compatible terminal when its prompt is empty.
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

- Plugin checks can run during another plugin's install, and interrupted dependency downloads can resume.
- Automatically allowed plugin commands start faster with large files and can read logs that are still growing.
- Sending a chat message resumes following the conversation after scrolling up.
- Stop confirms command and child-process termination in restricted PowerShell on Windows.
- Catalog review checks only the target package, and program lookup verifies only matching packages.
- Terminal updates react to new output and transfer only the appended text when history matches.
- Hybrid search lets a slow local model finish warming up after it returns keyword results.
- Repeated Files searches reuse verified document bounds until the source or index changes.
- Hidden and closed PDF tabs release their document data and keep the last viewed page while open.
- OpenAI API and ChatGPT context budgets use model-specific output limits when available.
- Opening Keyboard shortcuts from an edited workbench confirms once and preserves the draft on cancel.
- Chat streams reply text promptly when saved credentials do not match the incoming text.
- Startup and update failures record the available diagnostic cause in the log.
- Settings save errors are visible only on the page that submitted the save.
- Approval cards omit the action to switch to Auto-edit when Auto-edit is already active.
- The output-limit notice offers to continue the reply without referring to a provider setting.
- Document chunking favors line breaks over spaces so PDF table rows can stay together.
- The Raspberry Pi test fixture skips SSH cleanly when no Linux target is configured.
- A prompt rejected before reaching the model no longer blocks later messages in the same chat.
- A deferred update offers to quit without installing it while a turn is active.
- Plugin dependency installation shows its current stage and can be cancelled.
- A temporary ChatGPT model-list error can reuse the same account's recently cached models.
- VERA reclaims unused managed dependencies after uninstalling a plugin and closing the app.
- Provider setup identifies invalid server addresses and output budgets, and CLI reports unreadable key files.
- The workbench default model is selected from the available models.
- Leaving Help or Plugins returns to the conversation or workbench editor.
- The session sidebar follows the active session and parent deletion explains dependencies.
- An open workbench restores a missing lock on the next write while it still holds the guard.
- Git status supports linked worktrees and shows a partial list when changes exceed the display limit.
- Files shows Git status, comparisons, and history when the workbench is inside a registered submodule.
- Find in an unindexed PDF searches its embedded text and indicates when OCR is required.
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

## [0.5.0] - 2026-12-02

### Added

- A reply cut at the model's output limit goes on by itself up to two times before the turn offers Continue.
- battery-simulation 0.2.0: a duty cycle that repeats (wake, burst, sleep for weeks) is written once as a group `{repeat, steps}` after its lead-in steps, up to 2000 steps in all.
- photovoltaic-design 0.2.0: the AC and DC energy per calendar month, with their daily means, so "how much in December" is read from the result.
- motor-drives 0.3.0: a request may name the starting `method` the user chose (for example a VFD); that method is proposed and its assembly sized, while every method is still compared.
- plc-engineering 0.1.1 and plc-testing 0.1.1: hand-written Structured Text in a folder is checked by `plc-tool check` and tested by `plc-test-tool` without a design run; the parser and the simulator read enumerations, several names per declaration, TP, TOF, R_TRIG and F_TRIG.
- A link in a message to a file of the workbench is clickable: a document opens in its default application, any other file (an STL, a FreeCAD model, a source file) is shown selected in its folder; its right-click menu has the Files actions (Attach, Open in, Show in Explorer, Copy, Properties).
- ltspice 1.1.0: `ltspice-tool part --name LT8609` gives a library part's model file, its pins in netlist order and the component values of LTspice's example schematic for it, and the `crossing` measurement of ngspice runs on LTspice too, so one request still runs on both engines.
- ngspice 0.4.0: the `crossing` measurement gives the frequency or time where a signal passes a level, such as a filter's -3 dB corner, a 10-90 % rise time or the moment a threshold is reached.
- micropython 0.4.0: `flash-uf2` puts MicroPython, CircuitPython or any UF2 firmware on a Raspberry Pi Pico (RP2040/RP2350) without the BOOTSEL button, checks the image is for the board's chip and reports the new port; circuitpython 0.2.3 points to it for installing CircuitPython.
- platformio 0.3.0: uploads to an ESP32 over its serial port with esptool (`platformio-upload upload --port COM5`); espressif32 6.13.0 with the Arduino framework is verified on a real board.
- platformio 0.3.0: `test-device --port` runs a Unity suite on an ESP32 and gives the verdict per case; `size` shows a build's flash and RAM per library and what changed against another build; `boards` lists the installed platforms' boards; Unity's own build script no longer needs an approval.
- micropython 0.3.0: the agent puts MicroPython on an ESP32 with esptool (skill `micropython-install`, with recovery of a board that no longer answers).
- micropython 0.3.0: `deploy-files` puts a whole project on the board with one approval and leaves identical files alone; `install-package` installs a micropython-lib package and its dependencies, checked against the package index before the board is touched; `remove-file` removes a file or an empty folder.
- micropython 0.3.0: `run-file` and `capture-output` show the board's output while they run, and `identify` reports CPU frequency, flash size and heap; the ESP32 pack offers MicroPython.
- hil-testing 0.2.4: the `micropython.run` step runs a MicroPython test script as part of a HIL plan, and a plan whose steps never flash or read an image needs no firmware.
- Offline dependency kits per pack: `vera catalog kit --pack arduino,esp32` builds a kit with only those packs' plugins and the plugins they require (their program downloads, Python packages and Python, not what a program downloads later), and `plugins.kit` takes a list of up to eight kit folders.
- esp32-idf 0.2.0: `idf-decode` names the functions and source lines of an ESP32 panic in a serial log, Xtensa or RISC-V, with the addr2line of the ELF's architecture and without approval, and says when the log came from another build.
- esp32-idf 0.2.0: `create-project`, `create-component` and `merge-bin` run without approval and `add-dependency` asks as a device read; the skills compare two builds with `size --diff`, read a saved core dump with `coredump-info --core` and prepare a merged image for a HIL plan.
- A plugin program can be optional: a missing one (esp32-idf's Xtensa or RISC-V addr2line) leaves the plugin ready and its row says Optional.
- serial-monitor 0.3.3: `serial capture --save FILE` also writes the capture to a workbench file, so a decoder can read it without a shell copy.
- arduino-cli 0.3.3: `arduino-tool decode` names the functions and sketch lines of a crash's addresses (an ESP32 panic's PC and backtrace in a serial log) with the build's own addr2line, offline and without approval, and says when the log came from another build.
- The agent's read tool returns a file's SHA-256, and for a binary file (firmware image, flash backup) its size and SHA-256 instead of an error, so a file is hashed without a shell command.
- Printable plugin catalogue `06_SoftwareDocu/plugin-catalogue.html`, generated from the plugin manifests by `npm run docs:plugins` (optional PDF and ro/de/fr); `npm run verify` checks it is current.
- kicad 0.4.0: `kicad-tool query` pages through any list of a run's result (filter by text, reference or net), so long results stay readable.
- kicad 0.4.0: `pinmap` writes a part's pin table and a C header for firmware; `diff` lists parts, values, nets and footprints that changed against another folder or a git revision; `jobset` runs the project's KiCad jobset on a copy with every output in the run folder.
- kicad 0.4.0: `export --kind fab` with generic, JLCPCB and PCBWay presets (Gerbers, drill, placement without DNP, BOM, zip); new kinds `step`, `glb`, `ipc2581`, `odb`, `dxf`; `sch-pdf --per-sheet`.
- kicad 0.4.0: Review facts (power tree, decoupling per IC power pin, I2C pull-ups, debug nets, unconnected pins, parts without MPN or datasheet) and board statistics with impedance inputs.
- kicad 0.4.0: KiCad 10 design variants (`--variant`), unit numbers of multi-unit parts, and BOM Manufacturer, Description, Datasheet and `--fields` columns that parts-search imports as they are.
- lighting-design 0.2.0: Inter-reflections by flux transfer with estimated average, minimum, uniformity, wall, ceiling and cylindrical illuminance; UGR by CIE 117 at given or assumed observers; calculation points; Ra; LENI by the EN 15193-1 quick method.
- lighting-design 0.2.0: A layout proposal and layout CSV export, ranking of catalog luminaires, the emergency profile checked per EN 1838, the user's own requirement table, verification from DIALux report text, and the lighting load checked against the luminaires with the matching `electrical_model_change` proposed.
- Electrical results can be made without a model (`model: null`) and record the files they read with sha256 for freshness; units `cd/m²` and `kWh/m²`.
- industrial-catalog 0.2.0: `industrial_catalog_import` writes a new catalog from a CSV, XLSX or ODS table in the header convention, or from the cited starter catalog, with values extracted until confirmed; it never replaces a catalog.
- industrial-catalog 0.2.0: `industrial_catalog` views partners, equivalent and check (warnings and coverage per device class), a `covers` operator for setting and coil ranges, reverse accessory lookup, and a device-class vocabulary with a format reference in the skill.
- parts-search 0.4.0: `parts_search` takes `quantity` (each offer priced at it), `inStock`, `manufacturer` and `alternates` (DigiKey substitutes), and gives every device a `lifecycleStatus` (active, nrnd, eol, obsolete, unknown).
- parts-search 0.4.0: parts-compare adds range values with the `covers` and `within` operators, tolerances (`3.3 V ± 2 %`), the `limit` basis, purchase plans (buying a larger break, splitting orders over suppliers), per-board quantities, exchange `rates`, lifecycle and stock risks, and alternates in `bom.csv`.
- parts-search 0.4.0: parts-compare adds `scaffold` (a draft request from saved search results), `bom-import` (KiCad BOM lines) and `bom-merge` (one project BOM), package aliases with KiCad footprint suggestions, and indexed datasheets as sources.
- electrical-network 0.3.0: Each circuit gets a proposed breaker rating, a protective conductor size, parallel cables when one cable is not enough, its maximum length for voltage drop and disconnection, and the voltage dip when a motor starts.
- electrical-network 0.3.0: A load's third-harmonic share (`thirdHarmonicShare`) sizes three-phase circuits on their neutral current.
- electrical-network 0.2.0: The network report opens with one summary row per circuit, and a fault duration can be set per circuit.
- electronics-calc 0.4.0: Round a computed resistor or capacitor to E6-E96 standard values and see the divider output the standard part gives.
- electronics-calc 0.4.0: Size buck and boost converters (duty, inductor ripple, component currents, output ripple), with a warning when the ripple leaves continuous conduction.
- electronics-calc 0.4.0: Find the largest power or the highest ambient a part can take for its maximum junction temperature.
- electronics-calc 0.4.0: Let one calculation in a report use a result of an earlier one, such as a regulator's dissipation as the power of its thermal estimate.
- electronics-calc 0.4.0: Scale MOSFET R_DS(on) with a hot-to-25 °C factor and add the output-capacitance switching loss.
- electronics-calc 0.4.0: Compute the junction temperature of a single pulse and of a repeating pulse train from a Foster network.
- electronics-calc 0.4.0: Compute the I2C pull-up resistor range from supply, bus capacitance and bus speed.
- electronics-calc 0.4.0: Estimate battery life from an average current or a sleep/active profile, with the same inputs as the power profiler.
- electronics-calc 0.4.0: Accept a DC current with its ripple, such as an inductor current.
- power-profiler 0.3.0: Import CSV files from other instruments (PPK2, oscilloscopes, INA219/INA226 loggers, multimeters) with semicolons, decimal commas, preambles, units rows, units in cells and date-time or repeated time stamps.
- power-profiler 0.3.0: Import current-only files, with an optional constant rail voltage, and average files of up to 5 000 000 rows down to fit.
- power-profiler 0.3.0: Show charge in mAh, energy in mWh and RMS current, and list every default the tool took.
- power-profiler 0.3.0: Split a capture into sleep and active without an event source, and show each operation's options with `--help`.
- protection-coordination 0.2.0: Name only the circuits and candidates; the network result, catalog, breaking-capacity kind, disconnection time and settings default, each listed as an assumption.
- protection-coordination 0.2.0: Accept a named RCD for automatic disconnection, also in TT networks.
- protection-coordination 0.2.0: Name circuits by reference and devices by order code, and give each adjustable candidate its own setting.
- motor-drives 0.2.0: Compare starting methods without a protection result, taking the voltage from the model.
- motor-drives 0.2.0: Name motors by tag or name; a wrong name lists the motors of the model.
- motor-drives 0.2.0: Add control connections and the star-delta timer to the scheme.
- power-quality-pfc 0.2.0: State the fault level at the board directly, or let it be estimated from the transformer.
- power-quality-pfc 0.2.0: Read meter interval data in kWh, kvarh or kVAh, up to 200000 rows.
- Electrical results start with the verdict counts, the criteria that did not pass and the messages.
- gdb-debug 0.3.0: Debug an STM32F4 or STM32G0 through a CMSIS-DAP probe or a J-Link, not only an ST-LINK.
- ble-tools 0.2.2: Add a profile of a real device, the serial service of a WCH CH9143 bridge.
- serial-monitor 0.3.1: Tell the two ports of one USB adapter apart by their interface number.
- serial-monitor 0.3.1: Recognise CMSIS-DAP and WCH-Link probes and the CH9143 and CH347 bridges.
- arduino-cli 0.3.0: Compile a sketch, upload it and read what the board prints in one call.
- arduino-cli 0.3.0: Remember a sketch's board and port in its `sketch.yaml`, and use them when a call names none.
- arduino-cli 0.3.0: Find the board and the port by themselves when only one fits.
- arduino-cli 0.3.0: Name the libraries that provide a header the compiler did not find.
- arduino-cli 0.3.0: Record the versions a build used as an Arduino build profile.
- arduino-cli 0.3.0: Start a sketch from a library's example.
- arduino-cli 0.3.0: Pass preprocessor defines and build properties to a compile.
- arduino-cli 0.3.0: Show the largest symbols in flash and RAM, by itself when a sketch does not fit.
- arduino-cli 0.3.0: Upload over the network (OTA) to a named address.
- arduino-cli 0.3.0: Run any other arduino-cli command in VERA's own Arduino environment after approval.
- arduino-cli 0.3.0: Remove old run folders from the workbench with `clean --runs`.
- wireshark-tshark 0.12.0: Read MQTT, CoAP, Modbus, DHCP, DNS, HTTP or TLS traffic with a protocol preset, without naming fields.
- wireshark-tshark 0.12.0: Decrypt TLS in a capture with a key log file from the workbench.
- wireshark-dumpcap 0.3.0: Find the interface a board is on by the packets each interface sees.
- wireshark-dumpcap 0.3.0: Capture in the background around an action, for up to an hour.
- wireshark-tshark 0.11.0: Show one packet's whole decode and its bytes.
- wireshark-tshark 0.11.0: Show what each side of a TCP or UDP stream sent, as text or hex.
- wireshark-tshark 0.11.0: Run `capinfos`, `editcap` and `mergecap` to measure, cut and merge capture files.
- wireshark-tshark 0.11.0: Load a project's own Lua dissector into TShark after approval.
- wireshark-tshark 0.11.0: Teach capturing around an action, by interface name, and on a Raspberry Pi.
- wireshark-dumpcap 0.2.0: Add a skill for bounded and rolling captures.
- bus-tools 0.2.0: Scan an I2C bus for the addresses that answer.
- bus-tools 0.2.0: Talk to an I2C, SPI or UART device without writing a bus profile first.
- bus-tools 0.2.0: Write a register, and run several reads, writes and pauses on one configured bus.
- bus-tools 0.2.0: Read the voltage on each pin of the Bus Pirate to check the wiring.
- raspberry-pi-linux 0.3.0: Run a command on the board with `exec`: install packages, scan I2C, read the camera list, reboot.
- raspberry-pi-linux 0.3.0: Install a project's Python requirements into its own virtual environment on the board.
- raspberry-pi-linux 0.3.0: Report the board's temperature, under-voltage, free disk and memory.
- raspberry-pi-linux 0.3.0: Fetch a file from the board into the workbench.
- raspberry-pi-linux 0.3.0: Install a service's unit file from the project and start it at boot.
- raspberry-pi-linux 0.3.0: Show a task's output while it runs.
- probe-rs 0.3.0: Add skills that run on-target tests and profile where firmware spends its time.
- probe-rs 0.3.0: Catch a HardFault or an unexpected reset with its stack trace while following the RTT log.
- probe-rs 0.3.0: Back up the firmware on the board before flashing.
- serial-monitor 0.3.0: Add line timestamps, hex dumps, sending bytes and control characters, and parity, data and stop bits.
- serial-monitor 0.3.0: Read a simulator's terminal or socket as a serial port.
- serial-monitor 0.3.0: Send to a board through the capture that is reading it.
- serial-monitor 0.3.0: Detect the baud rate with `--baud auto`.
- serial-monitor 0.3.0: Add a skill that identifies boards and probes other than ESP32.
- git 0.4.0: Add skills to exchange with a remote, find the commit behind a regression and name a release.
- Show the files a Git commit records on its approval card.
- Offer Always allow in Auto-edit for plugin program commands such as `git commit`.
- Tell the agent the Git branch of the workbench.
- Configure chat image count and file size in Advanced settings, with a clear message for provider size refusals.
- Let the agent find saved artifacts in the current session with `artifact_list`.

### Changed

- While a workbench has no indexed documents, the agent is told not to call search_docs, so turns no longer start with an empty document search.
- kicad 0.4.0: Output is a brief of at most 8000 characters with counts and top items first; file hashes only in result.json; report.md starts with the summary.
- kicad 0.4.0: Defaults instead of refusals: default layer sets, zones refilled before DRC, DNP parts left out of placement files, a folder accepted as the project, each listed as an assumption.
- kicad 0.4.0: Missing sheets, unresolved or network libraries, text-variable chains, shared `../` sheets, the simulation-model setting and large vendored libraries no longer stop a run; boards of any size are read; `inspect` and `query` run without KiCad.
- kicad 0.4.0: kicad-cli comes from VERA when given, else the highest KiCad 10 found (also per-user and Flatpak installs); each operation copies only what it reads.
- lighting-design 0.2.0: Every argument is optional; projects, reports and photometry are read tolerantly with defaults listed as assumptions; the EN 12464-1 grid is the default and is coarsened instead of refused; the summary table comes first; skill, README and help rewritten.
- A lighting result goes stale only when a load's category or power changes or a file it read changes, no longer when an unrelated model field changes.
- industrial-catalog 0.2.0: Catalogs are read tolerantly (unknown keys ignored, unit spellings read, broken entries set aside with warnings, credential links dropped); every argument is optional; a missing voltage, AC-3 and table conditions take defaults listed as assumed; answers fit the tool result size with a summary first and pages that reach every item; limits are 32 MiB and 5000 items.
- protection_coordination, motor_drives, power_quality and lighting_design list the catalog's reading warnings and compare texts with one shared normaliser; protection_coordination matches order codes regardless of case and spacing.
- parts-search 0.4.0: parts-compare reads missing or misspelled fields with defaults listed as assumptions instead of refusing, accepts `parts_search` devices and offers as they are, and takes the next free run id instead of refusing an existing one.
- parts-search 0.4.0: One manufacturer and MPN is one device whatever the suppliers call the maker or the package, and nrnd, eol or obsolete parts rank after active ones.
- parts-search 0.4.0: `bom.csv` is UTF-8 with a byte order mark and uses the Windows list separator (`--csv-separator`), with Reference, Qty, Footprint, Lifecycle, ExtendedPrice, Stock and LeadTime columns.
- electrical-network 0.3.0: Without a stated PE section the cable gets the IEC 60364-5-54 Table 54.2 size instead of a PE equal to the phase, and a proposed cable must carry the proposed breaker rating.
- electrical-network 0.2.0: Every argument is optional, and missing data such as power factor, motor efficiency, installation method, ambient temperature, grouping, reactance, transformer losses or fault level takes a standard value listed as an assumption instead of leaving results unknown.
- protection-coordination: A cable table without k gives the adiabatic k of IEC 60364-5-54, the same the network uses, instead of an unknown let-through check.
- electronics-calc 0.4.0: Compute a linear regulator without a quiescent current as 0 A with a warning instead of refusing.
- electronics-calc 0.4.0: Use seed 1 and a uniform distribution when a Monte Carlo run names none.
- electronics-calc 0.4.0: Solve the missing divider resistor when the target voltage and one resistor are given.
- electronics-calc 0.4.0: Take a single current value such as "2 A" as a DC current, and a MOSFET's switched current from its pulse peak.
- electronics-calc 0.4.0: Accept resistor codes such as 4k7 and 2R2, unit names such as kOhms, and "40 C" for a temperature.
- electronics-calc 0.4.0: Return the cutoff frequency and time constant of an RC filter when no frequency is given.
- electronics-calc 0.4.0: Check tolerance limits on the worst case, also without Monte Carlo, and on dB and degree outputs.
- electronics-calc 0.4.0: Name the failed and unknown checks of each calculation in the report summary.
- In Bypass, the official plugins' programs accept files and folders outside the workbench, as VERA's own file tools do.
- power-profiler 0.3.0: Estimate battery life from any capture with `--capacity`, `--voltage` and `--usable`, with the central value first and the range beside it.
- power-profiler 0.3.0: Use timestamps from another clock or without a capture hash with a note, and accept plain `from,to` text files.
- power-profiler 0.3.0: Keep the uneven time steps of an imported file by default, and clamp measurement windows past a capture's ends.
- protection-coordination 0.2.0: Use the standard's own values where the catalog cites none, instead of leaving the check unknown.
- protection-coordination 0.2.0: Pass let-through energy for a device that protects the cable against overload and breaks the fault current (IEC 60364-4-43 §435.1).
- protection-coordination 0.2.0: Declare that it needs the network and catalog plugins, so installing it brings them.
- motor-drives 0.2.0: Derive or default a missing rated current, star-delta switch-over or softstarter limit, shown as an assumption.
- motor-drives 0.2.0: Use a stale protection result with a warning instead of refusing it.
- motor-drives 0.2.0: Report mean and peak braking power, and add a resistor only when the load does not stop the motor in time.
- power-quality-pfc 0.2.0: Read analyser and meter CSV exports as exported, with a note for each fix instead of a refusal.
- power-quality-pfc 0.2.0: Default origin, licence, conventions, frequency, voltage tolerance, resonance margin and harmonic threshold, listed as assumptions.
- power-quality-pfc 0.2.0: Use a reactive power not declared fundamental with a warning instead of blocking the run.
- power-quality-pfc 0.2.0: Pass a step that misses the target in at most 1 % of the measured intervals, and report the missed share.
- probe-rs 0.3.0: Explain the driver a WCH-Link needs on Windows and what a probe without a target answers.
- arduino-cli 0.3.0: Say that a USBasp needs a driver on Windows before an upload through it.
- arduino-cli 0.3.0: Install the latest version of a core or library unless one is named, with a library's dependencies.
- arduino-cli 0.3.0: Compile without listing the libraries a sketch uses; the result records them.
- arduino-cli 0.3.0: Rebuild only what changed on a repeated compile (Blink for the Uno: 3.4 s, then 1.1 s).
- arduino-cli 0.3.0: Upload to a board behind a USB bridge without an extra option, with a note that the model was not checked.
- arduino-cli 0.3.0: Compile and list boards without asking; an install asks in Ask mode only.
- wireshark-dumpcap 0.3.0: A live capture asks as any device read does: in Ask mode, not in Auto-edit or Bypass.
- wireshark-dumpcap 0.3.0: Name an interface by its listed name, and leave the filter, duration and size out.
- wireshark-dumpcap 0.3.0: Capture in promiscuous mode by default and accept any pcap capture filter.
- wireshark-tshark 0.11.0: Select any field and use any display filter TShark knows in a capture query.
- wireshark-tshark 0.11.0: Read captures up to 512 MiB and frames past the first 50,000.
- wireshark-tshark 0.11.0: Return packet rows in a compact table that takes fewer tokens.
- bus-tools 0.2.0: Power the circuit from the adapter with one approval instead of a typed word on every call.
- bus-tools 0.2.0: A bus profile needs only the bus mode; every other setting has a default.
- bus-tools 0.2.0: Run after an interrupted call without releasing the adapter first.
- raspberry-pi-linux 0.3.0: Connect like `ssh`: log in with a key from the SSH agent or `~/.ssh`, and learn the board's host key on the first connection.
- raspberry-pi-linux 0.3.0: Declare a board with its host and user alone.
- raspberry-pi-linux 0.3.0: Send changed files and run a task in one step with one approval.
- raspberry-pi-linux 0.3.0: Let a task run any program on the board, with a default time budget.
- raspberry-pi-linux 0.3.0: Install the board helper automatically and create the projects folder.
- raspberry-pi-linux 0.3.0: Write results to `raspberry-pi-results`, and only for calls that leave files.
- Offer **Always allow** for commands that reserve a bench resource, such as a board or an instrument.
- probe-rs 0.3.0: Flash, verify and restart in one run with one approval.
- probe-rs 0.3.0: Let flashing, memory reads and profiling run 30 minutes, tests and logs one hour.
- probe-rs 0.3.0: Run `chip info` and the help of every command without asking.
- probe-rs 0.3.0: Ask before a profile that flashes the firmware first.
- probe-rs 0.3.0: Ask for a memory write like for any device write, without a typed word.
- Refuse a probe-rs run that names only the model of a probe a background run is using.
- Return the beginning and the end of a long program output, not only its end.
- Run plugin programs in folders added to the workbench.
- git 0.4.0: Let clone, fetch, pull, push and submodule updates run 30 minutes and end a stalled HTTP transfer after one.
- Let `view_image` open the pictures `read` can: in folders added to the workbench and, in Bypass, anywhere.
- Open session search on demand from a magnifier next to New session.
- Move delegated access and desktop notification settings to Data & privacy.
- Simplify plugin cards, group help under Details, and keep dependency actions on applicable cards.
- Install verified official skills-only plugins directly and show a compact confirmation when needed.
- Simplify workbench plugin selection and group agent tools and program setup in Details.
- analysis-skills 0.4.0: Route firmware analysis by intent and build manual plans from saved comparisons.
- analysis-skills 0.4.2: Find a saved comparison for manual test planning after reopening the session.
- Read verified text artifacts by reference in their owning session.
- Speed up paged reads of large files while retaining line counts and file verification.
- Reduce filesystem work when listing and searching large directories.
- Verify document reads with bounded memory and reuse locator checks within each message.
- Reduce document search work on large indexes by applying filters before loading fragments and vectors.
- Return keyword results when hybrid document search reaches the time limit for semantic ranking.
- Start commands faster with focused Windows shell lookup and batched pruning of old run logs.
- Skip rebuilding and resending unchanged terminal output between polls.
- Reuse decoded chat images during a turn while their files stay unchanged.
- Stream web downloads to disk and validate staged PDFs in their worker.
- Reuse an Exa connection within each turn for faster web search and reading.

### Fixed

- The sidebar lists a workbench once when its recent entry was written with another letter case than the folder (`D:\Temp\…` and `D:\TEMP\…` on Windows).
- `program_output` accepts an `until` pattern that starts with Python-style inline flags such as `(?m)` or `(?i)`.
- wireshark-dumpcap 0.3.1 and wireshark-tshark 0.12.1: a stopped background or rolling capture keeps the segment that was running; a fourth parallel analysis waits for a free slot instead of failing; a refused input names the inputs its operation does not take; a next traffic page may ask for another page size; the skills explain the rolling segment budget, create a missing `captures/` folder and capture with `tshark -w` when the user wants a file.
- plc-engineering 0.1.1, industrial-catalog 0.2.1: the skill writes hand-made programs as ST files and checks them instead of answering in the chat; the catalog format lists every PLC value plc-tool reads, and the skill says when the starter catalog has no part of a category.
- battery-simulation 0.2.0: a step PyBaMM skips because its limit already holds ends the run with that limit (`voltage-min`) and names the step, instead of a completed run with a solver error.
- photovoltaic-design 0.2.0: the string voltage checks move Vmp with gammaPmax − alphaIsc instead of the Voc coefficient, so a hot string is no longer judged too optimistic.
- battery-simulation 0.2.0, battery-ups-sizing 0.1.1, photovoltaic-design 0.2.0 read JSON files with a UTF-8 byte-order mark, as Windows PowerShell writes them.
- electrical-network 0.3.1: a proposed cable section of a final TN circuit up to 32 A meets its 0.4 s disconnection length; a model change accepts unit spellings such as `degC`.
- power-quality-pfc 0.2.1: a date and a time in two columns are read together, catalog steps are found by order code too, the skill shows a complete measurement descriptor, and a run without a chosen step product says its intervals use the exact need.
- motor-drives 0.3.0: items are found by order code too; a VFD start uses the drive's transient current and the IEC 60034-1 breakdown minimum; a missing inertia leaves the need unknown instead of ignoring acceleration; a motor without a feeding circuit says what to add; the scope (three-phase induction motors) is stated.
- `electrical_model_change` also stores `kgm2`, `N·m` and `1/min` in the unit table's spelling instead of refusing them.
- industrial-catalog 0.2.2: the starter catalog names LAD9V2 as the mechanical interlock of the LC1D contactors it fits, and gives LRD21 its class 10A tripping band, so the overload relay is checked against the motor start.
- parts-search 0.4.2: the French help has its punctuation back.
- lighting-design 0.2.1: a photometry file anywhere in the workbench is read; room reflectances, mounting heights and route polylines are read instead of ignored; a regular layout no longer adds spare luminaires (12 needed, 12 proposed); a dimmed emergency scenario points to `emergencyFactor`; the French help has its punctuation back.
- A model provider error now shows the provider's reason (for example a content refusal) instead of an empty "Provider error:".
- freecad 0.3.1: a board fit checks only real mounting holes (MountingHole footprints, H1, MH2), not DNP parts, logos or test points left out of the BOM; an STL export is named after its object and checks that the mesh is closed, manifold, consistently oriented and holds the solid's volume.
- kicad-layout 0.3.2: a candidate window left open by a turn that stopped or failed is closed by the next `open`, instead of asking the user to close it.
- freerouting 0.3.2: routes of a board whose copper layers have names of their own (`top_copper`) are applied with KiCad's layer names, so kicad-layout no longer refuses them.
- kicad 0.4.1: `pinmap`'s C header gives each GPIO as numbers (`UART_RX_PORT 1`, `UART_RX_PIN 9`) and lists reset and debug pins in a comment, so firmware can include it; `diff` also lists the project files that differ and warns when the schematic changed but the board did not.
- lab-validation 0.3.2: a sigrok CSV export needs no `columns`: its channels come from the file, and logic channels are named as states 0/1; a condition may be 400 characters long instead of 120.
- parts-search 0.4.1: the agent compares candidates with parts-compare also without supplier results, from their datasheet values, instead of writing the comparison by hand.
- A plugin package read from a folder leaves out `.ruff_cache`, `.pytest_cache` and `.mypy_cache` as it leaves out `__pycache__`.
- ltspice 1.1.0: measurement ids may contain `_`, a refused transient says how to stay within the point limit, and a sweep report gives its summary first, as in ngspice.
- ngspice 0.4.0: measurement ids may contain `_`, a refused transient says how to stay within the point limit, and a sweep report gives its summary before the list of points.
- sigrok 0.2.2: describing a saved capture, a decoder or a file format (`--show` without a driver) runs without an approval; the skills measure frequency, duty cycle, pulse widths and edge delays with sigrok's `pwm`, `timing`, `jitter` and `counter` decoders instead of shell scripts, and create a missing `captures/` folder without a shell command.
- sigrok 0.2.1: sigrok-cli is downloaded from the public GitHub release of DDP PulseView (v0.5.0, the same files and SHA-256) instead of a LAN server, so it installs on any network.
- Plugin programs get RUSTUP_HOME and CARGO_HOME, so a Rust install outside the user folder runs; firmware-rust-quality 0.1.1 also finds cargo on the Windows PATH, and a Windows find list using $PATH (or a Linux one using %PATH%) is refused when the plugin is validated.
- firmware-rust-quality 0.1.1: `fetch` creates a missing Cargo.lock, so a new crate is checked without a trip to the terminal.
- firmware-static-analysis 0.2.1 reports its own version (it said 0.1.0); firmware-supply-chain 0.1.1 and firmware-fuzzing 0.1.1 no longer stop to ask before the database download, the harness build or the budget the user already gave.
- A plugin's install guide reads "Install Rust with rustup, then ..." instead of leaving empty brackets where its link was.
- circuitpython 0.2.3: deploying to a CIRCUITPY drive (G:\, /media/...) is no longer refused as a path outside the workbench.
- circuitpython 0.2.4: the agent no longer asks which Adafruit bundle tag to use; it reuses the workbench's tag or takes the latest release and names it.
- platformio: an ESP32 project builds after prepare-packages (one toolchain of a multi-chip platform is enough), a board without a declared upload protocol uses the platform's default, and a build that needs a package it lacks says which instead of a bare HTTP error.
- A MicroPython board path such as `/` or `/lib` is no longer refused as a path outside the workbench: a plugin names the options that take device paths (`deviceOptions`).
- A model provider that cannot be reached (for example an OAuth token refresh while offline) says so, "The model provider cannot be reached. Check your internet connection, then retry.", instead of "An internal application error occurred".
- A plugin program run through EIM on Windows (ESP-IDF's idf.py) reports the command's failure; before, a failed build ended with exit code 0.
- A program argument such as the log pattern `blink_counter: Counter: 5$` is no longer refused as a file stream because a folder of that name exists.
- The Docs panel lists up to its configured number of results (up to 100) in keyword and hybrid search; it stopped at 50.
- ngspice and ltspice: in Bypass mode a netlist include from outside the working directory is copied inside the run folder, so the run's cleanup removes it.
- hil-testing 0.2.2: A failed or errored step's JUnit message and the reports' new Why section say what the step waited for and what the device answered.
- hil-testing 0.2.2: The planning skill names the required setup keys and each step's keys, matches an ESP32 boot banner despite its stray first byte and passes no timeout to hil run.
- When an enabled plugin's program is not installed, the agent says so and tells the user to install its dependencies, instead of saying the plugin is not enabled.
- Updating a plugin from the Plugins page also installs its programs, as Install with dependencies does, so the agent no longer loses a program after an update.
- PowerShell commands of the agent show the objects they print (tables from Get-Item, Get-FileHash and the like); before, the wrapper's exit dropped them and only plain strings came through.
- esp32-esptool 0.2.3: The flash skill reads flash through a CH340 at 230400 baud (higher rates fail with Corrupt data, 115200 takes twice as long) and checks a backup with verify-flash instead of a shell hash.
- esp32-efuse 0.2.2: The review skill reads a burn command's help without an irreversible confirmation.
- Plugin cards whose programs have not been checked yet say "Not checked yet: Dependencies" instead of "Not ready: Dependencies".
- arduino-cli 0.3.2: The build-fix skill tells the user a core's size before installing it (esp32:esp32 downloads about 2.3 GB and takes about 11 GB on disk) and runs a large install in the background.
- Plugin programs on Windows receive APPDATA and LOCALAPPDATA, so tools such as arduino-cli find their per-user folders.
- The plugin install review lists what installing downloads: each pinned program with its size on this platform (for example arduino-cli) and the Python runtime (uv-managed CPython) for plugins with Python programs.
- After Install with dependencies or Check again, plugin cards show the provisioned program state instead of "Not ready: Dependencies".
- A program run that exits nonzero, times out or fails to start shows as its own failed row in the transcript instead of inside the collapsed Operations group.
- The Markdown session export no longer contains empty Assistant blocks for steps that only called tools.
- arduino-cli 0.3.1: A missing core names VERA's Arduino environment folder; the test-sketch skill finds the board with `arduino-tool boards list` and keeps a native-USB board's first lines with a `while (!Serial ...)` wait.
- serial-monitor 0.3.2: The ESP32 identify skill is no longer chosen for boards that are not ESP32.
- arduino-cli 0.3.1: `--watch` after an upload reads what the board prints; before, the monitor quit at once and every upload reported no serial output.
- serial-monitor 0.3.2: Boards with native USB (Arduino Leonardo, Micro, Zero, MKR, RP2040, Teensy and others) are read: DTR stays held for them, and `--dtr on|off` chooses it by hand.
- kicad 0.4.0: ERC and DRC exclusions set in KiCad count as exclusions, not errors.
- kicad 0.4.0: KiCad 8 and 9 boards show net names instead of numbers.
- kicad 0.4.0: A Gerber set without every copper layer or the outline fails its check, and KiCad's layer names (`F.Silkscreen`, user names) are accepted.
- kicad 0.4.0: Single-node nets no longer list KiCad's `unconnected-(...)` nets, and PDF exports check their page counts.
- lighting-design 0.2.0: EULUMDAT files with several lamp sets, IES TILT=INCLUDE, 90..270 and 355° ranges, EULUMDAT symmetry 3 and CR line ends are read; a light output ratio mismatch no longer blocks the scenario; catalog and load problems no longer refuse the run; report-match checks dimming; photometry names with spaces or another case are found.
- industrial-catalog 0.2.0: A missing voltage no longer eliminates devices on their 690 V value; AC3 and "3 P" match; requested ranges, "50/60 Hz" and numbers in attributes are read; a unit conflict no longer fails the whole selection; a capacity cited only at a higher voltage holds below as in protection_coordination; ratings are derated as in motor_drives; conflicting extracted values are shown.
- parts-search 0.4.0: Operating-range ends, `==` against min/typ/max rows, and text or package spellings no longer leave a part unknown or reject it wrongly.
- parts-search 0.4.0: Unit spellings such as `4k7`, `10K`, `1,5 V`, `±1 %` and `mV/µs`, and conditions given as ranges, are read.
- parts-search 0.4.0: Prices below the first break or hidden by an empty break, zero-stock offers proposed in `bom.csv` and silently skipped price ranking are fixed; Farnell offers take the store's currency and `$1,234` reads as 1234.
- parts-search 0.4.0: A TME query over 40 characters is shortened instead of failing, TME products are kept when the price call fails, the DigiKey `limit` counts products, and trimmed results keep the price breaks around the searched quantity.
- electrical-network 0.3.0: Equal cables in parallel on one circuit are calculated instead of being left not evaluated, and protection-coordination reads them as one Iz and n times the section.
- electrical-network 0.3.0: Changing a breaker's curve or device kind marks the network result stale, since the disconnection length depends on it.
- electrical-network 0.2.0: A given cable that fails a check is marked failed with the size that would pass, proposed feeders leave room for the final circuits' voltage drop, a breaker on the cable sets its required rating, and large networks no longer lose values after about a dozen circuits.
- electronics-calc 0.4.0: Count only the ripple current in a capacitor's ESR loss, so a pulsed current no longer doubles the loss.
- electronics-calc 0.4.0: Include the nominal point in the worst-case maximum and minimum of an output that is not monotonic.
- electronics-calc 0.4.0: List the spellings a field accepts when a unit is refused.
- raspberry-pi-linux 0.3.0: When the board refuses your key on Linux, the hint now says that ssh-copy-id adds it to ~/.ssh/authorized_keys.
- A network result no longer shows as stale after a change it does not read, such as RCD types on a motor.
- arduino-cli 0.3.0: The plugin's description no longer says that it offers no OTA upload or bootloader.
- power-profiler 0.3.0: Stop counting part of each wake-up edge as sleep current.
- power-profiler 0.3.0: Stop calling two imports of the same setup a setup difference because of time-stamp rounding.
- power-profiler 0.3.0: Stop counting one-sample spikes as wake-up events.
- power-profiler 0.3.0: Show battery inputs in the unit you gave.
- protection-coordination 0.2.0: Match a 230 V value to the single-phase circuits of a 400 V network, and hold a value cited at a higher voltage at a lower one.
- protection-coordination 0.2.0: Stop eliminating candidates for a derated rating row, one shared setting or an RCD type that covers the one required.
- protection-coordination 0.2.0: Evaluate RCBOs and moulded-case breakers, stop failing aM fuses on overload, and lift a downstream breaking-capacity fail with a cascading table.
- protection-coordination 0.2.0: Stop requiring a new network run after adding RCD types or protection-object notes to the model.
- motor-drives 0.2.0: Check star-delta's current at the switch-over to delta.
- motor-drives 0.2.0: Hold reduced-current starts to a locked-rotor time scaled by their lower heating.
- motor-drives 0.2.0: Fail a motor wound for another voltage instead of passing it.
- motor-drives 0.2.0: Wire the star-delta delta contactor from the protective device, so the line contactor is not overloaded.
- motor-drives 0.2.0: Stop giving a worse verdict when an acceleration limit is met or the inertia is missing.
- power-quality-pfc 0.2.0: Stop unmeasured or tiny harmonic orders from making the resonance check unknown or failed.
- power-quality-pfc 0.2.0: Stop passing the capacitor voltage of a detuned step without its detuning.
- power-quality-pfc 0.2.0: Compute the capacitor current under harmonics at the highest measured voltage.
- power-quality-pfc 0.2.0: Give a load that is already leading a proposal that matches its targets.
- gdb-debug 0.3.0: Apply the adapter speed a profile names; OpenOCD's target script used to replace it.
- serial-monitor 0.3.1: Report no serial number for an FTDI port that has none, instead of a digit from its USB socket.
- serial-monitor 0.3.1: Say when a capture held only zero bytes, which showed as an empty line.
- serial-monitor 0.3.1: Stop advising `--reset` when `--baud auto` found no data although it was given.
- ble-tools 0.2.2: Tell a profile with an empty list of advertised services to leave the list out.
- arduino-cli 0.3.0: Print a result that holds characters outside the Windows code page instead of failing.
- wireshark-tshark 0.11.0: Say what TShark refused in a filter or a field name.
- wireshark-tshark 0.11.0: Offer a way to cut down a capture that is too large to derive from.
- bus-tools 0.2.0: Recognize an I2C device that does not answer, and name the bus lines that read low.
- bus-tools 0.2.0: Keep a whole UART capture instead of its first 512 bytes, and show its text.
- bus-tools 0.2.0: Take a short UART answer instead of losing it.
- bus-tools 0.2.0: Discard a late answer of the adapter instead of taking it for the next request's.
- raspberry-pi-linux 0.3.0: Connect to a board that holds an RSA and an Ed25519 host key.
- raspberry-pi-linux 0.3.0: Start a script that was saved with Windows line ends.
- raspberry-pi-linux 0.3.0: Keep the output of a Python task that was stopped or ran out of time.
- raspberry-pi-linux 0.3.0: Restore a file's executable permission when its content is unchanged.
- raspberry-pi-linux 0.3.0: Read service logs on a board that keeps its journal in memory.
- raspberry-pi-linux 0.3.0: Remove old task folders from the board.
- raspberry-pi-linux 0.3.0: Name the real cause when a file name differs only in letter case or a service does not answer.
- Fail a HIL plan's probe-rs verify step when the flash does not match; probe-rs reports that with exit code 0.
- probe-rs 0.3.0: Judge a verification by its result line, not by the exit code.
- serial-monitor 0.3.0: Return the whole line that `--until` matched.
- serial-monitor 0.3.0: Hide Linux ports without hardware, name CH9102 and CH343 correctly and let a foreground capture run an hour.
- git 0.4.0: Run `log -5`, `remote get-url`, `submodule status` and reading a configuration key without approval.
- git 0.4.0: Accept `@{u}` revisions and commit messages with a body.
- git 0.4.0: Ask for approval, not a typed word, for `checkout -b` and `restore --staged`, and for the command's name instead of `<discard>`.
- Name a missing working directory in the `run_program` error.
- Show TIFF and BMP pictures and pictures cut short with `view_image`, and name a format it cannot show.
- analysis-skills 0.4.1: Save exact tool-issued line citations in firmware reports and manual test plans.
- Keep the chat controls in place when the provider returns a reasoning error.
- Continue file and artifact reads from the last line delivered when a page is shortened.
- Return unchanged file writes and edits without approval or rewriting.
- Limit diff calculation time while keeping large file changes available for approval.
- Report when a file was saved and the change history is still pending.
- Identify UTF-16 as an unsupported editing encoding in file write errors.
- Classify large files from their first bytes and in parallel batches during `grep`, so a search over a workbench with a build folder no longer reads every object file.
- Read and search a file that is being appended to, such as a serial capture or a running build's log; `read` marks it as growing.
- Keep CRLF line endings, the UTF-8 BOM and a Latin-1 encoding when `write` overwrites a file.
- Match an LF passage in a file with mixed line endings when `edit` receives it as written.
- Say why `grep` cannot search a file it is given by name when the file is binary or above the size limit, instead of returning no matches.
- Name a missing file or a folder in the `read` error instead of passing on the system message with its absolute path.
- Return the page or line count from `read_doc`, the next heading of a section, and all headings when no heading is given, so Word, spreadsheet and HTML documents can be read from start to end.
- Say why `read_doc` cannot read a document by its index state: not in the workbench documents, waiting to be indexed, scanned without text, too large, unsupported type or failed.
- Let `program_output` wait up to 10 minutes for a background run in one call.
- Show the passage that holds the searched terms in `search_docs` snippets instead of the start of the fragment.
- Leave `.vera`, `.git` and `node_modules` out of `grep` and `glob` searches in Bypass unless the search path or pattern names them, so a search finds the sources instead of timing out in dependencies.
- Name the credential environment variables a failed `run_command` ran without, so the agent can say why a tool reports that it is not signed in.
- Tell the agent how a terminal is shared when `terminal_read` finds none shared.
- Report missing search locations and apply filename filters to explicitly selected files.
- Keep discovery results when a file disappears and stop directory enumeration on cancellation.
- Apply grep file limits to distinct paths and return complete counts for fully searched files.
- Keep document citations and pagination aligned with the configured response limit.
- Omit outdated results when indexed document sources change or disappear.
- Bound command cancellation on Windows and keep the final output when command results are shortened.
- Preserve background output after cancelled reads and report timeouts and startup errors.
- Preserve the end of long terminal lines and mark shortened terminal reads.
- Accept bracketed terminal pastes at the text limit and explain when input is too long.
- Let users reduce image attachments and resend after a provider size refusal.
- Let Stop end the turn while an image is decoding.
- Preserve web citations when results are shortened, including Tavily links to sections.
- Report the configured time limit when a web download times out.
- Send the first message to a model with a 32K context window: before a model's first answer a request counts two bytes per token instead of one.
- Read web pages that state a publication date or an author; `web_read` refused them with the default provider.
- Continue a long web page or document with `web_read`: a shortened result gives the position to continue from and the page's length, and `offset` reads from any position.
- Report a web page as shortened when its text was cut at the requested size.
- Read large documents through Tavily instead of failing on the reply size.
- Download from a host's next address when the first cannot be reached, as on a network that announces IPv6 without routing it.
- Save a download whose server states no content type or a malformed one, or marks the reply as encoded, instead of refusing it.
- Tell the agent to use `run_command` for a device or server on the local network when a web tool refuses the address.
- Suggest adding an API key when a web provider's limit is reached without one.
- Save and verify session artifacts asynchronously, skipping identical overwrites.
- Shorten long session artifact descriptions while still saving the full artifact content.
- Save a session artifact whose name has spaces, accents or a folder separator under a portable name instead of refusing it.
- Replace an artifact when its name is given in another letter case, instead of two contradictory refusals on Windows.
- Accept saving an artifact's stored content again without `overwrite`.
- Retry and explain an artifact save refused because another program has the file open.
- Name the artifact name, not its content, when the name holds protected data, and correct spacing in artifact messages.
- Stop turns without waiting for workbench preparation and retain question replies that exceed the text limits.
- Keep plan steps valid after masking and let the agent read the complete saved plan in pages.
- Track delivery of queued delegated instructions and read status without replaying the full child conversation.
- Keep the opening and conclusion when shortening delegated replies and clarify the scope of delegated Stop.
- Wait up to five minutes for a delegated turn by default, so a parent no longer spends its tool calls polling a working child.
- Report a delegated child's approval request once and then wait for the user's decision instead of returning at once on every wait.
- Tell the parent why a delegated turn failed and whether trying again can help.
- Take a question's recommendation written as text, so its mark and automatic answer are kept.
- Ask a plan decision as an ordinary question when the session has no plan, instead of an unexplained tool failure.
- Accept a plan with another word for a status or a step that is too long, and drop blank steps.
- Keep each skill's metadata and files tied to the selected source, skip plugin scans for local skills, and report missing and disabled skills distinctly.
- Stop waiting on Help promptly, page long Help and skill text, and open Help citations in the cited language.
- Load a skill file cited with a leading `./`, which was refused as restricted.
- Read skills saved as UTF-16 or in the ANSI code page, as PowerShell and older editors write them.
- Say whether a skill or its file is missing and list the enabled skills, and name the help pages when one does not exist.
- Take a skill or help page name written in another letter case, with spaces or with `.md`.
- Warn about invalid draft skills, check trial replacement before approval, and honor Stop before installation.
- Validate and install a plugin draft kept under version control: `.git`, compiled caches, a virtual environment and desktop files are left out of the package and listed.
- Explain each plugin validation error and say why a draft cannot be read, instead of codes and a bare tool failure.
- Say why a trial plugin was not installed after the approval, such as a draft changed since its review.
- Preserve browser citations, release empty sessions, and report tab selection and scroll movement accurately.
- Analyse a serial capture that holds stray bytes or one overlong line instead of refusing the whole log.
- Analyse a log that is still being written, as the bytes it had when opened, and a capture saved as UTF-16.
- Cite a PDF page or a heading as the source of a register definition, and define registers of any width up to 64 bits with notes and up to 256 enumerated values.
- Name each problem of a register definition and its place, and the argument a log or register call got wrong.
- Take a register value written as a number, in binary, with a hex suffix or digit separators, a register name in another letter case, and log level names such as WARNING.
- Preserve log counts and citation revisions, make register decoding cancellable, and clarify invalid arguments.
- Open and validate citations to a log that holds stray bytes, was saved as UTF-16 or kept growing after its analysis.
- Number log lines the way `read` and the viewer do, so a cited line is the reported one in captures with CR CR LF endings or rewritten progress lines.
- Apply the tolerant reading of tool arguments in sessions as well: plan statuses, skill and help names, register values and log levels were still refused there.
- Find a session artifact by any part of its name, in any letter case and by the name it was asked to be saved under; a filter that matches nothing says how many artifacts the session has.
- Read an artifact by its name in another letter case, and say that an artifact does not exist instead of a bare tool failure.

## [0.4.0] - 2026-11-26

### Added

- Filter the plugin library by requirements and show the same requirements on each plugin card.
- Show delegated sessions under their parent with their latest outcome and keep the tree together when moving rows (#407).
- Open cited frames from verified saved captures in Wireshark Desktop.
- Evaluate synthetic Wireshark workflows with deterministic replay, exact frame checks and guarded model probes.

- wireshark-tshark 0.3.2: Inspect saved captures offline with typed packet queries and verified capture references.
- wireshark-tshark 0.4.0: Analyze saved traffic, timing, diagnostics and streams with frame evidence.
- wireshark-tshark 0.5.0: Analyze saved DoIP, SOME/IP and Service Discovery traffic with PDU and frame evidence.
- wireshark-tshark 0.6.0: Query saved networking observations and export compact, redacted frame evidence.
- wireshark-tshark 0.7.0: Inspect, select, split, merge, convert, reorder, deduplicate and clean saved captures.
- wireshark-tshark 0.8.0: Import firmware and UART hexdumps as verified PCAPNG with provenance.
- wireshark-tshark 0.9.0: Compare saved captures offline with directional metrics, coverage and frame references.
- wireshark-tshark 0.10.0: Profile saved Wi-Fi, BLE, USB and VoIP captures with RTP statistics and frame links.
- wireshark-dumpcap 0.1.0: Capture bounded local traffic and retain verified PCAPNG segments.

### Changed

- Raise default tool calls per turn to 200 and concurrent turns to 4 (#406).
- End turns that reach the tool-call limit with a summary of the work and offer Continue (#406).
- Group completed program and shell operations in chat and clarify approval details.
- Replace in-chat parent and child navigation with the sidebar tree and keep the child's outcome visible in chat (#407).
- Start delegated turns from Bypass in Auto-edit by default and use Bypass when delegated Full Access is enabled (#405).
- Update in-app help for chat, indexing, providers, and startup in all four languages.

### Fixed

- Bound compaction prefix selection and skip failed automatic summary retries within a turn.
- Keep successful index rows on retry and support legacy text encodings in document extraction.
- Scope program log reads, preserve approval rules, and reclaim stale workbench locks safely.
- Preserve chat drafts, paginate sessions, and improve transcript and terminal navigation.
- Keep open documents during unrelated settings changes and reuse bounded results in log search.
- Allow changing reasoning during delegated work without changing its admitted first request.
- Verify update metadata against the installer files and blockmaps in each delivery.
- Set the first API-key or local provider's model as the default and explain when no model is selected.
- Show a dialog naming the file and keys when `settings.json` is invalid, instead of exiting silently.
- Offer Retry after a provider error, only while the failed message is still the latest one.
- Stop refusing messages, session names and settings that contain a stored secret; masking still applies.
- Search file paths directly in `grep`, report skipped files, and match bare `grep` and `glob` patterns at any depth.
- Keep the other bytes of a file that is not UTF-8 when `edit` changes it.
- Report real Windows PowerShell 5.1 exit codes and tell the model which shell runs commands.
- Let the agent read the full log of a command it ran, in `.vera/runs`.
- Keep subscripts, superscripts and font changes on their line in PDF text. Delete `.vera/cache/extract` and reindex.
- Render a PDF that is not indexed instead of showing it as hex.
- Accept a citation of one page inside a page range the agent read.
- Ignore a click on the indexing progress indicator instead of queuing a full reindex.
- Keep text typed in the message box when another session, Settings, Help or Plugins is opened.
- Answer a waiting question from the message box or press Enter in the question's text field to submit.
- Show a notice with Continue when the model stops at its output limit.
- Open web links from answers directly; the dialog appears only when a link cannot be opened.
- Focus Stop in the stop confirmation, so Esc then Enter stops the turn.
- Allow renaming a session while its turn runs.
- Allow saving command prefixes for `idf.py`, `pio run -e`, `make -C`, `ninja -C` and `git -C`.
- Accept absolute paths inside the workbench in file tools, and apply Windows file-name rules only on Windows.
- Stop refusing an embedding model change because a document finished indexing meanwhile.
- Keep the message box locked in an archived session, and show Bypass by name in the workbench overview.
- Open files without known extensions and logs with ANSI colour codes as text.
- Treat a log with a few stray NUL bytes as text in `read`, `grep` and the viewer.
- Find register names by an all-capital fragment, such as MODER in GPIOx_MODER.
- Compute embeddings on up to four threads.
- Describe the parameters of `read`, `grep`, `glob` and `edit` for the model.
- Title the secret masking switches in Data & privacy.
- Log the error type and code location when an internal request fails.
- Search sessions by title and message text from the sidebar.
- Scroll to the end of the conversation when a message is sent.
- Render PDF pages at display density, zoom up to 400 %, and render oversized pages at a lower resolution.
- Add Cancel to the ChatGPT branch of the Add provider dialog.
- Say what to do when a PDF is not indexed, instead of pointing `read` and `read_doc` at each other.
- Offer Open Providers for missing models and refused credentials, and show the missing-model hint on the start screen.
- Open a new session right after a workbench is created.
- Say that a session's model or provider was removed, instead of reporting an internal error.
- Let a parent session wait up to 10 minutes for a delegated session in one call.
- Offer Compact now on a context-limit error in chat.
- Step through transcript search matches with Enter and Shift+Enter.
- Keep Save off in Edit workbench while chunk size, overlap, results per search or the default model is invalid.
- Go to a page in a PDF with Ctrl+G or the document menu, and start Find at the page in view.
- Accept a compaction summary with text around its JSON object, a missing list or non-text list items.

## [0.3.0] - 2026-11-25

### Added

- Show an open document or Git diff beside Chat, with an adjustable divider and compact tab view.
- Reopen recently closed tabs, pin important tabs, and search open tabs beside Chat.
- Delete old `vera.tabs.<workbenchId>.<sessionId>` localStorage records to clear obsolete saved tab layouts.
- Open the current plan from Chat and get a notification while away when a plan needs a decision.
- Receive desktop alerts for pending chat questions and manage them in Settings > Notifications.
- Catch up on unread replies and pending session activity across workbenches from the title bar.
- Ask structured chat questions and optionally apply the recommended answer after a workbench timeout.
- Receive desktop alerts for completed replies and pending approvals, and click to open their sessions.
- Configure desktop alerts for completed turns and background approval requests in Settings > Notifications.
- Organize Advanced settings and configure browser navigation, dictation and model discovery deadlines.
- Send follow-ups to delegated sessions and authorize Full Access launches with independent session modes.

- Open local Git file history from Files in a tab beside Chat.
- Open staged and unstaged Git diffs from Files in tabs beside Chat.
- Opt in to read-only Git status, changed-file badges and a changes filter in Files.

- See workbench indexing status in the sidebar and document search limitations on the affected chat turns.
- Add durable Plan feedback, revision-only review requests, safe retry restoration and live session privacy refresh.
- Sessions keep running in background workbenches, within Concurrent turns; the sidebar shows, opens and stops them.
- Verbose chat shows the send date and time beneath user messages, alongside token usage.
- Connect Hugging Face Inference Providers, NVIDIA NIM and Vercel AI Gateway with full model IDs.

- Connect Fireworks AI, Together AI, Groq and Cerebras with catalog discovery and manual model IDs.

- Connect Alibaba Cloud and Xiaomi MiMo APIs and plans using their region and workspace settings.

- Connect international MiniMax and Z.AI through separate API and subscription presets.

- Connect DeepSeek, international Moonshot AI and Kimi For Coding with separate API keys and model profiles.

- Connect QwenCloud Standard and Token Plan with scoped keys, model setup and connection diagnostics.

- Connect OpenCode Console and OpenCode Go and choose models from each plan.

- Search provider presets and see provider identity, model limits and capabilities when choosing a model.

- Manage Interactive Browser in Web access and grant, show, stop, revoke or close it from Chat.
- Authorized Desktop agents can read rendered public pages, follow links, and cite the final URL.

- Interactive browsing requires app and workbench opt-in and limits each session to approved public origins.
- Desktop has an on-demand, verified Chromium runtime and isolated browser sessions for interactive browsing.

- Dictate into the chat draft with the microphone or a configurable shortcut, then review and send.
- Desktop dictation captures bounded microphone audio and transcribes offline with multilingual Whisper.
- Dictation Settings downloads and manages local Whisper models and remembers the spoken language.
- Chat replies and code blocks offer exact copying; explicit Bash and PowerShell blocks run in compatible terminals.
- Desktop links delegated sessions, shows their outcomes and lets users stop a running child.
- Agents can launch, monitor, stop and collect results from delegated inspection sessions.
- Core sessions can launch inspection-only children with durable ownership and bounded workbench concurrency.
- Windows and Linux packages ship both pinned local embedding models and their MIT licence notices.
- The local embedding registry and model preparation now include pinned Multilingual E5 Small q8 assets.
- The agent can inspect workbench images with image-capable models using the view_image tool.
- Sent chat images open from transcript thumbnails, and deleted images show their saved paths.
- Paste, drop or attach images in chat, with removable previews and a warning for text-only models.
- Chat can send workbench images to supported models and keeps their paths in history and exports.
- Settings > Providers can save image input capability for each local or compatible model.
- CLI: --key-env <NAME> takes the provider key from the named environment variable, for any provider.
- Workbenches can choose visible right-panel tabs, with saved preferences and draft default restoration.
- Image previews fit PNG, JPEG, GIF, WebP, BMP and inert SVG, with original-image zoom through 400% and Hex.
- File viewer modes switch between Rendered, Text and Hex, with binary defaults and remembered extension choices.
- Hex view offers virtual byte rows, offset jumps, cancellable text/byte Find and selection copy.
- Large text files open in bounded windows with byte scrolling, progressive line jumps and cancellable Find.
- Text files offer BOM detection, encoding selection, explicit replacement decoding and measured word wrap navigation.
- Bounded document byte reads prepare large-file and hex viewers with byte-preserving Display masking.
- Data & privacy offers app masking defaults and per-workbench choices, with confirmation before agent masking is off.
- Masking configuration contracts and a shared resolver prepare per-area app defaults and workbench choices.
- User terminal tabs support interactive shells, resizing and explicit per-terminal consent for agent output reads.
- Runs shows shell commands, folders, live output and durations, with Stop and complete logs in the viewer.
- Workbenches grant file tools and shell working directories access to user-selected additional folders.
- The agent runs approved shell commands with configurable shells, full logs and monitored background runs.
- Bookmarked rail markers stand out, with configurable next and previous bookmark shortcuts.
- User messages and rail previews share bookmark controls; previews show the first prompt line and reply start.
- Per-session user-message bookmarks persist across restarts and remain in session exports.
- The document selection, its preview and the Files tab honor the workbench's .gitignore files (switch on by default).
- Per-workbench maximum file size (lowers the fixed limits) and maximum indexed files settings in Documents & RAG.
- Count guard: a selection above the maximum indexed files is not indexed until Index anyway or narrower exclusions.
- Documents preview in New workbench and the editor counts with the indexer's selection: ignore files and limits.
- The Documents preview says "at least" when its 5-second limit stops it and shows the count guard before saving.

### Changed

- Control delegated Full Access for all workbenches from Settings > Permissions, off by default.
- Enable recommended answers and set their timeout on one row in Agent and chat.
- Align the Reindex button with the indexing details in Workbench overview.
- Align Agent and chat fields in compact label-and-control rows.
- Align the empty Plugins list actions on one row when space allows.
- Move indexing details to the single-column Workbench overview and keep Files compact.
- Show workbench tools with installed providers and add a catalog shortcut when no plugins are installed.
- Show command shells as individual choices with the detected executable paths.
- Put Restore default text sizes beside the interface language selector.
- Keep provider actions on one row and remove redundant labels in Settings.
- Choose a provider, set model defaults, edit LM Studio models and follow connection-test progress in Settings.
- Evaluators: one folder per family with code, method, cases and baselines; perf:sessions is now eval:performance.
- Open recorded session edits beside Chat from the Changes list.
- Changes paginates long session histories and retains the selected diff across pages.
- Chat shows one working indicator below the composer at every detail level.
- Group compact Chat model choices by provider and make all composer selectors visibly bordered.
- Long chats use calibrated token estimates and compact in the background; context summaries survive restarts.
- Close VERA and delete each workbench's .vera/vera.db, .vera/vera.db-wal and .vera/vera.db-shm from earlier builds.
- Switch local embedding models per workbench while keyword search continues during the background rebuild.

- Indexing and semantic search use the workbench model and its token budget. Idle embedding workers stop.

- Workbench Tools keeps core capabilities; Plugins groups specialized allowances by provider and shared ecosystem.
- Skills clarifies activation and scopes, opens new instructions immediately and supports read-only viewing and retries.
- Electron 44.11.4, zod 4.6.7 and Vite 7.3.8; undici, hono and fast-uri are raised through the lock file.
- The BenchPilot reference copy under 09_Others is removed; the planning documents no longer cite it.
- Tests: the last three plugin suites with real-tool gates report named skips.
- Help: additional folders, command approvals and terminal consent are each explained once, with links.
- Packaging warns about files in the model and Windows runtime folders that their manifests do not name.
- Lint: non-null assertions are allowed in tests and the CSS specificity rule is off; about 300 warnings are gone.
- Tests: plugin suites that need a real tool or archive report a named skip saying what enables them.
- Tests: the command integration test reports a named skip on Windows hosts without PowerShell 7.
- Test fixtures have a provenance list; five files are listed with no recorded origin.
- Delivery verify warns about unsigned installers, an unsigned catalog, mixed commits and a dirty tree.
- Packaging warns about files in the bundled plugins folder that no catalog index lists.
- catalog sign warns when the signing key is not checked against a public key.
- The plugin catalog workflow template runs with read-only repository permissions.
- The planning overview and the test, evaluator and sandbox READMEs are in English and match the code.
- Shell commands run under PowerShell Constrained Language Mode; cmdlet text keeps the console code page there.
- Tool activity shows readable plan steps; translation catalogs refresh in an already running development app.
- Commands aligns Cancel and Save at the top right, matching Data & privacy.
- Files shows active indexing or failures; large-selection advice stays in the documentation setup preview.
- German texts use formal Sie, masculine Workbench and Tastenkombinationen in interface, help and release notes.
- Romanian texts use informal address and one term each: workbench, furnizor, folder, skill-uri, instrumente.
- French texts say Contournement, Autorisations, Compétences and banc de travail in interface, help and notes.
- npmw.py warns when the installed packages are older than package-lock.json.
- setup.py shows npm's own error text when npm ci fails; a damaged uv download cache is downloaded again.
- Git ignores private keys and certificates (*.pem except *.pub.pem, *.pfx, *.p12, *.key) and plain .env files.
- The log folder is cleaned once per day; embedding warm-up is retried after the first documents are indexed.
- Release builds no longer show Reload and Developer Tools in the View menu.
- Release packaging refuses any VERA_TEST_ test hook left in the release build, not only the listed ones.
- npm run test:e2e builds the instrumented desktop by default; setting VERA_TEST=1 first is no longer needed.
- Test runs of the renderer dev server take a free port instead of 5173.
- Setup requires Python 3.11.4 or newer.
- Planning and architecture documents match the code again: tools, settings, plugins, indexing limits, plans.
- About opens with What's new collapsed, leaving application details visible first.
- Runs cards separate command, status, duration and metadata with compact icons and readable rows.
- UI checks follow compact viewer controls, await terminal creation and use the renderer's actual port.
- Test startup caches transformed modules and isolates native processing; complex UI checks tolerate loaded hosts.
- Chat describes tool actions and results clearly, with raw data and duration in expandable technical details.
- Files places icon actions beside search and shows compact indexing progress with expandable failures.
- The Context tab and icon tooltip are named Instructions and skills in all four interface languages.
- Commands offers detected shell choices and Custom, with native Cmd and Bash support on Windows.
- Right-panel tabs and terminal actions use compact icons; assistant replies omit the repeated VERA heading.
- Chat messages are centered in the space beside the navigation rail, with balanced horizontal margins.
- Image zoom, text wrap and encoding, and Hex actions share the file-mode toolbar.
- Workbench overview shows the total .vera folder size with an on-demand refresh.
- Test runners parallelize isolated checks, share renderer/CLI preparation and validate desktop build reuse.
- Milestone tests refresh viewer/session fixtures, align plugin versions and isolate costly checks.
- Agent/model and artifact/export masking follow independent live app/workbench choices, both defaulting on.
- Program runs and user terminal output follow live app/workbench masking, default off; agent reads keep their policy.
- Display masking follows app and workbench choices while keeping secret-named files visible and openable.
- Auto-edit uses saved command prefixes; destructive shell commands always ask outside Bypass.
- lab-validation 0.3.0: HIL validation reads host-approved outside inputs with workbench-owned output.
- Bypass extends to analysis, plugin drafts, HIL plans, bench resources and electrical inputs.
- Bypass runs declared programs in outside folders, binds outside files and stops its runs when Bypass ends.
- Bypass confirms each mode change; agent file access refuses VERA application data in every mode.
- Delete settings.json from earlier pre-releases after changes to Bypass and desktop notification preferences.

### Fixed

- Keep the long-history compaction evaluation within the replay budget and include the planted instruction.
- Center the open-tab search dialog and keep its controls within the window.
- Reuse a model's measured context estimate in new sessions that share the same application data folder.
- Keep the conversation and composer visible when the update banner takes space in a compact window.
- Keep Windows portable session alerts in VERA without registering with the Windows shell.
- Write the VERA product name into unsigned Windows packages.
- mqtt-tools 0.2.2: CLI output stays intact with MQTT usernames, and passwords remain masked.
- Show concrete citation examples to models for local files, indexed documents and VERA help.
- GitHub release downloads include the Chromium and Whisper archives and licence notices for offline installation.
- Chat and Files search published documents while indexing continues and recover from concurrent publication.
- Run verified plugin subcommand help without a device approval.
- arduino-cli 0.2.2: Exact help for supported subcommands no longer needs a device approval.
- ble-tools 0.2.1: Exact help for supported subcommands no longer needs a device approval.
- bus-tools 0.1.1: Exact help for supported subcommands no longer needs a device approval.
- can-python 0.2.2: Exact help for supported subcommands no longer needs a device approval.
- circuitpython 0.2.2: Exact help for supported subcommands no longer needs a device approval.
- esp32-efuse 0.2.1: Exact help for supported subcommands no longer needs a device approval.
- esp32-esptool 0.2.2: Exact help for supported subcommands no longer needs a device approval.
- micropython 0.2.2: Exact help for supported subcommands no longer needs a device approval.
- mqtt-tools 0.2.3: Exact help for supported subcommands no longer needs a device approval.
- platformio 0.2.2: Exact help for supported subcommands no longer needs a device approval.
- power-profiler 0.2.2: Exact help for supported subcommands no longer needs a device approval.
- probe-rs 0.2.2: Exact help for supported subcommands no longer needs a device approval.
- raspberry-pi-linux 0.2.1: Exact help for supported subcommands no longer needs a device approval.
- serial-monitor 0.2.2: Exact help for supported subcommands no longer needs a device approval.
- wokwi 0.2.1: Exact help for supported subcommands no longer needs a device approval.
- zephyr 0.2.2: Exact help for supported subcommands no longer needs a device approval.

- Report redirected workbench runtime folders before closing the workbench.
- Keep saved Plan feedback live-masked, require stale-fragment recapture and skip discovery during review preparation.
- Chat Run skips terminals after startup timeout until their verified prompt arrives without intervening input.
- Chat Run skips ineligible terminals and disables invalid command blocks before creating a terminal.
- Chat Run requires a verified empty shell prompt, preserves user input, and restores focus when selection is cancelled.
- Open document tabs no longer reload when only theme, language, text size, shortcuts or session order change.
- Opening a run log larger than 8 MiB shows its last 8 MiB instead of loading the whole file into memory.
- Saving a provider API key masks it in open document tabs at once.
- String-launcher programs (ESP-IDF via EIM) refuse arguments with typographic quotes, which PowerShell reads as quotes.
- Agent runtime errors carry the standard keys errors.INTERNAL and errors.PROVIDER.
- About lists the libraries of the core and shared packages too; installers carry THIRD-PARTY-NOTICES.txt.
- Help: the shortcuts page uses one term per language and describes F10 as it works.
- eval:performance prints the stack trace when a run fails.
- stm32-cubeprog 0.2.1: writing readout protection level 2 (RDP=0xCC) asks for its own typed word; it is permanent.
- wireshark-tshark 0.3.1: commands that write a file (-w, --export-objects, key or log files) ask for approval.
- ngspice 0.3.1: a run whose log and series outgrow 4 GiB is stopped with a message naming the limit.
- kicad-layout 0.3.1: the helper no longer runs a script or editor named by test environment variables.
- probe-rs 0.2.1: the flash skill refers to the esp32-flash skill only when the esp32-esptool plugin is enabled.
- Session search reads only the messages that can match instead of every message of every session.
- File completion in the composer stops after 50,000 folder entries instead of walking the whole workbench.
- A secret pasted into the first message no longer appears in the automatic session title.
- Offline dependency kit: a wheel that differs from its SHA-256 in kit.json is refused and named before install.
- Bench leases: a lease left from before a restart no longer blocks a resource when its process ID is reused.
- Catalog check reports plugins that require each other in a circle.
- PDF indexing runs under a memory limit and stops at 50,000 pages or 32 million characters of text.
- read_doc reads a page, slide or line longer than 12,000 characters in parts instead of failing.
- Closing or switching a workbench waits at most 5 seconds for a busy embedding worker.
- Document chunks are validated before the database transaction that stores them.
- Quitting VERA while an export save dialog is open no longer hangs; the dialog no longer stalls session calls.
- A second VERA instance exits before it opens the first instance's data, key files or workers.
- Session, workbench and app events are validated once per event instead of once per subscriber.
- Chat: a list with blank lines between its items no longer reflows when a streamed answer completes.
- Chat: a link confirmation opened while an answer streams stays open when the answer completes.
- Chat: live reasoning and tool output keep only their most recent text during very long turns.
- Chat: a session view recovers by itself when a background refresh call never answers.
- ChatGPT sign-in status is polled only while a sign-in is in progress.
- Errors with an unknown message key show the message for their error code, not "internal error".
- PDF viewer: long documents open sooner; page sizes are measured in the background.
- CLI: OPENAI_API_KEY is used only for the OpenAI provider, never sent to a custom provider's host.
- Commands with one-letter options such as -p, -r, -m, -d or -h can be saved for automatic approval.
- Internal turn and model stream failures are written to the application log, with secrets masked.
- Register definitions have length limits on names, labels and addresses.
- Parallel parts searches of one supplier start 250 ms apart to avoid request bursts.
- Windows runtime preparation matches the Microsoft signer exactly.
- The release-notes check no longer crashes when Git is not installed.
- kicad-layout 0.3.1: a library table that names a network path is left out of the candidate, with a warning.
- kicad-layout 0.3.1: the KiCad API socket is looked up in the user's temporary directory on Linux too.
- freerouting 0.3.1: --run follows the shared path rules; help no longer claims nothing leaves the computer.
- renode 0.3.1: platform files with ordinary words such as "empty" or "description" are no longer refused.
- mqtt-tools 0.2.1: a run that sends a stored credential warns which broker host and port received it.
- lab-validation 0.3.1: reports and help state that a verdict is only as trustworthy as its result folders.
- serial-monitor 0.2.1: --duration is capped at 7 days and --until at 1024 characters, with a clear message.
- gdb-debug 0.2.1: the approved registry hash is accepted in upper or lower case.
- zephyr 0.2.1: a manifest path or probe serial starting with "-" is refused with the reason.
- zephyr 0.2.1: flash results say whether the registry was verified against the approved hash.
- platformio 0.2.1: upload results say whether the registry was verified against the approved hash.
- Terminal: long output no longer flickers, loses the scroll position or drives CPU up once the buffer is full.
- Sessions: Stop and approval decisions no longer wait for plugin loading and program probing.
- Short values, user names and supplier ids stored with a credential are no longer masked as secrets.
- One unreadable credential or a damaged credentials file no longer disables all stored keys.
- Extraction cache files of changed or removed documents are deleted after indexing instead of piling up.
- Citations into the same document are verified with one read of the file per answer, not one per citation.
- A damaged session no longer prevents the other sessions of a workbench from loading.
- Documents with names VERA cannot address (":", trailing dot or space, device names) show as unsupported in Files.
- Run logs stop growing at 64 MiB and are marked truncated; the run and its live output continue.
- An interrupted plugin reinstall is recovered at start, and leftover staging folders are removed.
- Closing a read-only workbench no longer fails on a locked temp copy; stale database copies are removed.
- Queued grep and parse_log calls no longer time out before they run.
- list and glob stop collecting at 5,000 entries on very large folders and mark the result truncated.
- Web search keeps the valid sources when one provider result block is malformed.
- Power factor correction checks capacitor-bank resonance at the minimum fault level too, not only the maximum.
- Protection compares Iz and I2 with the largest cited rated current, so a derated value cannot pass the check.
- Power factor correction reads stored network values with their unit instead of assuming kA, kW and kvar.
- The network analysis warns when a motor's rated voltage differs from its supply voltage by more than 10 %.
- A second Ctrl-C exits the CLI at once with code 130 when cleanup hangs.
- power-quality-pfc 0.1.1: help and skill describe the resonance check at maximum and minimum fault level.
- platformio 0.2.1: Stop during an upload ends PlatformIO and the programmer at once; the run reads stopped.
- zephyr 0.2.1: Stop during a flash ends west and the programmer at once; the run reads stopped.
- scpi-instruments 0.2.1: texts say no profile is verified on a real instrument; output results warn about it.
- mqtt-tools 0.2.1: a console break event on Windows ends a run with unsubscribe, disconnect and a result.
- gdb-debug 0.2.1: step runs get a 30-minute timeout, enough for 100 steps.
- can-python 0.2.1: a capture with only --max-messages ends after 240 s on a quiet bus; the ip query cannot hang.
- electronics-calc 0.3.1: Monte Carlo redraws samples outside a model's domain and reports the rejected draws.
- micropython 0.2.1: read-file saves a board file named like a Windows device (COM1, NUL) under a safe name.
- ngspice 0.3.1: series rows that are unparseable, NaN or infinite are left out and reported as a warning.
- lab-validation 0.3.1: a capture's raw block is checked against its waveform before it is decoded.
- power-profiler 0.2.1: import stops reading a CSV one row past the 1 000 000 row limit.
- hil-testing 0.2.1: reports skip and count unreadable event lines; a malformed plan field no longer fails.
- Document indexing no longer re-reads unchanged indexed files on every refresh.
- A document that failed to index is retried once when the workbench opens, after it changes, or on Reindex.
- Large manuals index reliably: embeddings run in batches and the PDF time limit grows with file size.
- Document search with a path filter no longer loads every matching passage into memory.
- VERA starts even when its display identity key file is damaged; a new key is created.
- Quitting saves settings, credentials and logs even when one shutdown step fails.
- The window reloads after a renderer crash instead of staying blank.
- A display error shows a message with a Reload button instead of an empty window.
- Update release links are accepted only inside the configured update folder.
- Context compaction works with reasoning models and with models that wrap the summary in a code fence.
- Very large file changes show a "diff too large" note instead of holding the application on a long diff.
- Reading a pipe, socket or device file is refused at once instead of blocking the application on Linux.
- A change that completed just as you pressed Stop is reported to the model as applied, not as aborted.
- Settings load again after a temporary read failure instead of staying broken until restart.
- A workbench with a damaged lock file opens normally instead of failing with a conflict.
- A plugin zip or dependency archive that would inflate to an absurd size is refused as invalid.
- A run on Windows finishes even when stopping its process tree hangs.
- The plugin catalog stops waiting after 30 seconds when its server does not answer; downloads get 15 minutes.
- Session titles no longer end in a broken character when an emoji falls at the cut.
- The Files tab refreshes once per burst while indexing instead of once per document.
- The CLI reports its real version instead of 0.0.0 in workbenches it creates and in the agent prompt.
- Romanian: corrected "Anulează-o" and use "Acces web" consistently.
- Help: the Plugins and Documents pages match the Status block and the index status line.
- parts-search 0.3.1: bom.csv quotes cells that a spreadsheet would run as a formula; rail names stay as written.
- kicad 0.3.1: bom.csv quotes cells that a spreadsheet would run as a formula; rail names stay as written.
- kicad-layout 0.3.1: kicad-cli output is read as UTF-8, so non-ASCII messages no longer fail the DRC step.
- can-dbc 0.3.1: can-decode --limit must be a positive integer.
- circuitpython 0.2.1: deploy refuses target names ending in a dot or space or holding a colon.
- arduino-cli 0.2.1: upload with --programmer is irreversible and needs the typed confirmation.
- esp32-esptool 0.2.1: --encrypt, --encrypt-files and --ignore-flash-enc-efuse need the typed confirmation.
- stm32-cubeprog 0.2.1: the option-byte approval note leads with the permanent RDP level 2 warning.
- Approval shortcuts A and D no longer fire while the command-prefix list has the key.
- Saved command prefixes no longer approve git forms that run a named program or discard work.
- A saved command prefix that is no longer eligible is ignored; its workbench still opens.
- On Linux, a file deleted while its bytes are read is reported as missing, not as a conflict.
- UI checks read the renderer's address from coloured output and wait for a pending bookmark update.
- Closing a terminal suspends its I/O and ignores late responses from the terminal being closed.
- Tool calls no longer show blank output blocks when the result is empty or contains only whitespace.
- Terminal text follows the code/output text size setting immediately and refits its rows and columns.
- Terminal history replay no longer injects control replies into the shell when reopening or switching tabs.
- Windows command Stop waits for descendant cleanup and reaps children created during process-tree termination.

## [0.2.0] - 2026-11-15

### Added

- Session sizes in the workbench overview's sessions table.
- Electrical project model with units, provenance and stale results, shared by the electrical plugins.
- electrical-network 0.1.0: radial LV load balance, cable sizing, voltage drop and short circuit.
- industrial-catalog 0.1.0: cited catalog items and documented component selection.
- protection-coordination 0.1.0: breaking capacity, disconnection times and table-based selectivity.
- motor-drives 0.1.0: motor starter and drive selection.
- power-quality-pfc 0.1.0: measurement import, compensation need, bank steps and resonance check.
- lighting-design 0.1.0: preliminary estimate, IES/LDT import and DIALux report check.

### Changed

- The conversation rail's preview shows only the message text, without its number.

### Fixed

- Disabling plugin skills was slow, left false unsaved changes and reported disabled skills as unresolved names.

## [0.1.0] - 2026-11-15

### Added

- First versioned pre-release of the VERA desktop app and CLI for Windows x64 and Linux x64.
- Workbenches, sessions with steering and compaction, approvals, document indexing and hybrid search.
- Providers: OpenAI API, ChatGPT subscription, LM Studio, Ollama and other OpenAI-compatible endpoints.
- 37 official plugins for electronics design, embedded development, lab automation, Arduino and IoT.
- Plugin catalog with review, dependencies, parameters, packs and an offline dependency kit.
- In-app help for VERA and every plugin in English, Romanian, German and French; a help tool for the agent.
- French interface.
- Release notes in Settings → About → What's new.
- Delivery scripts for installers, plugin packages and dependency kits in `07_Delivery`.
