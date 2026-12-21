# AGENTS.md

## Where AEGIS applies

Use the AEGIS workflow only to implement the product: production code and its tests, built from planned
work packages: Gitea issues, or a batch in `00_Planning/plan/` while one is planned. Delete that folder
once its batch is implemented. Documentation changed as part of such an implementation stays in that task.

Do not open AEGIS tasks, journals or requirements for anything else: repository operations (Git,
remotes, labels, configuration, `02_Tools` setup), planning documents in
`00_Planning/plan/`, standalone documentation, brainstorming, research or questions. Do those directly.

## Repository layout

Place new files by responsibility; each folder's README holds its inventory. The other numbered
folders are listed in `README.md`.

- `.agentic/`: the description of the software (context, component knowledge, requirements). `00_Planning/plan/`:
  temporary work packages, deleted once implemented. `06_SoftwareDocu/`: explanatory software documentation. `07_Delivery/`: selected, validated deliveries.
- `02_Tools/environment/`, `build/`, `release/`: setup and the pinned toolchain, build and static
  checks, packaging and release-environment launchers. Their JavaScript imports packages through
  `environment/software.mjs` from `05_Software/node_modules`; never install a second dependency tree.
  `runtime/` and `cache/` are ignored; evaluator scratch never goes into `cache/`.
- `05_Software/src/`: product code, with its unit and component tests beside it.
- `05_Software/tests/`: functional suites in `tooling/`, `integration/`, `packaging/` and `e2e/`.
  `fixtures/` holds input data only; `support/` holds runners, reporters and fixture generators.
- `05_Software/evaluators/<family>/`: harnesses that produce measurements and scores. Each family folder
  holds its code with the entry point `run.mjs`, its method in `README.md`, its frozen `cases/` and
  its accepted `baselines/`. Generated runs go to `05_Software/evaluation-outputs/<family>/<date>_<time>_<platform>_<subject>/`,
  evidence of functional tests to `05_Software/test-outputs/<spec-name>/`; Git ignores both.
- Product code never imports tests or evaluators. Run npm and node from `05_Software` through
  `python ../02_Tools/environment/npmw.py`.

## Pre-release policy (until 1.0.0)

Every VERA version below 1.0.0 is a pre-release. Much of VERA will still change, and compatibility
code during this period would grow the code's complexity enormously, so pre-releases implement no
migration and no compatibility with earlier builds. Treat the current project layout,
configuration and data contracts as authoritative. Unless the user explicitly requests otherwise:

- Do not implement data migrations, backups made before an upgrade, legacy-layout detection,
  readers or fallbacks for earlier formats, guards for data written by a newer version
  (read-only modes, "too new" errors), upgrade-safety checks or upgrade fixtures.
- Keep the stored format and schema version fields (settings, credentials, window state, renderer
  layout, `workbench.yaml` `format`, the workbench database `schema_version`, exports and caches):
  they will be used after the first release. During development every one of them is `1` and is
  never incremented.
- Change a stored format in place at version 1, and update code, tests, fixtures and documentation
  together. Any other version value is invalid data, reported like other invalid data. Data written
  by an earlier development build may stop loading; delete or recreate it instead of converting it.
- Upgrade and migration safety (law L10 in `.agentic/context/project.md`) is deferred until 1.0.0, the first
  public release. The application's update feature itself (download, SHA-512 check, install) is a
  feature, not compatibility, and stays.
- CHANGELOG entries and release notes never promise an upgrade path from an earlier pre-release;
  a breaking change to stored data gets one CHANGELOG line saying what to delete.

## Language

Code, commit messages, CHANGELOG and internal documents (planning, specifications,
READMEs, AEGIS records) are written in English. User-facing text (interface, help, release notes)
exists in English, Romanian, German and French.

## Changes, versions and release notes

- Every notable change adds one line under `## [Unreleased]` in `CHANGELOG.md`; a change a user can
  see also adds an entry to `05_Software/release-notes/unreleased.yaml`. Format, limits and the
  release procedure: `01_Documentation/Releases.md`. Read only the top of `CHANGELOG.md`.
- The app version has one source, `05_Software/src/apps/desktop/package.json`; change it only with
  `02_Tools/release/set-version.mjs`. A changed plugin raises the `version` in its `plugin.yaml`.
- Before running `set-version`, follow the dependency review in `01_Documentation/Releases.md` and
  report which updates should ship with the release and which should be deferred. Keep the review read-only.

## Code style and license

- Read `01_Documentation/Code_Style.md` before writing code; Biome, TypeScript and the `check:*`
  scripts enforce the rest.
- Do not write comments in code: no line or block comments, TSDoc/JSDoc or Python docstrings, and no
  requirement, task or ticket references (`REQ-…`, `TASK-…`, issue numbers) in code. Express intent
  through names and tests; requirements link to tests through `linked_tests`, not comments. Only
  tool directives that change behavior stay (`biome-ignore`, `@ts-expect-error`, `@vitest-environment`,
  `@vite-ignore`, `# noqa`, `# type: ignore`, `# fmt: skip`, PEP 723 `# /// script` blocks, shebangs),
  without explanatory text. A module docstring stays only where the code reads `__doc__`. When you
  edit code that still has comments, remove them.
- Licensing is declared once in `REUSE.toml` and `LICENSE.txt`. Do not add license or copyright
  headers to files.

## Implementation branch and commits

Implement work packages directly in the shared checkout on `master`.
Create one local commit per ticket after its implementation has passed the required validation.
The user has authorized these local commits; record that authorization in the task journal.
Use a recorded base commit and the complete uncommitted candidate for review and validation when
the working branch and the configured default branch are both `master`.
Remote publication still follows the repository's approval requirements.

## Automated implementation cycle

The user has authorized sequential implementation of every work package in the current
`00_Planning/plan/` batch, while one exists.
The coordinating chat creates one Codex implementation chat per eligible ticket, on `master` in
autopilot, and may send follow-up instructions for progress and corrections. Keep only one
implementation chat active in the shared checkout. Implementation chats prepare and validate the
candidate, then hand it back without committing. The coordinating chat verifies the completed
candidate and makes the authorized local commit before starting the next eligible ticket.
Track completion using validated commits and task journals; an open Gitea issue alone does not mean
the work is unimplemented. The cycle ends after every planned work package and final verification.

## Security posture

VERA's data protection is the user's choice of model: on-premises models for sensitive work, online
models when the user accepts that what VERA sends them (files, help pages, tool output) is no longer
private. Security and privacy are not VERA features:

- VERA hides nothing from the model, the user's screen or the user's own exports: no masking or
  redaction of secrets, paths or identifiers. The model may receive the passwords and secrets the user
  stored in VERA when a task needs them, for example to log in to a device, broker or service.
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

## Validation and handover

Follow `02_Tools/verification-policy.md`, the project policy overriding generic
AEGIS full-suite-per-ticket rules. Per ticket use focused checks, explicit Done
criteria, static/strict checks and both independent reviews. Full testing runs only
at milestone gates, once, owned by the last ticket OR the coordinator. Reuse valid
proof; no routine handover retesting or historical-cache audits. Keep handover
concise and clean owned scratch data. Prioritize implementation; defer unrelated
refactoring and polish. Final release checks and publication authority still apply.
`npm run verify` covers the app; the official plugins' suite (`tests/plugins`, `npm run test:plugins`)
runs for a plugin or plugin-system change and before a delivery (`npm run verify:all`).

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
