# WP6 - SSH connection: check, install, start, reconnect

**Goal:** given a machine, return a working `EngineLink` or a precise reason why not. No interface yet.

**Needs:** WP5.

## Where

`main/remote/`: `ssh-command.ts`, `ssh-config.ts`, `machine-check.ts`, `engine-install.ts`, `connection.ts`. No
Electron imports; processes go through the desktop's `ProcessHost`.

## The ssh command

```
ssh -T -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=3
    -o ClearAllForwardings=yes -o RemoteCommand=none [-p <port>] -- <destination> <command>
```

- `<destination>` is a host alias or `user@host`. The schema refuses a leading `-`, spaces and control
  characters. Pass an argument array, never a shell line.
- `ClearAllForwardings` and `RemoteCommand=none` neutralize settings of the user's `ssh` configuration that
  would break the stream. Leave everything else as the user configured it, agent forwarding included.
- The remote command is always `exec sh -c '<script>'`, so it also works from fish or csh. The script holds
  no single quotes, and every value in it is a hash, a nonce or a fixed name.
- Run with `LC_ALL=C` so that error texts can be recognized.

`ssh-config.ts` lists host aliases from `~/.ssh/config`, following `Include` and leaving out patterns with
`*`, `?` or `!`. They are suggestions only. `ssh -G <alias>` gives the resolved user, host and port to show.

## Steps of a connection

| Step | What happens |
|---|---|
| 1. Check | One command reports system, processor, glibc version, home folder, free space and installed parts |
| 2. Install | Copy the missing parts, verify them, switch to the new version |
| 3. Start | Run the engine, wait for the start marker and `hello` |
| 4. Connected | Push settings and the model table, then hand over the link |

**Folder on the machine:** `~/.local/share/vera-engine/`, mode 0700:

```
parts/<sha256>/      unpacked, read-only parts
versions/<build>/    links to the parts of one build
data/                engine data folder: settings, installed plugins, logs
run/                 process id and owner of the running engine
```

**Copy:** stream each part as tar to `tar -x` in a temporary folder on the same disk, check every file against
the list of `engine.json` with `sha256sum`, then rename it into `parts/`. A part is present only after the
rename, so an interrupted copy is repeated and never half used. Write a small ustar stream for loose files
rather than adding a dependency. Report bytes for the progress display. After a successful `hello`, delete
parts that no version uses and versions no running engine uses.

**An older engine of the same user:** `run/` names the process, its start time and the `installationId` of the
desktop that started it. If it is the same desktop, ask it to end (`SIGTERM`, wait 10 s) before starting the new
one; otherwise the old one still holds the workbench guard and the workbench opens read-only. An engine of
another desktop is left alone.

## States

`disconnected`, `checking`, `installing`, `starting`, `connected`, `reconnecting`, each with the machine and,
when it failed, a reason. Emitted as the app event `machine.status`.

| Reason (`remote.*` key) | Recognized by | Reconnect alone? |
|---|---|---|
| `sshMissing` | `ssh` not found | no |
| `hostKeyUnknown`, `hostKeyChanged` | "Host key verification failed" and the text before it | no |
| `signIn` | "Permission denied" | no |
| `unreachable` | resolve, refused, timeout | yes |
| `unsupported` | not Linux x64, or glibc too old | no |
| `noSpace`, `notExecutable` | copy failed, or the folder is mounted `noexec` | no |
| `engineFailed` | no marker or no `hello` in 30 s; includes the last lines of stderr | no |
| `linkLost` | the link ended after `connected` | yes |

Reconnect after 1, 2, 5, 10 and then every 30 s, for 10 minutes; also at once when the computer wakes up
(Electron `powerMonitor`, passed in as an event) or the user asks. One connection attempt per machine at a time.

## Done

- `tests/integration/remote-ssh.test.ts` uses the real `ssh` client against `pi-test-sshd.py` in WSL or on
  Linux: first install, second connect without copying, changed `app` part only, interrupted copy, noisy
  `.bashrc`, unknown host key, refused key, unreachable port, dropped link with reconnect, takeover of the old
  engine. Skipped with the shared marker when no SSH client or WSL is available; it must have run once for this package.
- Unit tests for the command arguments, the configuration parser and each reason, with recorded `ssh` output.
- The test server already pipes stdin to the command. Extend it only where a case needs more, without changing
  the Raspberry Pi suite.
- The connect times of WP0 are met or the difference is explained.

**Requirements and docs:** new requirements for install, states and takeover; L6 and the egress table in
`system-runtime.md`; `remote-workbenches.md`.
