# VERA 0.16.0 review — 2026-12-28

A review of VERA from four angles: the code, the delivery (build, packages, install, update), the
dependencies and platforms, and real use of the delivered application. Subject: commit `b66973b3`
(tag `v0.16.0`) and the delivery in `07_Delivery/vera-0.16.0`. Nothing in the repository was changed
except this file.

## Verdict

VERA 0.16.0 is in good shape for a pre-release. In about an hour of use with a local model and
twenty minutes with GPT-6.2-Sol through the ChatGPT subscription, the main path worked every time:
connect a provider, create a workbench, get cited answers, approve edits, install and use a plugin,
run a scheduled task. No way was found for the agent to write or run anything without the approval
its mode requires, and no escape from the workbench. The GPT pass found no new defect above Low.

Three defects are High, and each was confirmed:

1. **Model calls and web tools ignore the system proxy and the OS certificate store** (D-1). On a
   corporate network with a proxy or TLS inspection, hosted providers, web search and component
   downloads fail with "check your internet connection". The development machine hides this because
   it sets `NODE_USE_SYSTEM_CA=1` globally.
2. **`web_download` fails on every HTTPS address that redirects** (C-1). Reproduced in the delivered
   build: a GitHub link ends with "Redirect was cancelled".
3. **A document whose timestamp changes without a content change disappears from search** (C-2).
   Reproduced in the delivered build with `touch`; its status still says "indexed".

After those, the problems a user meets are at the edges of a session's life (closing VERA kills a
running turn without asking, Stop can drop a queued message), in the command line (exit code 0 after
a denied write) and in the fit with local models (context defaults, a silent "Thinking…").
The Linux packages and the third-party notices need work before a wider release.

## How the review was done

| Track | Method |
|---|---|
| Code, core library | Independent reviewer, read-only; scratch tests against the real classes |
| Code, desktop and CLI | Independent reviewer, read-only; ran the built CLI |
| Delivery | Independent reviewer; recomputed all 95 hashes of `delivery.json`; inspected the packages |
| Dependencies and platform | Independent reviewer; `npm audit`, `npm outdated`, `objdump` on the Linux binaries in WSL |
| Use | I ran the delivered portable ZIP (`VERA-0.16.0-win-x64.zip`) with a new profile, LM Studio on this computer (`qwen/qwen3.8-27b`, 65,536 tokens) and a small sensor-node project with planted facts and bugs |
| Use, second pass | The same project, reset to its start, with GPT-6.2-Sol (reasoning Medium) through the ChatGPT subscription; you made the sign-in |

Each finding has a verification label:

- **live**: I reproduced it in the delivered 0.16.0 portable build.
- **code**: I read the code path myself.
- **reviewer**: an independent reviewer found it; I did not check it again. Where the reviewer only
  reasoned and did not run anything, the finding says "likely".

Severity: **High** stops a common task or loses work silently; **Medium** is a real defect with a
workaround or a narrower audience; **Low** is cosmetic, rare or a matter of wording.

The decided positions in `AGENTS.md` were applied: nothing here asks for masking, extra
confirmations of secrets, migrations or compatibility code.

### Not covered

- **The ChatGPT sign-in itself.** You made it, so I did not see its screens. Sign-out, an expired or
  revoked token (see the Low list of the core review) and the other eight GPT models were not tried.
- **Linux, live.** The Linux packages were inspected in WSL but not started.
- **Installer and auto-update.** The NSIS installer was not run and no update was installed.
- **Proxy environment.** D-1 was confirmed by code and by a reviewer's scratch Electron test, not
  on a real corporate proxy.
- **The CLI approval prompt on a real Windows console** (S-3): the terminal tab did not start, so
  only the non-terminal path was tested.
- Plugins that need hardware, dictation, the Interactive Browser, the diagnostics bundle in the
  app, and performance on very long sessions.
- The full test suite was not run.

## 1. Use of the application

### What worked well

- **First start.** Home says what is missing ("No model is selected") and leads to Providers. LM
  Studio was found at its default address; **Test** passed all four steps.
- **Answers and citations.** The first question took 32 s. The answer cited page, heading and line
  ranges correctly, and a citation opened the PDF at the cited page. Without being asked, the agent
  noticed that the board runs SPI at 8 MHz on a 1.8 V rail that the datasheet limits to 4 MHz.
- **Approvals.** Shell commands and edits each showed a clear card (command, folder, shell; or a
  unified diff). Deny was handled gracefully. "Approve and switch to auto-edit" worked.
- **Read-only.** The write tools were withheld; when the model tried PowerShell through
  `run_program` instead, VERA refused it.
- **Compaction.** The session compacted twice by itself at about 99 % of the input budget, and the
  next answers were still correct and cited.
- **Plugins.** Electronics calculations installed with its dependencies in 8 s and gave the right
  result (2.185 / 2.200 / 2.215 V for the divider).
- **Scheduled tasks and branching** (new in 0.16.0). The task started on the minute in its own
  session. A branch shows where it came from and that files keep their content.
- **Restart.** After the window was closed during a turn, VERA reopened the workbench and session
  and marked the turn "Stopped or interrupted turn".
- **Other.** A folder with spaces and diacritics (`Plăci și senzori`) worked. The Romanian
  interface and the dark theme were complete on every screen I opened. The CLI was refused on a
  workbench that Desktop had open.

### Second pass: GPT-6.2-Sol through the ChatGPT subscription

After your sign-in, Providers showed "Signed in with ChatGPT", the time the token expires and that
it renews by itself. Nine models were listed, all enabled. **Test** passed all four steps in 9 s.

| Task | Qwen3.8 27B, local | GPT-6.2-Sol, Medium |
|---|---|---|
| First question (SPI clock and pins) | 32 s, correct, cited | 14 s, correct, cited |
| Find and fix the driver bugs | All four found; several minutes per step, one wait over four minutes; the fix loses the high byte | All four found; 113 s of model time in six steps; the fix reads both bytes in one transfer and is correct by reading. Nothing was compiled, and GPT said so |
| Follow-up edit of `main.c` and three open points | Correct | Correct, 29 s |
| Input budget after the three tasks | 99 %, two compactions | 9 % of 347,000 (window 500,000) |

Checks made only in this pass, all passed:

- **Image.** `view_image` on a PNG in the workbench; GPT described it correctly.
- **Web search.** Two searches (Exa, anonymous); the first took 0.9 s and its answer carried a
  source link. A search runs without an approval card in Ask and in Auto-edit, like other reads.
- **Stop.** The stream stopped 0.3 s after the click. The partial text stayed, the turn was marked
  "Stopped or interrupted turn", and the next message knew what had been written.
- **Deny.** After a denied shell command GPT finished the turn and reported what it had not run.
- **Auto-edit.** After "Approve and switch to auto-edit", edits were applied without a card and
  shell commands still asked.
- **Online to local in one session.** I switched the session from GPT to Qwen and asked what had
  been changed. VERA summarised the history by itself (67 messages) to fit the smaller window, and
  LM Studio accepted the history of OpenAI tool calls. The answer was correct after 113 s.

### Findings from use

| ID | Severity | Finding | Verified |
|---|---|---|---|
| U-1 | Medium | **An LM Studio model that is not loaded gets its theoretical maximum as context window.** Muse Glimmer 1.5 was offered 1,048,576 tokens; LM Studio loads a model with the context set there, usually far less. Only a loaded model gets its real window (65,536 for Qwen). With the wrong value, compaction never starts before the server overflows. | live |
| U-2 | Medium | **A context of 8,192 tokens rejects "hello" in a new session**: "The input exceeds the model context budget", 104 %. The text says "Reduce the input", and offers **Compact now** on an empty session. It does not say how much context VERA needs. The estimate before the first reply is about twice the real count (core review M3). | live |
| U-3 | Medium | **"Thinking…" has no elapsed time and no progress.** With the local model it stood for over four minutes; nothing tells a hang from slow reasoning. Before the first token there is a counter ("Waiting for a response (12 s)"); after it there is none. | live |
| U-4 | Medium | **Closing the window during a turn quits VERA at once**, without a question. The unsent draft in another session was lost. Recovery after restart is clean (see S-1). | live |
| U-5 | Medium | **A queued message is lost on Stop.** A message shown as "Pending delivery" disappeared from transcript and message box when Stop was pressed while another draft was in the box (see S-2). | live |
| U-6 | Low | **After installing a plugin, nothing says where to enable it.** The result panel shows "Ready"; enabling is under Workbench actions → Edit workbench → Plugins. | live |
| U-7 | Low | **The list of scheduled tasks says "Running" while the run waits for an approval.** Only the sidebar shows the approval. A new task defaults to **Ask**, in which an unattended run that writes a file waits without limit (documented in the help page). | live |
| U-8 | Low | **Compaction is invisible** at Normal detail: no line in the transcript says that earlier messages were summarised. | live |
| U-9 | Low | **Two sessions with the same long title cannot be told apart in the sidebar.** A branch is named "… (2)", and the suffix is cut off. | live |
| U-10 | Low | **"Default model" does not name the model** in the message box; the name appears only in the open list. In the scheduled-task form the default shows as the internal reference `custom:lm-studio/qwen/qwen3.8-27b`. | live |
| U-11 | Low | **LM Studio vision models are not recognised.** LM Studio reports `type: vlm`; VERA left **Accepts images** off for the four models I checked. | live |
| U-12 | Low | **In Read-only the agent sends the user to the wrong place**: "enable a write permission mode in Edit workbench → Agent and chat", while the mode selector is under the message box. It also tried a workaround before saying it could not edit. | live |
| U-13 | Low | **Model settings refuse a small context without saying what would be accepted.** 4,096 with the default 16,384 output disables **Save**; the hint does not name the output limit as the cause. | live |
| U-14 | Low | **The dialog "Discard unsaved changes?" makes Discard the primary button.** | live |
| U-15 | Low | **One icon button has no accessible name**: `open-active-session` in the active-sessions popup of the sidebar. The branch buttons carry the whole reply text as their label. | live |
| U-16 | Low | **Help pages are dense.** "Chat with a model in the terminal" in `getting-started.md` is about twenty unbroken paragraphs; the Roles paragraph in `settings.md` is one block of some 300 words. | read |
| U-17 | Low | Dates and times use the US format (`12/28/2026, 10:04:28 PM`) with the English interface. Not compared with the regional settings of Windows. | live |
| U-18 | Low | **In Ask mode a model that checks its own work produces a row of shell cards.** GPT asked five times in two tasks, each time for a command that only reads (`git diff --check`, `Get-Command gcc…`, `wsl --list`). The card offers **Approve** and **Deny** only; the way out is Bypass, which removes every card. | live |
| U-19 | Low | **After a model change, the budget indicator keeps the old model's percentage until the next message.** It showed 12 % (of GPT's 347,000) after the switch to Qwen, where the same history was about 70 % (31,838 of 45,875). | live |
| U-20 | Low | **`read_doc` rejects a page range that ends after the last page** ("Page or slide range is outside the document, which has 10") instead of returning the pages that exist. GPT asked for pages 1 to 12 and needed a second call; the transcript shows "Read document … Error". | live |

Observations that are not defects:

- **Input budget.** With 65,536 tokens, 16,384 are reserved for output, so the usable input is about
  45,900. Two tasks on a nine-file project filled it. Reading the 19 kB log with `read` (the model did
  not choose `parse_log`) took a large share.
- **The model's own mistake.** The Qwen fix reads two bytes for address plus two data bytes, so the
  high byte is lost. The agent said plainly that nothing was compiled. This is the model, not VERA,
  but it shows what "verified by re-reading" is worth without a build step.
- **Web access is on by default** (Exa, anonymous), also when the only provider is a local model.
  This is documented in `settings.md`. Worth a conscious decision, because it sends search text
  beyond the machine and the chosen model provider. A search asks for no approval in Ask or
  Auto-edit (GPT pass).
- **A summary can run after the turn has ended.** After the first local turn in the GPT session,
  VERA summarised again in the background for 54 s. The indicator's tooltip said "Summarizing
  history…" and was right. I did not test sending a message during it.
- **Tokens on a subscription.** The three GPT tasks recorded 362,608 input tokens for a history of
  about 32,000, because each of the 33 tool rounds sends the history again. The usage dialog links
  to ChatGPT for the plan's limits and shows none itself.
- Once, the view returned from Plugins to the chat by itself while a turn was starting. I could not
  reproduce it.

## 2. Code

### Core library (`05_Software/src/libraries/core`, `shared`)

| ID | Severity | Finding | Where | Verified |
|---|---|---|---|---|
| C-1 | High | **Desktop `web_download` fails on HTTPS redirects.** The desktop transport calls `session.fetch` with `redirect: "manual"` and core expects to receive the 3xx; Electron cancels the request instead. A `Content-Encoding: gzip` reply fails too. The unit test passes because it mocks a 302. | `apps/desktop/src/main/download-transfer.ts:15-22`, `core/src/web/download-transfer.ts:79-88` | live |
| C-2 | High | **Same content, new timestamp: the document leaves search.** The ingester sees the same hash and returns without storing the new mtime; search drops every hit whose file mtime differs from the row. A rescan after saving the workbench did not heal it. Typical triggers: `touch`, a save without edits, a Git checkout round trip, a restore from ZIP. | `knowledge/ingest.ts:771-778`, `knowledge/search-ranking.ts:374-379` | live |
| C-3 | Medium | **Path filters of document search are case-sensitive on Windows.** `docs/**` and `**/*.pdf` return nothing for `Docs/TMX2040.PDF`. Hand-written include and exclude patterns behave the same. The setup wizard writes the real case, so the default is not affected. | `knowledge/selection.ts:110-126`, `knowledge/search.ts:213` | live |
| C-4 | Medium | **A changed chunk size or overlap is not applied to indexed documents.** Old documents keep old chunks, status says "ready". | `knowledge/ingest.ts:406-408` | reviewer |
| C-5 | Medium | **The diagnostics bundle has sanitizer gaps.** Text is cut to 4,000 characters before it is sanitized, so a secret across the cut loses its head and its tail is exported. Not masked: `accessToken`, `refreshToken`, `DB_PASS=`, `PGPASSWORD=`, `private_key:`, lower-case `authorization: bearer`, `curl -u user:pw`, user names in Git Bash and WSL paths. It also masks prose ("token limit was exceeded"). | `main/diagnostics.ts:521-525`, `diagnostics/sanitize.ts` | reviewer |
| C-6 | Medium | **Wheel verification of a dependency kit passes when `kit.json` is missing or unreadable**, and never looks at wheels the index does not list. | `plugins/dependency-kit.ts:80-102` | code |
| C-7 | Medium | **Official plugins installed from the bundled catalog lose their tools after an app update** that bundles a newer version: the offline install writes no proof file, the trust check then fails, and the error goes only to diagnostics. 13 official plugins declare tools. Likely. | `plugins/catalog.ts:395-398`, `plugins/tool-module-trust.ts:91-108` | reviewer |
| C-8 | Medium | **One unexpected entry in the ChatGPT model catalog disables the whole provider.** Every entry is validated before the visibility filter. | `llm/chatgpt-catalog.ts:5-24` | reviewer |
| C-9 | Medium | **Provisioned toolchains are never reclaimed after a plugin update**; each new pinned archive leaves the old one (300–460 MB for the GCC archives). | `plugins/runtime-cleanup.ts:101-108` | reviewer |
| C-10 | Medium | **A file that keeps changing is reprocessed in a loop** and never becomes searchable, for example a capture CSV that grows every few seconds. Likely. | `knowledge/ingest.ts:745-760` | reviewer |
| C-11 | Medium | **Local-model quirks.** The connection test can report "Authentication: fail" for a thinking model (256 output tokens, a text part required). Ollama is assumed to have 32,768 tokens; only LM Studio gets the loaded window. Reasoned only. | `llm/connection.ts:97-113`, `shared/src/providers.ts:90` | reviewer |

Low items from the core reviewer, not re-checked:

- A compaction summary is discarded when the covered history holds a `view_image` result; the next
  turn pays for a second summary (`agent/runtime.ts:380`, confirmed by a scratch test).
- The first send of a session publishes one event inside the open transaction; the hub drops it
  (`sessions/service.ts:1279-1284`).
- A long session folds the whole event log six times per turn on the main thread: 1.1 s for a 75 MB
  session (`sessions/service.ts:1320, 2927`).
- Brave with no results reports "invalid search response"; one odd model id fails a whole custom
  `/models` list; `Reference%20Manual.pdf` is saved as `download.bin`; `.pending-<uuid>` folders
  from a crash are never cleaned.
- A revoked ChatGPT refresh token shows a generic failure, not "sign in again".
- When a model's last step after tool work is empty, the turn ends with no reply and no notice.
  Intended and tested; small local models do this often.

### Desktop and CLI (`05_Software/src/apps`)

| ID | Severity | Finding | Where | Verified |
|---|---|---|---|---|
| S-1 | Medium | **Closing or quitting aborts running turns and plugin programs without asking**, including a flash or capture in progress. Drafts, staged model and role, and unsaved editor tabs live only in renderer memory. With a downloaded update the same close is deferred until turns settle; without one it is not. | `main/index.ts:2351-2376, 2490-2543`, `renderer/components/session/composer-drafts.ts` | live |
| S-2 | Medium | **Queued text is dropped on Stop when the message box is not empty**: `fillEmptyDraft` returns early. Stopping a session of a background workbench from the sidebar restores nothing either. | `composer-drafts.ts:8-13`, `hooks/use-session-events.ts:143-150` | live |
| S-3 | Medium | **`vera-cli run` exits with 0 after a denied write.** Without a terminal every Ask request is denied (as documented), the turn ends normally and the file is not created. The record says `decided … "by":"user"`, although no user decided. On a packaged Windows build the prompt probably never appears even on a console: the console host passes console input only for `chat` and for no arguments. The second part is likely, not tested. | `cli/windows/ConsoleHost.cs:35-42`, `cli/run.ts:29-33` | live (exit code, record); reviewer (console) |
| S-4 | Low | **The CLI answers a locked workbench with a message key**: `errors.DENIED`, with no word that the workbench is open in Desktop. | CLI output | live |
| S-5 | Low | **CLI usability.** No `--version`; the error for an unknown command lists `run, plugin, catalog, index or search` and omits `chat`; `run --help` is a usage error; `--format pretty` prints one JSON event per line (216 lines for a one-sentence answer); the prefix is `vera:` in one message and `VERA:` in another. | `cli/args.ts:314`, `cli/run.ts:19-23` | live |
| S-6 | Low | **Headless `run` is a second composition that has drifted from Desktop.** It cannot use the Desktop profile, defaults to temporary data (so installed plugins are absent without `--data`), has no permission-mode flag, and does not tell the model which shell it has. | `cli/session-host.ts:286-387`, `main/sessions.ts:139-146` | reviewer |
| S-7 | Low | **The Bypass dialog omits the list of irreversible commands when loading it fails**: `load().catch(() => [])`. The user confirms without the information the dialog exists to show. | `renderer/components/permission-picker.tsx:66-67` | code |
| S-8 | Low | **A hidden process can survive if an update download finishes during shutdown**: the close handler takes the update branch after the drain and cancels the quit. Narrow window; only Task Manager ends it. | `main/index.ts:2370-2373`, `main/updates.ts` | reviewer |
| S-9 | Low | **"Thinking…" and an orphan reasoning block stay after a turn stopped during reasoning.** | `hooks/use-session-events.ts:18-24` | reviewer |
| S-10 | Low | **Restored file tabs are labelled `[REDACTED]`** until their path is read, and keep the label if that fails. Untranslated, and odd beside "VERA hides nothing". I did not see it in one restart. | `renderer/components/documents/viewer-context.tsx:201, 770` | code |
| S-11 | Low | Ctrl+C in the interactive terminal exits at once, also during a turn; Esc is the stop key. Users of other agent CLIs expect the first Ctrl+C to interrupt. | `cli/terminal-preview.ts:544-547` | reviewer |
| S-12 | Low | Smaller items: a second renderer crash within 10 s leaves a blank window; terminal hyperlinks show an English `confirm()` and then open nothing; the A and D keys of an approval card act while focus is on its Deny button; `approval.bytes` renders "1 bytes"; native file-dialog filter names are English; polling continues while VERA is in the tray. | various | reviewer |

### Found sound

- **Approvals**: bound to the exact request by SHA-256, used once, checked again before the write
  and before the program starts. Mode changes handle pending requests correctly.
- **Workbench confinement**: `..`, symlinks and junctions, 8.3 names, case, UNC, `\\?\`, streams,
  device names and trailing dots are caught; `.vera/` and application data stay excluded.
- **Plugin risk rules**: the highest risk wins, an unmatched command is device-write.
- **Saved command prefixes**: no shell metacharacters, token boundaries, interpreters refused.
- **Writes**: hash of the read version, atomic replace, crash recovery, encoding and line endings
  kept.
- **Electron**: context isolation and sandbox on, node integration off, navigation and new windows
  denied, strict CSP, every IPC call validated in both directions.
- **Updates**: no implicit install, no downgrade, SHA-512 required, a failed install quits cleanly.
- **Translations**: 2,192 keys in each of the four languages, none missing.

### Structure

1. A few very large units hide state: `sessions/service.ts` (3,246 lines, `runTurn` about 730),
   `main/index.ts` (2,807 lines, about 200 inline handlers), `createPiAiGateway` in
   `llm/providers.ts`, `App.tsx` (1,310), `plugins.tsx` (1,384).
2. The quit logic is spread over seven flags and four event handlers with no test of their
   interleavings. S-8 is a symptom.
3. Desktop and CLI each build the session service and system prompt. A shared factory in core
   would remove S-6 as a class.
4. Tests replace the boundary that breaks with a mock: the Electron download transport (C-1), the
   file timestamp (C-2), the packaged Windows console (S-3).

## 3. Delivery

The delivery is internally consistent. All 95 entries of `delivery.json` match in size and SHA-256,
the five `SHA256SUMS` files agree, every part records commit `b66973b3`, the update feeds point to
files with matching SHA-512, and the apt repository signature verifies. All findings below are from
the delivery reviewer unless marked.

| ID | Severity | Finding |
|---|---|---|
| R-1 | Medium | **The Windows binaries are not code-signed** (`NotSigned` for the installer and `vera.exe`; verified by me). A downloaded installer shows the SmartScreen warning. An auto-update then rests on the SHA-512 from `latest.yml` over HTTPS alone. `delivery:verify` warns, and `delivery:release` proceeds on warnings. |
| R-2 | Medium | **The AppImage needs FUSE 2**, which Ubuntu 22.04 and later do not install. "Make it executable and run it" prints a FUSE error; an offline bench cannot install the library. Neither the README nor the help mentions `libfuse2` or `--appimage-extract-and-run`. electron-builder 26 offers a static runtime. Not run. |
| R-3 | Medium | **The AppImage starts Chromium without its sandbox where user namespaces are restricted** (Ubuntu 24.04): `AppRun` adds `--no-sandbox` by itself. The deb is not affected. This weakens the renderer isolation that `AGENTS.md` lists as a protection to keep. Not run. |
| R-4 | Medium | **Third-party notices cover 40 of 287 shipped packages** (2,232 bytes; seen by me). libvips in `sharp` is LGPL-3.0 and ships without its licence text or notice. 14 packages have no licence file in the archive. `uv`, DirectML and Skia are not mentioned. Whether Chrome for Testing may be re-hosted as a release asset needs a licensing check. |
| R-5 | Medium | **The offline guide has four errors** (`07_Delivery/README.md`). (1) Line 114 says `vera plugin provision`; the packaged command is `vera-cli plugin provision --id … --workbench … --data …`, and without `--data` it uses a temporary folder. (2) It does not say to close VERA before editing `settings.json`. (3) It does not say that the Windows kit omits FreeCAD. (4) It gives the kit as "about 1 GB"; the kits are 1.59 and 1.77 GB. |
| R-6 | Medium | **The deb does not declare `libasound2` or `libgbm1`**, which the binary needs. On a minimal system the install succeeds and `vera` and `vera-cli` fail to load. |
| R-7 | Medium | **The Linux build needs glibc 2.34**; nothing states or checks it. Ubuntu 20.04, Debian 11 and RHEL 8 install the package and fail when the database module loads. The floor of `node-pty` follows the build host. |
| R-8 | Low | **No default plugin catalog address is compiled in** (known, recorded in `REQ-DATA-b40d3f9b`). The interface still says "Leave it empty for the default catalog", the help describes a daily check, and the delivery README says a plugin fix never needs a new installer. |
| R-9 | Low | **The GitHub release tag is not tied to the build commit**: `gh release create` has no `--target`. If the tag does not exist on GitHub it is created at the default branch tip. |
| R-10 | Low | **README drift** (seen by me): badge and Status say 0.14.0; "Electron 44" against 45.8.2; "a `vera` command-line interface" against `vera-cli`. `set-version` does not touch the README and no check covers it. |
| R-11 | Low | Feed oddities: `latest-linux.yml` lists the deb three times; `alpha*.yml` is published although the app has no alpha channel. |
| R-12 | Low | Size: compression level 1 gives a 329 MB installer; `app.asar` carries about 18 MB of TypeScript sources and declarations and 1.9 MB of tests. Uninstall leaves the installer copy in `%LOCALAPPDATA%\vera-updater` (329 MB). |
| R-13 | Low | Steps that depend on memory: the release date (`set-version` stamps the day it runs), the GitHub tag, the README version, the signing variables (not in `Releases.md`). `delivery.json` is read and rewritten without a lock by two hosts. |

Found sound: every non-npm input (Node.js, uv, embedding models, Chrome for Testing, Whisper, kit
downloads) is pinned by SHA-256 and checked; the catalog build is deterministic; packaging refuses
binaries of another platform and scans for secrets; `installer.nsh` removes the sign-in entry on
uninstall and keeps it on update.

## 4. Dependencies and platform

The dependency state is current. Electron 45.8.2 (Chromium 156, Node 24.24.0) is the newest stable
line. `npm audit` reports no High or Critical; the one production advisory (hono, Low) is in code
VERA does not reach, and the six Moderate ones are in build tools. All four native modules use
N-API, so nothing is compiled on a user's machine.

| ID | Severity | Finding | Verified |
|---|---|---|---|
| D-1 | High | **Node-side requests ignore the system proxy and the OS certificate store.** `ProviderGateway` is built without a fetcher and falls back to `globalThis.fetch` (`main/index.ts:756`, `llm/providers.ts:727`). The same path serves model discovery, the ChatGPT token exchange, web search and read, parts search, and the Chromium and Whisper downloads. Nothing sets a proxy dispatcher or reads the system CA store. Update checks and the plugin catalog use Chromium's stack and work. There is no setting and no help page. This machine sets `NODE_USE_SYSTEM_CA=1`, which hides the certificate half. | code; reviewer's scratch Electron test |
| D-2 | Medium | **Plugin Python installs cannot trust a corporate CA.** VERA strips every `UV_*` variable and sets `UV_NO_CONFIG`; `uv` then uses its bundled roots. `plugins.proxy` and `plugins.index` exist in the settings schema with no interface and no help text. | reviewer |
| D-3 | Medium | **`web_download` forces a direct connection** (`setProxy({ mode: "direct" })`, `download-transfer.ts:11`). Where a proxy is the only way out, every download fails, and the user is not told why. | code |
| D-4 | Medium | **With Cmd as the shell and a UNC working folder, agent commands run in `C:\Windows`.** The PowerShell branch handles UNC; the Cmd branch does not. Cmd is not the default. | reviewer |
| D-5 | Medium | **A workbench on a mapped drive becomes its UNC path without the network-share warning**: the check tests the typed path, not the canonical one. Likely; not reproduced. | reviewer |
| D-6 | Low | **Three overrides force a version outside the declared range**: `semver` 7.8.6 for `electron-updater` (`~7.7.3`, ships), `tar` 8 for `app-builder-lib` (`^7`), `node-gyp` 13 for `@electron/rebuild` (`^12`, never invoked). Three other overrides are redundant. | reviewer |
| D-7 | Low | **`allowScripts` is advisory in npm 11.21**: only the entries set to `false` are skipped, and they are pinned to versions, so a bump of `onnxruntime-node` re-enables its download script silently. `.npmrc` sets `loglevel=silent`. | reviewer |
| D-8 | Low | **Windows packaging takes the VC++ runtime from the build machine's `System32` at one exact version.** A Windows update or a second build machine stops packaging until `VERA_VC_REDIST_DIR` is set. The integrity check itself is sound. | reviewer |
| D-9 | Low | **The dependency review leaves no trace.** `Releases.md` names no commands and no place for the report; none exists for 0.16.0. It lists Electron and Chromium among the separate pins, but not uv, the VC runtime, Node, Whisper or the plugin downloads. | reviewer |
| D-10 | Low | **Two Node versions in `02_Tools/runtime`.** 24.24.0 is pinned and `npmw.py` cannot pick the stale 24.21.0. The real risk is the system Node 24.18.0 on `PATH` for anything run without `npmw.py`; task journals record that happening. | reviewer |
| D-11 | Low | Platform edges: non-ASCII output of native console tools arrives as U+FFFD (programs run under the OEM code page and are decoded as UTF-8); close-to-tray on GNOME without the AppIndicator extension hides the window with no icon; the Chromium and Whisper downloads restart from zero; new-file writes use hard links and fail on FAT32 and exFAT (likely). | reviewer |

Behind since the last refresh (2026-12-19/20): pi-ai and pi-tui 1.12.0, hono 4.13.26, uv 0.14.0,
Chrome for Testing .112, transformers 4.4.0. None is urgent.

### Support matrix

| Platform | Status | Reason |
|---|---|---|
| Windows 11 x64 | Works | Used in this review |
| Windows 10 x64 | Untested, expected to work | Needs 1809 for ConPTY, 1903 for DirectML |
| Windows, proxy or TLS inspection | Partly broken | D-1, D-2, D-3 |
| Windows 11 ARM64 | Untested | x64 build under emulation only |
| Ubuntu 24.04, deb | Expected to work | AppArmor profile installed |
| Ubuntu 24.04, AppImage | Broken as delivered | R-2, then R-3 |
| Ubuntu 22.04, Debian 12 | Untested, expected to work | glibc 2.35 and 2.36 |
| Ubuntu 20.04, Debian 11, RHEL 8 | Broken | R-7 |
| Minimal or headless Debian or Ubuntu | Broken until two packages are added | R-6 |
| Linux ARM64, macOS | No build | Refused by setup and packaging |
| Air-gapped with a local model | Works | Nothing is downloaded on first start |

## Suggested order of work

1. **The three High defects**: C-1 and C-2 are small, local fixes with a missing test each. D-1
   needs a decision first (Electron's `net.fetch` for these calls, or a proxy and CA setting), then
   a help page.
2. **The edges of a session**: ask before a close that would stop a turn or a program (S-1), keep
   queued text on Stop (S-2), a non-zero exit code after a denied approval (S-3).
3. **Local models**: use the loaded context for LM Studio or ask for it (U-1), say what context
   VERA needs (U-2, U-13), show elapsed time while thinking (U-3).
4. **Linux packages and guides**: AppImage runtime, deb dependencies, a stated minimum distribution,
   the four corrections of the offline guide (R-2, R-3, R-5, R-6, R-7).
5. **Before a public release**: complete third-party notices (R-4), code signing (R-1), the
   diagnostics sanitizer (C-5), the README version check (R-10).
6. **The gaps that remain**: a live run on Linux, the installer with one update, and one session
   behind a real proxy to confirm D-1.
