# Go back to before a message

Implementation plan, written 2026-12-22 against commit `58df4e2e`, brought up to date 2026-12-26 with
`75fc8a18` (VERA 0.16.0). An AI implements it, one package at a time. Delete this file when the last package is
done.

It is independent of the open epics. Session branches, which UND-4 builds on, are implemented (epic `#447`). See
[Relation to other batches](#relation-to-other-batches).

## What the user gets

1. **Go back to before this message**, on one of their own messages. A dialog lists the files the agent
   changed since then. The user confirms, and VERA puts their earlier content back.
2. A file that somebody or something else changed too is marked and not selected. The user can look at the
   difference and select it.
3. The dialog also lists what is **not** undone: commands, plugin runs and downloads since that message.
4. **The conversation goes back as well**, if wanted: VERA opens a new session with the conversation up to
   that message, and puts the message in the message box, ready to edit. The original session stays.
5. **Undo** on the line that the conversation then shows. It brings back the files as they were just before
   going back.

### Not in this batch

| Left out | Why |
|---|---|
| Undoing what commands and plugin programs did to files | VERA does not see these changes. A copy of the whole folder before each message would be slow and large in a project with build output. |
| Undoing anything on a board, a device or a remote server | It cannot be undone from here. A flashed board keeps its firmware. |
| Undoing Git commits, or using Git for this | Many workbenches are not repositories, and the user's branch and index must not change. |
| Deleting messages inside the same session | The later messages would be lost. A branch gives the same result and loses nothing. |
| Undoing one single edit | Going back to a message covers the need. **Changes** shows each edit. |
| Going back from a delegated child session | The parent's message covers the child's files too. |
| Files changed before this feature exists | VERA has no copy of their earlier content. |

## How it works today

Paths are under `05_Software/src/`.

- Every tool that changes a workbench file goes through `commitChange` in `libraries/core/src/tools/changes.ts`:
  `write`, `edit`, the electrical models, applied candidates and plugin tool modules. It runs in the
  workbench's `WriteQueue`. It adds a `pending` row to `changes`, writes a temporary file, renames it over
  the target, marks the row `applied` and records the event `change.recorded`. `recoverChanges` settles the
  pending rows after a crash.
- A row holds the path, the SHA-256 before and after, and the diff. **It does not hold the earlier content.**
  The diff is empty when it could not be computed within 100 ms and 4,000 edits.
- The rows have no turn. `listChanges` finds the turn through the tool call's `tool.started` event.
- A delegated child session records its changes under its own session. `DelegationsRepository.children`
  lists the children of a session.
- `web_download`, `run_command`, `run_program` and `plugin_install` do not add rows to `changes`.
- `write` and `edit` compare the file with what the session last read (`lastReads`, in memory) and refuse a
  file that changed.
- `SessionService.branch(id, { beforeTurnId, takeMessage })` copies the conversation up to a turn into a new session and
  returns the text and images of that turn's message. It leaves out the rows of `changes` and the events
  `change.recorded`. A turn can be branched when it has `history` in the snapshot. The user message that starts a turn
  carries its `turnId`. App's `createBranch` calls the channel, fills the message box and opens the new session.
- `.vera/.gitignore` ignores everything except the workbench's own configuration, so a new folder in
  `.vera` stays out of Git.

## Decisions

Defaults chosen for this plan. The user can change any of them before UND-1 starts.

| # | Decision | Reason |
|---|---|---|
| D1 | Before each change, keep a compressed copy of the file's earlier content in `.vera/history/<session>/`, named after its SHA-256. | The diff is not enough (see below). `before_sha256` in the row already names the copy, so the database schema does not change. |
| D2 | No fallback to the diff for older sessions. | Two mechanisms for the same thing, and pre-releases keep no compatibility. |
| D3 | The files of a message are those changed by this session since its turn started, and by its child sessions since that time. | The user asked this session; the children worked for it. |
| D4 | A file is selected only when nothing else changed it. Otherwise it is listed, marked and not selected. | The user's own edits must not disappear unnoticed. VERA cannot tell a formatter from the user. |
| D5 | Going back is a change like any other: it has rows in `changes`, copies and events. | So it can be undone, shown and recovered with what exists. |
| D6 | It needs an idle session, with idle children. | A running agent would continue to write. |
| D7 | It is the user's action. It needs no approval, in any permission mode. | The dialog is the confirmation. |
| D8 | The model is told in the next message which files went back. | Otherwise it relies on edits that no longer exist. |
| D9 | The conversation goes back by branching, never by deleting messages. That is the default in the dialog. | Nothing is lost, and `SessionService.branch` does it already. |
| D10 | Copies are deleted with their session. A file over 50 MB gets no copy. | Simple, and the same as for pasted images. |

## Verified behavior

Checked on Windows with a prototype: the real tools and `SessionService`, a temporary database and a scripted
model.

| Behavior | Result |
|---|---|
| Reversing the stored diff | Exact for LF, CRLF, mixed endings, BOM, UTF-16 and Windows-1252, but only with the right encoding, which the row does not hold. |
| Rewriting every line of a file with 500 lines | The diff is stored, and is twice the size of the file. |
| The same with 2,000, 5,000 and 20,000 lines | **The stored diff is empty.** The earlier content is lost today. |
| A gzip copy (level 1) of these files | About a fifth of the size: 43 KB for 224 KB, and 172 KB for 908 KB in 2.3 ms. |
| Going back over three edits of one file, one edit of another and a new file | The earlier bytes came back, and the new file was removed. |
| A file that the user changed after the agent | Recognized, because its SHA-256 differs from the last row. |
| `edit` on a file after going back, without reading it | Refused: "Conflict: the file changed. Read it again before preparing a new change." |
| The agent's `read` and `list` on `.vera/history` | Refused in Auto-edit, allowed in Bypass. |
| Deleting the newest row of `changes`, then adding one | **The new row gets the same ID.** So a change ID cannot mark a point in time. |

**Not checked:** Linux, child sessions, a file open in another program, and how a real model reacts to the note.

## Rules for every package

- Follow `AGENTS.md`. Each package is one AEGIS task, two independent reviews and one local commit on
  `master`. No push.
- Run only the focused tests listed in the package. The full suite runs once, in UND-5.
- Never write a file whose current content differs from what the dialog showed.
- No change to the database schema. No fallback for older sessions.
- The core code imports nothing from Electron.
- New interface text goes into all four locale files. No explanatory text under controls.

Order: UND-1 → UND-2 → UND-3 → UND-4 → UND-5. Nothing is visible to the user before UND-3.

---

## UND-1 Keep the earlier content of changed files

**Result:** VERA keeps what it needs to go back. Nothing visible changes.

### Changes

1. **Copies**, new `libraries/core/src/sessions/file-history.ts`:
   - `keep(sessionId, bytes)` writes `.vera/history/<session>/<sha256>.gz` with a temporary file and a
     rename. It does nothing when the copy exists.
   - `load(sessionId, sha256)` returns the bytes after checking their SHA-256, or nothing.
   - `remove(sessionId)`.
2. **`commitChange`** calls `keep` with `before`, inside the queue and before it adds the pending row. A new
   file has no `before` and gets no copy. A file over 50 MB gets none either.
3. **`SessionService.delete`** removes the folder, beside the one of the pasted images.

### Watch out for

- Every tool that changes files goes through `commitChange`, also the plugin tool modules
  (`plugins/tool-modules.ts`). Add the copy there, not in the single tools.
- When the copy cannot be written, the change fails with the reason. A full disk would stop the change
  itself too.
- Use the asynchronous `gzip`. The main process also serves the window.
- Outside Bypass, the agent's file tools already refuse the folder ("Path is ignored by the workbench").
  In Bypass they reach every file, also this one and the database. Add no new refusal: `load` checks the
  SHA-256, so a damaged copy counts as missing.

### Done when

- After `write`, `edit` and one change by a plugin tool module, the copy has the exact earlier bytes, for
  UTF-8, UTF-16, Windows-1252 and a file with 20,000 changed lines.
- Two changes from the same content keep one copy.
- Deleting the session removes its copies, and no others.
- A damaged or missing copy gives nothing, never wrong bytes.

### Tests

New `file-history.test.ts`; `write-edit.test.ts`, `sessions/changes.test.ts` and the tests of plugin tool
modules.

---

## UND-2 Put the files back

**Result:** `SessionService` can list and restore the files, and undo that.

### Changes

1. **List**, `restorePreview(sessionId, { beforeTurnId } | { restoreId })`:
   - The changes of this session are its `change.recorded` events after the turn's `turn.started`, in event
     order. Those of a child session are its rows with `created_at` from that time on.
   - With `restoreId`: the changes that this restore made.
   - For each path, take its changes in order. The **target** is `before_sha256` of the first, or no file
     when it is `null`. The **expected** content is `after_sha256` of the last.

   | State | When | Selected |
   |---|---|---|
   | not listed | The file has the target content already | |
   | `ready` | The file has the expected content, and each change starts from the result of the one before | yes |
   | `changed` | The file differs from the expected content | no |
   | `mixed` | The file has the expected content, but something else changed it between two changes | no |
   | `unavailable` | There is no copy of the target, or the path cannot be used now | cannot be |

   - Each file also has its current SHA-256, and whether it will be restored, deleted or created again.
   - The commands and programs since then: tool name, text, time and session, from the `tool.started` events
     of `run_command`, `run_program`, `web_download` and `plugin_install`.
2. **Difference**, `restoreDiff(...)` for one path: from the current content to the target, with the limits of
   the existing diffs.
3. **Restore**, `restoreFiles(sessionId, point, files)`, where each file has its path and the SHA-256 from the
   list:
   - Refuse with `BUSY` when the session or a child is active, with `DENIED` in a read-only workbench, an
     archived session or a child session.
   - Take the files one by one through the `WriteQueue`. Compare the current SHA-256 with the given one, and
     leave the file alone when it differs.
   - Write with the same steps as `commitChange`: copy of the current content, pending row, temporary file,
     rename, applied. Move these steps into one function that both use. A file without a target is deleted;
     its row has `after_sha256` `null`.
   - The rows have no `tool_call_id`.
   - One failing file does not stop the others. Return the result for each.
4. **Event.** `change.recorded` gets an optional `restore`: `id`, and `beforeTurnId` or `undoes`. The snapshot
   gets a list `restores` with the position in the conversation, the number of files and whether it was undone,
   and each entry of `changes` gets its `turnId`.
5. **Agent.** Remove the restored files from the session's `lastReads`. The next message then starts with this text, in
   the transcript only. Decide it as `EventsRepository.awaitsBranchNote` does for a branch: the note is needed until
   a later turn has left a message in the transcript, so a prompt rejected for its size does not lose it.

   ```
   [The user put these files back to earlier content: src/main.c, src/new.c (deleted). Your later edits to
   them are no longer on disk. Read a file again before you rely on its content.]
   ```

   List at most 20 paths, then "and N more".

### Watch out for

- Do not use the change ID as the point in time: SQLite uses IDs again after a session is deleted
  (verified).
- Load a copy with the session of its row: a child's copies are in the child's folder. When a child was
  deleted, its files are missing from the list. This is accepted.
- The rows of an earlier restore are part of the list too. Going back twice must work.
- `recoverChanges` compares `after_sha256` with a missing file as `null`. That is right for a deletion; add
  a test. It records the event without `restore`, which is accepted.
- Use `PathGuard` with the scope `filesystem` for an absolute path, as `recoverChanges` does. Keep the refusal
  of files with several links.
- A restored file keeps the permissions of the current one. A file that is created again gets the default
  ones.
- A folder that the agent created stays, empty.
- The user, a background command or another session can write at any time. That is why each file is compared
  again inside the queue.
- The clock can be set back while a child works. The states then show `changed` or `mixed`, and no file is
  lost.

### Done when

- For a session with several turns, edits of one file in one and in several turns, a new file, a stopped
  turn and a child session, going back to each message gives the exact earlier bytes.
- Each state in the table appears in its situation.
- A file that changes between the list and the restore is not written.
- Undoing a restore gives the bytes from just before it. Undoing that works too.
- A crash between the pending row and the rename, and between the rename and `applied`, is settled at the
  next start, also for a deletion.
- The next message contains the note once, also after a restart.
- The agent must read a restored file again before it edits it.

### Tests

New `sessions/restore.test.ts`, with the scripted model and the helpers of `sessions/durable.test-support.ts`;
`sessions/changes.test.ts`, `write-edit.test.ts` and
the shared tests of the reducer.

---

## UND-3 Dialog and line in the conversation

**Result:** the user puts files back from a message.

### Changes

1. **Channels:** `session.restore.preview`, `session.restore.diff` and `session.restore.apply`, by session.
2. **Control** on a user message that starts a turn, beside **Branch from here**: **Go back to before this message**.
   Show it only when a recorded change, a delegated session, a command or a program follows the message. Not in
   a child session, an archived session, a read-only workbench, or on the copied part of a branch. Disabled
   while the session runs.
3. **Dialog:**
   - Files with a checkbox, the path and what happens: restored, **Deleted** or **Created again**. The marks
     **Changed later** and **Also changed by something else**. A file without a copy is disabled: **No earlier
     copy**.
   - One checkbox above the list selects all files that can be selected.
   - Selecting a file's name shows its difference, with the existing patch view.
   - **Not undone:** the number of commands, plugin runs and downloads, which opens to the list.
   - **Cancel** and **Restore N files**.
   - When some files failed, the dialog stays open with the reason at each of them.
4. **Line in the conversation:** "Files put back to before this message: 4", with a link to the message and
   **Undo**. After Undo: "Files brought back: 4". When a file changed meanwhile, Undo opens the dialog.
5. **Changes tab:** the changes of a restore under the heading **Put back**, not under Unassigned.
   `changes.list` adds the restore's ID.
6. **Markdown export:** the same line as in the conversation.
7. **Mock.** Implement the three channels in the mock API.

### Watch out for

- `MessageRow` is drawn for every message. Pass the action and its state through a context, as `BranchingContext` in
  `branch-button.tsx` does, so that only the buttons redraw.
- The list can be long. Limit its height and keep the buttons visible.
- Load the list when the dialog opens, and again after an error. Do not keep an old one.
- The line is not an item of the conversation. Search, bookmarks and the message navigator ignore it. Follow
  `branch-origin`, the line where a branch begins.

### Done when

- Going back and Undo work with the mouse and with the keyboard, in light and dark themes, in a narrow window
  and in the four languages.
- A file changed by the user is not selected, and its difference can be read before selecting it.
- A session without changes after the message shows no control.
- After a restart, the line and its Undo are still there.

### Tests

Component tests for the dialog, the control, the line and the Changes tab; `ipc-router.test.ts`,
`preload/bridge.test.ts`, `mocks/mockApi.test.ts` and the export tests.

---

## UND-4 Take the conversation back too

**Result:** one action takes the files and the conversation back.

### Changes

1. **Dialog:** a choice **Conversation**, with **New session from this message** (default) and **Stay in this
   session**. The first is not available for a turn without `history`, which cannot be branched.
2. **Order:** restore the files, then branch with the message and open the branch through `createBranch`. When
   branching fails, the files stay restored, and the original shows the error and the line with Undo.
3. `session.branched` and `branchedFrom` in the snapshot get an optional number of restored files. The dividing line
   (`branch-origin.tsx`) then says "Files put back:
   4." instead of "Files keep their current content."
4. With no file to restore, the button is **Go back**, and only the branch is made.

### Watch out for

- The restore belongs to the original session, and so does its Undo. The dividing line's link leads there.
- When a file fails, ask nothing more: branch only when all selected files were restored. Otherwise keep the
  dialog open.
- **Branch from here** stays as its own control. It never touches files.

### Done when

- From a message: the files go back, a new session opens with the message in its box, and nothing is sent.
- Undo in the original brings the files back while the branch stays open.
- With **Stay in this session**, the next message carries the note.

### Tests

The component tests of UND-3 and of the branch; one core test that restores, branches and sends.

---

## UND-5 Acceptance and clean-up

**Result:** the feature is checked in the real application, documented and closed.

1. **Native test**, `tests/e2e/restore.spec.ts`, with a scripted model: two turns that change three files →
   change one of them outside VERA → go back → check the files on disk → Undo → restart → the line is still
   there.
2. **Checks with a real model.** Ask the user first which model to use, and record the result:
   - the agent reads a restored file again before it edits it, and does not claim its old edits exist;
   - a session with a delegated child that changed files;
   - on Windows, a file that is open in another program;
   - the size of `.vera/history` after a long real session.
3. **Milestone gate:** `npm run verify` and `npm run test:e2e`, on Windows and Ubuntu, once.
4. **Delete this file.**

## Requirements and documentation

Update them in the package that changes the behavior.

| What | Package | Change |
|---|---|---|
| New requirements | 1–4 | Keep the earlier content of each changed file; restore exact bytes; never overwrite content the user has not seen in the list; undo a restore; tell the model; the dialog and the line. |
| REQ-DATA-f44069c2 | 1 | The copy is kept before the pending row. |
| REQ-DATA-60e025f4 | 2 | `change.recorded` can name a restore. |
| REQ-FUNC-18000001, REQ-UX-18000003 | 3 | Changes of a restore: listed, under their own heading. |
| `.agentic/knowledge/` | 1–4 | `changes.md`, `file-tools.md`, `sessions.md`, `workbench-storage.md` (the new folder), `session-export.md`. |
| Help, four languages | 3, 4 | `chat-and-sessions.md`: going back, what is not undone, and Undo. |
| `CHANGELOG.md`, `release-notes/unreleased.yaml` | 3, 4 | One line and one entry for the feature. |

## Risks

| Risk | Answer |
|---|---|
| The user believes that everything was undone, also a flashed board | The dialog lists the commands and runs that stay, and the help says it |
| The user's own edits are lost | Such files are not selected, the difference can be read, and Undo brings them back |
| Formatters and generators make many files `mixed` | They can be selected in one step. If it happens often, UND-5 reports it |
| `.vera/history` grows | Compressed, one copy per content, deleted with the session. UND-5 measures it |
| Some files are restored and others fail | Each file has its result, and Undo works for those that were restored |

## Relation to other batches

- **Session branches (`#447`, implemented):** UND-4 builds on it. A branch has no copies and no changes from the
  original, so the user goes back from the original.
- **Remote workbenches (`#427`):** ticket `#430` gives the `session.*` channels to an engine that runs beside
  the files. The new ones belong there too, and the copies stay on that machine.
- **Commit and push (`#442`):** independent. After going back, committed files appear as changed in Git.
- **Scheduled tasks (`#452`, implemented):** a run is an ordinary session, so its files can be put back too. After ten
  newer completed runs its session is archived, unless the user sent another message in it. Going back and Undo then
  need the session taken out of the archive first.
