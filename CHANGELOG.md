# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

### Added

- Ivory Terminal and Sage Terminal add two light retro palettes, with a compact theme selector.
- Soft CRT brings a muted green retro palette to the interface and terminal.

### Changed

- Update mode, channel and Check now share a row when space allows.
- Minimal chat shows only an expandable Error indicator for failed commands.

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
