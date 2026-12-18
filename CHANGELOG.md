# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

### Added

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

### Changed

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
- Group app and workbench memory controls under Data & privacy.
- Align workbench settings across all sections and group the right panel switches in a grid.
- Recreate older `.vera/vera.db` files for the memory schema. This discards stored chat history and indexes.
- Show live Git changes and inline branch or commit comparisons in separate modes beside Chat.
- Prepare the next prompt, model and reasoning level while VERA is replying.
- Group recorded file edits by session turn when their tool call can be linked.

### Fixed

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
- Put Delete all memory notes on the same row as the note search in Data & privacy.
- Say in the plugin credential editor, and on the CLI's error output, when a credential is shorter than 16 characters and so is not masked.
- Start every cut program output, terminal read and Runs preview at a whole line, and keep a log that ends in one long line instead of showing an empty preview; mask the end of a secret that such a cut log starts with.
- Stop pointing a successful run's result to its log when that log is not kept.
- Return non-ASCII text such as `10 µF țintă` intact from Cmd and Git Bash commands on Windows.
- Pass a typed letter that begins a stored secret straight to the terminal, with its colours, when program runs are masked.
- Keep the terminal chat open during a model step with many parallel tool calls, answer an over-long prompt with a message instead of closing the chat, and keep a prompt typed before a model is selected.
- Let Send hold a message while a turn runs with a next-turn model or reasoning level chosen, and send it with that choice when the turn ends.
- Shorten imported chat titles at a word with an ellipsis.
- Describe the output-limit stop correctly in the README: the reply is marked incomplete and Continue finishes it.

## [0.14.0] - 2026-12-16

### Added

- Choose from 16 classic notification sounds or import local WAV clips into Cinema.

### Changed

- Simplify the Bypass confirmation and show technical details on demand.
- Offer the alternate tab opening mode in the Files context menu.
- Group sources and compact the conversation list in Import chats.
- Update the Interactive Browser, Electron, and the release build toolchain, including browser security fixes.
