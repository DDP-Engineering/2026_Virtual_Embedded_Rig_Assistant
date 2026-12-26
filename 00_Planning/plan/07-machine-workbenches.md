# WP7 - Workbenches identified by machine and folder

**Goal:** the desktop can hold local and remote workbenches at the same time and sends every request to the
right engine.

**Needs:** WP6.

## Data, all at version 1

- `settings.machines`: a list of `{ id: uuid, name, destination, port? }`, up to 50. Optional, absent by default.
- `recentWorkbenchSchema`: optional `machine: uuid`. An entry of a deleted machine is removed with it.
- Requests that name a folder get an optional `machine`: `workbench.open`, `workbench.create`,
  `workbench.inspect`, `workbench.scanDocs`, `workbench.previewDocs`, `workbench.relativeFolder`,
  `workbench.recent` (`remove`, `pin`, `move`, `reveal`).
- `WorkbenchSnapshot`, activity rows and unread replies get an optional `machine: { id, name }`, added by the
  desktop when it passes on an engine's answer. Absent means this computer.
- `workbenchKey(machine, folder)` in `@vera/shared`: the only way to compare or index workbenches.

## Link registry

`main/remote/link-registry.ts` holds the local link and one link per connected machine, and knows which one is
in the foreground.

| Request | Goes to |
|---|---|
| Names a machine | That machine's link, connected first if needed |
| Names a session or workbench | The link known to hold it; the foreground link first when two hold the same id |
| Names neither | The foreground link |
| Activity, unread replies, busy state | All links, combined |

- Learn owners from answers and events (`opened`, `session.list`, `session.activity`), and forget them when
  the link closes. An unknown id goes to the foreground link, which answers `NOT_FOUND` as today.
- Events are passed on from every link. The desktop drops workbench events of workbenches that are not in the
  foreground, by the rule in `workbenchChanged` (`main/index.ts`), and adds the machine.
- App events of an engine (`session.capacity`, `indexer.status`, `plugins.catalog`, provisioning) reach the
  renderer only from the foreground link.
- Switching between machines keeps a busy workbench running in its engine, as `WorkbenchRuntimes` does today.
- An idle machine without open workbenches is disconnected after 10 minutes.

## Also touched

- `unread-completions.ts`, `session-notifications.ts`, `openActivitySession`: compare by key. Opening a
  notification of a disconnected machine connects first.
- `session-order.ts`: stays keyed by workbench id.
- The missing-folder check of recents (`missing`) runs for local entries only. A remote entry shows whether its
  machine is connected.
- `chat-import.ts`, `profile-terminal.ts`: local workbenches only.
- **Scheduled tasks:** the `workbench` of a task gets the optional `machine` too, in place at version 1.
  `sameWorkbench` (`workbench-runtimes.ts`) and the task editor compare by key. A run for a remote workbench needs
  the connection; without it, the run is recorded as `failed`.
- Quit and update restart: count busy remote sessions like local ones, then close links after the local engine.
- `diagnostics` export: engine logs of a remote machine are not included; say so in the knowledge page.

## Renderer, without new screens

About 20 places in `App.tsx`, `workbench-navigation.tsx`, `activity-view.tsx`, `workbench-editor.tsx` and
`workbench-create.tsx` compare `.folder`; `scheduled-task-editor.tsx` has its own `workbenchKey`. Replace them with
the shared key. Query keys that contain only a folder get
the machine too. The mock API gets one remote workbench for tests.

## Done

- With two child-process engines and the local one: sessions run in all three at once, approvals and stop
  reach the right engine, and the same workbench copied to two machines never mixes sessions or drafts.
- Restarting VERA keeps remote entries in the list without connecting to them.
- Closing a link while a request runs gives `remote.linkLost`, and other links are not disturbed.
- A search finds no direct comparison of two workbench folders outside `workbenchKey`.

**Focused checks:** registry and settings tests, `session-notifications` and `unread-completions` tests,
`e2e/workbench-runtimes.spec.ts`, `background-sessions.spec.ts`, `workbench-navigation.spec.ts`.

**Requirements and docs:** revise the requirements for recents, activity and workbench identity;
`workbench.md`, `app-data.md`, "A workbench is a plain folder" in `project.md`.
