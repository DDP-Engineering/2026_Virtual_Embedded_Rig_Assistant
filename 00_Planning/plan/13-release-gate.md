# WP13 - Final verification, documentation, clean-up

**Goal:** prove the whole feature once, on real machines, and leave no planning residue.

**Needs:** WP1 to WP11, and WP12 if it stayed in the batch.

## Acceptance on real machines

Desktop on Windows 11 and on Ubuntu 24.04. Remote: a Linux x64 machine reached over a real network, not only WSL.

| # | Scenario |
|---|---|
| A1 | First connection to a clean machine without internet and without Node: install, open, chat, search a PDF |
| A2 | A firmware repository: search, edit, build with a command, commit, Changes and Git tabs |
| A3 | A long build, laptop asleep for 5 minutes, reconnect, result present |
| A4 | A plugin with a device or simulator attached to the remote machine |
| A5 | A machine behind a jump host from `~/.ssh/config` |
| A6 | Local and remote workbenches working at the same time; notifications open the right one |
| A7 | Slow link (100 ms, 5 Mbit/s): typing, scrolling a long chat, opening files |
| A8 | Desktop update with an idle and with a busy engine on the remote machine |
| A9 | Remove VERA from the machine: only its folder is gone, the workbenches remain |

Record date, versions, machine type and the result of each. What could not be run is listed as open in
`remote-workbenches.md`, never as passed.

## Full gate

- `npm run verify:all` and `npm run test:e2e` once on Windows and once on Ubuntu, for the final commit.
- `npm run eval:performance` (quick), local workbench, against the accepted baseline.
- Package smoke for both desktop packages, with the engine inside.

## Documentation

- `remote-workbenches.md` complete: files, protocol, states, limits, tests, open points.
- `project.md`: product description, component table, facts that span components, laws L1, L6 and L7.
- `06_SoftwareDocu/`: one page with the architecture picture and the way of a request.
- README and help pages say what works remotely and what does not.
- CHANGELOG and `unreleased.yaml` reviewed as one story, not eight separate entries.

## Clean-up

- Unused code from intermediate steps, test keys and test machines removed.
- Delete `00_Planning/plan/`. Move "Later candidates" that are still wanted to Gitea issues, after asking the user.
- Publishing a version is a separate decision of the user (`01_Documentation/Releases.md`).
