# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

### Added

- Review agent memory proposals and manage saved workbench notes in Desktop.
- Clear all saved memory notes and expire pending proposals in the current workbench.

- Open local file links and HTML reports directly from chat.
- Open staged and unstaged patches directly and compare committed Git branches offline.
- Compare two existing commits from local HEAD history offline, excluding uncommitted changes.

### Changed

- Clarify the 16 Classic sounds and local Cinema WAV imports in Settings help.
- Group app and workbench memory controls under Data & privacy.
- Align workbench settings across all sections and group the right panel switches in a grid.
- Recreate older `.vera/vera.db` files for the memory schema. This discards stored chat history and indexes.
- Show live Git changes and inline branch or commit comparisons in separate modes beside Chat.
- Prepare the next prompt, model and reasoning level while VERA is replying.
- Group recorded file edits by session turn when their tool call can be linked.

### Fixed

- Offer the portable Windows ZIP when updating a portable copy of VERA.

## [0.14.0] - 2026-12-16

### Added

- Choose from 16 classic notification sounds or import local WAV clips into Cinema.

### Changed

- Simplify the Bypass confirmation and show technical details on demand.
- Offer the alternate tab opening mode in the Files context menu.
- Group sources and compact the conversation list in Import chats.
- Update the Interactive Browser, Electron, and the release build toolchain, including browser security fixes.
