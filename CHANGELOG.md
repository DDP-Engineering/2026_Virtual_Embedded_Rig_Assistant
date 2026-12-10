# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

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
