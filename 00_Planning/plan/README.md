# Remote workbenches over SSH

Open a folder on another machine as a VERA workbench. The window, the approvals, the provider keys and
the model calls stay on the user's computer. Files, commands, Git, search, terminals and plugins run on
the remote machine.

Written 2026-12-21 against commit `9b199ced`, brought up to date 2026-12-26 with `75fc8a18` (VERA 0.16.0). Line
numbers are from the later commit and will move: search for the symbol. Paths without a prefix are
under `05_Software/src/`; `main/` means
`apps/desktop/src/main/`. Delete this folder once the batch is implemented.

## Result for the user

1. **Open over SSH** offers the hosts from `~/.ssh/config` and the machines used before.
2. VERA connects with the installed `ssh`, sets itself up on the machine the first time, and shows its folders.
3. The chosen folder opens like any workbench: chat, files, search, Git, changes, terminals, plugins.
4. The sidebar shows the machine beside the workbench name. A lost connection is shown, and VERA reconnects.

## Architecture

```
User's computer                                    Remote machine (Linux x64)
+------------------------------------+             +-------------------------------+
| Renderer                           |             | vera-engine (plain Node)      |
|   | window.vera (unchanged)        |             |   @vera/engine + @vera/core   |
| Electron main                      |    ssh      |   files, commands, Git,       |
|   desktop handlers                 |   stdio     |   search, terminals, plugins, |
|   link registry --- local engine   |<----------->|   sessions, .vera/vera.db     |
|                 `-- remote link ---|   frames    |                               |
|   provider keys, model calls       |             |   no provider keys, no window |
+------------------------------------+             +-------------------------------+
```

- **Engine:** the Electron-free part of today's main process, moved to a library and composed by
  `createEngine(host)`. The desktop runs one engine in its own process for local workbenches. A remote
  machine runs the same engine as a Node program.
- **Link:** what the desktop main process uses to talk to an engine. A local link calls it directly, a remote
  link sends frames over `ssh`. Both pass the same contract tests.
- **Cut:** at the validated IPC contract (`libraries/shared/src/ipc.ts`). A channel is owned by the engine
  or by the desktop. Engine-owned channels work remotely without code of their own.

### Why this cut

| Alternative | Why not |
|---|---|
| Mount the remote folder (sshfs, a share) | Commands and Git would run on the user's computer, and SQLite WAL needs every user of the database on one machine. |
| Local engine, files over SFTP | Core reads files, starts processes and uses workers directly in dozens of modules, and native tools need real files. |
| Remote desktop or a web interface | It needs a listening port and a second interface. Law L6 allows no external port. |

## Facts this plan relies on

Checked in the code on 2026-12-21, and again on 2026-12-26:

- 125 of the 135 non-test modules in `main/` reach no Electron import. The engine needs 49 of them
  (listed in WP1). Only two imports tie `sessions.ts` to the desktop: `authorizedSender` from
  `ipc-router.ts` and the `ProviderGateway` type.
- `main/index.ts` (2,807 lines) composes everything and holds every IPC handler. Splitting it is the
  largest risk of the batch.
- Every engine-owned channel carries JSON-safe values, so no binary framing is needed. The largest value is
  the prompt preview at 16,000,000 characters, above the 16 MiB line limit of `terminal-link.ts`.
- `LlmGateway` (`libraries/core/src/llm/gateway.ts:52`) is small, but `capabilities()` and
  `selectedModel()` are synchronous and `LlmRequest` carries functions. WP4 handles both.
- Two features came after the first version of this plan. **Scheduled tasks** stay in the desktop: the times, the
  file `scheduled-tasks.json` and the model calls belong to the user's computer. Their runs call `SessionService`
  directly, so WP2 gives them engine methods and WP7 adds the machine. **Session branches** need nothing of their
  own: `session.branch` is an ordinary `session.*` channel, and the copied files stay beside the workbench.
- `better-sqlite3` ships a Node-API prebuild for linux-x64. `node-pty` has no Linux prebuild and must be
  compiled. `onnxruntime-node` for linux-x64 is 45 MB and the embedding models are 168 MB.
- `toolchain.json` already pins Node 24.24.0 for linux-x64 and linux-arm64 with checksums.
- `tests/support/pi-test-sshd.py` is a test SSH server that can run its commands in WSL.

Not proven yet, so WP0 tests them before any product code: a clean byte stream through Windows OpenSSH,
speed over a slow link, engine package size and start time, and answering `ssh` prompts from VERA.

## Decisions

These are the plan's defaults. The user can change them; after WP2, changing D1 or D2 is expensive.

| # | Decision | Reason |
|---|---|---|
| D1 | The remote engine runs the agent. The desktop makes the model calls. | Provider keys and the ChatGPT sign-in stay local, and the remote machine needs no internet for the model. A running turn needs the connection. |
| D2 | One engine per connected machine, serving all its workbenches. | Same lifecycle as today (`WorkbenchRuntimes`), one `ssh` process, one sign-in. |
| D3 | The installed `ssh` program, never an SSH library. | `~/.ssh/config`, jump hosts, agents and hardware keys work as the user set them up. |
| D4 | First target: Linux x64 with glibc. | VERA is built and tested there. Linux arm64 is feasible (see Later). |
| D5 | The engine ships inside both desktop packages and is copied over SSH. | Works offline (L5), needs no download server and always matches the desktop's version. |
| D6 | Desktop and engine must be the same build. | Pre-release policy: no compatibility code. A different build is replaced on connect. |
| D7 | Until WP11 the engine stops when the connection ends; an interrupted turn is recorded as after a VERA restart. | The simplest correct behavior first. WP11 then keeps it running. |
| D8 | Profile settings are pushed from the desktop. The shell, plugin sources, installed plugins and user skills belong to the machine. | Paths and programs differ per machine; roles, language and limits do not. |
| D9 | Plugin secrets go to the engine when an approved run needs them, in memory only. Provider keys never go. | `AGENTS.md`, Security posture: the plugin program that declares a credential receives it. L7 keeps provider keys with their provider. |
| D10 | Sign-in with keys or an agent first. VERA stores no SSH password. | Matches the stored-logins removal of 2026-12-20. WP12 adds prompts. |

## Not in this batch

Interactive browser, dictation into a remote terminal, chat import, the terminal interface (`vera chat`) and
CLI commands on remote workbenches; port forwarding; Windows or macOS as the remote machine; syncing a
folder between machines; moving a workbench between machines.

**Later candidates:** Linux arm64 (Node, SQLite and ONNX binaries exist; `node-pty` must be compiled and the
plugins' programs are unproven there) and WSL as a machine (same engine, started by `wsl.exe` instead of `ssh`).
The separate general SSH plugin covers boards that cannot host the engine.

## Work packages

Implement in order. One package is one AEGIS task and one local commit on `master`.

| WP | Package | Needs | Visible to the user |
|---|---|---|---|
| [0](00-proof-over-ssh.md) | Prove the transport and engine over real SSH (throwaway code) | - | no |
| [1](01-engine-library.md) | Move the Electron-free modules to `@vera/engine` | 0 | no |
| [2](02-engine-composition.md) | Split the composition root: `createEngine` and channel owners | 1 | no |
| [3](03-engine-protocol.md) | Frame protocol and the two links | 2 | no |
| [4](04-remote-engine-program.md) | `vera-engine` program and its desktop services | 3 | no |
| [5](05-engine-package.md) | Build and ship the engine package | 4 | no |
| [6](06-ssh-connection.md) | SSH connection: check, install, start, reconnect | 5 | no |
| [7](07-machine-workbenches.md) | Workbenches identified by machine and folder | 6 | no |
| [8](08-open-over-ssh-ui.md) | Open over SSH, machine status, Machines settings | 7 | **first usable version** |
| [9](09-remote-file-actions.md) | Download, export and local programs for remote files | 8 | yes |
| [10](10-remote-plugins.md) | Plugins, provisioning and secrets on the remote machine | 8 | yes |
| [11](11-survive-disconnects.md) | Work continues through a lost connection | 8 | yes |
| [12](12-sign-in-prompts.md) | Passwords, passphrases and host keys inside VERA | 8, and WP0 result | yes |
| [13](13-release-gate.md) | Final verification, documentation, clean-up | all | - |

WP9 to WP12 do not depend on each other. WP12 can be dropped without affecting the rest.

**Full-suite gates**, once each, as `02_Tools/verification-policy.md` describes: after **WP2**, because it
restructures every local feature, and in **WP13**. Every other package runs only the focused tests it names.

## Rules for every package

- Follow `AGENTS.md`, `01_Documentation/Code_Style.md` and `02_Tools/verification-policy.md`. WP0 is an
  investigation without an AEGIS task; all others are `LANE: aegis`.
- **Local workbenches must not change** in behavior, speed or stored data. That is a done criterion of every package.
- Never run `node:path`, `node:fs` or an Electron `shell` call on a remote path in the desktop. A remote
  path is an opaque string there; only its engine interprets it.
- Validate with zod on both ends of the link. Data from an engine never opens a file, starts a program or
  shows a URL on the user's computer without a user action.
- Stored formats stay at version 1 and change in place. No migration, fallback or second protocol version.
- Automated tests reach no real model and no host outside loopback (L11): replay provider, in-memory or
  child-process links, and the loopback test SSH server.
- No new privacy or security feature beyond what a package states.
- Interface text in en, ro, de and fr; no explanatory text under controls; Cancel and Save at the top right.
- If the code contradicts this plan, trust the code: say so, fix the package file in the same commit, go on.

## Laws and requirements that change

| Item | Change | In |
|---|---|---|
| `REQ-PLAT-6f3e3500` (four workspaces) | Adds `@vera/engine`, then `@vera/engine-host` | WP1, WP4 |
| L1 (core boundaries) | `@vera/engine` may use Node, processes and core; never Electron, React or `apps/` | WP1 |
| L6 and Network egress (`system-runtime.md`) | New row: SSH to a machine the user added | WP6 |
| L7 (secrets) | D9: plugin secrets reach a connected engine in memory | WP10 |
| "A workbench is a plain folder", `workbench.md` | The folder can be on a connected machine | WP7 |
| New knowledge page `remote-workbenches.md` | Component owner of link, connection and engine program | WP3, extended later |

## Risks

| Risk | Handling |
|---|---|
| Splitting `index.ts` breaks a local feature | WP1 moves files without edits; WP2 types channel ownership exhaustively and ends with the full gate. |
| A synchronous call turns into a network call | Links are asynchronous only. WP4 pushes model facts ahead of use. |
| Text printed by a remote `.bashrc` corrupts the stream | The client ignores everything before a random start marker (WP3). |
| Native modules need a newer glibc than the remote has | WP5 checks the highest `GLIBC_` symbol; WP6 checks the machine before copying. |
| Desktop packages grow | WP0 measures it. Models, help and plugins are taken from the desktop's own resources, not shipped twice. |
| An old engine still owns the workbench after a dropped connection | Heartbeat plus takeover by the same installation (WP6). |
| Two engines report the same workbench or session id (copied folder) | Routing uses machine and id, never the id alone (WP7). |

## Results of WP0

Filled in by WP0. Every later package reads this section first.
