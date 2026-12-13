# Release references

Run from `05_Software`. On Ubuntu use `python3`. Both commands work offline. No model or evaluator
is started, and neither command commits anything. Family-native evidence remains available for
detailed investigations and calibration. These release scores are for descriptive comparisons.

See [0.12.0 coverage and limitations](0.12.0.md) for the initial selection.

## Compare

```powershell
python ../02_Tools/environment/npmw.py run eval:compare
python ../02_Tools/environment/npmw.py run eval:compare -- --selection test-outputs/review/selection.json
```

With no selection, the dashboard shows the latest recorded release. With a selection it shows those
local candidates against the checked-in history. For each family, platform and subject it finds the
first and most recent earlier measurement in numeric release order. Missing series and incompatible
measurements are explicit. An incompatible previous release is never silently replaced by an older
one. The first recorded release has no earlier deltas. The HTML file under
`evaluation-outputs/comparisons/<run-id>/` is standalone. An explicit `--output <new.html>` is exclusive.

A selection is a UTF-8 JSON array of exact local run directories relative to `evaluation-outputs/`.
One entry per series. For example:

```json
[
  "smoke/2026-12-13_094229_windows_scripted-replay",
  "tui/2026-12-13_093218_windows_scripted-replay"
]
```

The loader reads only each selected `run.json`. Check the dates, VERA version, commit, cases,
model configuration, failures and environment against the original reports. Keep any run labels,
identifiers and model names suitable for public release. The selector does not infer a product
version from an unversioned report. The reviewer owns that association.

## Promote

```powershell
python ../02_Tools/environment/npmw.py run eval:baseline -- --selection test-outputs/review/selection.json --version 0.12.0
python ../02_Tools/environment/npmw.py run eval:baseline -- --selection test-outputs/review/selection.json --version 0.12.0 --accept <digest-from-preview>
```

The first invocation only previews the series and prints a SHA-256 digest. The second recomputes
it from the version and the selected records, including the original file hashes. Review the
generated Git diff before committing. Only the current numeric release may receive new series.
Each series is written once with exclusive creation under `evaluators/<family>/baselines/<version>/`.
A later selection may add missing series. Existing measurements and previously promoted sources
are refused. A filesystem error during a batch can leave individual completed files. Inspect them
and select only missing entries before retrying.

## Interpretation

- Only selected named numeric metrics, the public subject, platform, source and method digests,
  measurement time, available Git provenance and result status are retained. The source hash binds
  the summary to the local bytes. It is not a signature. No prompt, response, event, endpoint,
  secret, raw device data, machine name or absolute path belongs in the selection summary.
- The dashboard reports the evaluator's own verdict. A completed evaluation below threshold
  stays failed. A diagnostic measurement never calibrates a gate. Incomplete cases, failed Desktop
  measurements and aborted TUI probes are ineligible. A completed model evaluation may have a
  failed turn. `unfinished` counts nonzero exits or timeouts inside those completed evaluations.
- The compatibility digest covers the family-specific method. Agent runs include harness, case
  set, repeats, permissions, plugins, runtime, quantization and loaded context when available.
  Analysis Skills has only a schema and check set, with no harness hash or commit in the source.
  Its comparisons are indicative. TUI uses its own compatibility identity, including lockfile hash.
  Desktop uses the original measurement environment, cases and deadline. Different operating
  systems have separate series. Hash changes may intentionally prevent comparisons across releases.
- Metrics ending in Ms and TUI interaction timings are milliseconds. Peak memory is MiB.
  TUI frames count visible updates. Ratios are fractions. Percentages are relative to the reference.
  A zero reference uses absolute change. Timing flags are advisory, only for increases.
  Watch / Review start at 10% / 20% for launch and streaming, 15% / 30% for typing and session
  opening, and 15% / 25% for peak memory. Model scores have no automatic regression gate.

`extract.mjs` validates and reduces evidence, `catalog.mjs` manages the append-only collection,
`dashboard.mjs` computes and renders comparisons and `run.mjs` implements both commands.
Tests are in `tests/tooling/eval-references.test.ts`.
