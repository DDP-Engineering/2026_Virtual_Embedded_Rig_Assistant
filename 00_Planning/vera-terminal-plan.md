# VERA interactive terminal plan

Date: 2026-12-11. Packages 1 and 2 implemented the pi-tui renderer and multi-turn sessions.
ChatGPT terminal sign-in landed in `42b3ea52`. Shared Desktop profile sessions landed in
`e046a786`. The keyboard controls and workbench entry are tracked in
[the session controls task](../.agentic/tasks/TASK-f4a3da0e.md).
The [terminal command catalog and configuration plan](vera-terminal-commands.md) maps Codex
and pi commands to VERA profile, workbench and session settings. Its
[implementation records](vera-terminal-commands.md#implementation-progress) use a separate
package sequence for the command work, including package 1b.
Its [status-line design](vera-terminal-commands.md#status-visible-while-composing) compares
Codex CLI, pi and OpenCode and specifies the default fields, layout picker, scopes and PTY checks.

## Release outcome

The Windows and Linux x64 VERA Desktop packages also install a terminal application that an engineer
can use for a complete conversation. From a terminal, they can select or create a workbench, choose a
model, send several prompts, follow tool activity, respond to a VERA approval or question, and resume
the session after closing the terminal. Use VERA's workbench vocabulary and show citations to files
and documentation. Keep the screen focused on the transcript, the prompt and the current
workbench, model and permission mode.

VERA Desktop and the interactive CLI are clients of the same VERA session capabilities.
One terminal process owns one foreground conversation. Opening a terminal on the same machine
should offer the user's configured providers and protected sign-ins, workbench plugins, tools
and skills, with the same trust decisions and model-specific reasoning choices. The engineer
can inspect and change the session's choices using the keyboard. Use the existing shared
provider catalog and session services as the source for choices and permission checks.

Proposed public entry points:

| Invocation | Behavior |
|---|---|
| `vera-cli chat --workbench <folder>` | Open interactive chat on the VERA profile. Pass `--session <id>` to continue a saved conversation. |
| `vera-cli` in a supported terminal | Open chat in the enclosing VERA workbench. Outside a workbench, show how to open one explicitly. |
| `vera-cli` with redirected streams or an unsupported terminal | Print usage and point scripts to `run` and users to a supported terminal. Preserve the existing no-argument behavior for redirected streams. |
| `vera-cli run ...` | Keep the existing one-turn automation interface, JSONL and pretty output, approval rules and exit codes. |
| `vera-cli --help` | Explain both entry points. Keep help readable when redirected. |

The initial release supports one foreground conversation per TUI process. Background turns, remote
attach, split panes, custom keymaps, raw shell escape, image viewers and browser automation controls
are follow-up scope. Use the existing VERA tool and approval flows from the prompt.

## Reference implementations

References are pinned to the GitHub revisions inspected for this plan. Take interaction and
implementation patterns from the projects and design VERA's terminal layout around workbenches,
citations and permission decisions.

| Project | Observed in the source | Proposed use in VERA |
|---|---|---|
| Codex | The conversational CLI shares a typed client facade across UI entry points. The TUI funnels events through an application loop and coordinates approvals with the composer in the lower pane. [Client lifecycle](https://github.com/openai/codex/blob/68a2a735ea7f75aa32cd424fb9697abf91cd9499/codex-rs/app-server-client/README.md), [UI events](https://github.com/openai/codex/blob/68a2a735ea7f75aa32cd424fb9697abf91cd9499/codex-rs/tui/src/app_event.rs), [composer and approvals](https://github.com/openai/codex/blob/68a2a735ea7f75aa32cd424fb9697abf91cd9499/codex-rs/tui/src/bottom_pane/mod.rs) | Route input, stream updates and prompts through one UI loop. Give approvals explicit focus and correlate decisions to the pending request. Reuse an in-process VERA host. |
| OpenCode | Its Solid/OpenTUI app separates startup and body views, offers a filtered command palette and queries sessions through a client. Its noninteractive runner subscribes before sending and uses a separate permission response path. [TUI application](https://github.com/anomalyco/opencode/blob/c187e2ecfa921d9c6583a0e1a5c12d98a6245ed6/packages/tui/src/app.tsx), [command palette](https://github.com/anomalyco/opencode/blob/c187e2ecfa921d9c6583a0e1a5c12d98a6245ed6/packages/tui/src/component/command-palette.tsx), [session picker](https://github.com/anomalyco/opencode/blob/c187e2ecfa921d9c6583a0e1a5c12d98a6245ed6/packages/tui/src/component/dialog-session-list.tsx), [noninteractive runner](https://github.com/anomalyco/opencode/blob/c187e2ecfa921d9c6583a0e1a5c12d98a6245ed6/packages/cli/src/run/noninteractive.ts) | Make session and workbench selection discoverable. Keep interactive presentation and scripting output separate at the CLI boundary. |
| Pi | The coding agent runs interactive and machine modes over a session runtime. Its standalone TUI library has a multiline editor, differential rendering and a choice of main or alternate screen. The package manifest includes Windows native prebuilds. [Mode dispatch](https://github.com/earendil-works/pi/blob/83522c560fb91a049c9909b11898d9a481dc315d/packages/coding-agent/src/main.ts), [interactive mode](https://github.com/earendil-works/pi/blob/83522c560fb91a049c9909b11898d9a481dc315d/packages/coding-agent/src/modes/interactive/interactive-mode.ts), [renderer guide](https://github.com/earendil-works/pi/blob/83522c560fb91a049c9909b11898d9a481dc315d/packages/tui/README.md), [package manifest](https://github.com/earendil-works/pi/blob/83522c560fb91a049c9909b11898d9a481dc315d/packages/tui/package.json) | Use the standalone `@earendil-works/pi-tui` renderer and editor with VERA-specific components. Keep the Pi agent and its session runtime out of the dependency path. |

## Architecture and data ownership

The terminal UI lives in `05_Software/src/apps/cli/`. Interactive profile sessions use the
same Electron host as Desktop, starting it without a window when necessary. The host owns the
credentials, model catalog, workbench database and permission decisions. The CLI client receives
session events over a local authenticated channel. Explicit scripted Replay or endpoint-based
invocations can use the standalone CLI host. Both hosts use the VERA core.

```mermaid
flowchart LR
  D[VERA Desktop] --> S[VERA profile host]
  H[Headless CLI run] --> N[CLI Node host]
  T[Interactive profile chat] --> S
  S --> C[VERA core]
  N --> C
  C --> W[Workbench configuration and session database]
  C --> P[Providers, tools and approval policy]
```

- **Events.** Use `SessionService.get` and its sequence cursor to start from a saved snapshot, then
  `subscribe` for catch-up and live updates. Reuse the shared event types and reducer. Preserve the
  distinction between transient deltas and durable events. Send, cancel, decide approval and answer
  questions through the existing core service. Tie callbacks to the selected workbench and session.
  [Session service](../05_Software/src/libraries/core/src/sessions/service.ts) ·
  [State projection](../05_Software/src/libraries/shared/src/session-state.ts)
- **Workbench ownership.** Use the existing `.vera/workbench.yaml` and session database via
  `WorkbenchService`. Desktop and terminal clients of one profile can use the same workbench
  concurrently. A terminal holds a workbench lease for its conversation. Another profile must
  still respect the workbench writer lock. Closing a terminal releases its own lease.
  [Workbench service](../05_Software/src/libraries/core/src/workbench/service.ts)
- **Settings and credentials.** Interactive chat uses the current VERA Desktop profile on the
  same machine, including the portable installation's profile where applicable. Open protected
  credentials through VERA's existing storage policy. Reuse an existing connection, present
  sign-in when required, and keep an explicit isolated profile available for tests. A running
  Desktop and a terminal must preserve each other's settings and workbench writes.
  [Terminal profile client](../05_Software/src/apps/cli/src/profile-terminal.ts) ·
  [Desktop credential store](../05_Software/src/apps/desktop/src/main/credentials.ts)
- **Output and policy.** Use VERA's masking and diagnostics scrubbing before rendering. Treat tool
  output, provider errors, paths and model text as text. Strip terminal-control sequences and keep
  raw mode confined to an owned interactive TTY. Honor VERA's permission mode, pending request
  identity, required confirmation words and question validation.
  [CLI output policy](../05_Software/src/apps/cli/src/session-output.ts) ·
  [Approval gate](../05_Software/src/libraries/core/src/agent/approvals.ts)

## Work packages

### 1. Renderer and launcher prototype

Start the offline prototype with `vera-cli chat` in the packaged Electron-as-Node runtime. Exercise a deterministic local sample so that input and redraw can be measured independently of model latency. Test editor, resize, paste,
color fallback, redraw during replay and teardown on Windows and Linux. Start by testing the main
screen for terminal scrollback and copy behavior. Test the alternate screen against the same
fixtures if history, narrow layout or pending prompts require an owned viewport.

Acceptance:

- The same prototype opens through the Windows `.cmd` and Linux launcher in an interactive terminal
  with projects and arguments containing spaces and Unicode. Record keyboard and signal behavior in
  Windows Terminal with PowerShell and cmd, and in a Linux PTY. Check behavior under redirected streams.
- Normal exit, cancellation and injected failures restore cursor visibility, input mode and the
  shell prompt. Paste enters the editor without triggering hidden commands or approvals.
- Record the pi-tui version and screen mode, Electron/Node compatibility, expected native files,
  license and notices, package-size change and measured display timings. Pi's package source declares
  native payloads, so confirm the loaded Windows binary and bundling in the packaged layout.
  [Pi license](https://github.com/earendil-works/pi/blob/83522c560fb91a049c9909b11898d9a481dc315d/LICENSE)
- If a platform or packaging check fails, diagnose the pi-tui integration and rerun that check.
  Revisit the renderer decision only for a documented user-visible limitation.

**Package 1, implemented.** Run `vera-cli chat --lang en` (`ro`, `de` and `fr` are also available).
From the source checkout, run `python ../02_Tools/environment/npmw.py run vera -- chat --lang en`
in `05_Software`. Enter submits a draft and streams a fixed local response. Esc stops playback
and Ctrl+C exits. This offline preview keeps its text in memory. For a workbench conversation,
use the package 2 invocation below.

The prototype uses pi-tui 1.9.1 on the main screen. On Windows the console launcher captures
the original terminal modes before starting Electron and restores them on exit. On Linux the
launcher runs Electron directly. Platform evidence and acceptance observations are recorded in
[the package 1 task](../.agentic/tasks/TASK-bfe819dc.md).

### 2. Shared CLI host and interactive lifecycle

**Package 2, implemented.** Start a workbench conversation with a local OpenAI-compatible provider:

```text
vera-cli chat --workbench "<workbench directory>" --provider custom --base-url http://localhost:1234/v1 --model "<model ID>"
```

In the source checkout, use `python ../02_Tools/environment/npmw.py run vera -- chat` from
`05_Software` with the same options. Pass `--provider replay --script <file>` for a deterministic
session. The terminal stays open between turns. Esc cancels the active turn and Ctrl+C exits.
Use `--session <id>` to continue a saved conversation in the same workbench. A turn that
requires a manual decision can be cancelled with Esc. Keyboard approval controls belong to
package 3.

On Windows and Ubuntu 24.04 under WSL2, a second prompt recalled a unique board label through
LM Studio. A deterministic endpoint also verified that cancellation before or during a reply
closed the request and allowed another turn under the same stored session ID.
See [the package 2 task](../.agentic/tasks/TASK-f50a9dd4.md).

Depends on 1. Separate host lifetime from turn execution. Keep one workbench lease and agent service
through several prompts, with predictable cleanup on exit and switch. Route `chat` and existing
commands explicitly. Exercise the host with deterministic Replay.

Acceptance:

- Two prompts in the same terminal session retain context and the session ID. Cancel a waiting or
  streaming turn, then send another one. Closures release workers, subscriptions and the workbench.
- Headless commands keep their recorded JSONL shape, ordering, status codes, output channels and
  approval decisions. Integration tests exercise terminal, pipe and programmatic invocations.
- A session read or write from a different workbench ID cannot target the previous session during a
  switch. The renderer is loaded only for `chat` or the supported interactive no-argument entry.

### 3. Conversational screen, approvals and questions

The shared-profile TUI supports `/help`, `/model`, `/reasoning`, `/tools`,
`/plugins`, `/skills`, `/status` and `/exit`. F2 opens an outstanding decision.
Windows and Ubuntu PTY acceptance selected a second model and reasoning level, loaded both a
user skill and a plugin skill, answered a question and verified a refused and an approved file
write. Expandable result details and citation navigation remain part of the wider screen work.

Depends on 2. Add multiline editing, prompt history within the process, streaming Markdown as
terminal text, collapsed tool summaries with expandable masked details, and citation labels with
path and locator. Show a short footer for workbench, model, mode and active operation. Provide a
discoverable cancel action and a terminal-safe multiline key. Preserve the draft during streaming,
resize and approval focus changes.

Acceptance:

- Use keyboard alone to submit, edit a multiline draft, scroll history, inspect an expanded tool
  result, cancel a turn and return to the composer. Narrow terminals keep the prompt and pending
  action usable. Long histories replay without duplicate output or jumping the scroll position
  when the user has scrolled up.
- Replay a normal approval, a denial, a required confirmation word, an automatically resolved
  approval and a typed or multiple-choice question supported by VERA. Accept only the current
  pending request. Restore focus on completion, expiry, cancellation and conflict.
- Synthetic control sequences, secrets and oversized output stay safe to display. Streaming
  coalesces visual updates while final text and pending decisions are preserved. Plain or
  low-color output identifies state with text as well as color.

### 4. Workbench and session navigation, onboarding

Launch from a workbench or its subdirectories with `vera-cli`. The explicit
`chat --workbench <folder> --session <id>` path continued a Desktop conversation on both
platforms, and Desktop read the resulting reply. The commands batch added a picker for existing
workbenches, session navigation and provider onboarding. Creating a workbench from the terminal
remains open.

Depends on 2 and 3. Add a first-run picker and explicit workbench creation using the core service,
session listing and resume, and model onboarding with local endpoint guidance. Make basic actions
discoverable through `/help`, `/workbench`, `/new`, `/resume`, `/model`, `/status` and `/exit`.
Preselect a detected VERA workbench when launching inside it. Ask before creating a workbench in
another folder.

Acceptance:

- In a clean terminal profile, create or open a workbench and complete a conversation without
  opening Desktop. Cover deterministic offline Replay and one normal turn through an explicitly
  configured local model endpoint. A wrong endpoint, missing key or unknown model gives a
  recoverable message while preserving the draft.
- Restart the TUI, find the previous workbench and resume its saved conversation. Open the same
  session in Desktop after closing the TUI and reverse the sequence. With Desktop already using
  the same profile, continue an idle session from the terminal. An active turn keeps its owner.
- New labels, action hints and help ship in English, Romanian, German and French. Selection
  screens show the full current workbench and model before a prompt can be sent.

### 5. Terminal usability and performance

Depends on 3 and 4. Measure the input-to-display path independently from model latency. Use fixed
Replay recordings and a published local test baseline for both hosts. Reuse PTY tests for controls,
paste and signal restoration and add one human walkthrough on each platform.

Proposed release targets, to confirm in package 1:

- Measure time to an editable prompt over 20 warm starts and 5 cold starts per platform. Aim for
  p95 at or below 1 second warm and record a cold-start budget from the prototype. Measure workbench
  opening and provider connection separately so slow I/O has a visible waiting state.
- During a recorded token burst and tool-output stream, aim for p95 at or below 100 ms for typed
  character echo and event-to-paint. Record build, fixture, terminal size and machine along with
  timings. Exercise resize during streaming and a history of 200 turns. Check that the render queue
  stays bounded and the full transcript can still be recovered from VERA storage.
- A live walkthrough covers Windows Terminal with PowerShell and cmd, and a native Ubuntu terminal
  for interactive input. Build and PTY automation may run on WSL2. Maintain a usable keyboard path
  at 60×20 cells and verify Unicode widths, multiline paste and interruption on both platforms.

### 6. Package, document and release

Depends on 1–5. Ship the same CLI from the four Desktop distribution formats. Keep a single VERA
version source and use the normal release procedure. Document how to find the launchers and
distinguish durable terminal chat from scripts. Evaluate optional per-user Windows PATH registration
as a release usability choice, with explicit opt-in and uninstall coverage if adopted.

Acceptance:

- Install the NSIS and `.deb` artifacts on clean Windows and Ubuntu, and run from freshly extracted
  Windows ZIP and AppImage. Exercise real console input, a multi-turn Replay session, approval,
  restart/resume and terminal restoration. Verify the Desktop entry point in each artifact.
- Use the installed or bundled launcher on a system without a separate Node or Bun installation.
  Windows supports `.\vera-cli.cmd` from the installed or extracted directory,
  Debian exposes `vera-cli` on PATH, and the extracted AppImage exposes `./vera-cli`. Verify Linux
  terminal chat from a PTY with the graphical display variables unset.
- Verify help redirection and a headless JSONL run on each artifact. Compare package sizes and
  startup times to the pre-TUI artifacts, verify licensed dependency notices and native
  architecture, and include keyboard and first-run instructions in the four help languages.
  [Release procedure](../01_Documentation/Releases.md) · [Current package layout](../07_Delivery/README.md)

Package 1 qualifies the selected pi-tui renderer and records the launch constraints. Packages 2–4 form
the first usable interactive CLI. Packages 5–6 cover performance qualification and validation
of the interactive CLI in the four Desktop distribution formats before release.
