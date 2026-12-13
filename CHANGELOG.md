# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

### Fixed

- Update cross-spawn and ws to address security advisories in runtime dependencies.

## [0.12.1] - 2026-12-13

### Added

- Keep reviewed evaluator scores by release and compare them with the original and previous measurements.
- Measure interactive terminal responsiveness, navigation and streaming offline on Windows and Linux.

### Changed

- Load long Desktop conversations faster and keep navigation responsive while older messages appear.

### Fixed

- Keep Ctrl+Home at the first message while Desktop loads older messages in a long conversation.
