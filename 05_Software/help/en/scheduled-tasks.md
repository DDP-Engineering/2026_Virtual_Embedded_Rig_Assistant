# Scheduled tasks

A scheduled task is a prompt that VERA sends by itself, at the times you choose, in the workbench you choose. Use it for example to build every night, or to summarize the newest logs every Friday. Open the page with **Scheduled tasks** in the sidebar.

## Create a task

Select **New task**, fill in the fields and select **Save**. Nothing changes before you save.

| Field | What it does |
|---|---|
| **Name** | Names the task and the sessions of its runs |
| **Workbench** | Where the task runs. It does not have to be open |
| **Prompt** | What the agent receives, as if you had typed it in a new session |
| **When** | The times of the task, see below |
| **Role**, **Model**, **Reasoning level** | Leave them at the workbench default, or choose others for this task |
| **Permission mode** | What the task may do without asking, see below |
| **Run a missed time when VERA is back** | What happens to a time at which VERA was not running |

The switch in the list turns a task on or off. **Run now** starts it at once, also when it is off. **Delete** removes the task and its history; the sessions of its runs stay. You can have up to 50 tasks.

## Choose the times

| Kind | Example | Notes |
|---|---|---|
| **Once** | 24 December, 09:00 | The task turns itself off when it starts |
| **Every** | Every 2 hours | 15 minutes to 24 hours, counted from the moment you save the interval |
| **On days** | Monday to Friday at 02:00 | At least one day of the week |

Times are the local times of your computer. When the clocks change, a time that does not exist that day moves forward by the length of the change, and a time that comes twice runs once.

## VERA must be running

VERA starts tasks only while it is running and the computer is awake. Its window may be minimized or hidden in the tray.

- Turn on **Minimize to tray on close** in **Settings** → **Data & privacy**. Without it, closing the window ends VERA, and the page says so.
- Turn on **Keep this computer awake** on the same page when tasks run at night.
- Turn on **Start VERA at sign-in** on the same page when tasks should also run after the computer restarts. VERA then starts in the tray, without its window, when you sign in.

A time is missed when VERA could not start the task within 10 minutes. With **Run a missed time when VERA is back**, the task then runs once, however many times it missed. Without it, the task waits for its next time and the history shows **Skipped**.

When a time comes while the previous run of the same task is still active, that time is skipped. When the limit of concurrent turns is reached, the task waits until a turn ends.

## Approvals

A task works in the permission mode you chose for it, and nobody may be there to answer. A run that needs an approval waits for it, with the same notification as any other session. Its result then says **Needs approval** instead of **Running**, or **Needs answer** when it asked a question. While it waits, the task does not run again.

To let a task finish by itself:

- Choose **Auto-edit** and allow the commands that it needs. When the agent asks for a command in this workbench, select **Always allow**. The list is in **Edit workbench** → **Agent and chat** → **Allowed commands**. Some commands always ask, for example recursive deletes and forced pushes.
- Choose **Read-only** for a task that only reads and reports.
- Choose **Bypass** only when you accept that every command runs without asking. VERA asks you to confirm it when you choose it.

See [Permissions](permissions.md) for what each mode allows.

## Results

The list shows the next run and the result of the last one. **Edit** also shows the last 20 runs. Select a result to open its session, where you can read the answer and continue the conversation.

| Result | Meaning |
|---|---|
| **Completed** | The agent finished its answer |
| **Limit reached** | The run ended at one of the limits of a turn, see [Advanced settings](advanced-settings.md) |
| **Failed** | The run ended with the error shown, for example because the workbench folder was moved. VERA also notifies you, as set under **Turn completion** in [Settings](settings.md) |
| **Stopped** | You stopped the run, or closed VERA during it |
| **Interrupted** | VERA ended unexpectedly during the run |
| **Skipped** | The time passed without a run |

Each run gets its own session. After a completed run, VERA archives the sessions of older completed runs and keeps the newest ten. A session in which you wrote a message is never archived.
