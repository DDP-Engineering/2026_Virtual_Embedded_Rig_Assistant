# WP4 - `vera-engine` program and its desktop services

**Goal:** a Node program that serves an engine on stdin and stdout, and asks the desktop for model calls, web
search and notifications.

**Needs:** WP3.

## The program

New workspace `apps/engine` (`@vera/engine-host`), started as `node index.js --serve --nonce <n> --data <folder>`.

- Composes `createEngine` with Node ports. Take the pieces from `apps/cli/src/session-host.ts` and the
  Node adapters in `@vera/engine`.
- **stdout carries frames only.** Send `console.*` and logs to a file in the data folder; keep stderr for a
  failure before `hello`.
- The indexer is a child process (WP1 adapter). Terminals use `node-pty`.
- Ends cleanly when stdin closes, on `SIGTERM` and `SIGHUP`, or when the link times out: stop turns, stop
  programs, close terminals and databases, release the workbench guard. Within 10 s, then exit anyway.
- Runs on Windows too, for development and tests only.

## Desktop services

The engine calls these over the link. The desktop side implements them with its existing objects.

| Service | Engine side | Notes |
|---|---|---|
| `model.*` | `RemoteGateway implements LlmGateway` | See below |
| `web.search`, `web.read` | `WebProvider` | Runs on the user's computer. `forTurn()` is synchronous: create the turn id in the engine and send it with each call and on `close` |
| `activity.live` | `liveActivity` | Notifications and unread replies |
| `log` | `log` | Warnings and errors of the engine in the desktop log, marked with the machine |

Services that are not available remotely in this batch are left out of the host, so their tools are offered as
unavailable, as today without the port: `browser`. `parts` and `programCredentials` follow in WP10; until then
they answer as not configured. `web_download` runs in the engine and uses the remote machine's network, so it
can reach devices in the lab.

## Model calls

`LlmGateway` has three properties that do not fit a network:

1. **`capabilities(ref, output)` and `selectedModel(provider)` are synchronous**, and are called when a session is
   shown as well as during a turn. The desktop sends a table with every enabled model (capability inputs,
   response timeout, selected model per provider) after `hello` and whenever providers or settings change.
   `prepareModel(ref)` is a request that also refreshes that entry. A missing entry gives the same error as an
   unknown model today. `output` changes the numbers: `limits` in `llm/providers.ts:124` computes them. Export that
   calculation as a pure function and use it on both sides; do not ask the desktop on each call.
2. **`LlmRequest.toolAvailable` is a function.** The provider uses it once, when it builds the request
   (`llm/providers.ts:813`). Filter `tools` in the engine immediately before sending, and send no predicate.
3. **`onActivity` and `signal`:** an `activity` item calls `onActivity`; an abort sends `cancel`.

If the link ends during a call, the stream yields the `OFFLINE` error the agent runtime already treats as
retryable (`agent/runtime.ts:666`), with the partial message received so far.

## Settings

The engine runs an ordinary `SettingsService` on its own data folder. A typed map gives every key of
`settingsSchema` one scope; a new key without a scope does not compile.

| Scope | Keys |
|---|---|
| **Profile**, pushed after `hello` and on change | `language`, `defaultModel`, `providers` (definitions, no keys), `advanced`, `customRoles`, `suggestNextSteps`, `memoryEnabled`, `webAccess`, `partsSearch`, and the separate delegated full-access switch |
| **Machine**, never pushed | `shell`, `plugins` |
| **Desktop**, never pushed | everything else: appearance, shortcuts, notifications, updates, dictation, recents, session order |

The desktop's own list of recent workbenches is the one shown (WP7); the engine's is not used.

## Done

- `tests/integration/remote-engine.test.ts` starts the built program as a child process and, with the replay
  provider on the desktop side: opens a folder, runs a turn with a file edit, a command and an approval,
  indexes and searches a document, reads Git status, uses a terminal, and closes without leftover processes.
- The `LlmGateway` tests used for the replay gateway also pass through `RemoteGateway`, including abort,
  activity, invalid tool arguments and a link lost in the middle.
- A test compares the bytes of the system prompt and the tool list of the same session, local and remote.
- Killing the client leaves no engine, program or workbench guard behind after the timeout.
- No provider key is in the settings, the frames or the logs of the engine. The test uses a marker key.

**Focused checks:** the new tests, `llm/` tests touched by the exported calculation, settings tests.

**Requirements and docs:** new requirements for the program, model calls and settings scopes; revise
`REQ-PLAT-6f3e3500` again; `llm-gateway.md`, `app-data.md`, `remote-workbenches.md`.
