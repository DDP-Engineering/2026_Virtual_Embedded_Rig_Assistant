# Commit and push from the interface

Implementation plan, written 2026-12-22 against commit `58df4e2e`. Checked again on 2026-12-26 against
`75fc8a18` (VERA 0.16.0): the Git code it describes has not changed. An AI implements it, one package at a time.
Delete this file when the last package is done.

This batch is independent of the remote-workbenches batch (epic `#427`). See
[Relation to the SSH epic](#relation-to-the-ssh-epic) if both are open.

## What the user gets

In **Changes and artifacts → Local changes**, for a workbench with Git status enabled:

1. **Stage** or **Unstage** one file, or all of them.
2. Write a message and press **Commit**. The staged files are committed on the current branch, with the
   user's own name, hooks and signing.
3. Press **Push to origin/main (2)**. The button names the destination and the number of commits. For a
   branch that is not on the remote yet, it reads **Publish `<branch>` to origin**.
4. When Git refuses, see one sentence that says why, and Git's own output below it.

Everything runs on the user's click. The agent gets no new tool: it keeps using the Git plugin, with
its approvals.

### Not in this batch

| Left out | Why |
|---|---|
| Pull, fetch, merge | A pull can stop in a conflict, which needs its own screen. A rejected push tells the user to pull in a terminal or to ask VERA. |
| Force push, amend, undo commit, discard changes | They can destroy work. |
| Creating or switching branches | Separate feature; the terminal and the agent cover it. |
| Staging part of a file | Needs a selection interface in the diff viewer. |
| Resolving conflicts | See the first row. |
| A commit message written by the model | Useful, but needs a one-off model call with its own cost and model choice. |
| Background fetch | VERA would contact the remote without a user action. |

## How it works today

- `main/git/` (under `05_Software/src/apps/desktop/src/`) only reads. `GitReader` in `read.ts` runs Git
  on a private copy of the metadata, with a generated config, no hooks, no transport and an almost empty
  environment. This is deliberate: it runs unattended whenever files change (REQ-SEC-1b68aa62).
- `GitStatusService` publishes `git.status` events for one visible view, and `GitWatch` refreshes it when
  the index, HEAD, refs or files change.
- `GitReview` in `renderer/components/documents/git-review.tsx` shows Unstaged and Staged through its
  local component `LocalGroup`. `App.tsx` mounts it when `interface.git_status` is on, with or without a
  session.
- The status covers only paths inside the workbench folder. The repository can be larger.
- The channels are defined in `libraries/shared/src/ipc.ts` and handled in `main/index.ts`, with the
  active workbench supplied by `gitScope`.

**The isolated reader cannot commit or push.** It has no remotes, no identity, no hooks and no credential
helper. This batch adds a second, separate path that uses the user's real Git setup. Do not loosen
`GitReader` to share it.

## Decisions

Defaults chosen for this plan. The user can change any of them before GCP-1 starts.

| # | Decision | Reason |
|---|---|---|
| D1 | A separate class, `GitWriter`, runs Git in the real repository with the user's own config, hooks, signing and credential helper. | A commit from VERA must equal a commit from the user's terminal. |
| D2 | `GitWriter` changes something or uses the network only on a click. The state it reads automatically (D6) runs with hooks, fsmonitor and transport off. | Keeps REQ-SEC-1b68aa62 true: nothing from the repository runs unattended. |
| D3 | Stage by exact path. Commit exactly the index, never `-a` and never `git commit -- <paths>`. | `commit -- <paths>` takes the file from disk and would ignore what the user staged. |
| D4 | Refuse the commit if the index or HEAD changed after the panel last showed them. | An agent turn or a terminal can stage files between the look and the click. |
| D5 | Refuse the commit when files outside the workbench are staged, and name up to five. | The panel does not show them, so the user would commit files they never saw. |
| D6 | One read, `git.commitState`, returns what the buttons need: operation in progress, outside files, push destination and count, and the token for D4. | The isolated status has no remotes and hides outside paths. |
| D7 | No confirmation dialog for commit or push. The push button shows the destination and the count. | A click on a button that says what it does is the consent. |
| D8 | Never force. The refspec is always explicit: `refs/heads/<local>:refs/heads/<remote>`. | Independent of the user's `push.default`. |
| D9 | Never guess the author. Pass `-c user.useConfigOnly=true`. | Without it Git builds a name and e-mail from the OS account (verified). |
| D10 | A sign-in window of the user's credential helper may open. Git never asks in a hidden console. | The push is the user's action, so Git Credential Manager can show its own window. |
| D11 | No setting of its own. The controls follow **Show Git status in Files**. | One switch for the Git interface. |

## Verified Git behavior

Checked on Windows with Git 2.56.1 in throwaway repositories. **Not checked on Linux**; the tests of each
package must pass there too.

| Behavior | Result |
|---|---|
| `git --literal-pathspecs add -A --pathspec-from-file=- --pathspec-file-nul` | Stages names with spaces and brackets, deletions, and both sides of a rename. |
| The same with one path that no longer exists or was never tracked | Exit 128, and **nothing** is staged. Refresh and report; do not retry a subset. |
| `add` with a line-ending warning | Exit 0 with text on stderr. Stderr alone is not a failure. |
| `git reset -q --pathspec-from-file=- --pathspec-file-nul` | Unstages, also on a branch without commits. `git restore --staged` fails there (`could not resolve 'HEAD'`). |
| `git commit -F -` | Keeps lines that start with `#` and accepts UTF-8 from standard input. An empty message or an empty index gives exit 1. |
| A name that differs only in letter case, on Windows | Git reports no change and `add` does nothing. Not an error. |
| Hooks with `ucrt64\bin\git.exe` called directly and no Git folder in PATH | They run, and find `sh` and `sed`. Hook output goes to stderr. |
| Stopping only the Git process during a slow hook | The hook **keeps running**. Stopping the whole process tree ends it, with no commit and no `index.lock` left. |
| No `user.name` or `user.email` | Git invents an identity and commits. With `user.useConfigOnly=true` it stops with exit 128. |
| `.git/index.lock` exists | Exit 128, `Unable to create … index.lock`. |
| `git diff --cached --raw -z --no-renames` | Lists all staged files of the repository, including those outside the workbench folder, and works without commits. |
| `git for-each-ref` with `%(upstream)`, `%(upstream:remotename)`, `%(upstream:remoteref)`, `%(upstream:track,nobracket)` | Gives the destination and `ahead N`, `behind N` or `gone`. All empty when there is no upstream. A different remote branch name is handled. |
| `git for-each-ref` with `%(push:remotename)` | Names the remote set by `branch.<name>.pushRemote` or `remote.pushDefault`, also without an upstream. `%(push:remoteref)` stays empty, so do not use it. |
| `git push --porcelain` | One line per branch, starting with a flag: `*` new, `=` up to date, `!` refused; a normal update starts with a space. |
| Remote has newer commits | Exit 1, `!` with `[rejected] (fetch first)`. |
| A hook on the server refuses | Exit 1, `!` with `[remote rejected] (…)`, and the server's text on stderr as `remote: …`. |
| Unreachable or missing remote | Exit 128 and no branch line. |
| HTTP 401 with no helper and `GIT_TERMINAL_PROMPT=0` | Exit 128 at once: `terminal prompts disabled`. |
| `git commit -F -` during a merge | Refused while a conflict is unresolved. After that it creates the merge commit with both parents. |

## Rules for every package

- Follow `AGENTS.md`. Each package is one AEGIS task, two independent reviews and one local commit on
  `master`. No push.
- Run only the focused tests listed in the package. The full suites run once, in GCP-4.
- `main/git/*` must not import Electron. The SSH epic moves this folder into an engine without Electron.
- No migration, no change to `workbench.yaml`, no new stored data.
- Do not mask Git output. Show it as Git wrote it, limited in size.
- New interface text goes into all four locale files. No explanatory text under controls.
- Tests use temporary repositories and a local bare repository as the remote. They set
  `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_NOSYSTEM`, so that the developer's own identity, hooks and signing
  play no part. No test uses the network or a real account.

Order: GCP-1 → GCP-2 → GCP-3 → GCP-4. Each package leaves a working product.

---

## GCP-1 Stage and unstage

**Result:** the user stages and unstages files from Local changes.

### Changes

1. **`main/git/write.ts`, class `GitWriter`.**
   - Start Git through `ProcessHost` (`createDesktopProcessHost`), with no shell and the repository root
     as the folder. Paths go through `input`, separated by NUL. Use `group: true` on Linux only, which
     also separates Git from the terminal VERA was started from.
   - Find Git with the existing `installedGit` and require 2.40, as `GitReader` does. Share the version
     check instead of copying it.
   - Environment: `commandEnvironment(host.env)`, without the variables listed by
     `git rev-parse --local-env-vars` (`GIT_DIR`, `GIT_INDEX_FILE` and the others), plus
     `GIT_TERMINAL_PROMPT=0` and `LANGUAGE=en`. Do not set `LC_ALL`: hooks would inherit it, and it can
     break their UTF-8 output.
   - Stop with `killProcessTree`, on cancel, on timeout and when VERA quits (add it to the
     `drainShutdown` list in `main/index.ts`).
   - Return the exit code, stdout, and the last 64 KB of stderr.
2. **`main/git/write-service.ts`, class `GitWriteService`.** Follow the shape of `GitDiffService`, with
   the same `scope()`. Stale workbench or lease → `CONFLICT`; Git status off, or a read-only workbench →
   `DENIED`; another write running → `BUSY`. Add `readOnly` from the snapshot to `gitScope`.
3. **Channels.**
   - `git.stage` and `git.unstage`: workbench, lease and either `paths` (1–5000) or `all: true`. Reply:
     `{ state: "done" }` or `{ state: "failed", reason, output }`.
   - Resolve each path with `display.resolve`, as `git.diff` does, then add the repository prefix. A path
     must be in a fresh status read; a rename adds its other side. For `all`, take the paths from that
     read.
   - Reasons: `changed` (a path disappeared), `locked` (index lock), `missing-git`, `unsupported`,
     `timed-out`, `failed`.
   - Time limit: 60 seconds.
4. **Interface**, in `LocalGroup`: a Stage or Unstage button on each row, and Stage all or Unstage all in
   the group heading. After a reply, call the existing `refresh()`; the watcher can be limited.
5. **Mock.** `mockApi.ts` answers `no-repository` today. Give one mock workbench a ready status with
   staged, unstaged and conflicting files, and let the new channels move files between the groups.

### Watch out for

- The row is one button today. Do not nest buttons: put the action beside it, named after its file
  ("Stage src/main.c"), and keep keyboard focus in the list after a file moves to the other group.
- Leave conflicting files out of Stage and Stage all. Staging one marks the conflict as resolved.
- Disable Stage all while the status is `truncated`: VERA would stage only part of the changes.
- Stage all includes `.vera/workbench.yaml`, `WORKBENCH.md`, `.veraignore` and `skills/`. This is
  intended: VERA's own `.vera/.gitignore` marks them as shared.
- An unsupported repository (config includes or filters in its own config, sparse checkout) shows no
  status, so it gets no controls either. Keep it that way.

### Done when

- One file, all files, a deletion, a rename, a name with spaces and brackets, and a branch without commits
  can be staged and unstaged, on a real repository.
- With the workbench in a subfolder, Stage all leaves changes outside it alone.
- A path outside the workbench, or one missing from the status, is refused before Git starts.
- An existing `index.lock` gives `locked`; VERA never deletes the lock.
- A read-only workbench and a stale lease are refused.
- The isolated reader's tests pass unchanged.

### Tests

New `main/git/write-service.test.ts` on real repositories; existing `safe-status.test.ts`,
`status-service.test.ts`, `ipc-router.test.ts`, `preload/bridge.test.ts` and `git-review.test.ts`.

---

## GCP-2 Commit

**Result:** the user writes a message and commits the staged files.

### Changes

1. **`git.commitState`** (workbench and lease). It runs by itself after each status update, so every
   command in it uses `-c core.fsmonitor=false`, `-c core.hooksPath=<absent path>`,
   `GIT_OPTIONAL_LOCKS=0`, `GIT_NO_LAZY_FETCH=1` and an empty `GIT_ALLOW_PROTOCOL`. It returns:
   - `operation`: `none`, `merge` or `other` (rebase, apply, cherry-pick or revert), from the files named
     by `git rev-parse --git-path`. In a linked worktree they are not in `.git`.
   - `outside`: number of staged files outside the workbench, and up to five names.
   - `token`: SHA-256 of the HEAD reference, its commit and
     `git diff --cached --raw -z --no-renames --no-abbrev`.
   - `message`: during a merge, the content of `MERGE_MSG` without its `#` lines.
2. **`git.commit`** (workbench, lease, `message`, `token`). Compute the token again and answer `changed`
   if it differs. Then run
   `git -c user.useConfigOnly=true commit --cleanup=whitespace -F -`, with the message on standard input.
   Reply with the short commit ID, or a reason and Git's output.
   - Reasons: those of GCP-1, `identity`, `outside`, `operation` and `cancelled`.
   - A failed hook or signature is `failed`: Git's output says which.
   - Time limit: 10 minutes, because hooks can run builds and tests.
3. **`git.cancel`** (workbench and lease) stops the running write. Afterwards read HEAD: if it moved, the
   commit was made, so report that.
4. **Interface**, at the top of Local changes: the message field, **Commit** and, while it runs,
   **Cancel**.
   - Commit is disabled with an empty message, nothing staged, a conflict, a detached HEAD, an operation
     of type `other`, or files staged outside. Except for the first two, one line says why.
   - `Ctrl+Enter` in the field commits.
   - Keep the draft, the running operation and the last result in a module-level store per workbench, as
     `composer-drafts.ts` does, so they survive switching panels. Clear the draft only after success.
   - `identity` shows the two `git config` commands to run.

### Watch out for

- `git.commitState` needs three or four short Git processes. Run them in parallel, and drop a reply that
  belongs to an older status.
- A hook can change files and the index. Refresh after success and after failure.
- Without `--cleanup=whitespace`, a user's `commit.cleanup=strip` would drop lines that start with `#`.
- Do not parse the text of `git commit`. Success is exit 0; the ID comes from `git rev-parse --short HEAD`.
- Closing the panel or switching the workbench does not stop a commit. Quitting VERA does.

### Done when

- Only the staged content is committed; a file that also has unstaged changes keeps them.
- `changed` is returned when something is staged between the state read and the commit.
- With a file staged outside the workbench, no commit is made and the file is named.
- A failing hook leaves HEAD as it was, shows the hook's output and keeps the message.
- Cancel during a slow hook leaves no process, no commit and no lock.
- Without an identity, no commit is made.
- A merge whose conflicts were resolved elsewhere is concluded with two parents.
- With a hook and an fsmonitor program in the repository's config, `git.commitState` starts neither.

### Tests

`write-service.test.ts` for all of the above; `git-review.test.ts` for the disabled states, the kept draft
and the keyboard.

---

## GCP-3 Push

**Result:** the user sends the branch's commits to the remote.

### Changes

1. **Extend `git.commitState` with `push`:**
   - `none`: no remote, a detached HEAD or a branch without commits. No button.
   - `ready`: remote, remote branch, the local commit to send, `ahead`, `behind`, and whether it is a
     first publication.
   - `choose`: several remotes and nothing that says which. Return their names, with `origin` selected.

   Pick the remote in this order: `%(push:remotename)`, the upstream's remote, the only remote. The branch
   is the upstream's branch when the remote is the upstream's, otherwise the local name. For a first
   publication, count with `git rev-list --count <branch> --not --remotes=<remote>`. An upstream marked
   `gone` is a first publication to the same name.
2. **`git.push`** (workbench, lease, `remote`, `branch`, `commit`): the destination and the commit that the
   button showed. Answer `changed` if any of them is different now. The remote must be in the output of
   `git remote` and must not start with `-`. Run
   `git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 push --porcelain <remote> refs/heads/<local>:<remote branch>`,
   with `--set-upstream` only when the branch has no upstream or its upstream is `gone`.
   - Take the result from the porcelain line, not from the exit code alone.
   - Reasons: `behind` (`[rejected]`), `refused` (`[remote rejected]`), `sign-in`, `unreachable`,
     `changed`, `cancelled`, `timed-out`, `failed`.
   - `sign-in` and `unreachable` come from Git's text. When unsure, use `failed`. The output is always
     shown.
   - Time limit: 30 minutes, the same as the Git plugin.
3. **Interface:** the push button next to Commit, a remote selector only for `choose`, and Cancel.
   - Disable it when nothing is ahead. When `behind` is above zero, keep it enabled: the count comes from
     the last fetch and can be old.
   - `behind` says: "The remote has commits you don't have. Pull them in a terminal or ask VERA, then push
     again."
   - After Cancel or a timeout, say that the result is unknown. The next push answers "up to date" if it
     had arrived.
4. **Network list:** add a row to **Network egress** in `.agentic/knowledge/system-runtime.md`: the
   configured remote of the workbench's repository, only when the user presses Push.

### Watch out for

- Do not set `GCM_INTERACTIVE=never`, unlike the Git plugin. Here the user is present, and the credential
  manager can open its window.
- Do not start any fallback prompt of our own. VERA never asks for, sees or stores the Git password.
- SSH remotes: `ssh` needs an agent or a key without a passphrase. With no terminal it fails with
  `Permission denied` or `Host key verification failed`: both are `sign-in`.
- A `pre-push` hook can run for minutes. Cancel must stop the whole tree.
- A successful push updates `refs/remotes/…`. `GitWatch` follows the current branch, not that folder, so
  read `git.commitState` again after each push.

### Done when

- On a local bare repository: a normal push, a first publication with upstream, a remote branch with
  another name, a `gone` upstream and "up to date" all give the right result and count.
- A remote with newer commits gives `behind`, and neither side changes.
- A server hook that refuses gives `refused`, with the server's text.
- A local HTTP server that answers 401 gives `sign-in` within seconds, with no prompt.
- A commit added after the button was drawn gives `changed`.
- No code path can add `--force`, `+` or a tag.

### Tests

`write-service.test.ts`, and `git-review.test.ts` for the button text, the selector and the failure texts.

---

## GCP-4 Acceptance and clean-up

**Result:** the feature is checked in the real application, documented and closed.

1. **Native test:** extend `tests/e2e/git-diff-tabs.spec.ts`, or add a spec beside it: a real repository
   with the workbench in a subfolder → stage, commit and push to a local bare repository → the lists empty
   and the count goes to zero.
2. **Checks with real accounts.** Ask the user first; use a repository they name. Record each result:
   - HTTPS with Git Credential Manager, signed in and signed out (its window must open in front);
   - SSH with an agent, and with a passphrase and no agent;
   - signed commits, with the passphrase cached and not cached;
   - the same on Ubuntu 24.04, starting VERA from a terminal and from the menu.

   If a prompt can hang unseen, fix that before closing.
3. **Milestone gate:** `npm run verify:all` and `npm run test:e2e`, on Windows and Ubuntu, once.
4. **Delete this file.**

## Requirements and documentation

Update them in the package that changes the behavior.

| What | Package | Change |
|---|---|---|
| New requirements | 1, 2, 3 | Stage and unstage within the workbench; commit the reviewed index with the user's Git setup; push without force to the shown destination; writes and network only on a user action. |
| REQ-SEC-1b68aa62, REQ-SEC-b24a8722 | – | Stay as they are. `git.commitState` must satisfy the first. The names of outside files in the refusal are not part of the status. |
| REQ-UX-a60c458a | 1, 2 | Add the controls to the description of Local changes. |
| `.agentic/knowledge/files-git-status.md` | 1, 2, 3 | Describe the write path beside the read path, its channels and its files. |
| `help/<language>/documents-and-search.md`, four languages | 1, 2, 3 | It calls the view read-only today. Add staging, commit, push, and what to do when a push is refused. |
| `CHANGELOG.md`, `release-notes/unreleased.yaml` | 2, 3 | One line and one entry each. GCP-1 is covered by the commit entry. |

## Risks

| Risk | Answer |
|---|---|
| A prompt waits where nobody sees it | No terminal, `GIT_TERMINAL_PROMPT=0`, time limits, Cancel, and the real-account checks of GCP-4 |
| The agent changes the index while the user reviews it | The token of D4 |
| A hook runs unattended | Automatic reads turn hooks and fsmonitor off (verified for `git diff --cached`), and a test proves it |
| Git changes the words `[rejected]` or `[remote rejected]` | The `!` flag still marks the failure; an unknown text becomes `failed`, with the output shown |

## Relation to the SSH epic

Ticket `#430` splits `main/index.ts` and gives every `git.*` channel to the engine that runs beside the
files. The new channels belong there too.

- **This batch first:** the new files move together with `main/git/`.
- **`#430` first:** register the handlers and `GitWriteService` in the engine instead of `main/index.ts`.
- On a remote workbench, Git uses the identity, keys and credential helper of the remote machine. A
  sign-in window cannot open there, so the push answers `sign-in`.
