# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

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
