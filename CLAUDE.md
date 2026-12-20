# CLAUDE.md

## Where AEGIS applies

Use the AEGIS workflow only to implement the product: production code and its tests, built from planned
work packages: Gitea issues, or a batch in `00_Planning/plan/` while one is planned. Delete that folder
once its batch is implemented. Documentation changed as part of such an implementation stays in that task.

Do not open AEGIS tasks, journals or requirements for anything else: repository operations (Git,
remotes, labels, configuration, `02_Tools` setup), planning documents in
`00_Planning/plan/`, standalone documentation, brainstorming, research or questions. Do those directly.

## Security posture

VERA's data protection is the user's choice of model: on-premises models for sensitive work, online
models when the user accepts that what VERA sends them (files, help pages, tool output) is no longer
private. Security and privacy are not VERA features:

- VERA hides nothing from the model, the user's screen or the user's own exports: no masking or
  redaction of secrets, paths or identifiers. The model may receive the passwords and secrets the user
  stored in VERA when a task needs them, for example to log in to a device, broker or service. The
  masking and secret refusals the code still has are scheduled for removal; do not extend them.
- Keep the protections against the agent's mistakes and fix real defects in them: permission modes and
  approvals, plugin risk rules, workbench confinement, integrity checks of downloads and packages, and
  the renderer's isolation. Real defects are wrong behavior, data loss, approval or rule text that
  misstates what a command does, and anything that runs without the approval its mode requires.
- Do not add security or privacy features on your own initiative: no masking, redaction or filtering,
  no official-only restrictions, extra confirmations, sandboxing or encryption layers. Do not report as
  findings that secrets, paths or credential variables reach the model, commands, plugin programs, logs
  or exports.
- Propose security work only when the user asks, or when a change would send data beyond the user's
  machine and the model provider they chose; the diagnostics bundle is such an output and stays
  sanitized.

<!-- AEGIS:BEGIN (managed by .agentic/aegis.py init) -->

## AEGIS workflow

This repository uses AEGIS for changes that add or change a durable product
rule: logic, data, security, performance, integrations, or a product-wide UI
rule such as a theme, layout system, accessibility or interaction
convention. For those, read `.agentic/AGENTS.md` first; it routes you to one
step file per stage.

Make other changes directly, with no journal or requirement: a bug fix that
restores intended behavior, a local UI adjustment (one element's position,
spacing, wording or style), a refactor with no behavior change, or a test,
docs or tooling fix. A fix that contradicts an active requirement, adds
behavior, or touches security or data handling uses AEGIS. The user's
explicit choice wins; otherwise start with one line,
`LANE: direct|aegis - <why>`.

- New AEGIS work: run `python .agentic/aegis.py status` (an open task may
  cover it), then follow `.agentic/steps/1_frame.md`.
- An existing task: run `python .agentic/aegis.py brief TASK-<id>` and read
  what its `Read next` line names.

Stages: frame -> specify -> design -> build -> validate -> done; specify and
design have skip rules for work that does not need them. The CLI writes the
journal state:
`advance` finishes a stage, `pause` stops for the user, `log` and `ruling`
record events and decisions. End every session with `advance` or `pause`.

AEGIS guides and never blocks; `python .agentic/aegis.py check` is advisory.
Commits, pushes, merges, tickets, releases and packaging follow the
repository's own procedures, not AEGIS.

Say a deviation when you record one, as one line -
`DEVIATION <stage>: <what> - <why accepted, or what it costs>` - then carry on.

<!-- AEGIS:END -->
