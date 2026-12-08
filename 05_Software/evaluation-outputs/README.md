# Evaluation outputs

Generated runs of the [evaluators](../evaluators/README.md), and nothing else: one folder per family,
one folder per run.

```
evaluation-outputs/
  <family>/                                                  # smoke, models, retrieval, ...
    <YYYY-MM-DD>_<HHMMSS>_<platform>_<subject>[_<variant>]/  # one run
      run.json                   # the complete run, the input of every report and comparison
      report.html                # the report made from run.json
      summary.md                 # performance only: the Markdown summary
      events/                    # agent families: the session events of every case
      compared-with-<run>.html   # optional: this run compared with another run folder
      comparison.html            # verification: current rule compared with the matched old-rule run
```

Examples: `models/2026-11-22_142524_windows_qwen-qwen3.8-27b_reasoning-low/`,
`smoke/2026-11-21_211141_windows_scripted-replay_web-off/`,
`retrieval/2026-11-22_160401_windows_demo-board_bge-small-en-v1.5/`,
`performance/2026-11-15_211323_wsl2_session-full_v0.1.0/`. Platform is `windows`, `linux`, `wsl2`
or `macos`; subject is the model and its reasoning level, `scripted-replay` (the deterministic
scripts, no model) or the measured scenario. A file beside the run folders, such as
`models/<date>_<time>_<platform>_compatibility-matrix.html`, compares several runs.

Everything here except this README is ignored by Git. The harnesses create the folders and refuse
an existing output file. A run worth keeping is promoted to
`evaluators/<family>/baselines/<YYYY-MM-DD>-<platform>-<label>/` in a reviewed change. Before deleting
or renaming a run, check whether a report, comparison or task journal links to it.

Keep a base for comparison, not every attempt: the newest run per family, model and platform, plus
the `scripted-replay` run of each family, including runs below a threshold. Delete repeats, aborted
runs and intermediate attempts. Retain `run.json` and its report together.
Reports prepared for users go in [`06_SoftwareDocu/`](../../06_SoftwareDocu/README.md).

Not here: scratch data (profiles, databases, intermediate builds) stays in each evaluator's own
temporary or ignored work area, and evidence of functional tests and work packages goes to
[`../test-outputs/`](../test-outputs/README.md).
