# WP9 - Download, export and local programs for remote files

**Goal:** results of a remote workbench reach the user's computer, and the actions that open local programs work
where they make sense.

**Needs:** WP8.

## Behavior

| Action today | In a remote workbench |
|---|---|
| Reveal in the file manager, Open folder | **Download...** |
| Open with a program | **Download...** in this package. A copy opened elsewhere would not be saved back, so do not offer to edit it |
| Copy path | The path on the remote machine, with `/` |
| Export a session, artifact or diagnostics capture | Same dialog; the content comes from the engine, the file is written locally |
| Open a downloaded PDF or an artifact in VERA | Unchanged, the viewer reads through the engine |
| Open an HTML report from chat | Download to the cache, then today's confirmation, then the browser |
| Open a packet citation in Wireshark | Download the verified capture to the cache, then open the local Wireshark at the packet |
| Paste or drop an image in chat | Unchanged, `session.image.attach` carries the bytes |
| Drop files from the computer on Files | **Upload** into that folder; asks before replacing a file |

## Changes

1. Engine methods with streamed chunks (WP3): `file.read(workbenchId, path)` returns size, revision and content;
   `file.write(...)` writes to a temporary file beside the target and renames it. Both use the path checks of
   `libraries/core/src/workbench/path-guard.ts`, in the engine.
2. `main/remote/file-transfer.ts`: progress, cancel, one queue per machine, check of size and SHA-256, atomic
   local write. A folder downloads as a ZIP only if a library already in the lock file can write one; otherwise
   leave folders out and say so.
3. Cache for files that a local program opens: `userData/remote-files/<machine>/`, at most 2 GB, oldest first,
   emptied when the machine is deleted.
4. Wireshark: `main/wireshark-snapshots.ts` already keeps private verified copies of captures. Fill such a copy
   from the download and keep the hash and frame checks unchanged.
5. The renderer picks the actions from one capability object per workbench, not from checks for "remote"
   spread over components: `file-actions.tsx`, `downloads.tsx`, `artifacts-tab.tsx`, `session-change-diff.tsx`,
   `chat-file-link.tsx`, `capture-citation.tsx`.

## Watch out

- The name of a downloaded file comes from the remote machine. Clean it for Windows: reserved names, `:`,
  trailing dots, separators. It never decides the target folder.
- A file that changes during the download fails the revision check and is reported, not saved.
- Nothing downloaded is started without a click by the user, and HTML keeps its confirmation.

## Done

- Transfers of 0 bytes, 1 byte, 64 KiB plus 1, and 1 GB are correct, with bounded memory in both processes.
- During the 1 GB download, chat and the terminal stay usable (target of WP0, Q3).
- Cancel, a lost link and a full disk leave no partial file under the final name.
- Tests for names that are invalid on Windows, and for paths that try to leave the workbench.
- One real Wireshark hand-over from a remote capture on Windows, or a note that it is still to be done.

**Release notes, help:** yes, in the four languages.

**Requirements and docs:** new requirements for transfer and cache; `document-viewer-docs-panel.md`,
`artifacts.md`, `official-plugins-communication.md`, `remote-workbenches.md`.
