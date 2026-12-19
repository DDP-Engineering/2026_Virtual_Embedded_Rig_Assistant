# CLAUDE.md

## Where AEGIS applies

Use the AEGIS workflow only to implement the product: production code and its tests, built from planned
work packages: Gitea issues, or a batch in `00_Planning/plan/` while one is planned. Delete that folder
once its batch is implemented. Documentation changed as part of such an implementation stays in that task.

Do not open AEGIS tasks, journals or requirements for anything else: repository operations (Git,
remotes, labels, configuration, `02_Tools` setup), planning documents in
`00_Planning/plan/`, standalone documentation, brainstorming, research or questions. Do those directly.

## Security posture

VERA is used with on-premises models when the work is sensitive, or with online models when the user
accepts the exposure or the work is not critical. Keep security work proportionate to that:

- Keep the protections the product has (permission modes and approvals, workbench confinement, the
  credential store and scrubbing of stored secrets, plugin risk rules, the network egress list) and fix
  real defects in them: wrong behavior, data loss, approval or rule text that misstates what a command
  does, anything that runs without the approval its mode requires.
- Do not add hardening on your own initiative: no masking or filtering of the user's environment, no
  official-only restrictions, extra confirmations, sandboxing or encryption layers. Do not report
  trade-offs the code makes on purpose as findings (commands and terminals inherit the user's credential
  variables; plugin programs receive the proxy settings with their credentials); document them in the
  requirement instead.
- Propose new security work only when the user asks, or when a change would send data beyond the user's
  machine and the model provider they chose.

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
