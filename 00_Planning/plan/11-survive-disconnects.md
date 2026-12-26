# WP11 - Work continues through a lost connection

**Goal:** closing the laptop or losing the network does not end a build, a test run or a turn.

**Needs:** WP8. Uses Q6 and Q7 of WP0.

## Behavior

- Commands, programs and terminals keep running on the remote machine while VERA is away.
- A turn continues until it needs the model, then waits for the connection. After reconnecting it goes on by itself.
- Approvals and questions wait. Their existing time limits keep counting.
- VERA shows what happened meanwhile from the stored session events, without gaps or duplicates.
- **Disconnect** in the interface leaves work running if there is any and says so; **Stop everything** ends it.

## Design

1. **Detached engine:** the start script launches the engine in its own session and exits. The engine listens on a
   Unix socket in its `run/` folder (mode 0700; no network port, so L6 holds).
2. **Bridge:** `vera-engine --attach` connects stdin and stdout to that socket and does nothing else. The frames,
   the marker and `hello` stay as in WP3.
3. **One client per engine.** A new connection of the same `installationId` replaces the old one. Another
   desktop gets its own engine; the workbench guard then decides who may write, as today.
4. **Identity after a reconnect:** `hello` carries the engine's start id. Same id: subscribe the sessions after
   their last sequence number. Other id: open the workbench again, as in WP8.
5. **Requests open at the moment of the loss** fail in the desktop with `remote.linkLost`, although the engine may
   finish them. After reconnecting, the renderer reloads, so the screen shows the real result. `session.send` is
   the sensitive one: keep the draft until the reloaded session shows whether the message arrived, and never
   send it again automatically.
6. **Model calls** in `RemoteGateway`: a call cut in the middle ends with `OFFLINE` and its partial message. Before the
   next call the gateway waits for the link instead of failing, up to the limit below. Check how
   `agent/runtime.ts` and the session service treat this: the no-output timeout must not run while waiting, and
   the wait must be visible as its own state in the chat.
7. **When it ends alone:** 15 minutes without a client and without running work, or 12 hours without a client in
   any case. Both are Advanced settings of the machine.
8. **Update:** a desktop with another build finds a running engine. If it is idle, replace it. If it is busy, ask:
   wait, or stop its work.
9. **systemd with `KillUserProcesses=yes`** ends the engine with the SSH session. Detect it by the missing engine
   on reconnect and explain it once in the bar, with a link to the help page. Do not change the machine's settings.

## Done

- Test with a child-process engine and a cut bridge, at each of these moments: during model text, during a
  command, while an approval waits, during a file edit, right after `session.send`, during a file transfer.
  Every time: no duplicate or missing event, no second execution, and the turn completes after reconnecting.
- A command of 5 minutes survives a cut of 3 minutes over real SSH.
- After both time limits no process is left. A crashed engine leaves a socket file that the next start removes.
- Two desktops on the same machine do not disturb each other.

**Release notes, help:** yes, in the four languages, including what stops when the machine itself restarts.

**Requirements and docs:** new requirements for lifetime, replacement and the waiting state; `sessions.md`,
`agent-runtime.md`, `remote-workbenches.md`. Remove D7 from the knowledge page.
