# VERA terminal commands and configuration

The command catalog records the VERA `48ef904f` baseline on 2026-12-11. An engineer should be able to configure a workbench, run a conversation and review requests from one terminal. The Desktop and terminal clients should show the same persisted choices when either reopens the workbench.

## Implementation progress

Command completion landed in `195508cd`. The table links each package to its implementation and validation record. These commands apply to a conversation using the shared VERA profile.

| Package | Commands and scope |
|---|---|
| [1. Settings](../.agentic/tasks/TASK-48f9aaa4.md) · `0296f560` | `/settings` starts with the current workbench. Select `profile`, `workbench` or `session` explicitly. `/permissions` edits the active session. A change to the workbench permission default leaves existing sessions alone. |
| [1b. Status line](../.agentic/tasks/TASK-f40de613.md) · `17c66631` | `/statusline` edits the profile layout by default. Choose a workbench or session override with the arrow keys. `/status` shows the full values. |
| [2. Capabilities](../.agentic/tasks/TASK-cf89003d.md) · `36219c17` | `/plugins`, `/tools` and `/skills` inspect and manage the connected workbench. Use `/skills show <name>` to inspect a skill. |
| [3. Setup and trust](../.agentic/tasks/TASK-7711264b.md) · `e8960185` | Use `/plugins` with `review`, `install`, `trust`, `configure` or `provision`. Confirm the reviewed package before installing or trusting it. Enter secrets only in the hidden field. |
| [4. Providers and navigation](../.agentic/tasks/TASK-b052d69e.md) · `79bcce9e` | `/providers` manages profile connections and enabled models. Use `/workbench` to open an existing workbench and `/new`, `/resume`, `/rename` and `/archive` to manage sessions. |
| [5. Context and export](../.agentic/tasks/TASK-de7a3039.md) · `a2f82fdc` | `/context` shows measurements. `/compact` requests a summary. `/export` saves a local Markdown or JSON file using Desktop's export masking settings. |
| [Terminal experience](../.agentic/tasks/TASK-5db4b0c9.md) | Read release highlights at startup and browse `/changelog`. Use `/hotkeys`, Page Up, Page Down and Ctrl+End to navigate. Refresh with `/reload`, manage ChatGPT with `/login` and `/logout`, and leave with `/quit`. Review a local VERA JSON export using `/import` to continue its text in a separate session. |

This batch uses targeted tests on Windows and Ubuntu 24.04 under WSL2. The full milestone and installed and portable launcher checks are deferred to release at the user's request.

## What the reference clients offer

The following inventory distinguishes slash commands inside a conversation from commands entered at a shell. Repository revisions are pinned because command names and availability change.

| Workflow | Codex CLI | pi coding agent | VERA decision |
|---|---|---|---|
| Configuration and inference | `/config`, `/model` including reasoning, `/permissions`, `/status`, `/debug-config`, `/usage` | `/settings`, `/model`, `/thinking`, `/scoped-models`, `/session` | Provide one settings browser with explicit scope, plus direct commands for frequently changed choices. |
| Capabilities and identity | `/plugins`, `/skills`, `/mcp`, `/apps`, `/hooks`, `/logout`. The shell also has `codex plugin`, `codex mcp` and `codex login`. | `/login`, `/logout`, `/trust`, `/reload`. At the shell, `pi config` manages resources, `pi config --local` opens project scope and `pi install`, `pi list`, `pi remove` and `pi update --extensions` manage packages. | Use VERA plugin identity, program discovery, configuration, workbench enablement and hash-bound trust. Reuse the current provider store. |
| Sessions and context | `/new`, `/resume`, `/rename`, `/archive`, `/delete`, `/fork`, `/compact`, `/recap`, `/export`, `/copy`, `/app` | `/new`, `/resume`, `/name`, `/tree`, `/fork`, `/clone`, `/compact`, `/export`, `/import`, `/share`, `/copy` | Prioritize local session navigation, existing compaction and local masked export. Keep the workbench and session ID visible during changes. |
| Navigation and discovery | `/cd`, `/pwd`, `/mention`, `/diff`, `/quit`, `/exit` | `/hotkeys`, `/changelog`, `/quit`; extensions, prompts and skills can supply additional entries | Use workbenches, session-bound commands and the existing VERA help. |

Other entries in the inspected Codex registry include `/presets`, `/daybreak`, `/ide`, `/keymap`, `/vim`, `/setup-default-sandbox`, `/experimental`, `/approve`, `/memories`, `/import`, `/review`, `/worktree`, `/init`, `/plan`, `/voice`, `/goal`, `/agents`, `/dot`, `/side`, `/btw`, `/raw`, `/tui`, `/daemon`, `/rc`, `/warnings`, `/title`, `/statusline`, `/theme`, `/pets`, `/feedback`, `/ps`, `/stop`, `/clear` and `/subagents`. The registry also declares aliases and internal/debug entries, including `/rollout` and `/test-approval`. Build, platform and session state affect visibility. pi also registers `/bug`. Account sharing, Git worktrees and terminal cosmetics are outside the proposed VERA configuration packages.

[Codex slash registry](https://github.com/openai/codex/blob/24f95b8ce11b58453b2fc93c0c27e16b8a881034/codex-rs/tui/src/slash_command.rs) · [Codex shell commands](https://github.com/openai/codex/blob/24f95b8ce11b58453b2fc93c0c27e16b8a881034/codex-rs/cli/src/main.rs) · [pi built-in slash commands](https://github.com/earendil-works/pi/blob/5a621bc02e96c7d0b78b72b7f30c93e5b9c0550d/packages/coding-agent/src/core/slash-commands.ts) · [pi personal and project settings](https://github.com/earendil-works/pi/blob/5a621bc02e96c7d0b78b72b7f30c93e5b9c0550d/packages/coding-agent/docs/settings.md) · [pi package and resource management](https://github.com/earendil-works/pi/blob/5a621bc02e96c7d0b78b72b7f30c93e5b9c0550d/packages/coding-agent/docs/packages.md)

## Command catalog at planning time

| Command | Behavior at the baseline | Proposed interactive behavior and owner |
|---|---|---|
| `/help`, `/status`, `/exit` | Available. Status identifies the workbench, session, model and applicable reasoning choice. | Add command explanations and shortcuts to help. Include permission mode and effective configuration sources in status. |
| `/settings [profile\|workbench\|session]` | No settings editor in the TUI. | Start with the active workbench. Select a scope, filter keys, inspect effective value, origin, allowed values and when changes take effect. Edit or clear an override. |
| `/statusline` | The current footer has shortcut hints. | Preview, select and reorder persistent status fields; choose the scope of the layout. |
| `/plugins [list\|info\|enable\|disable\|configure]` | Lists enabled plugin IDs. | Show available, enabled, untrusted, missing-program and needs-configuration states. Enable or disable in the active workbench. Open declared parameters for a chosen plugin. |
| `/plugins [install\|review\|trust\|provision]` | The separate shell CLI already supports install, list, review, trust and provision. | Add guided actions to the interactive picker. Show installation destination, source, reviewed hash, external programs and the impact on the workbench. |
| `/tools [list\|info\|enable\|disable]` | Lists configured tools. | Show the configuration and any runtime restriction. Apply enablement through supported workbench settings. Identify whether a tool comes from VERA or a plugin. |
| `/skills [list\|show\|enable\|disable]` | Lists enabled skills. | Show origin and workbench selection. Load contents on explicit request. Route toggling to the existing skill manager. |
| `/model`, `/reasoning`, `/permissions` | Session model and reasoning selectors exist. | Add a session permission selector using VERA's existing modes and Desktop's confirmation rules. Offer a separate action in workbench settings for a new-session default. |
| `/providers` | Configured providers and protected sign-ins are reused. The terminal supports ChatGPT sign-in. | List connections, test them, edit supported connection settings and enabled models, and start sign-in or disconnect using the provider's existing flow. Profile-wide effects are visible before saving. |
| `/workbench`, `/new`, `/resume`, `/rename`, `/archive` | Start in the enclosing workbench or use `chat --workbench … --session …` at the shell. | Offer keyboard workbench and session pickers, then use existing session services. Preserve one foreground session per terminal. |
| `/context`, `/compact`, `/export` | Desktop services exist; this TUI baseline has no commands for them. | Display existing usage data; show compaction availability and reason; perform compaction on request. For export, show local destination and current masking choices. |

Examples of the proposed flow:

1. Type `/pl`, pick `/plugins`, select an installed plugin and choose **Enable in this workbench**. The resulting view identifies the programs, tools and skills it contributes and any remaining setup.
2. Open `/settings workbench`, change `toolCallsPerTurn` from its inherited value, then open `/settings session` and choose a different value. Clearing the session override reveals the workbench value again.
3. Use `/model` and `/reasoning` for the active conversation. Select **Workbench → Default model** when the intended effect is on newly created sessions.

The bare command opens a selector so a person can finish the task entirely with arrow keys,
Enter and Escape. Frequent actions can also take arguments, for example
`/plugins enable <installed-id>` and `/skills show <name>`. Show only applicable actions and
provide an explanation for unavailable operations. Command-name completion is a separate
terminal change. Package 2 can extend it to supported action names and eligible resource IDs.
Command arguments used for completion must never include credential values.

## Status visible while composing

The baseline VERA TUI shows the session ID and model in its heading, shortcut hints below the
editor and transient turn activity. `/status` can print session details. A persistent,
configurable status line is proposed below.

| Reference | What the user can see | How it is configured |
|---|---|---|
| Codex CLI | Its configuration schema specifies the default ordered fields as model with reasoning, current directory and thread name. Its built-in choices also include context used, context remaining and window size. A context percentage is therefore a selectable field, rather than a universal default. | `/statusline` supports a live thread-specific layout; the user configuration can define ordered `tui.status_line` items and colors. The inspected revision also supports choosing a status-line provider. [Configuration schema](https://github.com/openai/codex/blob/24f95b8ce11b58453b2fc93c0c27e16b8a881034/codex-rs/core/config.schema.json) · [Built-in fields](https://github.com/openai/codex/blob/24f95b8ce11b58453b2fc93c0c27e16b8a881034/codex-rs/tui/src/bottom_pane/status_line_setup.rs) · [Thread overrides](https://github.com/openai/codex/blob/24f95b8ce11b58453b2fc93c0c27e16b8a881034/codex-rs/tui/src/chatwidget/status_surface_commands.rs) |
| pi | Its footer shows the working directory, Git branch and session name when available. It combines model/thinking with context usage, window size and available token/cache/cost statistics. It drops the provider label when space is tight. Context may be unknown after compaction until the next response. | Extensions can add a named status or replace the footer. The built-in renderer already adapts to width. [Footer renderer](https://github.com/earendil-works/pi/blob/5a621bc02e96c7d0b78b72b7f30c93e5b9c0550d/packages/coding-agent/src/modes/interactive/components/footer.ts) · [Adding status](https://github.com/earendil-works/pi/blob/5a621bc02e96c7d0b78b72b7f30c93e5b9c0550d/packages/coding-agent/examples/extensions/status-line.ts) · [Replacing the footer](https://github.com/earendil-works/pi/blob/5a621bc02e96c7d0b78b72b7f30c93e5b9c0550d/packages/coding-agent/examples/extensions/custom-footer.ts) |
| OpenCode | The full TUI displays the agent, model, provider and selected variant near the prompt. Its footer can show context usage, cost and shortcuts when details and available width allow; the sidebar has a context panel. The context helper uses the latest eligible message's token counts and the model's context limit. A variant is model-specific and can represent a reasoning choice. | Prompt hints honor `prompt.hints`. The footer and sidebar expose UI slots. The inspected components demonstrate layout and extension controls; they do not establish an end-user per-field reorder dialog. [Prompt metadata](https://github.com/anomalyco/opencode/blob/0145b9a97133675b0e43acc9816846a96f254597/packages/tui/src/component/prompt/index.tsx) · [Footer and width rules](https://github.com/anomalyco/opencode/blob/0145b9a97133675b0e43acc9816846a96f254597/packages/tui/src/feature-plugins/prompt/footer.tsx) · [Sidebar](https://github.com/anomalyco/opencode/blob/0145b9a97133675b0e43acc9816846a96f254597/packages/tui/src/feature-plugins/sidebar/context.tsx) · [Context calculation](https://github.com/anomalyco/opencode/blob/0145b9a97133675b0e43acc9816846a96f254597/packages/tui/src/util/session.ts) |

OpenCode also documents an end-user settings path: Ctrl+P → **Open settings**, with terminal
preferences in the global `cli.json`. Its full client supports `session.sidebar` (automatic
or hidden), `prompt.hints` and `session.tps` for throughput on replies. Its mini client
has a separate `mini.footer` show/hide setting for activity, model, usage and context. This is
a useful precedent for keeping personal terminal presentation out of shared workbench policy.
The native Rust client also implements prompt metadata for agent, model, provider and variant.
[OpenCode terminal settings](https://github.com/anomalyco/opencode/blob/0145b9a97133675b0e43acc9816846a96f254597/services/site/src/docs/content/cli/config.mdx) · [Native prompt metadata](https://github.com/anomalyco/opencode/blob/0145b9a97133675b0e43acc9816846a96f254597/packages/cli-rs/crates/tui/src/prompt/metadata.rs)

### VERA default and customization

Keep a stable line adjacent to the composer. Give the model the largest share of the row.
Show its short name, effective reasoning level when supported, the percentage of context in
use, and the active VERA permission mode. Add the workbench name when space permits. For
example, using illustrative values:

```text
gpt-6.2-sol · high · Context ~29% · Ask · Demo board
```

- `/statusline` opens a keyboard picker with a live preview. Start with **Compact**; offer
  **Detailed** and **Custom**. Space toggles a field, documented keys change its position,
  Enter saves and Esc discards. Show the selected scope and offer **Restore inherited layout**.
  Keep the same editor reachable from `/settings`.
- Save the user's default in the local VERA profile. Offer explicit overrides for this
  workbench or this session, keyed by their IDs in local presentation preferences. Resolve
  session → workbench → profile → built-in. A personal layout change should leave a teammate's
  shared workbench file untouched. Keep Desktop's existing graphical layout independent.
- Optional fields include provider, full model reference, named session, context tokens/window,
  input budget used, recorded input/output, turns and tool calls. Explain the denominator of
  each percentage. Expose a cost or account limit only when VERA already has a trustworthy
  value for it. Keep the full session ID and long paths available in `/status`.
- Source values from the same model, reasoning, mode and usage projections as Desktop. Reuse
  its distinction between recorded usage, estimated request size, input budget and total context
  window. `~` denotes an estimate. Show an unknown state when no valid measurement exists.
  During a model switch or compaction, invalidate data that belongs to the previous request or
  model. Opening the picker or repainting on resize must make zero provider calls.
- At narrow widths drop optional fields first, abbreviate the context label and shorten long
  model references while preserving a distinguishing suffix. Keep the full value in `/status`.
  Pending approvals, questions, cancellations and errors have their own visible action line,
  including when all optional status fields are hidden. Color is supplementary.

[Desktop usage meter](../05_Software/src/apps/desktop/src/renderer/components/session/usage-meter.tsx) · [Desktop prompt usage](../05_Software/src/apps/desktop/src/renderer/components/session/prompt-usage.tsx)

## Scope and host contract

| Scope | Examples | Persistence and effective value |
|---|---|---|
| Profile | Saved providers, protected credentials, enabled model catalog, default model, eligible advanced settings | Shared Desktop profile or the selected portable profile. Each provider keeps its own sign-in policy. |
| Workbench | Enabled plugins, disabled tools and skills, workbench default model/permission mode, retrieval, eligible advanced settings | The currently bound workbench. Its settings and trust decisions remain isolated from other workbenches. |
| Session | Selected model, supported reasoning option, permission mode, eligible advanced overrides | Current session ID. Resume uses that session's stored settings. |

Use the existing metadata on each setting. For example, `toolCallsPerTurn` allows all three scopes, `noOutputTimeout` allows profile and session, and `autoCompaction` is session-only. Some settings apply to the next operation or require reopening. Plugin enablement currently belongs to the workbench. A separate per-session plugin overlay would require a product decision, equivalent Desktop behavior and defined precedence. The first implementation keeps the scope already supported for each operation.

The profile host should expose typed, scoped operations which call the services already used by Desktop. Bind requests to the connected workbench/session even if a different workbench is visible in Desktop. Validate values and resolve inheritance in the shared service. Show sensitive plugin configuration as status or references; send secret entry directly to the existing credential service using hidden input. Reuse the normal review, trust and confirmation paths. Re-read state on conflicts or when another client changes it. Command completion and status inspection must not send requests to the model.

[Desktop IPC contracts](../05_Software/src/libraries/shared/src/ipc.ts) · [Advanced settings scopes, values and timing](../05_Software/src/libraries/shared/src/advanced-settings.ts) · [Workbench schema](../05_Software/src/libraries/shared/src/workbench.ts) · [Plugin parameter states](../05_Software/src/libraries/shared/src/plugin-settings.ts) · [Terminal host boundary](../05_Software/src/apps/desktop/src/main/profile-terminal.ts)

## Implementation order and acceptance

| Package | Deliverable | Acceptance |
|---|---|---|
| 1. Scope-aware settings | Shared descriptors and effective-value lookup, `/settings`, explicit scope, edit/reset and session `/permissions`. Start with advanced settings and the model/permission defaults. | Set one eligible key at all three scopes. Resume the session and verify its value in Desktop. Reset it and verify inheritance. Reject an unsupported scope; changing a workbench default leaves an existing session's explicit choice intact. |
| 1b. Persistent status and layout picker | Ship the compact default, `/statusline`, selectable fields, preview, scope and inheritance. Use the same context data for `/status` and the footer. | Exercise 60-, 80- and 120-column PTYs on Windows and Ubuntu, with a long model ID. Check unsupported reasoning, missing usage, estimated usage, model switch and post-compaction state against Desktop with the same fixture. Save/reorder/reset in each scope and resume. Resize during streaming and a pending approval; the draft, decision and keyboard focus survive. Confirm no provider requests on display changes. |
| 2. Workbench capabilities | Interactive plugin, tool and skill lists with origin, enablement, details and state reasons. | Enable a fixture plugin only in A. Execute its benign tool or program and load its skill from a real turn. Verify Desktop sees the same state and B is unaffected. Disable it and confirm the next eligible turn loses the capability. |
| 3. Plugin setup and trust | Configure declared parameters, review and install from supported sources, trust a reviewed hash, and provision declared programs. | A changed package hash invalidates the review. Cancel makes no installation. A missing program points to setup. For secrets verify hidden input, protected storage and masked output in both clients. |
| 4. Providers and session navigation | Provider management, connection tests and enabled models; workbench chooser, new/resume, rename and archive. | Set up a synthetic provider from a fresh profile in the TUI. Switch workbenches and resume the selected session in Desktop. A cancelled sign-in or failed connection preserves the previous working choice. |
| 5. Context, export and qualification | Context, manual compaction, local export and cross-client regression testing. | Verify unavailable compaction explains its actual reason, successful compaction preserves a subsequent turn, and the export follows Desktop masking. Exercise Windows and Ubuntu PTYs and the installed and portable launchers at the delivery gate. |

Packages 2 and 3 deliver the requested plugin workflow. They follow package 1 so the interface can show where changes are saved. Each package includes English, Romanian, German and French text, keyboard-only acceptance and a regression check for the existing headless commands. Use the repository milestone gate once for the completed implementation batch.
