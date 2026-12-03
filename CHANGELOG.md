# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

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
