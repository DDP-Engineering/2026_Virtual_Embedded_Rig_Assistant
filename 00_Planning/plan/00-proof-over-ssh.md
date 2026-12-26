# WP0 - Prove the transport and engine over real SSH

**Goal:** answer the questions that could change the architecture, with throwaway code, before any product code.

**Lane:** direct. No AEGIS task. Code stays in the scratch folder and is never committed; only the results
section of [README.md](README.md) is.

## Setup

- Windows 11 desktop side, tested with **both** clients: `C:\Windows\System32\OpenSSH\ssh.exe` and Git's `ssh`.
- Remote side: `Ubuntu-24.04` in WSL2 with `openssh-server`, listening on a loopback port. Installing the
  package in WSL changes the user's system: ask first. Alternative without installing: `tests/support/pi-test-sshd.py`.
- One extra run against a real Linux machine if the user offers one.

## Build

1. A headless engine from the existing CLI: `withSessionHost` in `apps/cli/src/session-host.ts` already composes
   sessions, workbench, programs, documents and plugins on plain Node. Bundle it with
   `02_Tools/build/build-cli.mjs` settings and run it with the pinned Linux Node.
2. Replace its gateway with a proxy that sends the model call back over stdin/stdout as JSON lines, answered on
   the Windows side by `ReplayGateway` (`@vera/core/replay`).
3. A small client that starts `ssh -T ...`, opens a folder, sends one message, runs one command, edits one
   file, is cut off, and reconnects.

## Questions and pass conditions

The numbers are targets chosen for this plan, not measurements. Record the real values.

| # | Question | Pass |
|---|---|---|
| Q1 | Is stdio byte-clean through both Windows clients? | 200 MB each way, random line lengths and all UTF-8, same SHA-256 |
| Q2 | Does shell noise break it? | Works with a `.bashrc` that prints text, and with fish as the login shell |
| Q3 | Is it fast enough? | A terminal key echo adds at most 30 ms to the round trip, while a 100 MB upload runs on the same link |
| Q4 | How large is the engine, per part? | Table: Node, dependencies, app, uv, models; compressed and unpacked |
| Q5 | How long is a connect? | At most 3 s with the engine installed on a LAN; first install at most 60 s at 100 Mbit/s |
| Q6 | What does the remote process see when the link drops? | Tested for: client killed, network cut, laptop sleep. Record how long until the engine notices |
| Q7 | Can a detached engine outlive the SSH session? | With and without systemd `KillUserProcesses=yes` |
| Q8 | Can VERA answer `ssh` prompts on Windows? | `SSH_ASKPASS` with `SSH_ASKPASS_REQUIRE=force` shows host key, passphrase and password prompts. Record which kind of program Windows OpenSSH accepts there: it passes only the prompt as argument |
| Q9 | Does `node-pty`, compiled for Linux Node 24, run on an older system? | Highest `GLIBC_` symbol of every native file; run on Ubuntu 22.04 |
| Q10 | Do the terminal and the indexer work without Electron? | A shell in `node-pty`, and one PDF indexed by a `child_process.fork` indexer |

## Done

- README, "Results of WP0": one table row per question with the value, the pass or fail, and what it changes.
- Each failed question has a decision: which package changes, or the batch stops and the user decides.
- Q8 decides whether WP12 stays in the batch. Q9 sets the supported Linux versions.
- Scratch code and test keys are removed, and WSL is as it was unless the user wants the server kept.
