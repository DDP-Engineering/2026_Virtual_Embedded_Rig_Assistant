# VERA application review (without the official plugins)

Date: 2026-12-03. Reviewed state: `master` at `77661188` (release 0.6.0), Windows 11 x64.

Scope: the application itself (`shared`, `core`, `desktop`, `cli`), reviewed as code and as a product
used by an engineer. The 61 official plugin packages are out of scope; the plugin engine inside the
application is in scope. Review criteria, as requested: a fluent experience, no bugs, no bloat; simple
and clear; no overengineering; security in proportion, because VERA is not the only layer responsible
for data security.

Path prefixes used below: `core/` = `05_Software/src/libraries/core/src/`, `shared/` =
`05_Software/src/libraries/shared/src/`, `main/` = `05_Software/src/apps/desktop/src/main/`,
`renderer/` = `05_Software/src/apps/desktop/src/renderer/`, `cli/` = `05_Software/src/apps/cli/src/`.

## 1. Verdict

The golden path works. A new user can add a local model, create a workbench, ask a question over a
datasheet and firmware, get a correct answer with citations that open the right PDF page, approve an
edit from a readable diff and find the session and its tabs again after a restart. Static checks are
clean and the test suite passes.

Three things stand between this and "fluent, no bugs, no bloat":

1. **About 15 small, visible defects on the main path.** Most are one-line or one-function fixes
   (lists without bullets, a correct citation shown as invalid, a stale file tab after the agent's
   edit, a provider that cannot be saved, an editor that drops edits on Escape). Section 3.
2. **Security ceremony that produces bugs and weight.** VERA treats its own renderer, its own files
   and the user's own terminal as untrusted. Several reproduced defects come directly from that
   (section 4.1). The project's own decision says the OS account is the security boundary; the code
   goes far beyond it.
3. **Too much product for the core job.** Roughly 15,000 to 20,000 non-test lines (reviewers'
   estimates, not measured) serve features with little value for an embedded engineer's daily work,
   and 27,000 lines of plugin domain logic live inside `core`. Sections 4.2 to 4.4.

## 2. How the review was done

| Activity | Result |
|---|---|
| `tsc -b` | Passes. |
| Biome lint | Passes, 2 warnings (`any` in a test). |
| `vitest run --project "!plugins"` | 483 files: 4,801 passed, 45 skipped, 1 failed, 9 min 50 s. |
| The failed test | `core/web/exa.test.ts`, "settles cancellation and a total deadline". Passes 3 of 3 runs alone: timing-sensitive under machine load (real 500 ms timer). |
| Production build | Builds. Renderer main chunk 2.26 MB. |
| Live session | Built app, isolated profile, fresh sample workbench (C firmware, Markdown notes, a 5-page PDF datasheet, Git repository), LM Studio local model with 65,536 tokens of context. Driven through Playwright: first run, provider, workbench, 4 agent turns, approvals, viewer, settings, restart. |
| Code review | Ten independent area reviews (agent loop and gateway, sessions, tools, workbench and index, main process, side features, chat UI, settings UI, viewer and CSS, plugin engine and CLI), then spot checks of their main claims. |

Evidence level of each finding:

- **[R]** reproduced in the running application.
- **[C]** confirmed by reading the code path during the spot check.
- **[A]** reported by an area review with file and line, traced in code by the reviewer, not
  reproduced. Treat these as strong leads, not as facts.

Evidence (screenshots, sample workbench, profile and log) is in `D:\Temp\vera-review\`.

Not covered: Linux, the ChatGPT subscription and hosted providers (only LM Studio was used live),
real plugin runs, dictation with a microphone, the update flow against a real feed, large documents.

## 3. Defects a user meets

Ordered by how soon a user meets them. "Fix" is the simplest change that removes the problem.

### 3.1 First run and providers

| # | Ev. | Finding | Where | Fix |
|---|---|---|---|---|
| P1 | R | Adding Ollama with the default name and the usual dummy key `ollama` fails with "The request is invalid." Clearing the key and saving again still fails until the application restarts: the draft key was registered as a secret and the connection name contains it. The same applies to LM Studio with `lm-studio`. | `main/credentials.ts:27,77-80,119-126`, `main/provider-settings.ts:95,172` | Redact only long secrets (16+ characters) and remove the `containsSecret` rejections. |
| P2 | A | Any stored secret of 6+ characters is replaced as a raw substring in chat and exports. An MQTT password `public` turns `public:` in C++ code into `[REDACTED]:`. | `core/llm/scrub.ts:23`, `main/credentials.ts` | Same as P1. |
| P3 | A | Rejected input names no field. A base URL without `/v1`, or context 4096 with the default maximum output 4096, gives only "The request is invalid." | `renderer/api/ipc.ts:17`, `main/ipc-router.ts:86`, `shared/providers.ts:78-82` | Append `/v1` automatically; return the failing field in the error. |
| P4 | A | A second LM Studio or Ollama connection with the prefilled name fails with "The operation conflicts with the current state." | `renderer/components/lmstudio-editor.tsx:31`, `main/provider-settings.ts:131-137` | Say "name already used" on the name field. |
| P5 | R | The provider list has 26 presets, 13 of them plans of Chinese cloud vendors, and no Anthropic, Google or OpenRouter entry. | `shared/provider-presets.ts`, `shared/hosted-provider-presets.ts` | Product decision: a short list plus "Other compatible provider". See 4.2. |
| P6 | R | The Add provider dialog shows "Optional. Leave empty to keep the saved key" when no key exists yet. | `renderer/components/custom-provider-editor.tsx:326` | Show it only when editing. |
| P7 | R | The first-run message says "pick a model in the message box", but no message box exists before a workbench is open. | `renderer/App.tsx:1061-1076` | Shorten the sentence. |

**P5 owner decision (2026-12-05).** Keep the existing provider list. Close P5 without implementation.

### 3.2 Workbench

| # | Ev. | Finding | Where | Fix |
|---|---|---|---|---|
| W1 | R | "Open Workbench" on an ordinary project folder answers "The requested operation was not found." in small text in the sidebar, and the text stays there. The README tells the user to "open a project folder as a workbench". | `renderer/App.tsx:538-547`, `core/workbench/service.ts` (`config`) | When the folder has no `.vera`, create the workbench with defaults, or open New Workbench with that folder filled in. |
| W2 | R | New Workbench shows ten configuration sections before a folder is chosen (General, Interface, Instructions, Documents & RAG, Indexing, Agent and chat, Skills, Tools, Plugins, Data & privacy). | `renderer/components/workbench-config-form.tsx:32-44` | Folder and name only; everything else in Edit workbench. |
| W3 | R | Documents in the workbench root cannot be selected. The list offers only sub-folders; a PDF and `README.md` in the root show as "Not indexed". In the live session the agent's first document read failed on the root PDF. | `core/workbench/documents-scan.ts:105,201`, `shared/workbench.ts:53` | Report root-level documents as a row that maps to include `*`. |
| W4 | R | Escape in the workbench editor closes it and discards unsaved edits without asking. Every other way out asks. | `renderer/components/workbench-editor.tsx:213-218` | Ignore Escape while there are unsaved edits. |
| W5 | A | New Workbench keeps the first folder's name after a second folder is chosen. | `renderer/components/workbench-create.tsx:137` | Follow the folder name until the user types one. |
| W6 | A | The workbench "Default model" is a free text box. A wrong reference disables Save without a message. | `renderer/components/model-select.tsx:23-31` | A list of the offered models. |
| W7 | A | Deleting `.vera/lock` while the workbench is open (for example `git clean -fdx`) makes every write fail, then the workbench reopens read-only once. | `core/workbench/service.ts:875-896,1214-1219` | Drop the lock file; the pipe guard already gives ownership. |
| W8 | R | After a restart the last workbench and session are not reopened; the user clicks the workbench and then the session. Tabs and the active tab are restored after that. | `renderer/App.tsx` | Reopen the last session at start. |
| W9 | R | `workbench.yaml` mixes key styles: `chunkSize`, `maxFiles` beside `additional_folders`, `right_panel_tabs`, `permission_mode`. | `shared/workbench.ts` | One style, while the format is still free to change. |

**W8 owner decision (2026-12-05).** Keep manual reopening of the workbench and session after restart. Close W8 without implementation.

**W2 owner decision (2026-12-05).** Keep the current New Workbench form. Close W2 without implementation.

**W9 follow-up (2026-12-05).** Format 1 writes and reads VERA-owned YAML keys in snake_case.
Existing files using the previous spellings need those keys renamed before opening.

**W7 follow-up (2026-12-05).** The next write restores a missing lock in place while the active
workbench still holds the exclusive guard.

### 3.3 Chat and the agent loop

| # | Ev. | Finding | Where | Fix |
|---|---|---|---|---|
| C1 | R | Lists in replies have no bullets and no numbers. A requested numbered list of eight bench steps rendered as eight indented paragraphs. The style reset removes list markers and `.markdown ul, .markdown ol` only sets padding. | `renderer/styles.css:551-554` | Add `list-style: disc` and `list-style: decimal`. |
| C2 | R | A correct citation of one line, `[[firmware/main.c#L17]]`, is shown as "Citation could not be verified". Only the range form `#L9-L11` is parsed. The model wrote the single-line form in two of two turns. | `shared/refs.ts:27` | Accept `#L17` as `#L17-L17`. |
| C3 | R | A queued message survives Stop, cannot be withdrawn and is delivered together with the next prompt. | `core/agent/runtime.ts:195,398-408`, `core/sessions/service.ts:1572-1586` | On Stop, return pending messages to the composer. |
| C4 | R | While the agent waits for an approval the composer says "VERA is working. Stop ends the turn." | `renderer/components/session/composer.tsx:139-142,239` | Say "Waiting for your approval". |
| C5 | R, C | Nothing is shown while the model reasons. With the default reasoning level ("Provider default", High on the tested model) the reply "OK" took 85 s and the first answer 383 s. The model's reasoning stream arrives, but `reasoning.delta` has no emitter in product code. | `shared/events.ts:204`, `core/sessions/hub.ts:13` | Emit the reasoning text (the reducer and the UI state already exist), or show an elapsed "thinking" line. |
| C6 | R, A | The context meter showed 23% of 65,536 tokens after the first small turn. A default session offers 33 tools, about 26,000 characters of schema (7,000 to 7,500 tokens). On the 32,768-token Ollama default this is a quarter of the context before the first word. | `core/sessions/service.ts:1869-1882`, `core/tools/registry.ts` | See 4.3: offer fewer tools by default. |
| C7 | C | Every runtime event, including each streamed token, deep-clones the whole transcript. | `core/sessions/service.ts:2291`, `core/agent/runtime.ts:157-159` | Clone only for the events that persist. |
| C8 | A | One oversized user message (a pasted 60 KB log on a 32K model) makes every later message fail with "The input exceeds the model context budget", and Compact answers "History cannot be summarized". | `core/agent/runtime.ts:198,459-467`, `core/agent/compaction.ts:287-365` | Cut oversized user text in the summary request, or do not store a prompt refused before dispatch. |
| C9 | A | A reply stopped by the user is shown but never sent back to the model, so "continue" starts over. | `core/agent/runtime.ts:502-520` | Store the retained text with `stopReason: "stop"`. |
| C10 | A | With a ChatGPT sign-in stored, streamed text is held back by twice the length of the longest secret (the OAuth token), so a normal reply appears at once at the end, also on other models. | `core/llm/stream-scrub.ts:23-24`, `core/sessions/masking.ts:138-146` | One scrub layer that holds back only a tail matching a secret prefix. Check first with a ChatGPT sign-in. |
| C11 | A | "Always allow" on a command approval, or any workbench configuration save during a turn, reloads the chat: "Loading…", scroll reset, collapsed rows. | `renderer/hooks/use-session-events.ts:169-174` | Reload only when display masking changed. |
| C12 | A | Scrolling up a few lines while text streams snaps back to the end. | `renderer/components/session/transcript.tsx:202-210,304-323` | Stop following when the user scrolls up. |
| C13 | A | Citations show as warning chips while the reply streams and turn valid at the end. | `renderer/components/session/markdown.tsx:73-86` | A neutral chip while streaming. |
| C14 | A | Settings, Help and Plugins leave the chat: Back lands on the workbench overview. | `renderer/App.tsx:461,500,517` | Back returns to where the user was. |
| C15 | A | Stop on a parent session leaves its delegated children running, and deleting the parent is refused with "The operation conflicts with the current state." | `core/sessions/service.ts:2583-2596,1359` | Stop and delete cascade to children. |
| C16 | A | OpenAI and ChatGPT output is capped at 16,384 tokens including reasoning; the message tells the user to raise a setting that does not exist for these providers. | `core/llm/providers.ts:127-131` | Use the model's own limit. |
| C17 | A | A failed refresh of the ChatGPT model list fails the turn although a cached list exists. | `core/llm/providers.ts:214-279` | Keep the previous list. |
| C18 | A | Smaller chat defects: pasting from Excel attaches a picture, not the text (`composer.tsx:352-359`); the sidebar page does not follow the active session (`session-list.tsx:210`); Escape in a session rename opens "Stop the running turn?" (`session-list.tsx:529-535`); "Approve and switch to auto-edit" appears in Auto-edit (`approval-card.tsx:397-404`); composer images are never deleted from `.vera/attachments/` (`core/sessions/composer-images.ts`, confirmed in code). | | |

### 3.4 Agent tools

| # | Ev. | Finding | Where | Fix |
|---|---|---|---|---|
| T1 | C | `grep` and `glob` do not honour `.gitignore`; they skip only `.vera`, `.git` and `node_modules`. In a built ESP-IDF or PlatformIO project, `build/` and `.pio/` sort before `src/` and fill the result budget. | `core/tools/discovery.ts:57-68`, `core/tools/grep-worker.ts:73-74` | Apply the existing gitignore rules during enumeration. |
| T2 | C | In Auto-edit, common bench commands can never be remembered as allowed: any quote, pipe, `&&`, `-f…`, `-c` or `-e` disqualifies the command. `openocd -f interface/stlink.cfg`, `avrdude -c usbasp` and `cd build && make` always ask. | `shared/command-prefix.ts:56-91` | Apply the `-f`, `-c`, `-e` refusals only to Git and shells. |
| T3 | A | A file saved by `web_download` cannot be read by the agent outside Bypass ("Path is ignored by the workbench"). | `core/workbench/path-guard.ts:188-193` | Admit `.vera/downloads/**` for read and grep. |
| T4 | A | `write` and `edit` return a raw `EPERM … rename` when the target is briefly locked on Windows (file open in Excel). Artifacts already retry. | `core/tools/changes.ts:364` | Use the same `replaceFile`. |
| T5 | C | `run_command` and the user's own terminal tabs lose every environment variable named like a token, key, secret or password. `gh`, `npm publish`, `pio` report "not signed in" inside VERA and work in any other terminal. | `core/plugins/shell.ts:20-38`, `main/terminals.ts:205-214` | Give terminals and commands the user's environment minus `VERA_*` and `ELECTRON_*`. |
| T6 | C | On Windows, a plugin argument with a colon is refused as an NTFS stream when the part before the colon is an existing file or folder: `--fqbn arduino:avr:uno` in a project with an `arduino/` folder fails in every mode. | `core/plugins/program-request.ts:232-241` | Refuse only when the part before the colon is an existing file. |

### 3.5 Documents and the viewer

| # | Ev. | Finding | Where | Fix |
|---|---|---|---|---|
| D1 | R | An open file tab shows old content after the agent edits the file. `main.c` still showed `0x49` after the approved edit to `0x48`. There is no reload action. | `renderer/components/documents/viewer-context.tsx:613-628,818-871` | Reload a file tab when it is selected again. |
| D2 | A | Hybrid search can stay on keyword-only after the embedding worker idles for 60 s: the 2 s budget aborts the cold rank, and an abort retires the worker again. | `core/knowledge/search-ranking.ts:61,221-243`, `core/knowledge/embedding.ts:194-211` | Let a timed-out rank finish so the worker stays warm. |
| D3 | A | Search in the Files panel reads and hashes every hit document in full, inside the workbench queue. | `core/workbench/service.ts:561-581`, `core/knowledge/viewer.ts:204-268` | Remove the hit validator; search already checks size and time. |
| D4 | A | A PDF that is not indexed is half broken in the viewer (find reports 0, the page is lost on tab switch), and Office files without an index row open as a hex dump. | `renderer/components/documents/pdf-viewer.tsx:197`, `file-mode.ts:52-61` | Use the page count; show "not indexed, open in the default application". |
| D5 | A | Every loaded PDF stays in memory as base64 for the whole run (up to 140 MB each). | `viewer-context.tsx:72,232,804` | Keep content only for the active tab. |
| D6 | A | PDF chunks never split at a line break, so table rows are cut mid-row. | `core/knowledge/chunk.ts:57-63` | Try a line break before a space. |
| D7 | A | The Files tree does not show files the agent creates until the window regains focus. | `renderer/components/documents/docs-tab.tsx:40-44` | Refresh on change events. |

### 3.6 Startup, updates, terminal, Git

| # | Ev. | Finding | Where | Fix |
|---|---|---|---|---|
| S1 | C | One unknown or missing key in `settings.json` stops the application: an error box with `code: INVALID` and `(root): unrecognized_keys`, then exit. No recovery from the interface. | `core/settings/service.ts:68-75`, `main/index.ts:2526-2545` | Keep a `.damaged` copy, drop unknown keys, fill defaults and start. |
| S2 | C | In the default "notify" update mode nobody is notified: an available update is visible only under Settings, Updates. | `renderer/components/updates.tsx:185` | Show the banner for `available`. |
| S3 | A | With a downloaded update and a pending turn or approval, the window close button does nothing. | `main/index.ts:2224-2230`, `main/updates.ts:161-177` | Close always quits; install on quit. |
| S4 | C | The Files Git view finds Git only in `Program Files`, a machine registry key or `/usr/bin/git`. A per-user or PATH install reads "Git 2.40 or later was not found". | `main/git/read.ts:95-130` | Resolve from PATH. |
| S5 | A | The Git view rejects worktrees and submodule checkouts, ignores system and global Git configuration, and fails completely above 5,000 changed files. | `main/git/repository.ts:43,95-100,196-198`, `main/git/status.ts:38,51` | Plain `git status --porcelain=v2` in the folder (see 4.2). |
| S6 | A | "Run" on a chat code block opens a new terminal per click; after eight it fails until tabs are closed. | `main/terminals.ts:193-208`, `main/terminal-command-prompt.ts` | Paste into the active terminal. |
| S7 | A | Terminal output is polled every 250 ms as a full buffer; serial monitors and progress bars step. | `renderer/components/terminal-tab.tsx:120-167` | Push a change event. |
| S8 | R | The renderer console warns "MaxListenersExceededWarning: 11 vera:event listeners": each subscription adds its own IPC listener. | preload `subscribe` | One listener that dispatches. |
| S9 | A | A maximized window is not restored maximized; update and startup failures are logged without their cause. | `main/index.ts:2234,2372`, `main/update-backend.ts:70-74` | Store one flag; log name and message. |

**S5 follow-up (2026-12-05).** Files supports registered submodule checkouts. It continues to isolate
its reads from global and system Git configuration.

### 3.7 Settings pages

| # | Ev. | Finding | Where |
|---|---|---|---|
| U1 | R | Ticking "Show advanced settings" marks the page as changed; leaving asks "Discard your unsaved changes?". | `renderer/components/advanced-settings-panel.tsx` |
| U2 | R | The right panel shows "Panel content will be available here." on the start page and on Settings. | `renderer/locales/en.json:325` |
| U3 | A | Enter in the shortcut recorder clears the recorded shortcut and shows "invalid". | `renderer/components/keyboard-shortcuts.tsx:284-301` |
| U4 | A | With unsaved workbench edits, Ctrl+/ asks twice; cancelling the second question still loses the draft. | `renderer/App.tsx:557-558,467-470` |
| U5 | A | A Settings save error stays visible on other pages until the next save. | `renderer/components/settings.tsx:78` |

### 3.8 Plugin engine and CLI (engine only)

| # | Ev. | Finding | Where |
|---|---|---|---|
| E1 | A | A dependency install has no cancel and no progress, and blocks every other install and check for up to 15 minutes; a retry starts from byte 0. | `core/plugins/provisioning.ts:302-306,395-449,1240-1263` |
| E2 | A | Uninstalling a plugin leaves its environment and archives (up to 465 MB each) on disk. | `core/plugins/store.ts:1002-1012` |
| E3 | A | Every tool call reloads and rehashes all enabled plugins; a catalog install rescans the whole store twice per plugin. | `core/plugins/store.ts:761-797`, `core/plugins/catalog.ts:326-330` |
| E4 | A | File arguments are hashed three times per run; a file that grows (a log being written) fails with "changed after approval" although nothing was approved. | `core/plugins/program-request.ts:275,308-346` |
| E5 | A | Plugin programs get a fixed minimal environment: no proxy variables, no `ZEPHYR_BASE`, no `JAVA_HOME`. | `core/plugins/runner.ts:240-254,381-413` |
| E6 | A | `vera run` never offers the electrical tools or `apply_candidate`, so the same workbench behaves differently than in the desktop application; a wrong `--key-file` path prints only an internal error. | `cli/run.ts:252-329,414-421` |

## 4. Structure: overengineering and bloat

### 4.1 Security ceremony

The product definition says: "No accounts, roles or app login; the OS account is the security
boundary." The code defends against its own renderer, its own written files and the user. This is
the largest single source of both weight and reproduced defects (P1, P2, C10, T5, T6, E4, W7).

| Mechanism | Size (estimate) | Cost to the user | Proposal |
|---|---|---|---|
| Secret scrubbing of every IPC response, session event and stream, in four implementations (`main/logger.ts`, `credentials.sanitize`, `main/events.ts`, `core/diagnostics/sanitize.ts`) plus `containsSecret` guards | 600 to 900 lines | P1, P2, C10 | One `scrub` for logs, exports and diagnostic bundles. None for IPC and events. |
| Four masking areas, each with an application default and a three-state workbench override | about 47 references | Two settings pages | One switch. |
| Display identities: file paths and citation references AES-GCM encrypted before they reach VERA's own renderer | about 190 lines | None visible | Remove. |
| Key-storage consent with three storage states on a machine without a keyring | about 120 lines, 80 references | A dialog on every key save | Store the key, show one line. |
| File identity re-checks (device, inode, size, times, link count before and after each read), hand-written in nine files | 400 to 500 lines | An artifact edited outside VERA becomes a conflict | One shared read, or none. |
| Triple verification: a change is re-read and re-hashed three times before the rename; a command request is hashed three times; plugin file arguments are hashed three times | about 300 lines | E4; a large capture is read three times before `tshark` starts | One check right before the side effect. |
| Approval digest chain (canonical JSON, SHA-256, consume, assert granted) and approval rows written for decisions the mode took | about 130 lines | Database growth | Record an approval only when the user is asked. |
| Credential-named environment variables removed from commands and terminals | about 40 lines | T5 | Remove. |
| Lock file and per-write re-check on top of the pipe guard; read-only mode that copies the whole database to a temporary folder | about 170 lines | W7 | In-memory ownership only. |
| Full SHA-256 of a document on every `read_doc`, citation and panel search hit | about 150 lines | D3 | Size and time, as search already does. |
| A local proxy tunnel per PDF download that pins DNS; a browser stack with proxy, policy and network layers | about 700 lines | Downloads may fail behind corporate proxies (not tested) | `net.fetch` plus the existing public-address check. |
| Six zod validations per IPC call (three per direction), two more for settings | n/a | CPU per event | Validate in main only. |

### 4.2 Features to cut or shrink

Each row is a product decision. "Keep" items are listed in section 5.

| Feature | Size (estimate, non-test) | Why it is weak | Proposal |
|---|---|---|---|
| Plan comments and review (anchored text ranges, revisions, stale drafts, restore) | about 1,200 in core and shared, 700 in the renderer | A chat message "change step 3 to …" does the same | Keep `todo` and the Plan tab (45 lines); delete the review. |
| Three ways to jump between user messages: custom scroll rail, marker lane, bookmarks | about 1,340 | They overlap; the rail replaces the native scrollbar and sits on the left | Native scrollbar; keep one of lane or bookmarks. |
| Interactive browser for the agent (GET only, no clicks, 4,000 characters per view, origins typed by hand, three opt-ins, 207 MB download) | about 3,000 | `web_read` already reads public pages | Delete. |
| Private Git reader (copies the index, links object folders, three processes per refresh), per-file history view, `shared/git-options.ts` | about 600 + 520 + 633 | Off by default; cause of S4 and S5; the agent has `git` and the user has a terminal | Plain `git status`; drop history; classify Git by sub-command. |
| Hex viewer and windowed large-text viewer (200 MB logs) | about 650 + 1,013 | Rare; an Office file landing in hex is a defect (D4) | "First N MB, open externally". |
| Tab search, pinning, reopen-closed with 200 entries, drag reorder | about 335 | Tab search exists because the active tab can scroll out of view | Scroll the active tab into view; drop the extras. |
| Dictation (two Whisper models, hold and toggle modes) | about 1,560 | Windows has Win+H | Keep only if it is a selling point. |
| Diagnostic capture with run-excerpt picker and preview | about 1,900, seven channels | A support tool with a product-sized interface | Keep the timeline and the ZIP. |
| Delegated sessions: six tools, an idempotency table for a case that cannot happen | about 150 plus the tools | Six tools always in the model's list | Three tools (launch, wait, stop), opt-in. |
| Curated provider machinery: 26 presets, a catalog parser, key check and payload branch per vendor | about 2,000 | P5; every vendor change is VERA's maintenance | Presets as data over the generic compatible path. |
| Advanced settings: 52 to 54 values in three scopes, a "show" gate, a "modified only" filter, "Applies right away" under each | 53 controls on one page | Values such as "Calibration margin (%)", "Summary passes per request" | Constants. Keep about five (tool calls per turn, concurrent turns, compaction on or off, result size, timeouts). |
| Per-workbench right-panel tab visibility | about 130 | Seven checkboxes for seven icons | Delete. |
| Run-in-terminal "pristine prompt proof" | about 270 | Cause of S6 | Bracketed paste into the active terminal. |
| HIL plan engine, used by one plugin; it hardcodes the arguments of seven other plugins | about 2,600 | The agent can sequence `run_program` with a skill | Move to the plugin or delete. |
| Remote signed catalog, channels, downgrade checks, while all 61 plugins ship bundled | 600 to 1,400 | Plugin updates can ride on application updates | Move builders to release tooling; decide on the rest. |
| Resource leases across processes | 340 to 1,080 | The desktop is single-instance; only desktop against CLI needs them | In-process conflict check only. |
| Three trust paths for non-catalog plugins (local, trial, workbench-scoped hashes) | about 550 | One is enough | Keep one. |
| Update Beta channel that the shipped feed cannot serve | about 80 | Dead | Delete. |

### 4.3 The model's tool list

**C6 owner decision (2026-12-05).** Keep the current default tool list. Close C6 without implementation.
The desktop measurement recorded 32 tools in a fresh text session and 33 for a vision-capable model.

A default desktop session without plugins offers 33 tools (26,000 characters of schema). A long tool
list costs context (C6) and lowers tool choice quality, most on local models.

- Always offered and rarely needed: `plugin_validate`, `plugin_install` (offer while authoring),
  six `session_*` delegation tools (4,300 characters; opt-in), `run_program` when no plugin declares
  a program, `parse_log` and `decode_register` (about 1,100 lines in core; `grep` covers most log
  triage and `decode_register` needs a VERA-specific JSON first).
- A new workbench also lists the `create-plugin` skill in every prompt, and the default
  `WORKBENCH.md` template lines ("Board, MCU, revision, key parts.") are sent as project context
  until the user edits them.
- Target: about 15 tools by default (read, list, glob, grep, write, edit, search_docs, read_doc,
  run_command with output and stop, todo, ask_user, web_search, web_read, load_skill).

### 4.4 Plugin domain code inside the application

`core/electrical/` (17,612 lines) and `core/wireshark/` (9,463 lines) are 42% of `core`. About 3,400
of the 12,700 lines in `shared` are domain schemas and option tables (`tshark-options`,
`sigrok-options`, `stm32-options`, `pymcuprog-options`, `git-options`, `wireshark-*`, `cable-table`,
`lighting-project`, `industrial-catalog`).

- Eight official plugins (`electrical-network`, `protection-coordination`, `motor-drives`,
  `power-quality-pfc`, `lighting-design`, `industrial-catalog`, `wireshark-tshark`,
  `wireshark-dumpcap`) contain no code: a manifest, skills and help. Their
  implementation is 14 built-in tools in `core/tools/registry.ts:11-18,47-48,80-93`, switched on by
  a hard-coded table in `shared/tools.ts:64-81`. The plugin is a switch for code that ships in VERA.
- `core` knows official plugin ids by name (`core/electrical/protection-tool.ts:90`), and
  `core/sessions/service.ts`, `core/agent/citations.ts` and `core/sessions/masking.ts` import from
  `wireshark/`.
- Cause: the plugin contract can only declare an external program or a Python script. A plugin
  cannot contribute a typed tool, so native logic had nowhere else to go.
- Cost to a user without these plugins: the tools are correctly hidden from the model. The code is
  still loaded by the main process, the indexer process and every worker (the core chunk is 2.6 MB),
  compiled and tested with the application, and a third-party plugin cannot do what these do.
- Cheap step, no new mechanism: move both domains into lazily imported packages and register their
  tools through the existing `host.registry` seam only when their plugin is enabled.
- Real separation needs a plugin-contributed tool mechanism. Worth a design decision before 1.0,
  because it defines what "plugin" means.

### 4.5 Infrastructure weight

| Item | Evidence | Proposal |
|---|---|---|
| 199 IPC channels | `shared/ipc.ts`. Four unused by the renderer (`plugins.toggle`, `docs.read`, `docs.volume`, `indexer.status`); nine hard-coded channels for three plugins' credentials; `web.access.*` and `parts.access.*` are parallel sets. | Remove the dead ones; one scoped credential trio. |
| Browser mock of the backend | `renderer/mocks/`, 3,874 lines, re-implements 155 channels; touched by 106 of 331 desktop commits; not shipped. | Freeze; delete the 790 lines that test the mock; move specs to the native lane over time. |
| Tailwind | 3 utility usages against 903 `className`s; 6,055 lines of handwritten CSS (only 2.8% dead). `clsx`, `tailwind-merge`, `components/ui/card.tsx`, `lib/utils.ts` are unused. The reset caused C1. | Keep handwritten CSS; reduce Tailwind to the reset; remove the unused pieces. |
| `main/index.ts` | 2,547 lines; a 1,090-line handler table; 29 `__VERA_TEST__` branches in product source; `main/session-performance.ts` (194) and `main/browser/fixture.ts` (400) are test code in product folders. | Move test scaffolding under `tests/`; split the table by area. |
| `core/sessions/service.ts` | 2,850 lines; `runTurn` is a 730-line closure. | Shrinks by itself when 4.1 and 4.2 are applied. |
| `renderer/App.tsx` | Six route booleans with about eleven repeated reset blocks; cause of C14. | One `page` value. |
| Dead code | Events `reasoning.delta`, `tool.update`, `index.progress`, `index.volume`, `index.guard`; `PermissionEngine` and `AgentRuntime` seams with one implementation; `isProcessAlive`; duplicate indexes on three tables; a dead link-confirmation dialog (75 lines). | Delete, except `reasoning.delta` (C5). |
| Three search indexes | Full-text and vectors pay for themselves. The trigram index mainly undoes one tokenizer choice and doubles keyword write cost. | Run the retrieval evaluator without it; delete if recall holds. |
| Tests | 111,000 test lines for 143,000 product lines; 99 end-to-end specs; the suite takes 10 minutes. Much of it guards the ceremony in 4.1. | Shrinks with 4.1 and 4.2. |

## 5. What is solid

Leave these alone.

- First run: a clear next step, connection test, model discovery that reads the loaded context size.
- The turn loop: parallel reads, ordered writes, a result for every call on abort, no deadlock found
  in approvals, compaction that cuts only at closed tool pairs.
- Approval cards: the diff, the command line, the working directory and the shell are all visible.
- Citations to documents: page-bound chunks, the viewer opens at the page and highlights the passage.
- `write` and `edit`: CRLF, BOM and Latin-1 preserved; errors the model can act on.
- Session persistence: recovery of interrupted turns, replay then live ordering, tab restore.
- Indexing: incremental by size and time, one bad PDF fails alone, limits are visible, only the main
  process touches SQLite, a crash cannot leave a stale lock.
- The IPC router: every handler failure becomes a typed error; no unhandled rejections.
- Translations: 1,803 keys in four languages in exact parity, no hard-coded English in components.
- The plugin rule matcher and the runner core (argument arrays, process-group kill, head and tail of
  output with the full log kept).

## 6. Interface consistency against the house rules

| Rule | Violations found |
|---|---|
| Primary buttons are green | Send is black; Approve is plain; provider Save in three editors, shortcut Save, catalog Save and update Confirm are plain; every Download row in Dictation is green. |
| Cancel and Save at the top right | Provider dialogs put Save then Cancel at the bottom left; New Workbench has Create and no Cancel. |
| No helper texts | "Enter sends · Shift+Enter adds a line · @ completes paths"; "Focus this card: A approves, D denies."; "Applies right away" 52 times; 14 description lines in Keyboard shortcuts; the key hint in provider dialogs. |
| No transient labels that shift layout | "Streaming…", "Saving preferences…", "Unsaved changes", "Session exported." (never clears). |
| One save model | Eight Settings pages use a draft and Save; Dictation, the delegated-access switch, Skills and the catalog settings save at once. |
| One confirmation style | Native `window.confirm` for the leave guard and plugin uninstall; styled dialogs elsewhere; removing a provider and its key has no confirmation. |
| Lists get the shared pager | The plugin library has its own pager (6, 12, 24). |
| Not crowded | The composer row holds up to nine controls; the Plugins page has seven toolbar buttons and nine filters; the right panel has seven icon-only tabs; a pending question has two answer boxes. |
| Other | Files in a reply open in the OS default application while the Files tree and citations open VERA's viewer; `.git` and `.vera` are listed in Files as "Ignored by VERA"; the session title is cut mid-sentence; Help describes a "Home" page that does not exist (`help/en/getting-started.md:13`). |

**Confirmations and saving follow-up (2026-12-05).** VERA dialogs handle discard, plugin promotion and
uninstall, provider removal and quitting before a deferred update. Dictation preferences, delegated Full
Access, skill activation and catalog preferences are drafts with Save and Cancel. Enabling delegated
Full Access requires explicit confirmation at Save. Provider editors place their actions at the top right.

## 7. Suggested order

**Batch 1: visible defects, small changes.** C1, C2, D1, P1 with P2, W1, W4, C3, C4, S1, S2, S4,
T5, T6, U1, U2, P6, P7. Each is a bug fix that restores intended behaviour.

**Batch 2: robustness on real projects.** C7, C8, C9, C10 (check with a ChatGPT sign-in first), T1,
T2, T3, T4, W3, D2, D3, C11, C12, E3.

**Batch 3: decisions to cut.** Section 4.1 as one piece ("the OS account is the boundary"), then
4.2 row by row, then the tool list in 4.3 and Advanced settings. This is where most lines and most
future defects go away.

**Batch 4: architecture.** Lazy-load the two domain packages (4.4), then decide whether plugins may
contribute typed tools.

## 8. Checks still open

- C10 with a ChatGPT sign-in stored: does a 150-word reply stream or appear at once?
- C8: paste 60 KB into a session on an 8K local model, then send "hi", then Compact.
- T1: `grep app_main` in a built ESP-IDF project; look for `build/` hits and `truncated`.
- Stop of a `run_command` under Constrained Language PowerShell (this machine): the tree-kill helper
  calls `.Kill()` and `.Dispose()`, which that mode refuses.
- `web_download` and component downloads behind the corporate proxy.
- Main-process stalls while a 1,500-page PDF is indexed (chunk, full-text and vector writes are
  synchronous in main).
- Quit with a turn, a busy terminal and indexing running: shutdown has no deadline.
- Linux: file mode 0600 for files the agent creates (`core/tools/changes.ts:352-356`).

## 9. Status after batch 1 (2026-12-03)

Done in the working tree, not committed. Verified by focused tests (136 files, 1,097 tests), typecheck,
lint, the translation, help and release-note checks, and in the running application unless noted.

| # | Change |
|---|---|
| C1 | Lists in replies show bullets and numbers. |
| C2 | A one-line citation (`file.c#L17`) is read as `file.c#L17-L17` when a reply is validated and shown; the reference parser itself is unchanged. |
| C4 | The composer says "VERA is waiting for your decision on the approval above." while an approval is pending. |
| D1 | A file tab shown again reloads when the file's size or time changed. Not covered: a file shown beside Chat while the agent edits it stays as loaded until its tab is selected again. |
| W1, W5 | Open Workbench on a folder without `.vera` continues in New Workbench with that folder; the name follows the folder chosen last. Help updated in four languages. |
| W4 | Escape leaves the workbench editor open while it has unsaved edits. |
| U2 | The right panel and its toggle are hidden where they have nothing to show (no workbench, Settings). |
| P6, P7 | The saved-key hint appears only when a key is saved; the start page no longer mentions a message box. |
| S2 | An available update shows a banner with Updates and Later. Tested with the mock update feed only. |
| S4 | The Files Git view also looks in the user's Programs folder and the HKCU key. Still no PATH lookup: the code documents that as deliberate. Not exercised on this machine (Git is installed for all users). |

Done on 2026-12-04 in the direct lane, by the owner's choice, with the requirements and knowledge pages
changed to the new rules (REQ-SEC-43a0b743, REQ-SEC-cf3aa5a4, `app-data`, `plugins-program-tools`,
`sessions`, `files-git-status`):

| # | Change | Checked in the application |
|---|---|---|
| P1, P2 | Only values of 16 or more characters are registered as secrets. The `containsSecret` checks stay; they no longer meet ordinary words. A short password such as an MQTT `public` is therefore not masked any more. | Yes: Ollama with key `ollama` saves. |
| T5 | `run_command` and terminal tabs get the user's environment without `VERA_*`, `ELECTRON_*`, `NODE_OPTIONS` and `NODE_EXTRA_CA_CERTS`. The `environmentNotPassed` hint is gone with its cause. Plugin programs keep their minimal environment (E5 is open). | Unit tests only. |
| T6 | A colon after an existing folder name is text; a stream of an existing file is still refused. | Unit tests only (Windows). |
| S1 | A `settings.json` that does not fit the schema is repaired at load: unknown keys are dropped, a top-level setting with an invalid value takes its default, text that is not JSON gives the defaults. The file as found is kept as `settings.json.damaged`. | Yes: started with an unknown key and an invalid theme. |
| C3 | Stop records `message.withdrawn` for the user's queued messages still pending; they leave the transcript. A parent session's queued instruction to a child stays. The withdrawn text is not put back into the message box. | Yes. |
| U1 | Show advanced settings is saved at once and is not part of the page's unsaved state. | Yes. |
| S4 | The Files Git view also looks in the absolute folders of PATH, after the installer's locations. | Unit tests only. |

## 10. Status after batch 2 (2026-12-04)

Done in the working tree, not committed, in the direct lane.

| # | Change |
|---|---|
| T1 | `grep` and `glob` leave out what Git ignores; a search that names an ignored folder still looks inside it. |
| T2 | A short `-f` blocks a command grant only for tools where it forces (Git, `cp`, `mv`, `rsync` ...); `-c` and `-e` only for interpreters and Git. |
| T3 | `read` and `grep` admit the files `web_download` saved. |
| T4 | `write` and `edit` retry a briefly locked target and name an open file. |
| C7 | Streamed deltas no longer copy the transcript. |
| C9 | A reply cut by Stop or an error is stored with stop reason `stop`, so it is sent back to the model. |
| C11 | A workbench configuration save reloads the chat only when display masking changed. |
| C12 | Scrolling up while text streams stops following until the reader is back at the very end. |
| W3 | The folder's own documents are the scan row `.`, selected by the pattern `*`. New Workbench now includes it by default when such documents exist (often `README.md`). |
| D1 (rest) | A shown file tab is checked every 2 s while it is shown, so a file beside Chat follows edits. A tab opened from a citation keeps the cited revision by design and is not reloaded. |
| Mock | The browser mock withdraws the user's queued messages on Stop, like the application. |
| Interface | Send and Approve are green; the hint lines "Enter sends ..." and "Focus this card ..." are removed. The keyboard shortcuts A and D on an approval card still work. |

Not done in this batch, with the reason:

| # | Reason |
|---|---|
| C5 | Showing the model's reasoning needs a new stream event through gateway, runtime, service and hub: a feature, not a fix. |
| C8 | Not reproduced. The fix touches compaction; it needs the failing case first (60 KB paste on a small local model). |
| C10 | Needs a ChatGPT sign-in to confirm before the two scrub layers are changed. |
| D2, D3, E3 | Performance claims from the code review, not measured. Each changes caching or verification and needs a measurement first. |
| `window.confirm` | Replacing the native confirmation with the styled dialog touches the leave guard in several pages. |

## 11. Status after batch 2b (2026-12-04)

Done in the working tree, not committed, in the direct lane.

| # | Change |
|---|---|
| P3 | A server address without a path gets `/v1` on save. The other "request is invalid" cases still name no field. |
| P4 | A connection name already in use is reported with its own message. |
| C13 | Citations of a reply that is still arriving show as plain chips. |
| C14 | Leaving Settings keeps the open conversation. Help and Plugins still leave it. |
| C15 | Stop on a session stops its active delegated children. Deleting a parent with children is still refused. |
| C18 | Session delete removes `.vera/attachments/<session>`; Escape in a rename only cancels it; the switch to Auto-edit is not offered on program approvals. |
| U3 | Enter confirms a recorded shortcut. |
| S8 | One event listener in the preload serves all subscriptions. |
| S9 | A maximized window is restored maximized. Failure logs still carry no cause. |

Still open from section 3: the Excel paste (C18), the sidebar page that does not follow the active
session (C18), the workbench default model text box (W6), the double confirmation on Ctrl+/ (U4), the
viewer items D4, D5 and D7, the update-pending close button (S3), Run in a terminal (S6), terminal
polling (S7), the Git view limits (S5) and the plugin engine and CLI items E1, E2, E5 and E6.

## 12. Status after batch 2c (2026-12-04)

| # | Change |
|---|---|
| D7 | The shown Files tree is read again every 5 s. |
| D4 | An Office document without an index row shows "not indexed" with the mode bar, not a hex dump; an unindexed PDF keeps its page across tab switches. Find in an unindexed PDF still reports 0. |
| C18 | A paste that carries text and a picture pastes the text. |
| E5 | Plugin programs inherit the proxy variables, CA bundle variables and `JAVA_HOME`, `ZEPHYR_BASE`, `ZEPHYR_SDK_INSTALL_DIR`, `IDF_PATH`, `IDF_TOOLS_PATH`, `PICO_SDK_PATH`. |

Not done: S6, Run on a code block. The one-shot pristine shell is a deliberate design with its own
tests; changing it to paste into the active terminal is a redesign, not a fix.

**S6 follow-up (2026-12-05).** Run now reuses the active compatible terminal at a verified empty
prompt. Pending input and foreground programs are preserved. VERA opens a clean terminal when it
has no eligible destination.
