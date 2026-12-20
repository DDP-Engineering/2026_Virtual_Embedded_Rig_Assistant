# System runtime

## Routing

Select for which process runs what, worker deadlines, loopback listeners, HTTP/2, and every
outbound network destination. Laws L1-L11 are in [project.md](../context/project.md) (Established
constraints); process entry points are `05_Software/src/apps/desktop/src/main/index.ts` and
`main/indexer-process.ts`.

## Processes

| Process | Runs |
|---|---|
| Main | `@vera/core` (workbench, sessions, agent, tools, settings, every SQLite read and write), the IPC router, credential store, updater, download transfer, plugins, program runs and terminals (node-pty). |
| Renderer | The React app, sandboxed and context-isolated, loaded from `vera://app/`; reaches main only through the preload bridge. |
| Preload | Refuses to run unless sandboxed and context-isolated; exposes one object, `window.vera`. |
| VERA Indexer | Electron utility process (`main/indexer-process.ts`, driven by `main/indexer-host.ts`): document selection, hashing, extraction, chunking, embeddings and vector ranking; main writes the results. |
| Worker threads in main | `grep`, `parse_log` and `decode_register` in `NodeWorkerPool` (2 workers, the Worker deadline counted from when a task gets its worker); PDF text of web downloads; plugin listing; Whisper transcription. |
| Worker threads in the Indexer | One disposable thread per PDF or Office extraction (base deadline 120 s, 30 s per MiB for large files, at most 15 min); one persistent embedding thread per embedding model in use. |
| Child processes | Plugin programs, `run_command` shells, terminal shells and `uv`, started only through the `ProcessHost` port. |
| CLI | Headless commands compose core in Node. Profile-backed terminal chat uses a private authenticated local connection to the single Electron main process, which may run without a window. |

A host enforces worker deadlines and aborts by terminating and replacing the worker, so a stalled worker blocks neither IPC nor other workers.

## Security baseline

- Single-user application: no accounts, roles or app login; the OS account is the boundary.
- VERA listens only on loopback: pi-ai's OAuth callback on `127.0.0.1:1455` during a ChatGPT sign-in, and the granted-origin proxy of an owned Desktop browser session.
- Chromium runs with HTTP/2 disabled (`disable-http2`), because datasheet CDNs reject its HTTP/2 streams; model calls use Node's network stack.
- Window, CSP, navigation, permission and `vera://app/` rules are in [desktop-shell](desktop-shell.md).

## Network egress

The complete list of outbound destinations:

| Destination | When |
|---|---|
| OpenAI API (`api.openai.com`) | A session, model list or connection test uses the OpenAI provider. |
| `auth.openai.com` and `api.openai.com` with ChatGPT tokens | ChatGPT sign-in, token refresh, model catalog and requests. |
| A custom endpoint base URL | A session, model list or connection test uses it; LM Studio discovery reads `<origin>/api/v1/models`. |
| The HTTPS routes of the curated provider registry (`shared/src/provider-presets.ts`) | The selected preset's catalog, connection test or inference uses its saved binding. |
| `https://api.minimax.io/backend/account/token_plan/remains_percent` | Usage and Limits reads the active saved international MiniMax M Plan quota on open, retry or saved key change; no redirects. |
| Update feed (HTTPS, compiled in from `VERA_UPDATE_URL`; none when unset) | At startup and every Update check interval (default 6 h) while updates are not Off, and on Check now ([updates](updates.md)). |
| Plugin catalog (`index.json` and plugin zips) | The index at start and every catalog check interval (default 24 h) while updates are not Off and a catalog is set; browsing and installs on a user action. |
| PyPI or the configured package index, uv's CPython host, a plugin's `download` URLs (SHA-256 verified) | The user installs or provisions a plugin. |
| Exa MCP (`mcp.exa.ai`, default, anonymous), Tavily (`api.tavily.com`), Brave Search (`api.search.brave.com`) | Web access is on and `web_search` or `web_read` runs, or the user tests the provider; only the selected provider. |
| Any http(s) URL given to `web_download`, public or on the local network (private, loopback and link-local addresses, local names), up to 5 redirects | Web access and the tool are on and the user approves (automatic only in Bypass); a `user:password@` of the URL goes to that origin as Basic authentication; Download size limit (default 100 MiB). |
| Chrome for Testing (`storage.googleapis.com`) | The user installs the pinned Desktop browser runtime. |
| Http(s) origins granted to a Desktop browser session, public or on the local network | Both browser opt-ins and the exact-origin grant are active ([browser runtime](browser-runtime.md)). |
| Hugging Face (`huggingface.co`, `us.aws.cdn.hf.co`, `cas-bridge.xethub.hf.co`) | The user downloads pinned Whisper models in Settings > Dictation. |
| Parts suppliers: Mouser, DigiKey, TME, Farnell (`api.element14.com`), Rutronik | The `parts-search` plugin is enabled, web access is on, and the supplier is enabled with the user's key. |
| Any http(s) link | The user clicks it and confirms; it opens in the system browser. |
| Whatever a plugin program or command contacts | That program runs; outside VERA's control. |

Offline, the app starts, opens workbenches, indexes and searches documents with the bundled models and runs sessions against a local endpoint; remote providers, web tools, parts search, update and catalog checks fail with an error without blocking the rest.
