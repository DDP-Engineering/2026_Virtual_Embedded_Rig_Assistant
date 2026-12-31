# Headless CLI

## Routing

Select for workbench-backed `vera chat` and its offline preview, `vera run`, `vera index`, `vera search`, `vera plugin`, `vera catalog`, arguments, event/usage formatting, Node host ports and lifecycle. Start at 05_Software/src/apps/cli/src/{index,args,run,session-host,host-ports}.ts and 02_Tools/build/build-cli.mjs. Focused tests are tests/integration/cli.test.ts and src/apps/cli/src/host-ports.test.ts. [Sessions](sessions.md) owns durable transcript/events/recovery; [agent runtime](agent-runtime.md) owns context policy; [LLM gateway](llm-gateway.md) owns providers/replay; [file tools](file-tools.md) owns confinement and worker deadlines; [software tooling](software-tooling.md) owns npm/TypeScript/verification.

## Purpose and boundaries

The `chat` command loads a pi-tui editor. Explicit connection flags bind it to a durable workbench session; no connection flags select the offline sample. The headless CLI runs one durable SessionService turn over core/shared with Node-only host adapters. WorkbenchService owns locking and SQLite lifetime. Explicit headless ReplayGateway selects an isolated supplied script; desktop composition owns its separate compiled test boundary.

Profile-backed workbench chat uses the same single-instance Electron host as Desktop, including safeStorage, provider catalogs, the workbench sessions and permissions. The CLI binds a private local socket and passes a one-time invitation to the host. A terminal lease holds the selected workbench without switching the Desktop window. The host can run without a window. An explicit `--data` selects its Desktop profile. Explicit endpoints, Replay and headless automation build their own Node host.

## Public interface

The shared-profile TUI shows the installed version, two local highlights and any enabled update notice.
Use /changelog and /hotkeys for paged references, /reload to re-read workbench resources, /login and
/logout for ChatGPT confirmation, /import to review local VERA JSON, and /quit to exit. Page Up and
Page Down browse history while Ctrl+End returns to live output. The host restores up to 500 projected
messages within 512 Ki characters on binding. The display bound does not change stored context.

Profile terminals inspect the current context using `/context` without submitting a turn. In `terminal-context.ts`, Enter confirms `/compact` or a reviewed `/export [md|json] [absolute path]` destination and Esc cancels before either action starts. Desktop owns the bound session service and writes exports locally. The terminal receives only the result.

Profile sessions use `/settings [profile|workbench|session]` for terminal preferences and defaults, `/advanced [profile|workbench|session]` for Advanced overrides and `/permissions` for the connected session. Settings opens the profile, Advanced opens the workbench. On interactive profile startup `--lang` precedes profile language, then the system locale. Changing language affects the next start. Desktop main projects only approved scalar preferences through `terminal-preferences.ts`. Web access and provider rows open `terminal-web.ts` through the `terminal-menu.ts` page stack. Drafts are local, web keys stay masked and the profile host checks the saved revision. See [Web search](web-search.md) and `terminal-web.test.ts`. Desktop bindings, dictation models, update installation and delegated access retain their dedicated Desktop managers. Left/right switch scopes, typing filters, Enter edits and saves, Del clears an override and F5 refreshes. The settings host reads current values at save time and refuses conflicts. Bypass requires a separate review of the bound workbench's irreversible rules.

`chat [--lang en|ro|de|fr]` opens the offline preview on interactive stdin and stdout. Enter starts a synthetic response, Esc cancels the sample, and Ctrl+C leaves the terminal. The preview rejects redirection and TERM=dumb before initializing the renderer. The entry point dynamically loads either the preview or the headless host. No provider, workbench, credentials or session are opened by the preview. With `chat --workbench <dir>`, `withProfileSession` binds one interactive client to one Desktop workbench session at a time. Use /workbench, /new and /resume to change that binding, /rename and /archive to manage the selected session and /providers to connect, test and enable models even before a default is selected. `--model <provider/model>` overrides its model; `--provider chatgpt` reuses a stored subscription or opens browser sign-in. Explicit standalone providers use `withSessionHost`. Every follow-up uses the same service; Esc and the first Ctrl+C cancel an active turn or pending decision; a second Ctrl+C, or one without a turn, closes the terminal (REQ-UX-ff22486b). The renderer subscribes to projected events and receives no headless approval flags. Profile and explicit workbench chats display tool activity and accept manual approvals and questions in a separate F2 editor. Scoped decision identifiers, the request digest and any typed confirmation go back to the same session service. The headless adapter retains its separate approval flags and TTY prompt. A bare interactive launcher opens the nearest enclosing workbench. Use /help, /status, /model, /reasoning, /plugins, /skills, /tools and /exit to operate the active profile from the composer. Typing a leading slash lists the commands available in this session. The editor filters by name prefix and supports arrow selection, Tab completion, Enter to invoke and Escape to dismiss.

`vera run --advanced key=value` can be repeated, and the last value for a key wins. Each value is validated against the shared Advanced registry for the session scope; an unknown key or an out-of-range value is a usage error (exit 2). `session-host.ts` passes them as the host's run values (`advanced.run`): they win over stored session values for that run and are never recorded in the session. The host also reads `settings.advanced` and the workbench `advanced` map. Session keys are `toolCallsPerTurn`, `noOutputTimeout` and the switch `autoCompaction`, which takes on/off/true/false; the gateway's hosted header wait is the resolved application `headerWait`. Proof: `src/apps/cli/src/run-args.test.ts`.

`session-host.ts` composes `createCommandShellHost` with the live settings.shell, reusing
its ProgramRunner/session cleanup. The durable approval path handles run_command and reads saved workbench prefixes for Ask and Auto-edit; the TTY prompt
shows the literal command, cwd and shell. Existing approval flags apply. Command output reaches the model verbatim and commands use closed stdin. `tests/integration/commands.test.ts` exercises the
shared real shell path; `src/apps/cli/src/approval-prompt.test.ts` covers immediate prompt consumers.


- decode_register shares the isolated file worker with desktop sessions. Real npm-built vera run and SessionService replay produce identical complete 0x81 register evidence, validate definition/manual citations and open them after restart; no device host is required.

- parse_log exposes the same read-tool contract, full scanned counts, source SHA and cited filtered events as desktop agents. tests/integration/cli.test.ts compares replay SessionService results against real npm-built vera run and validates baseline WARN and candidate ERROR citations. The common grep-worker entry dispatches kind parse_log to its isolated scanner.

- CLI supplies ConfiguredWebProvider to SessionService; enabled web_search/web_read use the shared port and existing read-tool events/errors, without startup egress. [Web search](web-search.md) owns this boundary.

- run composes [skills](skills.md) from the selected workbench and authorized CLI
  userData (`--data` or its owned temporary data root), includes fresh enabled
  metadata in the prompt and binds load_skill through the production registry.

- `vera plugin install --path <folder|zip> --data <dir>` installs the plugin into `<data>/plugins`, then its programs
  through the provisioner (`src/apps/cli/src/{plugin,provisioning}.ts`; uv only from `05_Software/src/uv/<platform>/`
  relative to the CLI build, or from `<resources>/uv/` in a packaged application), and prints one JSON status per program; exit 0 when all required programs are ready, 1 otherwise, 2
  for usage. `vera run` resolves enabled plugins' programs through the same provisioner and never installs.
- `vera plugin list|review|trust|provision --workbench <dir> --data <dir>` uses portable packages
  in `.vera/plugins` and the machine-local scoped store. review/trust/provision name `--id`; trust also
  requires the exact `--sha256` from review. Trust never enables or provisions. list/review/trust return
  JSON and 0 on success, 1 for operational errors, 2 for usage; provision returns 0 only when all required
  programs are ready. The scoped Git clone/pull case in tests/integration/cli.test.ts observes real process output,
  refusal in Bypass and actual loopback system prompts before and after trust/invalidation.
- `vera catalog check --source <dir>` prints one `<where>: <code>: <detail>` line per issue of a plugin catalog source
  and exits 1 with issues, 0 without; `vera catalog build --source <dir> --out <dir>` writes the release (zips and
  `index.json`) only without issues into a missing or empty folder and prints `<n> plugins written to <out>`
  (`src/apps/cli/src/catalog.ts`; spec `.agentic/specs/REQ-DATA-b40d3f9b.md`). `vera catalog keygen --private <file>
  --public <file>` and `vera catalog sign --release <dir> --key <file> [--public <file>]` create the index signing key
  pair and sign a release; `vera catalog kit --source <dir> --platform windows-x64|linux-x64 --out <dir> [--pack
  <id>,...] [--skip <id>,...]` builds the offline dependency kit of a platform or of chosen packs ([provisioning](plugins-provisioning.md)). Usage errors exit 2.
- `vera index --workbench <dir>` rebuilds documents through owned local extraction/embedding and reports statuses; `vera search --workbench <dir> --query <text>` supplies hybrid/k8 with mode/k/path-glob options. Indexing and semantic ranking resolve the configured local model. Search uses the current protected snapshot; index requires writable ownership. Both close all owned resources on exits. [Document search](document-search.md) owns retrieval/read contracts and the eval gate.

- `npm run vera -- run --workbench <dir> --prompt <text>` with explicit provider options. OpenAI(default) requires model; custom requires base-url/model; replay requires script. Optional --approve all|none supplies explicit user decisions for ask/protected requests. Without it, stdin+stderr TTY opens an abortable A/D prompt on stderr; non-TTY denies safely, and such a denial ends the run with exit code 1 (REQ-FUNC-24f29466; a denial by `--approve none` or at the prompt keeps 0, and so does a request that `--approve all` cannot approve and that was denied for lack of a terminal). A run_program approval shows risk, command, notes and file hashes; one that needs the typed word approves only after the prompt receives it, and flags or a non-TTY deny it (REQ-FUNC-7cf311ae). `--permission-mode read-only|ask|auto-edit` records the mode in the session before the turn; Bypass is refused as a usage error (REQ-FUNC-f11c5552). Ordinary auto-edit uses mode decisions. Optional session/data/key-file/format follow the [CLI spec](../specs/REQ-FUNC-1ed659ec.md). Unknown/duplicate/missing/incompatible flags return usage and 2.
- artifact_save uses the shared session-class tool, emits artifact.saved without approval and stores verified UTF8 session files; tests/integration/cli.test.ts covers saved summary and valid/missing citations in the real process. [Artifacts](artifacts.md) owns the storage contract.
- JSONL(default) writes sessionId/optional seq/shared event in order; pretty (`pretty.ts`) writes the turn as text for a person, with control characters escaped (REQ-FUNC-e0645fcd). stderr contains structured operational errors, console JSON log lines and interactive approval prompts with terminal controls escaped. End/help returns 0; operational error/error/aborted/limit returns 1, and so does an ended run with an unattended denial (REQ-FUNC-24f29466).
- Resume subscribes after the stored sequence and uses explicit invocation model; core preserves the historical transcript. New sessions include creation metadata from sequence 0.
- PathProvider points to preserved supplied data or an owned temporary folder. Node Clock and atomic FileAccess supply settings/workbench operations. MemoryCredentials serializes mutations, clones values and honors abort. ConsoleLogger writes log lines as given.
- MQTT credentials from the environment stay in memory. The broker username and password reach the approved helper through its credential port. `plugin-credentials-env.test.ts` and the built replay in `tests/integration/cli.test.ts` cover the distinction (REQ-FUNC-f250eee7).
- The CLI has no stored logins; SSH or web logins come from the user or from files.
- `run --provider custom` takes `--context-window` and `--max-output` in tokens; with another provider both are usage errors.

## Plugin drafts

`vera run` composes the same draft validator and prepared trial installer as desktop, using its
owned plugin store and application-data write exclusions. A plugin_install approval prints the full
manifest and uses the interactive CLI user decision (or denies without a TTY); bypass cannot
approve it by mode. `--approve all` cannot preapprove a draft install or trial command; a TTY still asks and non-TTY denies. It neither enables nor provisions. The official create-plugin skill is in the
same catalog. Promotion/export controls remain user actions on the desktop Plugins page.

## Invariants

- Credentials load from a single-read UTF8 key-file for any provider or from the environment variable that `--key-env <NAME>` names (an unset or empty one is a usage error; both options together are refused) or, without either, from ambient OPENAI_API_KEY for the openai provider only; a custom provider gets no environment key by default and stderr names --key-file and --key-env when the variable is set (REQ-SEC-ac9095ec). Credentials stay in memory; settings store non-secret fields. Invocation fields, events and tool outputs are kept and printed as given.
- ContextPolicy and SessionService limits use desktop defaults/settings. CLI supplies WorkbenchService.getWriteQueue and awaits SessionService.waitReady before session operations. Grep, parse_log and decode_register run through the shared host-owned worker adapter with a 10000ms deadline per task that starts when the task gets its worker, termination and fresh-worker capacity; main thread performs no regex matching.
- `run` composes a plugin ProgramRunner over `createCliProcessHost()`; its `stopAll` is a closing resource, so every program run's process tree ends with the CLI run. The session's ProgramHost uses the workbench's enabled plugins (`loadPlugins`), resolves their programs through `createCliProvisioner` (never installing), adds the command shell host and the memory-only plugin credentials, and every event prints like other session events (REQ-FUNC-59308834).
- SIGINT/SIGTERM request active-turn abort; reverse cleanup drains session before SQLite/workbench close and disposes workers, credentials/settings and owned temporary locations. Provided data survives. Cleanup attempts all owned resources even after a close error.
- CLI bundle uses exact installed esbuild and external dependencies/native addon; shared/core source aliases build without previous library output. Independent grep-worker entry resides beside index. Workspace bin points to dist/index.js.
- `index.ts` calls `useSystemNetwork()` (system-network.ts) before it loads a command: Node follows HTTP_PROXY, HTTPS_PROXY and NO_PROXY and trusts the system certificate store beside the bundled authorities; an invalid proxy variable writes `vera: A proxy variable …` to stderr and exits with code 2 (REQ-PLAT-f930cdf0, REQ-PLAT-4abede4e, REQ-PLAT-de47a6bb). `web_download` follows the same variables through core's `connectDownload`. Tests: `system-network.test.ts`, `tests/integration/cli-network.test.ts` with `tests/support/cli-network-driver.ts`, core `web/download-transfer.test.ts`.
- Process tests preload the existing Node loopback guard, use fictional keys and copied demo files, and exercise production deadline/context policy. Linux also executes the unflagged CLI in a real PTY, approves/denies and interrupts the waiting prompt, and sends an actual native SIGINT; a harness emits the same registered signal handlers inside real processes on both platforms.

- Repository .npmrc suppresses npm run-script banners to preserve event-only stdout and avoid raw argument reflection. Explicit replay records decode JSON escapes before canonical serialization is staged, preserving comment/blank-line support and core validation. Process receipts bind the actual executed index/worker paths and bytes, including npm-built dist. Process evidence uses a unique suite directory, exclusive writes, original byte streams and copied bundle hashes for each child.

Replay, OpenAI and custom model output reach the session as received. Raw execution arguments remain transient authority; saved session arguments/messages are kept verbatim. run.ts prints each session event as recorded, as a JSONL or pretty line. Artifacts are written as the session holds them.

## Change map

- Settings projection and protocol: shared terminal-settings.ts and terminal-session.ts. Keyboard edits: CLI terminal-settings.ts and terminal-controls.test.ts. Desktop services and pending-edit guards: main terminal-settings.ts and profile-terminal.test.ts.

| Change | Start | Verification |
|---|---|---|
| History, activity and local references | terminal-preview, terminal-experience, terminal-history, profile-terminal | terminal-preview.test.ts, terminal-controls.test.ts, profile-terminal.test.ts |
| Interactive preview and restore | terminal-command,terminal-copy,terminal-preview | terminal-preview.test.ts; tests/integration/cli-session.test.ts; packaged terminal probes |
| Options/exits/event format/resume | index,args,run | tests/integration/cli.test.ts |
| Node adapters/cleanup | host-ports,run | host-ports.test.ts;process failures/signals |
| Bundle/bin/command | build-cli,package manifests | typecheck;real npm vera acceptance |
| Budgets/grep | shared core context/session and worker adapter | loopback first turn; real 10000 ms timeout/replacement; worker-host tests |

## Key behaviors

The profile terminal plugin picker offers F3 for catalog installation and F4 for an absolute folder or ZIP. The `review`, `install`, `trust`, `provision` and `configure` forms of `/plugins` share the setup panel. Installation leaves enablement unchanged. The main process binds each confirmation to a single review on that terminal connection and verifies package identity through the store. Terminal setup files live in shared, desktop main and CLI as `terminal-plugin-setup.ts`. Hidden secret prompts are labelled with the storage they get, Encrypted or Unencrypted, and ask no storage question (REQ-UX-43b56d08). Tests exercise the panel in `terminal-controls.test.ts` and the authenticated boundary in `profile-terminal.test.ts`.

Profile commands `/plugins`, `/tools` and `/skills` open keyboard catalogs with origin and selection in the leased workbench. Filtering stays local. Enter opens actions, F5 refreshes and Esc returns. The `list`, `info`, `enable` and `disable` forms address the same host. An explicit `/skills show <name>` reads the resolved skill locally. Plugin details include program and configuration gaps. Tool allowances stay distinct from runtime restrictions. The host compares a revision from the current catalog and checks selections inside the configuration queue.

The profile terminal shows the effective model, supported reasoning, context use and permission mode next to the composer. `/status` adds the full workbench path and identifiers, input budget occupancy and recorded token totals. `/statusline` and the statusline row in `/settings` preview local preferences. Arrow keys move between scopes and fields, Space toggles a field, +/− reorder, 1/2/3 select layouts and Del previews inheritance. Enter saves and Esc discards. Rendering and resize use the last local projection. Pending decisions keep a separate action area.

The terminal keeps at most one status request in flight. Events that arrive meanwhile mark the footer stale and cause one follow-up request when it returns, so a model step with many parallel tool calls cannot flood the host. The host in Desktop main `profile-terminal.ts` allows 32 pending requests per connection. Above that it answers `BUSY` to the request and keeps the connection. It also answers a send over the 1,000,000-character limit of `terminalCallSchema` with `INVALID`/`terminal.promptTooLong` instead of closing. A malformed or out-of-order request still closes the connection. The terminal refuses such a prompt before sending it. Like a prompt typed before any model is selected, the prompt stays in the composer and the status line says what to do. Tests are in `terminal-preview.test.ts` and `profile-terminal.test.ts`.

REQ-FUNC-1ed659ec session; REQ-FUNC-e0645fcd output; REQ-REL-88dd69b2 exits; REQ-SEC-25008e88 in-memory credentials; REQ-PLAT-83f14f47 ports/cleanup; REQ-NFR-3d884630 policy parity.

## Files

- CLI terminal-navigation, terminal-provider-editor and terminal-providers use shared terminal-navigation and Desktop main profile-terminal and terminal-providers. Tests in terminal-controls.test.ts, terminal-preview.test.ts and profile-terminal.test.ts cover the keyboard flows, onboarding and ownership changes.

- Capability pickers and host projections use `terminal-capabilities.ts` in CLI, shared and Desktop main. `terminal-controls.test.ts`, `profile-terminal.test.ts` and `sessions.test.ts` cover keyboard selection, scoped mutations, skill reads and runtime restrictions.

- Status and layout projection: shared, CLI and Desktop main `terminal-status.ts`, CLI `terminal-status-copy.ts`. Tests in `terminal-status.test.ts`, `terminal-controls.test.ts` and `profile-terminal.test.ts`.

Under 05_Software: src/apps/cli/{package.json,tsconfig.json,vitest.config.ts,src/index.ts,src/args.ts,src/run.ts,src/session-host.ts,src/host-ports.ts,src/approval-prompt.ts,src/approval-prompt.test.ts,src/host-ports.test.ts,src/worker-pool.ts,src/grep-worker.ts,src/plugin.ts,src/provisioning.ts,src/catalog.ts,src/kit-tools.ts}; 02_Tools/build/build-cli.mjs; package.json/package-lock.json; tests/integration/cli.test.ts; tests/fixtures/workbenches/demo-board/board.txt; README.md.

CLI selects Exa/Tavily/Brave through ConfiguredWebProvider and applies the same current global enabled/authentication preference. Anonymous ignores keys. API-key mode reads explicit EXA_API_KEY/TAVILY_API_KEY/BRAVE_SEARCH_API_KEY for the selected provider through MemoryCredentials; it fails closed when absent and never reads Electron safeStorage credentials. No extra CLI flags or endpoint configuration. See [web access](web-search.md).

Parts search: MOUSER_API_KEY, DIGIKEY_CLIENT_ID + DIGIKEY_CLIENT_SECRET, TME_API_TOKEN + TME_API_SECRET,
FARNELL_API_KEY and RUTRONIK_API_KEY fill memory-only `parts:<id>` slots (validated as
printable ASCII without spaces); a supplier is enabled for the run exactly when all its variables are present.
Region inputs come from the CLI settings. parts_search is offered under the same gate as the desktop (Web access,
official parts-search plugin loaded, a supplier enabled). See [parts search](parts-search.md); code in
apps/cli/src/parts-env.ts.

TTY program approvals include each canonical outside directory path as Directory, preserving the exact original command line. `approval-prompt.test.ts` checks aliased argv and absolute folder metadata.
