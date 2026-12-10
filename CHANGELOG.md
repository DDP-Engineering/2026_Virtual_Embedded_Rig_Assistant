# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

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
