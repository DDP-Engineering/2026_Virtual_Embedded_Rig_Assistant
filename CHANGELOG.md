# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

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
