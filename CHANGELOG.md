# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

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
