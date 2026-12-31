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
| Child processes | Plugin programs, `run_command` shells and `uv` start through the `ProcessHost` port. Main starts the others itself: terminal shells through node-pty, the read-only Git commands, default applications, FreeCAD and Wireshark, short system queries, and Chrome for Testing through Playwright. |
| CLI | Headless commands compose core in Node. Profile-backed terminal chat uses a private authenticated local connection to the single Electron main process, which may run without a window. |

A host enforces worker deadlines and aborts by terminating and replacing the worker, so a stalled worker blocks neither IPC nor other workers.

## Security baseline

- Single-user application: no accounts, roles or app login; the OS account is the boundary.
- VERA opens TCP listeners only on loopback: pi-ai's OAuth callback on `127.0.0.1:1455` during a ChatGPT sign-in, and the granted-origin proxy of an owned Desktop browser session. The FreeCAD add-on VERA Link opens a pipe (Linux: a socket file) for the same user inside FreeCAD; plugin code connects to it. VERA itself opens local pipes (Linux: sockets): the `vera-wb-<hash>` guards that lock a workbench folder or a plugin download or cleanup, and the one-time listener of a `vera-cli` terminal that main connects to.
- Chromium runs with HTTP/2 disabled (`disable-http2`), because datasheet CDNs reject its HTTP/2 streams.
- Desktop main replaces the global `fetch` with `createSystemFetch(chromiumNetwork())` (main/system-fetch.ts, system-network.ts) before any service is built, so model calls, discovery, web tools, dictation and browser-runtime downloads and the provider library use Chromium: system proxy and certificate store, no cookie, no cache (REQ-PLAT-6e8e74e1, REQ-DATA-472d37a3). The four sessions are the partitions `vera-network-0` to `vera-network-3`; a request takes the one with the fewest open requests, because Chromium opens six connections per host in a session and HTTP/2 is off (REQ-REL-1f5ccfe7). The count is released when the reply ends, fails, is cancelled or has no body and when the caller's signal aborts; the relayed body reads 65,536 bytes ahead, so a short reply whose caller only looks at the status ends by itself. A longer reply that is neither read, cancelled nor aborted keeps its count until the app ends, which costs accuracy of the choice only. The adapter keeps Node's failure shape (`TypeError fetch failed` / `terminated` with a cause, the caller's abort reason), ends the request when the reply is cancelled or the signal aborts, and returns a redirect unfollowed for `redirect: "manual"` (REQ-REL-9316cfdb, REQ-REL-32a6a5b0, REQ-PLAT-dbcc8e95). Differences from Node's `fetch` that remain: only http and https addresses (no `data:`), the reply's `url` is empty, `origin`, `referer` and proxy headers from a caller are refused, and a reply that stalls after its headers has no five-minute limit, so it waits for the caller's signal. The provisioner and plugin catalog keep `net.fetch` on the default session; `web_download` keeps its own anonymous sessions for HTTPS, set to the system proxy (REQ-SEC-e857b89c). Plain-HTTP `web_download` and the interactive browser use Node's `http` and connect directly.
- vera-cli calls `useSystemNetwork()` (cli system-network.ts) first: Node follows HTTP_PROXY, HTTPS_PROXY and NO_PROXY and trusts the system certificate store beside the bundled authorities; an invalid proxy variable ends the process with exit code 2 (REQ-PLAT-f930cdf0, REQ-PLAT-4abede4e, REQ-PLAT-de47a6bb). `connectDownload` (core web/download-transfer.ts) opens a connection of its own with the proxy configuration of the process, so `web_download` in vera-cli follows the variables too; it reads `globalAgent.options.proxyEnv` of the request's protocol, a field Node sets but does not document, pinned by core `web/download-transfer.test.ts`. Loopback addresses are not excluded unless NO_PROXY names them. Plugin package installs use `plugins.proxy` (REQ-FUNC-c12941f3) or, without it, the proxy variables that uv inherits; never the system's proxy settings. A proxy that asks for a user name and password is not supported.
- Window, CSP, navigation, permission and `vera://app/` rules are in [desktop-shell](desktop-shell.md).

## Network egress

The complete list of outbound destinations:

| Destination | When |
|---|---|
| OpenAI API (`api.openai.com`) | A session, model list or connection test uses the OpenAI provider. |
| `auth.openai.com` and `api.openai.com` with ChatGPT tokens | ChatGPT sign-in, token refresh, model catalog and requests. |
| A custom endpoint base URL | A session, model list or connection test uses it; LM Studio discovery reads `<origin>/api/v1/models`, an Ollama connection `<origin>/api/ps`. |
| The HTTPS routes of the curated provider registry (`shared/src/provider-presets.ts`) | The selected preset's catalog, connection test or inference uses its saved binding. |
| `https://api.minimax.io/backend/account/token_plan/remains_percent` | Usage and Limits reads the active saved international MiniMax M Plan quota on open, retry or saved key change; no redirects. |
| Update feed (HTTPS, compiled in from `VERA_UPDATE_URL`; none when unset) | At startup and every Update check interval (default 6 h) while updates are not Off, and on Check now ([updates](updates.md)). |
| Plugin catalog (`index-<channel>.json`, its `.sig` and plugin zips) | The index at start and every catalog check interval (default 24 h) while updates are not Off and a catalog is set; browsing and installs on a user action. |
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
