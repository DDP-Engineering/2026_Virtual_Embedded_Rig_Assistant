# WP8 - Open over SSH, machine status, Machines settings

**Goal:** the first version a user can work with.

**Needs:** WP7. Read `ui-theme.md`, `renderer-foundation.md` and the interface rules in `Code_Style.md` first.

## Open over SSH

An action beside the existing ways to open a workbench (Welcome page and the sidebar menu). One dialog, two steps:

1. **Machine:** a text field with suggestions: saved machines first, then aliases from `~/.ssh/config`. The
   resolved user, host and port are shown below. **Connect**.
2. **Folder:** opens at the home folder or the last folder used there. Path field, folder list, up, new
   folder, and a mark on folders that already are workbenches. **Open**, or **Create workbench** for a folder
   without one, which continues in today's New Workbench page.

- While connecting: the current step, and a progress bar with bytes during installation. Cancel always works.
- The first installation asks once, naming the machine, the folder and the size.
- A machine is saved on the first successful connection.

New engine methods for the folder list: `folder.list(path)`, at most 2,000 folders, sorted, hidden ones behind a
switch, unreadable ones marked; `folder.create(path)`. They run before a workbench is open.

## Errors

Each reason of WP6 has a short text and one action.

| Reason | Action |
|---|---|
| `hostKeyUnknown`, `signIn` | **Open sign-in terminal** |
| `hostKeyChanged` | Shows the message of `ssh`. No button that removes the old key |
| `unreachable`, `linkLost` | Try again |
| `unsupported`, `noSpace`, `notExecutable`, `sshMissing`, `engineFailed` | Shows the detail, with Copy |

**Sign-in terminal:** a dialog with a local terminal running `ssh <destination> exit`, using the same `ssh`
program. The user checks the host key or unlocks a key for the agent there, then VERA connects again.
It uses the terminal view of `terminal-tab.tsx` and its own process owner in the desktop, because
`TerminalService` belongs to a workbench. VERA does not read or store what is typed.

## While working

- **Sidebar and title:** machine name beside the workbench name, with a state mark. The tooltip gives the
  destination and folder.
- **Connection lost:** a bar above the message box with the state, the next attempt, **Reconnect now** and
  **Close**. What is on screen stays readable; sending, approvals and edits wait. Drafts are kept.
- **After a reconnect:** open the same folder again, subscribe the visible sessions after their last sequence
  number, and reload the other queries. Until WP11 an interrupted turn shows its usual interrupted state.
- **Sidebar click on a disconnected machine:** connects, then opens.
- **Folder choosers inside a remote workbench** (additional folders, document folders) use the folder step of
  this dialog instead of the system dialog.
- Controls that need the user's computer (Open with, Reveal, dictation into the terminal, interactive browser)
  are hidden for remote workbenches; WP9 brings back the useful ones.

## Settings: Machines

Same layout as the other settings pages: a selector with **Add**, **Edit** and **Delete**, and Cancel and
Save at the top right. Fields: name, destination, port. Actions on the left: **Test connection**, and
**Remove VERA from this machine** after a confirmation that names the folder to be deleted. Workbenches and
their `.vera` folders stay.

## Done

- `e2e/remote-workbench.spec.ts` drives the real desktop against the loopback test SSH server, or a
  child-process link where SSH is missing: add a machine, first install, create and open a workbench, chat
  with an edit, a command and an approval, use Files, Changes, Git and a terminal, cut the link, reconnect,
  switch to a local workbench and back.
- `mock.spec.ts` covers every state and error of the dialog and the bar.
- Keyboard use, focus return, screen-reader names and the narrow window follow `ui-theme.md`.
- One real session against WSL with a real `sshd`, described in the hand-over with screenshots.
- All texts in en, ro, de and fr. Help: a new page "Remote workbenches" in the four languages, and the network
  share entry in `troubleshooting.md` points to it.

**Release notes:** CHANGELOG and `unreleased.yaml`.

**Requirements and docs:** new requirements for the dialog, the states and the Machines page;
`renderer-foundation.md`, `workbench.md`, `terminals.md`, `help.md`.
