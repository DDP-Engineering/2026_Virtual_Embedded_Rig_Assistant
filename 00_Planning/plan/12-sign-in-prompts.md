# WP12 - Passwords, passphrases and host keys inside VERA

**Goal:** a user without an SSH agent can connect, and the first connection needs no sign-in terminal.

**Needs:** WP8, and a pass for Q8 in WP0 on Windows and Linux. If Q8 failed, delete this package: the sign-in
terminal of WP8 stays the way to sign in.

## Behavior

- **Host key:** a dialog shows the machine, the key type and the fingerprint as `ssh` reports them, with
  **Trust and connect** and **Cancel**. `ssh` itself writes `known_hosts`.
- **Changed host key:** never offered for acceptance. The error of WP8 stays.
- **Passphrase, password, one-time code:** a dialog with the text of the prompt and one hidden field.
- VERA stores nothing. It keeps an answer in memory for reconnects of this machine until VERA quits or the
  machine is disconnected by the user, never a one-time code. A refused answer is forgotten at once.

## Design

1. `ssh` starts with `SSH_ASKPASS`, `SSH_ASKPASS_REQUIRE=force` and without `BatchMode`. The helper is the
   kind of program WP0 found to work with Windows OpenSSH.
2. The helper receives the prompt as its argument, asks the desktop over a private local stream and prints the
   answer. Use `terminalAddress` and `terminalProof` from `libraries/core/src/terminal-link.ts`: a random invitation per
   connection, passed through the environment.
3. A connection makes several `ssh` calls (check, copy, start). Ask once and answer the later calls from memory.
   On Linux, `ControlMaster` may be used instead if the user's configuration allows it.
4. Recognize the kind of prompt from its text; an unknown text is shown as it is, with a hidden field.
5. An automatic reconnect that needs an answer it does not have stops and waits for the user. It never opens a dialog
   over other work: the bar shows **Sign in**.

## Done

- Real `ssh` against the test server: unknown host accepted and refused, key with passphrase, password, wrong
  password three times, one-time code, cancel at each prompt, reconnect with a remembered answer.
- `pi-test-sshd.py` accepts keys only: add password and one-time-code sign-in behind options that are off by
  default.
- A marker password is in no log, setting, diagnostics bundle, process argument or frame.
- With an agent and a known host no dialog appears, exactly as before.

**Release notes, help:** yes, in the four languages.

**Requirements and docs:** new requirements for prompts and memory lifetime; `providers.md` is not affected;
`remote-workbenches.md`.
