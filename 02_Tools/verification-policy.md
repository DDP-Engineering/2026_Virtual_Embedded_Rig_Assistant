# VERA verification and handover

How much testing a change, a milestone and a release need. Prioritize the planned work; defer
unrelated cleanup, refactoring and polish.

## Change

The same rules hold for a direct change and for an AEGIS task (see `CLAUDE.md` for the two lanes).

- Run the smallest sufficient tests for the changed behavior and its immediate consumers, plus the
  static checks that cover the change (lint, typecheck, i18n, help, import boundaries). Static checks
  are not test results.
- No complete suites between milestones; address concrete risks with focused checks. After a fix,
  rerun only the affected or failed checks, and reuse passing proof for unchanged source, tests and
  configuration.
- `npm run test:plugins` (one suite per official plugin) runs for a change to a plugin or to the
  plugin system; for one plugin, run its own file. App-only changes skip it.
- A plugin or tool change is proven by a real session turn where the behavior depends on the model
  calling the tool; a unit test alone does not show that the agent can use it.
- An AEGIS task also keeps its review step and ends validate with
  `python .agentic/aegis.py check --task TASK-<id> --strict --run`. One or two review rounds; fix
  what blocks the normal use and move on.

## Milestone

Full testing runs once per milestone (the end of an epic or a batch), on Windows and on Ubuntu 24.04.
WSL2 is accepted for Ubuntu; checks that need hardware or a native desktop session stay open until
they run on native Ubuntu, and are named as open.

The gate is `npm run verify:all` (verify and the plugin suite) and the complete E2E suite
(`npm run test:e2e`, both groups), with the test Python of
[05_Software/tests](../05_Software/tests/README.md#running). A failed gate reruns only its failed or
affected checks; a native E2E spec that fails under load is rerun alone before it counts as a
regression. Record the commit and the results where the milestone is tracked (the epic's ticket or
the last task journal).

## Release

A release reuses the last milestone's proof for unchanged code; otherwise it runs the milestone gate
on both platforms first. It then runs the evaluators against the previous reference runs, builds every
delivery part from the release commit and passes `npm run delivery:verify`. Clean, offline Windows and
real VC++ self-containment remain required before a final (1.0.0) release. The procedure is in
[01_Documentation/Releases.md](../01_Documentation/Releases.md).

Commits, pushes and publication (`npm run delivery:release`) each need the user's own authorization.

## Handover and scratch

A handover states only the scope, the relevant commands and results, the review verdicts, blockers and
the next action. The session that did the work commits it once the user authorizes; no routine
retesting at handover.

Keep one owned scratch folder per task and platform and clean it once its processes have closed;
keep useful original logs and failure diagnostics. Do not multiply mirrors or build archives, and do
not delete unknown Temp folders, user files, other chats' data or pinned runtimes.
