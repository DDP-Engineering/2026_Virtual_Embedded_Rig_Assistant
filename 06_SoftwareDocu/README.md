# Software Documentation

Explanatory software documentation:

- `CHANGELOG-archive.md`: releases older than the latest one, moved here by
  `02_Tools/release/set-version.mjs`.
- [Wireshark coverage and Desktop workflows](Wireshark-coverage.md) records
  supported saved-capture profiles, native evidence and pending platform checks.

Evaluation methods, results and retained baselines live with their harnesses in
[`05_Software/evaluators/`](../05_Software/evaluators/README.md). Store reports prepared for users
as `06_SoftwareDocu/YYYY-MM-DD-<subject>.<ext>`, relative to the repository root.

- [Local model evaluation after the citation fix](2026-11-24-vera-local-model-evaluation.html)
  documents the November 23–24, 2026 compatibility and grounding runs.
- [Arduino evaluation path](2026-11-30-arduino-evaluation-path/README.md) records the developer workflow with
  VERA on a real Arduino Leonardo (actor, VERA, interface, result), the versions and commit used, the session
  data and the findings.
- [ESP32 evaluation path](2026-11-30-esp32-evaluation-path/README.md) repeats it on an ESP32 DevKit (CH340) with
  the Arduino core installed from the chat.
- [ESP32 bring-up path](2026-11-30-esp32-bringup-path/README.md) reads the chip, backs up, erases, restores and
  verifies the flash, reviews the eFuses, refuses a permanent change and finds a crash, on the same board.

The release artifact smoke is
described beside its code in
[`05_Software/tests/packaging/smoke/`](../05_Software/tests/packaging/smoke/README.md).
