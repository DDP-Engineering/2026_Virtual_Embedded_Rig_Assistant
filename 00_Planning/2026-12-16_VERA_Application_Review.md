# VERA 0.14.0 — Application Review

Date: 2026-12-16
Commit reviewed: `10711344` (master, clean tree)
Scope: the application only — `05_Software/src` (`libraries/shared`, `libraries/core`, `apps/desktop`,
`apps/cli`), about 118,000 production lines. The official plugin packages in `05_Software/plugins` are
out of scope; the plugin *system* in core is application code and is included.

The review looked for three things:

1. Code quality: bugs, dead code, performance.
2. Usage flow and interface problems.
3. Things that are not visible: silent truncation, capture errors, limits the user never sees.

Every suggestion here was held to one rule: it must not add a confirmation, a validation step or any
other check that interrupts the user. Where an existing check interrupts the flow, that is listed as a
finding.

## 1. Method and coverage

| Pass | What was done |
|---|---|
| Live test, local model | HEAD was built and started with an isolated profile (`--user-data-dir`), driven through Playwright. Provider setup, workbench creation, chat turns, approvals, `run_command`, the terminal tab, Stop, Continue and Settings were exercised against LM Studio (`qwen/qwen3.8-27b`, 131,072-token context). |
| Live test, hosted model | The agent-flow and capture scenarios were repeated with the ChatGPT subscription and `GPT-6.2-Sol` (section 3.8). |
| Probes | `capToolResult`, `TailBuffer` and the PowerShell wrapper were run in isolation with controlled inputs. |
| Code reading | The agent loop, context policy, tool result bounds, program runner, shell wrapper, provider gateway, session service, terminal host and the main renderer components were read directly. |
| Review passes | Five parallel passes read the renderer, the main process, core sessions/storage/LLM, the plugin system with the CLI, and a dead-code analysis over the whole program. |

Each finding carries its verification status:

| Tag | Meaning |
|---|---|
| **[L]** | Seen in the running application. |
| **[X]** | Reproduced by running the code in isolation. |
| **[C]** | Confirmed by reading the code at the named place. |
| **[R]** | Reported by a review pass and not re-verified. Treat as a lead, check before acting. |

Severity is about the user: **High** = wrong or lost results, or a dead end; **Medium** = a visible
stumble or a real slowdown; **Low** = polish.

### Not tested

- The `GPT-6.2-Sol` pass covered six turns in one session: encoding, shared terminal (twice), long
  command output and two large file writes. Interface findings were not repeated with it.
- The build used the dependencies already installed, which are slightly behind the pins (section 3.7).
- Linux and macOS were not run. Windows 11 Enterprise only.
- Line numbers refer to commit `10711344`.

## 2. What to fix first

| # | Finding | Severity | Status | Size of fix |
|---|---|---|---|---|
| 1 | A1 — `run_command` corrupts non-ASCII output when PowerShell runs in ConstrainedLanguage mode | High | L, X | Small |
| 2 | A2 — Local models get a 4,096-token output cap; "Continue" repeats the same failure | High | L, C | Small |
| 3 | B1 — `discover_tools` returns names only; the local model gave up instead of calling the tool (`GPT-6.2-Sol` did not) | High for local models | L, C | Small |
| 4 | A3 — A tool result 3% over the limit loses half of its content | High | X | One line |
| 5 | E1 — At the default window size the right panel covers the Send button and part of the chat | Medium | L, C | Small |
| 6 | E2 — Disabled buttons look exactly like enabled ones | Medium | L, C | One CSS rule |
| 7 | E3 — The composer is disabled while an action is pending; text typed after Stop is lost | Medium | L, C | Small |
| 8 | A10 — Reasoning and live tool output never reach the screen; long turns look frozen | Medium | C | Medium |
| 9 | D1 — Every model step folds the whole session event log from SQLite about three times | Medium | C | Small |
| 10 | A4 — Command output is cut to a fixed 12,000 characters and the tail starts mid-line | Medium | L, X | Small |

**Status 2026-12-17:** A1, A3 and E2 are implemented in the working tree, not committed. A1 starts
PowerShell under `cmd.exe` after `chcp 65001` and passes the wrapper in an environment variable
(`commandInvocation` in `core/plugins/shell.ts`); the approval still names PowerShell and the command.
A3 cuts only the excess, never more than half per round (`keptLength` in
`core/tools/result-bounds.ts`). E2 draws disabled buttons and selects at half opacity.
Also implemented: the A4 tail starts at a whole line (`TailBuffer.lineSuffix`); E3 keeps the draft
editable while Stop or a model or mode change settles, and Stop returns focus to it
(`controlsDisabled`); E1 opens the first window 1,280 px wide when the screen allows; A2 raises the
LM Studio default output to `min(16384, context / 4)` and tells the model when the output limit cut
its tool call. The fixed 12,000-character command cap (A4) and the Continue notice wording (A2) are
unchanged.
Third batch: B1 — the `discover_tools` result says the listed tools can be called from the next step,
and a call to an eligible tool not yet offered is answered with how to reach it instead of "Unknown
tool" (the offered-snapshot rule is kept; a test covers it); A9 — one shared `contextOverflow`
pattern, now also matching llama.cpp and Anthropic wordings; C1 — Ctrl+C while a command runs keeps
the terminal's prompt tracking; session titles end at a word with "…". C3 was not changed: see its
correction below.
Fourth batch: A6 — the shared terminal's buffer starts at a whole line only when a line break is
within 4,096 characters of the cut; A4 — command and program output kept for the model is 3/8 of
"Tool result size" (`outputChars` in `core/plugins/program-tools.ts`), still 12,000 at the default;
C2 — a failed terminal poll, input or resize clears its banner once the terminal answers again,
while a failed create, close or share keeps it; C4 — the right panel and the transcript have their
own error boundary with Try again. Writing caught render errors to the application log was not
done: the renderer has no log channel to the main process, and adding one is a new IPC contract.
Fifth batch: D1 — steering reads the session state through `SessionHub.peek`, kept per session and
advanced by the new rows only (never cached inside a transaction); D2 — the transcript is copied only
for the five event types whose processing reads it (`readsTranscript` in `core/sessions/service.ts`);
A5 — the runtime's last cut keeps the start and the end around a marker that counts the omitted
characters (`cutMiddle`), and the diagnostics recognise both marker forms. A7, implemented after the user chose a per-model dialog: a curated connection's ticked models
have the same "Model settings" button as LM Studio models (`PresetModelEditor`); the main model edits
the connection's own limits, any other model is saved in the new optional `modelLimits` list, and
`curatedTokenLimits` uses it, still capped by the model's own output maximum. A model without saved
limits keeps 4,096. DEVIATION build: a settings-schema change made without an AEGIS task — the user
chose this lane for the review fixes; settings written by this build are refused by older builds
(strict schema).
C6 and C7, re-checked in the code on 2026-12-17, both confirmed and then fixed. C6 fix: every
Windows run, plugin programs included, now has the bounded stop (it stays tracked, with its lease, until
it exits); every CIM query in the helper is bounded to 5 s, so a hung WMI ends in the helper's
`taskkill` fallback; when PowerShell cannot start or hangs, `taskkill /T /F` runs directly (10 s cap).
C7 fix: `drainShutdown` gives each step 60 s; a step past it is logged as
`app.shutdown.step.failed {reason: "timeout"}` and the remaining steps, persistence included, still run.
Findings as verified, C6: the bounded
Windows stop (`STOP_UNCONFIRMED` after 20 s + 2.5 s) covers only built-in command runs
(`boundedWindowsStop` needs `request.command`); a plugin program run's `stop()` waits for the process
to exit with no deadline, so `program_stop`, the Runs tab Stop, session delete (`stopSession`) and
`stopAll` can wait forever when the kill fails. The kill fails silently in two ways: the PowerShell
helper takes its CIM snapshot before it runs `taskkill`, so a hung WMI query reaches the 20 s cap
without ever calling `taskkill`; and there is no direct `taskkill` fallback when PowerShell cannot
start. C7: `drainShutdown` awaits every step with no deadline; after the tray is destroyed a hung step
(for example `programs.stopAll` from C6) leaves a windowless process holding the single-instance lock,
and a second launch is ignored because `showDesktop` returns while `draining`.
Seventh batch, each re-checked in the code first: C8 confirmed — the runtime awaited `tool.execute`
with no deadline; a tool that is not a write or program now gets 2 s after Stop (`untilAbandoned`,
`TOOL_ABORT_GRACE_MS`), then the turn ends with "Aborted." and the late outcome is discarded. C9
confirmed — the reply's message row is now stored in the same transaction as its `message.done` event,
after citation checks (if they throw, the row is still stored, as before). D6 corrected: TanStack
Query already pauses interval polling while the window is hidden or minimized (no
`backgroundThrottling: false` in main); the one exception was the browser controls
(`refetchIntervalInBackground: true`, 500 ms), which now poll every 500 ms only while the browser is
open or busy, 2 s otherwise, and never in the background. D7 fixed — the session view stays
subscribed while Settings, Help or Plugins cover the chat.
Eighth batch, each re-checked in the code first: C11 confirmed — `SettingsService` read the file once
and merged every save into that copy; a save now re-reads the file and adopts a valid version another
process wrote (`refresh`), then applies its patch (an invalid file keeps the copy in memory; two saves
at the same instant can still race, there is no cross-process lock). C18 — the cause is still not
fixed, but a failed document now logs `docs.index.failed {kind, stage, error}` (workbench folder
replaced, no path); the interface still shows only "Processing failed", because a reason in the row
needs a schema change. In the targeted run `knowledge/embedding.test.ts` "runs local CPU batches32…"
fails with "Local embedding failed", in code this batch did not touch: the local embedding worker
itself fails in this checkout, which fits the dependency drift of section 3.7 and is the likely cause
of C18. C10 confirmed — the isolated Git read ignored system and global configuration by design; it
now takes only `core.autocrlf` and `core.eol` from them (`inheritedLineEndings`, read with
`--no-includes`), and the repository's own values still win. The generic "failed" for the caps was not
changed (needs a new status state). DEVIATION build: C10 touches the Git isolation covered by
REQ-SEC-1b68aa62 without an AEGIS task — the user chose this lane for the review fixes; only two
validated line-ending keys are taken. C12 confirmed — a delta that fails to emit no longer escapes the
coalescer timer or drops the rest of its batch, and a refused terminal update lookup is no longer an
unhandled rejection.
C18 cause, found 2026-12-17: the embedding model assets are not in this checkout.
`src/models/Xenova/*` holds only `model-manifest.json` and `LICENSE.txt`; the weights, tokenizer and
config (about 35 MB, gitignored by `/05_Software/src/models/*/*/*`) are downloaded by
`npm run prepare:model` (`02_Tools/environment/prepare-model.mjs`), which only `preverify` runs, in
offline mode. An unpackaged build reads models from `src/models` (`main/index.ts:298`), so the
embedding worker fails its integrity read on the first file; it reports only `{ok:false}`
(`embedding-worker.ts` swallows the error), the host turns that into "Local embedding failed", and
`processor.ts:270` lets that one failure fail the whole document, keyword chunks included. Every
document of the live test therefore ended "Failed · Processing failed"; the same missing assets fail
`knowledge/embedding.test.ts` here. Product gaps this exposes: the worker drops the real error; a
missing model is reported as a processing failure of each file; and keyword search, which needs no
model, is lost with it.
Fixed, ninth batch: the embedding worker now sends a reason (`model-missing`, `model-integrity`,
`token-budget`, `failed`) and the host turns a missing or altered model into an error with code
`EMBEDDING_MODEL_UNAVAILABLE` and a message naming the remedy ("Reinstall VERA; in a development
checkout run npm run prepare:model"). On that code the processor still indexes the document for
keyword search, without vectors (`DocumentResult.semantic`), search falls back to keyword results
("semantic-unavailable") instead of failing, and the vectors are added on a later reconcile once the
model is present. The ingester logs `docs.embedding.unavailable {reason}` once per workbench, not a
failure per document; any other embedding error still fails the document as before. The interface
shows the documents as indexed and the search notice "keyword results"; it has no install warning of
its own. `knowledge/embedding.test.ts` "runs local CPU batches32…" still fails in this checkout until
the assets are downloaded, now with the missing-model message. DEVIATION build: indexing without
vectors when the model is unavailable changes document behaviour without an AEGIS task — the user
chose this lane for the review fixes.
Fixed, tenth batch (A10, C13, C14; verified in code first, C13 and C14 confirmed with corrections):
- A10: the gateway now forwards the model's reasoning (`thinking_delta`, masked like reply text) as the
  live `reasoning.delta` event, which the existing verbose transcript shows; the other detail levels show
  "Thinking…" while a reply is still only reasoning. The arguments the model writes for a tool call
  (`tool.delta`, previously dropped) become a new live event `tool.input` carrying a character count, not
  the text, shown as "Writing a tool call… N characters" until the reply is done. Neither is stored. A
  first version sent the text and made the hub concatenate it per 40-character chunk, which was
  quadratic on large `write` calls; the count avoids that. Live command output (`tool.update`) still has
  no producer: tools have no streaming output channel, which is a larger change.
- C13: the interactive chat (`terminal-command.ts`) exits at once on a Ctrl+C or SIGTERM once the chat
  screen has closed and only cleanup is left (previously the second press was swallowed and a third
  killed the process), and restores the console from the sign-in raw mode at that point so Ctrl+C is a
  signal again. SIGHUP (a closed terminal; on Windows a closed console) and a broken stdout (EPIPE) now
  start the cleanup in both the chat and headless commands instead of killing the process before it
  stops programs and releases leases; they never force an exit. When the desktop host goes away after
  connecting, the chat exits 1 with "The VERA app closed the connection, so the chat ended." instead of
  0 and silence. Correction to the finding: headless commands already exited on a second signal.
- C14: a catalog install that fails as BUSY (a locked install folder) keeps the reviewed zip for the
  retry; any other outcome still removes it. Install (not only Reinstall) replaces a kept download
  folder whose program file was deleted, and so does installing a selected local archive. A plugin
  whose declared tool module cannot be authenticated reports `UntrustedToolModuleError` through the
  loader's error callback (desktop log, and now the CLI log) instead of losing its tools silently;
  direct callers keep their result. Vendor zips apply the Windows name rule (device names, trailing
  dot) only on Windows, with a reason naming it instead of "leaves its folder"; elsewhere `src/aux.c`
  extracts. Containment checks are unchanged on every platform.
Fixed, eleventh batch (C16, C17, D3; each re-checked in the code first):
- C16 confirmed: a run refused by a check after its start record was written (`beforeSpawn`, the
  working-folder recheck) was abandoned without an end record, so the Runs tab listed it as
  "interrupted" forever. `Run.abandon` now writes the end record with exit code null and the error
  `NOT_STARTED` (`RUN_NOT_STARTED`), the form a program that cannot start already had; the Runs tab shows
  "Did not start: a check before starting it failed. The log says which." No schema change.
- C17 confirmed with a correction: the desktop credential store already ignored values shorter than 16
  characters; only the CLI logger registered every value. The bound is now `SECRET_MIN_LENGTH` in
  `core/llm/scrub.ts`, used by both. The tail a stream scrubber holds as a possible secret prefix is now
  released (masked) before the error when the stream throws, in the provider gateway and in
  `maskModelStream`; before, the reply kept for "continue" lost those characters. DEVIATION build: in the
  CLI a credential shorter than 16 characters (for example a short MQTT password) is no longer masked,
  as on the desktop, without an AEGIS task — the user chose this lane for the review fixes.
- D3 confirmed: every ordinary preparation (each send) read and hashed every enabled plugin, and each
  tool module again. The loaded plugins and their tools are now kept per session host until a plugin
  changes (`invalidatePrograms`, which every install, removal, check, review and plugin setting change
  already calls), the enabled list or the workbench changes. Runs still load and verify their plugin when
  they start; a plugin folder edited by hand outside VERA is seen at the next plugin change or restart.
Fixed, twelfth batch (C5, D5, E5; each re-checked in the code first):
- C5 confirmed: `idx_messages_session_seq`, `idx_events_session_seq` and `idx_todos_session` are no longer
  created; the primary keys serve the same lookups (a test checks the query plan uses
  `sqlite_autoindex_events`). A database created earlier keeps them: the format stays 1 and is never
  rewritten, and an extra object does not fail the schema check. Only new workbenches gain the cheaper
  inserts.
- D5 confirmed with a correction: node-pty now loads with the first terminal (a binding that cannot load
  fails that terminal instead of the app start), and playwright-core with the first browser launch
  (`errors.TimeoutError` is matched by its name, so no class is imported at start). electron-updater was
  left eager: the update service checks at app start whenever updates are on, so deferring it gains
  nothing in the default setup.
- E5, the New Workbench part: the form heading no longer repeats the page title "New workbench" (it shows
  the draft's name once typed); "No folder selected" now says to choose one to set up the other sections.
  "The requested operation  was not found." was wrong everywhere, not only for a missing folder: no
  NOT_FOUND error carries the `operation` parameter, so it is now shown only when one does, and
  otherwise "It was not found. It may have been moved, renamed or deleted." Not changed: the provider
  dialog's button order and the approval card question (a layout change of its own).
Fixed, thirteenth batch (A11, E6, dead code; each re-checked in the code first):
- A11, configuration lists: worse than reported. The cap of 64 applied to every path segment, so in
  `a/*/x.json` a file in the 65th folder read "missing". Folders are now searched up to 4,096 per
  segment; past 64 matching files the state says only the first 64 were checked, and a search cut
  short reports "unchecked" instead of "missing". Secret references are still capped at 64 by the
  IPC schema (a credential list that long is not a real case).
- A11, `@` picker: the result now carries `truncated`, and a note under the list says more files match
  and to type more of the name. It sits beside the listbox, not in it, so arrow keys skip it.
- A11, chat import: a chat past the limits (128 MiB file, 4 MiB of text, 20,000 messages) now shows
  "Too large to import" with the limits, instead of "Import failed".
- A11 not changed: PDF caps (reporting a partly indexed document needs a schema and UI of its own),
  live replay (only the reconnect copy is cut; `message.done` carries the full text), and the
  embedding batch item (not re-verified).
- E6, `vera plugin install`: confirmed. It now exits 0 when only optional programs are missing, by the
  same rule as the desktop (`requiredPrograms`). A program unavailable on this platform still fails.
- E6, tool arguments: partly true. Only `parse_log` and `decode_register` named the bad field; every
  other tool passed zod's raw JSON to the model. All now get "Invalid arguments for <tool>: <field>:
  <problem>". On Windows a path in one surrounding pair of double quotes is read as the path inside
  them (Windows names cannot contain `"`); every path check still runs on the unquoted path.
- E6, downloads: partly true. A program with no build for this system now reports `platform` ("Not
  available for this system.") instead of the network message. Other causes (HTTP status, size limit,
  disk) still share "download": a reason field is a contract change of its own.
- E6 not changed: the TUI messages and the uncancellable TUI plugin panel (the TUI tests cannot load in
  this environment), sidebar error placement and the text left in the box (not re-verified).
- Dead code (3.6): removed items 2, 6, 10 and 11, the `stopAfterMs` option, the `usingMocks` export and
  the two shadcn files of item 4. Corrections: `llm/replay.ts` is used (tests and the desktop
  `@vera/core/replay` alias) and the `plan-tab.tsx` re-export no longer exists. The `clsx` and
  `tailwind-merge` dependencies stay until the next lockfile update. Items 1, 3, 5, 7, 8, 9 and 12 are
  kept: e2e tests, emitted events or persisted fields use them, so removing them is a contract change.
  Correction 2026-12-17: `stopAfterMs` was restored. The `wireshark-dumpcap` plugin uses it to end
  `dumpcap -S`, which never ends by itself; the full `tsc -b` (plugins included) found it before commit.
Fixed, fourteenth batch (D4, four items of 3.4, C15; each re-checked in the code first):
- D4: Settings (194 kB) and the terminal tab with xterm (341 kB) load on first open (`React.lazy`); the
  section list moved to `settings-sections.ts` so the navigation does not pull the page in. Loaded at
  start: 1,856 kB instead of 2,377 kB (main chunk 1,474 kB plus shared chunks). Plugins could not be
  split: the always-mounted New Workbench form imports it through `workbench-plugins.tsx`.
- 3.4 dictation: confirmed and worse. Each press hashed the selected model (up to 249 MB) in the main
  process (`availability(spec, true)`) and again in the worker. The main process now reuses its
  verdict while every file keeps the identity it had when hashed (device, inode, size, times), and the
  worker loads the model only when its fingerprint equals the one verified; any write, replacement or
  extra file hashes the model again. DEVIATION build: the integrity check at load moved from a full
  hash to the verified fingerprint without an AEGIS task — the user chose this lane for the review
  fixes; REQ-FUNC-a5c31d08 asks for the verified model, which this keeps.
- 3.4 session search: confirmed. The search runs 250 ms after typing pauses, and the previous results
  of the same workbench stay on screen while the next search runs.
- 3.4 terminal tab: false. It lists the workbench's terminals and creates one only when there is none;
  leaving the tab keeps the shell. Not changed.
- 3.4 model change: confirmed and deliberate. A model change reloads the session projection, and
  `session-privacy.test.ts` asserts it; changing it touches the privacy projection, so it was left.
- C15 (a) confirmed, with a correction: a reused PID made a dead holder's lease look held, so the
  resource stayed BUSY until a reboot (nothing was killed). A lease now records when its holder
  process started; a live PID whose process started more than 10 s from that time is a reused id and
  the lease is stale (`processStartTime`: PowerShell `Get-Process` on Windows, `ps -o etimes=`
  elsewhere). A lease without the field, or a process the system cannot date, stays held.
- C15 (b) confirmed: after the 2 s grace the host stopped waiting for descendants that held the pipes,
  and the leases were released while they ran. The exit now says so (`orphaned`). For a run holding
  leases, Linux stops the program's process group before the leases are released; Windows has no group
  once the program has gone, so an actuating run's resources become unknown (`descendants-running`) and
  the log says VERA could not stop them. Runs without leases are unchanged: a command may start a
  server on purpose.
Fixed, fifteenth batch (one item of 3.4, A8, E6; each re-checked in the code first):
- 3.4 browser proxy: confirmed. The 15 s deadline covered the body, so a permitted resource (up to 16 MiB)
  failed below about 1.1 MB/s. The 15 s now bound the wait for the response headers and each silence in
  the body; the whole response has 120 s (`responseMs`). The size limits are unchanged. Downloads stay
  refused by policy (`content-disposition`), so this concerns large page resources.
- A8 mid-stream drop: confirmed. The model library keeps only the message of a stream error, and a
  connection closed during the reply reads `terminated` (undici), which matched nothing, so the user saw
  the generic provider failure. `networkFailureText` (shared) now also matches `terminated` as a whole
  message, `UND_ERR_SOCKET`, "other side closed" and "socket hang up"; the gateway applies it to the
  message text, and the reply reads "Cannot reach <endpoint>. Retry." A test with a server that closes
  the socket after the first chunk failed with `provider.failure` before the change. The automatic retry
  (the other part of A8) stays an open decision.
- E6 text left in the box: confirmed. A draft changed during the send kept the sent text, so it could be
  sent twice. Text typed after the sent text now stays without it; a draft changed in another way (not
  only appended to) is kept whole, as before. DEVIATION build: this changes the composer rule in
  `.agentic/knowledge/chat-ui.md` (updated) without an AEGIS task - the user chose this lane for the
  review fixes.
Fixed, sixteenth batch (two items of 3.4, E6; each re-checked in the code first):
- 3.4 `recover()`: confirmed. Opening a workbench parsed every message of every session, synchronously in
  the main process. Only a session left `running` or `awaiting_approval`, or with a `pending` call in
  `tool_calls` (one query for all sessions; the table has no session index), is now read and repaired.
  A turn that ended, Stop and limits included, answers its calls, and the runtime already repairs an
  unanswered call in memory when it loads a transcript (`runtime.ts`); undecided approvals are still
  closed in every session.
- 3.4 `read_doc`: confirmed. Each call hashed the whole source (up to 500 MiB) and parsed and validated the
  whole extraction. A source is hashed again only when its file identity (device, inode, size, mtime,
  ctime) differs from the one its last hash matched; the last extraction read is kept, by document id and
  hash, for the next part. A test that rewrites the file with the same size and mtime is still refused.
  DEVIATION build: the source check of `read_doc` moved from a hash per call to a hash per file identity
  without an AEGIS task - the user chose this lane for the review fixes; any write still changes ctime.
- E6 sidebar errors: confirmed. Rename, archive, move and delete failures and the export result showed
  after the whole navigation. They now show above the session rows. Errors from the activity panel
  (Stop or Open on another workbench) stay where they were, since the shown list is not theirs.
Fixed, seventeenth batch (three items of 3.4; each re-checked in the code first):
- 3.4 indexing starved: confirmed. Each change in an included file restarted the Indexing pause with no
  limit, so a log a running program appends to held every other change back. A run of changes now
  starts a pass at most 10 s (or the pause, when longer) after its first change.
  DEVIATION build: REQ-FUNC-2fba7b9c (wait the Indexing pause) gains a maximum wait without an AEGIS
  task - the user chose this lane for the review fixes; a single change still waits the full pause.
- 3.4 `programPromptEntries`: confirmed. Programs were resolved one by one before the first send, so
  their probes added up. They are resolved together, in the same order; the process-wide limit of four
  probes is unchanged.
- 3.4 transcript search: confirmed. Each keystroke re-rendered, marked and counted every row of the
  transcript. The query is applied once typing pauses for 250 ms (as session search); Enter applies what
  was typed at once, so stepping through matches never lags the box.
Fixed, eighteenth batch (the open parts of C10, C4 and C18; each re-checked in the code first; C1, C2,
C9, C11, C12 and D2 were found already fixed by earlier batches, their table rows were only unmarked):
- C10 caps: confirmed. Status output over 4 MiB, an index over 100,000 entries and the 6 s limit all
  ended as "Git status could not be read." Two states were added: `too-large` ("This repository is too
  large for the Git status view.") and `timed-out` (asks to refresh); an index over the limit is now
  the size limit (`output-limit`, also used by diff and history) instead of a malformed index.
- C4 logging: confirmed. The panel boundaries existed but nothing logged a render failure. A boundary
  now sends the error's name, first message line and component names (never source locations or a
  stack) on a new channel `app.renderError`; main logs `renderer.error` through `logFailureDetails`
  and the logger's secret redaction.
- C18 install warning: confirmed. Keyword-only indexing was only logged. The index status carries
  `semanticUnavailable` while the last document that reached the model found it missing or damaged
  (vectors clear it); Files shows what is missing and how to restore it.
  DEVIATION build: a new IPC channel, a new index status field and two Git status states without an
  AEGIS task - the user chose this lane for the review fixes; the log entry carries no path or stack.
Fixed, nineteenth batch (A11 last item, a 3.4 item, part of E6; each re-checked in the code first):
- A11 embedding failure: confirmed. Only a missing or altered model kept a document's keyword index;
  any other embedding failure (a crashed worker, a passage over the token budget) failed the document
  and dropped its chunks. Every embedding failure now keeps the keyword index and leaves the vectors to
  a later pass; a cancelled pass still stops. Failures that are not a missing model are marked
  (`semantic.failed`), logged as `docs.index.failed` with stage `embedding`, and do not show the
  missing-model note of the eighteenth batch. Such a document is embedded again on each pass until it
  succeeds.
- 3.4 right-panel tabs: confirmed for Git status (`docs.list` and the tree are cached with
  `staleTime: Infinity`). Only the active tab is mounted, and leaving Files closed the Git view, so each
  return scanned the repository and installed the recursive watch again. The view now outlives a
  hidden Files tab for 60 s (`GIT_VIEW_KEEP_MS`), kept current by its watch; coming back within that
  time shows it at once.
- E6 download failures: confirmed. Every non-200 answer (404, 403, 500) read "Check the connection".
  An answer without the file is now the new problem `server` ("the plugin's download link may be
  outdated"); no answer stays `download`. A program that hits the install deadline keeps its problem
  and says "The installation did not finish within 15 minutes."
  DEVIATION build: a new program problem value and keyword-only indexing on any embedding failure
  without an AEGIS task - the user chose this lane for the review fixes.
Fixed, twentieth batch (A2 points 3 and 4, the TUI part of E6; each re-checked in the code first):
- A2 notice: confirmed. Every output-limit stop said "Continue to finish the answer.", also after the
  same stop twice. When the last two turns both stopped at the output limit, the notice now says the
  limit was reached again and names Maximum output in the model's settings under Providers, or an answer
  in smaller parts. Continue stays: REQ-UX-a1584354 asks for it after a limit stop, so point 4 is met
  by naming the remedy instead of removing the button.
- E6 TUI turn failure: confirmed. `terminal-preview.ts` ignored the session's `error` events, so every
  failed turn read "Turn failed". The turn's last error is kept and the status line reads "Turn failed:
  <reason>" in the chat's language (offline, provider, context, timeout, authentication, request size,
  model gone, empty reply, internal); an unknown error shows its code. A refused send says why too.
- E6 TUI plugin panel: confirmed, and the reason was dropped twice. The app forwarded only `chatgpt.*`
  message keys to the terminal, and the panel turned every error but CONFLICT into "This action could not
  be completed." The four catalog keys and `plugins.installCancelled` are now forwarded; the panel shows
  them, then a text for INVALID, NOT_FOUND, OFFLINE, DENIED and BUSY, then a plugin failure text. A
  catalog downgrade (CONFLICT with its own key) no longer reads "Package changed". Not changed:
  cancelling a running plugin action from the TUI needs a cancel operation in the terminal protocol.
  DEVIATION build: five more message keys cross the terminal pipe without an AEGIS task - the user chose
  this lane for the review fixes; they are fixed names that carry no path, detail or secret.
Fixed, twenty-first batch (two items of 3.4, part of A11; each re-checked in the code first):
- 3.4 Runs tab: confirmed. Each command row read the run log with the default size of 1 MiB to show its
  last 12,000 characters, every second while running; a finished row read it again on every return to
  the window (`staleTime: 0`). `runs.log` takes `preview` (the last 48 KiB, enough for 12,000 characters
  in UTF-8); rows use it, and a finished run's log is read once. The log dialog and tab are unchanged.
- 3.4 kit wheels: confirmed. Every `pip` or `script` program install hashed every wheel of every kit, so
  a plugin with five such programs read the kits five times. The hash of a wheel is kept while its file
  identity (device, inode, size, modification and change time) is the one it had when hashed; a file
  that changed while it was read is not kept. The verdict is still taken against `kit.json` each time.
- A11 mixed scanned PDFs: confirmed. A PDF is sent to OCR only when its pages average under 20
  characters, so the scanned pages of a mostly text PDF were missing from the index and from `read_doc`
  without a word. `read_doc` now names the pages of the returned range that have fewer than 20
  characters (`pagesWithoutText`, at most 50) with a note that they are probably scanned and need OCR.
  The room for each part of a page stays the same whatever range asked for it.
  DEVIATION build: a new `runs.log` option and two new `read_doc` result fields without an AEGIS task -
  the user chose this lane for the review fixes; both only add to what was returned.
Fixed, twenty-second batch (part of E5, a 3.4 item, part of 3.7; each re-checked in the code first;
C8, D6, D7 and the PDF page sizes were found already handled):
- E5 LM Studio key: confirmed. The field read "Endpoint API key" although a connection saves and works
  without one. It reads "Endpoint API key (optional)" and is described by "Needed only when LM Studio
  requires authentication for its server." (kept out of the field's name). The e2e test that finds the
  LM Studio field by its label was updated; other editors keep their label.
- 3.4 repository writes: confirmed. `events.create` and `messages.create` compiled their INSERT on every
  call and read the row back by its key. The INSERT is compiled once per connection, and the row given,
  which holds every column, is returned.
- 3.7 `npmw.py`: confirmed. With another Node.js version in `02_Tools/runtime` it said Node.js was not
  installed. It now names the version `toolchain.json` pins and the folders found; with none it says
  what it said before.
Environment, 2026-12-17: `@earendil-works/pi-tui` 1.9.1 and its three dependencies were installed from
the npm registry at the versions in `package-lock.json`, each tarball checked against the lock's
sha512 before it was unpacked; nothing else in `node_modules` changed (the other drift of 3.7 stays).
The CLI now type-checks and its five TUI test files run (23 files, 110 tests pass).
Open decisions, not
changed: E4 (Escape confirmation is a documented rule in `.agentic/knowledge/chat-ui.md`), A8 (one
retry before the first token; the timeout part was a misreading, see A8). LM Studio models saved
before the A2 fix keep 4,096 until the user raises it in their Model settings.

Items 1–4 change what the model sees, so they change answer quality without the user knowing why.
Items 2 and 3 were seen only with the local model; item 1 was reproduced with both models
(section 3.8).

## 3. Findings

Path shorthands: `core/` = `05_Software/src/libraries/core/src/`, `shared/` =
`05_Software/src/libraries/shared/src/`, `main/` = `05_Software/src/apps/desktop/src/main/`,
`renderer/` = `05_Software/src/apps/desktop/src/renderer/`, `cli/` = `05_Software/src/apps/cli/src/`.

### 3.1 Hidden truncation and capture

#### A1 — Non-ASCII command output is corrupted in ConstrainedLanguage PowerShell · High · [L] [X]

`run_command` on Windows wraps the command in PowerShell. The wrapper in `core/plugins/shell.ts`
sets `[Console]::OutputEncoding` to UTF-8 only when
`$ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage'`. In any other language mode the
command runs through `Invoke-Expression … | Out-Default` and PowerShell encodes cmdlet output in the
console code page (CP437 here). `OutputDecoder` then decodes those bytes as UTF-8.

Observed in the app, with a file containing `Tensiune măsurată: 3,3 V și 10 µF ✓ țintă`:

```
Get-Content -Encoding UTF8 masuratori.txt
→ Tensiune masurata: 3,3 V ?i 10 �F � ?inta
```

The run log holds the same bytes, so the loss is at capture, not at display. The model then guessed
that `�F` meant "°F" and reported a temperature. The same command in VERA's interactive terminal tab
(PTY) displays correctly, so the user has no reason to suspect the agent's copy.

Who is affected: machines where PowerShell is constrained by AppLocker, WDAC or
`__PSLockDownPolicy` — typical for managed corporate laptops. Output of native programs passes through
unchanged; only cmdlet output (`Get-Content`, `Select-String`, `Get-ChildItem`, …) is lossy. The
`?` substitutions are irreversible, so decoding differently on VERA's side cannot repair it.

Fix, verified by execution on this machine: set the code page before PowerShell starts.

```
cmd.exe /d /s /c "chcp 65001 >nul & powershell.exe -NoLogo -NoProfile -NonInteractive -Command …"
```

Result in ConstrainedLanguage: `măsurători și țintă ✓ µF`, with `[Console]::OutputEncoding.WebName`
reporting `utf-8`. Running `chcp 65001` *inside* PowerShell does not help. The wrapper adds one
`cmd.exe` to the process tree; the existing tree kill already covers that. It can be applied
unconditionally on Windows, which avoids probing the language mode.

#### A2 — 4,096-token output cap for local models, and "Continue" that cannot succeed · High · [L] [C]

- `renderer/components/lmstudio-editor.tsx:13` sets
  `maxOutputTokens: Math.min(4096, Math.floor(contextWindow / 4))`.
- `shared/providers.ts:90` has `providerTokenDefaults = { contextWindow: 32768, maxOutputTokens: 4096 }`.
- The value is shown only inside the collapsed "Model settings" section (Context 131072 / Maximum
  output 4096).

With a reasoning model the 4,096 tokens include the reasoning. Asking for a 300-line file through
`write` ended with the notice "The model reached its output limit. Continue to finish the answer."
Pressing Continue ran for 206 s and ended with the same notice. No file was written and the transcript
showed nothing of either attempt: about seven minutes with no result.

Why Continue cannot work: on `stopReason === "length"` the runtime (`core/agent/runtime.ts`) answers
the cut tool call with `Not executed: incomplete model response.` and returns `limit: "output"`. The
model is not told that the output limit was the cause, so it writes the same oversized call again.

Suggested changes, all small:

1. Raise the default for local connections, for example `min(16384, contextWindow / 4)`. Local tokens
   cost nothing.
2. Make the tool result say what happened: "Not executed: the response reached the output limit of
   N tokens before the tool call was complete. Write the content in smaller parts."
3. Make the notice name the remedy: mention "Maximum output" in the model settings, or offer a button
   that opens it.
4. After two output-limit stops in a row, stop offering a bare Continue.

Points 3 and 4 fixed 2026-12-17 (twentieth batch), with Continue kept: after a second stop in a row the
notice names Maximum output in the model's settings under Providers, or smaller parts.

#### A3 — `capToolResult` halves instead of trimming · High · [X]

`core/tools/result-bounds.ts` shrinks the largest string by `Math.floor(item.length / 2)` per round
until the result fits. Measured with the default limit of 32,000:

| Input size | Kept | Share of the limit used |
|---|---|---|
| 33,000 | 16,512 | 52% |
| 40,000 | 20,012 | 63% |
| 64,000 | 16,018 | 50% |
| 130,000 | 16,271 | 51% |
| `read` tool, 41,291 chars / 900 lines | 20,637 (continues at line 452) | 64% |

A file read that is slightly over the limit returns half as much as it could, which doubles the number
of `read` calls for large files. Fix: cut the largest string by the excess (`item.length - excess`,
aligned to a line break) instead of halving.

#### A4 — Command output: fixed 12,000 characters, tail starts mid-line · Medium · [L] [X] [C]

`core/plugins/program-tools.ts` uses `TAIL = 12_000` and `runner.ts` uses
`tailChars: options.tailChars ?? 12_000`. The "Tool result size" setting (8,000–128,000) does not
affect it. A 95,000-character output arrived as rows 1–83, the marker
`[81950 characters omitted here; the log has all of them]`, then a tail whose first line had lost its
start (`2265 : the quick…` instead of `row 2265 : …`).

The truncation is honest — marker, `truncated: true` and the log path are all present, and the log is
readable by the agent. Two improvements:

- In `TailBuffer` (`core/plugins/run-output.ts`) the head is aligned to a line break but the tail is
  taken with `suffix(size)`. Start the tail at the next line break.
- Derive the cap from "Tool result size" so that one setting governs both.

#### A5 — Last-resort cut keeps only the head · Low · [C]

`core/agent/runtime.ts:699-708` cuts an over-limit result with
`output.slice(0, resultLimit - 40) + "\n[truncated: tool result limit]"`. For results that are JSON
this yields invalid JSON, and for build or test output the informative part is usually the end. This
path is reached by results that `capToolResult` does not shape (plugin and external tools). Keeping a
head and a tail, as `TailBuffer` does, would be more useful.

#### A6 — Shared terminal: buffer trim can drop almost everything · Medium · [C]

`main/terminals.ts:254-267` trims the retained buffer and then moves the cut to the next `\n`:
`if (newline >= 0 && newline + 1 < entry.output.length) cut = newline + 1`. If the retained window is
one very long line — a `\r` progress bar, minified JSON, a hex dump without line breaks — the next
newline is near the end and nearly the whole buffer is discarded. Fix: align only when the newline is
within a small distance of the cut (for example 4 KiB).

Related, **[R]**: `terminal_read` output is escape-stripped but not emulated, so `\r` progress bars and
cursor movement arrive as concatenated garbage. The agent window is 12,000 characters
(`terminalAgentChars`).

#### A7 — Curated presets fall back to 4,096 output tokens for other models · Medium · [C]

`core/llm/preset-connection.ts:143-168` (`curatedTokenLimits`):
`fallback = selected ? configured : providerTokenDefaults`. A model other than the one chosen when the
connection was configured gets 32,768 / 4,096 unless the provider's live catalog reports limits. The
effect is the same as A2, for hosted providers whose catalog has no limits.

#### A8 — Timeouts and retries · Medium · [C]

- ~~A custom connection's wait silently overrides "No output timeout".~~ **Corrected 2026-12-17:**
  two separate settings, both set in VERA. "No output timeout" (app or session, 30–3600 s) applies to
  hosted models; each custom or LM Studio connection has its own response timeout (10–3600 s) in its
  editor, which applies to all of that connection's models. The setting's help text says that custom
  endpoints keep their own timeout. Not a defect; no change needed.
- `core/llm/providers.ts:829`: `maxRetries: 0`, and nothing above it retries. One dropped connection
  ends the turn. A single automatic retry when the failure happens before the first token has no risk
  of duplicated output and removes the most common manual "try again".
- **[R]** A mid-stream drop (`terminated`, `ECONNRESET`) is not classified as offline, so the message
  is generic. Fixed 2026-12-17 (fifteenth batch).

#### A9 — Context-overflow detection misses common wordings · Medium · [C]

`core/llm/errors.ts:146` matches
`context[_ -]?(length|window)|maximum context|too many tokens|token limit|range of input length`.
llama.cpp ("exceeds the available context size") and Anthropic ("prompt is too long") do not match.
The pattern exists three times and the copies differ: `errors.ts:212` lacks `range of input length`,
and there is a third copy at `core/llm/providers.ts:747-748`. One shared pattern with the two missing
wordings fixes both problems.

#### A10 — Reasoning and live tool output never reach the UI · Medium · [C]

Status 2026-12-17: reasoning and tool-call argument progress fixed (tenth batch, see the fix status notes); live
command output still has no producer.

- The events `reasoning.delta` and `tool.update` are handled in `core/sessions/hub.ts:13`,
  `main/session-events.ts:7`, `renderer/hooks/use-session-events.ts:24-32` and rendered by
  `transcript.tsx`, but no production code emits them. The only emitter is
  `renderer/mocks/session-fixtures.ts:55`.
- **[R]** The runtime event `tool.delta` is emitted at `core/agent/runtime.ts:563` and dropped at
  `core/sessions/service.ts:2536`.

The result for the user: with a reasoning model a turn can run for minutes (200+ s observed) showing
only a spinner. Sampled with `GPT-6.2-Sol` while it wrote a 150-line file in one `write` call: the
transcript showed one sentence of preamble and a static "Streaming…" from second 6 to second 42, then
the finished tool card. For the 300-line file the same static state lasted about two minutes. The display path already exists, so emitting the two events is the cheaper direction;
otherwise the roughly 60 lines of consumer code are dead (section 3.6).

#### A11 — Other silent limits · [R]

- PDF extraction stops at 50,000 pages or 32 Mi characters without telling the user; pages of mixed
  scanned PDFs are lost silently. **[C]** The scanned pages are named by `read_doc` since 2026-12-17
  (twenty-first batch); search still cannot see them, and the extraction caps are unchanged.
- Live replay keeps 500,000 characters per item (`core/sessions/hub.ts:15`); longer streams are cut on
  reconnect. Only the reconnect copy; `message.done` has the full text. Not changed.
- Chat import rejects the whole chat past 4 MiB or 20,000 messages, with no reason shown. Fixed 2026-12-17
  (thirteenth batch): the reason is shown.
- The `@` file picker returns the first 50 matches with no "more" indication. Fixed 2026-12-17.
- Several configuration lists are capped at 64 entries silently (`core/plugins/configuration.ts`).
  **[C]**, worse: the cap applied per path segment and gave a false "missing". Fixed 2026-12-17.
- A failed embedding batch marks the whole document failed and discards its keyword chunks. Fixed
  2026-12-17 (nineteenth batch).

#### A12 — Half of the context reserved for output on OpenAI connections · Low · [C]

`core/llm/providers.ts:131-139` reserves `floor(usableContext / 2)` as output for OpenAI models, so the
input budget is half the window and compaction starts early. Worth confirming that this is intended.

#### Limits at a glance

| Limit | Value | Where | User-visible? |
|---|---|---|---|
| Tool result | 32,000 chars (8,000–128,000) | advanced setting `toolResultChars` | Setting; cut is marked |
| Command output to the model | 12,000 chars, fixed | `program-tools.ts`, `runner.ts` | Marked, log path given |
| Run log on disk | 64 MiB | `runner.ts` | No |
| `read` | 2,000 lines / 30,000 chars | `readLines`, `readChars` | Setting; continues with offset |
| Terminal buffer | 256 Ki chars | `terminalBufferK` | Setting |
| Terminal window for the agent | 12,000 chars | `terminalAgentChars` | Setting |
| Tool preview to the renderer | 8 KiB (arguments 4 KiB) | `shared/bounded.ts` | No |
| Model output, local default | 4,096 tokens | `lmstudio-editor.tsx`, `providers.ts` | Collapsed section |
| No-output timeout | 300 s | `noOutputTimeout`; custom connections: their own response timeout | Settings |
| Command timeout | 600 s | `commandTimeout` | Setting |
| Tool calls per turn | 200 | `toolCallsPerTurn` | Setting |
| Session title | 60 chars, hard cut | `service.ts:2633` | Visible as a cut word |
| `read_doc` part | 12,000 chars | knowledge | No |
| Search snippet / chunk | 300 / 1,400 chars | knowledge | No |
| Live replay per item | 500,000 chars | `hub.ts:15` | No |

### 3.2 Agent flow

#### B1 — `discover_tools` leads to a dead end · High · [L] [C]

The desktop and the CLI enable compact tool offers (`main/sessions.ts:387`,
`cli/session-host.ts:304`). The model first sees `read, list, grep, search_docs, read_doc, edit,
write, run_command` and `discover_tools` (`core/agent/tool-offers.ts`).

Observed: asked to "read my shared terminal", the model called `discover_tools`, received the list of
names, and ended the turn stating that `terminal_read` "is not in my callable function set" (208 s).

Contributing causes in the code:

- The result is only `{"availableTools":[names]}`: no descriptions and no statement that the tools are
  callable from the next step.
- `core/agent/prompt.ts` names `load_skill`, `help`, `web_search`, `program_output` and `run_program`,
  none of which are in the starter offer, and never mentions `discover_tools`.

Suggested changes, in order of value:

1. If the model calls a tool that is authorized but was not offered, run it instead of answering
   "Unknown tool". This removes the dead end for every model.
2. Add a sentence to the result ("These tools can be called from your next step.") and a one-line
   description per tool.
3. Mention `discover_tools` in the system prompt next to the tools it names.

`GPT-6.2-Sol` did not hit this: it called `discover_tools` and then `terminal_read` in the same turn
(11 s). The finding therefore applies to weaker and local models, which is where a clearer result
costs nothing and helps most.

#### B2 — Output-limit loop

See A2. From the user's side this is the worst flow seen in the live test: a clear instruction to
press a button that cannot help.

### 3.3 Bugs

| ID | Finding | Severity | Status |
|---|---|---|---|
| C1 | `main/terminal-command-prompt.ts:72-77`: the state check `if (state !== "ready" && state !== "editing") { invalidate(); return; }` comes before the `"\u0003"` branch, so Ctrl+C during a running command invalidates the prompt tracker and "Run in terminal" stops being offered. Fixed earlier (Ctrl+C while running is handled before the state check). | Medium | C |
| C2 | `renderer/components/terminal-tab.tsx`: the error banner is set at four places (L454, 477, 499, 514) and cleared only by three user actions (L470, 489, 509). A transient failure stays on screen after the terminal works again. Fixed earlier (a poll, input or resize failure clears itself when the terminal answers). | Low | C |
| C3 | ~~Model list never refreshed.~~ **Corrected 2026-12-17:** for LM Studio the chat list comes from the models saved in the connection (`core/llm/providers.ts:613-628`), not from the server, so a refetch would not show a newly loaded model; the user adds it in the connection editor. No change made. | — | C |
| C4 | `renderer/components/error-boundary.tsx`: one root boundary, no `componentDidCatch`. A render error in any panel replaces the whole window and nothing is logged. Add a boundary around the right panel and the transcript, and log the error. Panel boundaries earlier; logging fixed 2026-12-17 (eighteenth batch). | Medium | C |
| C5 | `core/storage/schema.ts:48,49,59`: `idx_messages_session_seq`, `idx_events_session_seq` and `idx_todos_session` duplicate their tables' primary keys. Every insert pays twice. Fixed 2026-12-17 (twelfth batch) for new databases. | Low | C |
| C6 | Windows tree kill (PowerShell CIM snapshot, 20 s cap) can fail and the run never settles (`core/plugins/process-tree.ts`, `runner.ts:646-670`). | High | R |
| C7 | Quit drain has no overall deadline; a stuck drain can leave an invisible process that holds the single-instance lock, so VERA will not start again. | High | R |
| C8 | A tool that ignores abort leaves the session "running" after Stop. | Medium | R |
| C9 | `message.done` is stored in a different transaction from its event, with an `await` between. A crash there leaves the two inconsistent. Fixed earlier (the reply's row is stored with its event in one transaction). | Medium | R |
| C10 | Git status ignores system and global `core.autocrlf`, so files can show as modified when Git itself shows them clean. Caps (4 MiB, 100,000 entries, 6 s) end in a generic "failed". Fixed 2026-12-17: line endings (eighth batch), caps (eighteenth batch). | Medium | R |
| C11 | Settings are written from stale state when the CLI and the desktop are both open; the later writer undoes the earlier one. Fixed earlier (a save re-reads the file first, `refresh`). | Medium | R |
| C12 | `Updates.terminalVersion()` can reject unhandled; the delta coalescer's flush is not guarded. Fixed earlier. | Low | R |
| C13 | CLI: the second Ctrl+C is swallowed during cleanup; no SIGHUP or EPIPE handling, so programs and leases are orphaned when the terminal closes; the TUI exits 0 silently when the desktop host goes away. Fixed 2026-12-17 (tenth batch). | Medium | R |
| C14 | Plugin installation: a busy install deletes the reviewed zip; Install cannot repair a folder whose executable was deleted (`core/plugins/provisioning.ts:1218`); tool modules are dropped silently when trust fails; the plugin filename rule is applied to vendor zips (rejects names such as `aux.c`). Fixed 2026-12-17 (tenth batch). | Medium | R |
| C15 | A stale lease survives PID reuse; descendants that hold pipes are left running after the 2 s grace. Fixed 2026-12-17 (fourteenth batch). | Low | C |
| C16 | A refused run stays "interrupted" in the Runs tab. Fixed 2026-12-17 (eleventh batch). | Low | R |
| C17 | Secret registration has no minimum length, so a very short secret masks ordinary text; the scrubber's tail is lost when the stream throws. Fixed 2026-12-17 (eleventh batch); the missing minimum was in the CLI only. | Low | R |
| C18 | In the test workbench all 8 documents (4 text, 1 CSV, 3 PDF) ended as "Failed · Processing failed", with "0 searchable documents". The interface gives no reason and the application log has no entry for the failure. **Cause found 2026-12-17:** the embedding model assets were never downloaded into this checkout (see the status notes in section 2); the missing reason in both places is a product problem either way, because the user cannot tell a broken install from a broken file. Install warning in Files fixed 2026-12-17 (eighteenth batch). | Medium | L |

### 3.4 Performance

#### Confirmed in code

| ID | Finding | Suggested change |
|---|---|---|
| D1 | `core/sessions/service.ts:2107-2122`: `steering` calls `hub.get(id)`, which lists and JSON-parses every event of the session and folds them (`hub.ts:42-48`). The runtime calls it about three times per model step (`runtime.ts:198, 407, 439, 643`). Cost grows with session length. | Keep the folded snapshot in memory per active session and apply new events to it. |
| D2 | `service.ts:2403`: `runtime.messages()` deep-clones the whole transcript for every non-delta event. | Clone only when a consumer needs it, or pass a read-only view. |
| D3 | `main/sessions.ts:296-334`: `workbench.loadPlugins` and `loadPluginTools` run on every send; only `programPromptEntries` is cached. **[R]** each load re-hashes the package. Fixed 2026-12-17 (eleventh batch). | Cache by plugin folder state, as the prompt entries already are. |
| D4 | The renderer is one 2,369 kB chunk (`assets/index-*.js`); only the PDF viewer is split out. Fixed 2026-12-17 for Settings and the terminal (2,377 kB → 1,856 kB at start). | Lazy-load Settings, Plugins, Help and the terminal tab. |
| D5 | `main/terminal-pty.ts:10` loads `node-pty` when `createPtyFactory` is called at the top level of `main/index.ts:591`. **[R]** `playwright-core` and `electron-updater` are also imported eagerly. Fixed 2026-12-17 (twelfth batch) for node-pty and playwright-core. | Load on first use. |
| D6 | Polling: session list every 2 s (`renderer/App.tsx:188`), Runs tab every 1 s, browser controls every 500 ms with `refetchIntervalInBackground: true`, web access every 500 ms. | Invalidate from the events that already exist; at least pause when the window is hidden. |
| D7 | `renderer/App.tsx:818`: `id={benchId && chatShown ? activeSession : undefined}`. Opening Settings, Help or Plugins drops the session view. **[R]** returning refetches and re-renders the transcript. | Keep the session id while another page is shown. |

#### Reported, not re-verified [R]

Renderer:

- The terminal tab spawns a new shell on every mount when no terminal exists. **False**, see the fourteenth batch.
- Right-panel tabs unmount; `docs.list`, the tree and Git status refetch on every switch. Only Git status
  did; fixed 2026-12-17 (nineteenth batch): the view is kept 60 s.
- During indexing `docs.list` is refetched every 300 ms, plus a 5 s tree poll.
- The Runs tab is unpaged and polls a log per row. Fixed 2026-12-17 (twenty-first batch): a row reads a
  48 KiB tail, a finished run's once; the list is capped at 50 runs.
- Transcript search mounts every row on the first keystroke. Fixed 2026-12-17 (seventeenth batch): the
  query is applied after a 250 ms pause; the rows are still all mounted while it is set.
- Session search issues an IPC call per keystroke with no debounce; the backend is a synchronous
  `LIKE` scan. Debounced 2026-12-17; the scan is unchanged.
- Thumbnails are refetched on every window focus.
- `ToolDetails` parses JSON on each render; `ErrorMessage` builds about 70 translations per render.
- PDF page sizes are read sequentially.
- Changing the model blanks and reloads the transcript. Confirmed, deliberate (privacy projection); kept.

Main process:

- Closing a terminal, switching workbench or quitting spawns PowerShell with a CIM query per terminal.
- Dictation hashes the whole speech model (up to 157 MB) on each press. Fixed 2026-12-17 (it was twice per press).
- Masked terminals do full-buffer work on every poll.
- The browser proxy's 15 s deadline covers the response body, so large downloads fail. Fixed 2026-12-17
  (fifteenth batch): 15 s of silence, 120 s in total.

Core:

- `recover()` parses every message of every session when a workbench opens
  (`core/sessions/service.ts:2887-2995`). Fixed 2026-12-17 (sixteenth batch): interrupted sessions only.
- `read_doc` re-hashes the source and re-parses the extraction on each call. Fixed 2026-12-17 (sixteenth
  batch).
- Masking runs two or three times per delta.
- `events.create` and `messages.create` re-select the row they just wrote; `subscribe` zod-parses every
  replayed row. Fixed 2026-12-17 (twenty-second batch) for the re-select; the replay parse is unchanged.
- `programPromptEntries` resolves programs serially at startup; the probe limiter of 4 can be held by
  120 s launcher probes. Fixed 2026-12-17 (seventeenth batch): resolved together.
- Kit wheels are hashed once per program rather than once per kit. Fixed 2026-12-17 (twenty-first
  batch): a wheel is hashed again only when its file changes.
- Indexing is starved by continuous file changes. Fixed 2026-12-17 (seventeenth batch): 10 s maximum wait.

### 3.5 Usage flow and interface

#### E1 — The right panel covers the chat at the default window size · Medium · [L] [C]

`main/window-state.ts:42-43` opens the window at up to 1,200 px wide.
`renderer/styles.css:932-939` switches the right panel to `position: absolute` below 1,280 px. On first
start the 308 px panel therefore lies over the Send button, the context meter, the dictation button
and the right part of the transcript. The overlay below 1,280 px is a documented decision
(`.agentic/knowledge/renderer-foundation.md:80`); the conflict is that the default width falls inside
it. Either open at 1,280 px or wider when the screen allows, or start with the panel closed below the
breakpoint.

#### E2 — Disabled buttons look enabled · Medium · [L] [C]

`renderer/styles.css:174-177` is the only disabled style: `cursor: default`. Computed opacity and
colour are identical for disabled and enabled Save and Cancel buttons. The theme rules
(`.agentic/knowledge/ui-theme.md:60-64`) rely on Save/Cancel being disabled until something changes,
so the user cannot tell whether a change was registered. One rule (`opacity` or the muted text colour)
fixes every button.

#### E3 — The composer is disabled while an action is pending · Medium · [L] [C]

`renderer/components/session/workspace.tsx:320-333` sets `pending` on Stop, and the composer receives
`disabled={readOnly || actionPending}` (L510); `composer.tsx:378` disables the textarea. After
clicking Stop the textarea loses focus and the text typed immediately afterwards is lost. The same
happens on a model or mode change. Fix: keep the textarea editable and block only Send while pending;
restore focus when the action settles.

#### E4 — Escape asks for confirmation, Stop does not · Low · [C]

`workspace.tsx:355-361` opens a stop dialog on Escape during a turn; the Stop button stops
immediately. Two paths for one action, one with a confirmation. Since Stop keeps everything already
produced, the confirmation can go.

#### E5 — Smaller interface observations · Low · [L]

- **Provider dialog.** Cancel and Save sit between the provider selector and the fields, while "Test
  connection" is at the bottom; the ChatGPT variant has Cancel at the bottom. The page-level
  Cancel/Save remain visible behind the dialog. The provider list is a plain `<select>` with 27
  entries. Nothing says that the LM Studio API key is optional. Fixed 2026-12-17 (twenty-second batch)
  for the key: it is labelled optional and says when it is needed. The single list stays (the search
  requirement was retired at the user's request).
- **New Workbench.** The heading "New Workbench" appears twice. Name and description are greyed until
  a folder is chosen, with no hint. A missing folder produces "The requested operation was not found."
- **Session title.** Cut at 60 characters in the middle of a word, without an ellipsis
  (`core/sessions/service.ts:2633`): "…in the logs fol". Cut at a word boundary and add "…".
- **Approval card.** The card for `Get-Content …` offered Approve and Deny only. The component has
  prefix-remembering code (`approval-card.tsx`: `commandPrefixes`, `programPrefixes`). When that option
  is offered was not determined; if read-only commands never get it, approvals repeat more than needed.

#### E6 — Reported, not re-verified · [R]

- Session operation errors appear at the bottom of the sidebar, far from the action. Fixed 2026-12-17
  (sixteenth batch).
- Text typed while a send is in progress leaves the sent text in the box. Fixed 2026-12-17 (fifteenth
  batch) for text appended after it.
- Download and install failures all read "check the connection"; catalog failures drop the cause.
  Partly fixed 2026-12-17: a missing platform build reads "Not available for this system."; a server
  answer without the file and the install deadline are named (nineteenth batch).
- TUI errors show a bare "failed"; the TUI plugin panel cannot be cancelled. Fixed 2026-12-17
  (twentieth batch) for the messages: a failed turn and a failed plugin action now say why. The plugin
  panel still cannot cancel a running action.
- `vera plugin install` exits 1 for optional or unsupported programs. Fixed 2026-12-17 for optional
  programs; an unsupported required program still fails, as it should.
- Tool argument errors are vague; pasted quoted paths are not unquoted. Fixed 2026-12-17 (quotes on
  Windows only).

### 3.6 Dead code

Source: a dedicated analysis using the TypeScript type checker over 1,560 files, with every candidate
confirmed by text search. The product code is clean: 2 orphan files of 653, 17 fully dead exports of
2,493, no unused locals or parameters, no unreferenced translation keys. The findings worth acting on
are at contract level. Status **[R]** except where marked.

| # | Item | Lines | State |
|---|---|---|---|
| 1 | `reasoning.delta` / `tool.update` consumer chain (hub, main, renderer hook, transcript, tool details) — see A10 | ~60 | Never emitted **[C]** |
| 2 | `WorkbenchHost.isProcessAlive` (`core/ports.ts:122`) and its three implementations (`main/index.ts:459`, `cli/documents.ts:43`, `cli/session-host.ts:236`) | ~25 | Never called. Removed 2026-12-17 |
| 3 | IPC `docs.read` with handler and `DisplayDocuments.read` | ~22 | e2e test only |
| 4 | `renderer/components/ui/card.tsx`, `renderer/lib/utils.ts`, and the dependencies `clsx` and `tailwind-merge` | 21 | Dead. Files removed 2026-12-17; dependencies kept |
| 5 | IPC `docs.volume`, `WorkbenchService.documentVolume`, `DisplayDocuments.guard` | ~20 | e2e test only |
| 6 | 15 exported type aliases in `shared/` (`AdvancedValues`, `DocsByteRead`, `IndexerState`, `LabResourceKind`, `CatalogTier`, `CatalogDiscovery`, three `…CredentialSave`, `PluginConfiguration`, `PluginTier`, `ProviderDiscovery`, `SessionStatus`, `RecentWorkbench`, `CaptureEvidence`) | 15 | Dead. Removed 2026-12-17 |
| 7 | Events with no consumer: `index.guard`, `opened`, `index.progress`, `index.volume`, `update.available`, app-level `indexer.status`; runtime event `tool.delta` | ~50 | Emitted, never read |
| 8 | IPC `indexer.status`, `skills.toggle`, `plugins.toggle` | ~20 | Test or mock only |
| 9 | `SessionService.inspectDelegated`, `listDelegated`, `delegationParent`, `waitCompaction`; `ToolRegistry.specs`; `DocumentsRepository.replaceChunks`; `NodeWorkerPool.activeCount`; `BrowserHost.closeWorkbench`; `volumeKeys`; `readPermissions` | ~50 | Tests only |
| 10 | Update error code `"INSTALL"` (`shared/updates.ts:19`), its label `updates.installFailed` and locale lines | 6 | Never produced. Removed 2026-12-17 |
| 11 | `IndexStatus.clearPublished` (`core/knowledge/index-status.ts:37`) | 3 | Dead. Removed 2026-12-17 |
| 12 | Fields written and never read: `recentWorkbenchSchema.lastOpened`, `modelCapabilities.safetyMargin` / `inputBudget` / `providerMaxOutputTokens`, `pinnedSchema.oversized`, `appInfoSchema.signing`, three `checkedAt` fields, `KeywordCandidate.docId`, `StoredProbe.probedAt` | 1–3 each | Unread |
| 13 | `stopAfterMs` in `core/plugins/runner.ts:293, 1273-1276`; `llm/replay.ts` in `core/src`; `usingMocks` export; re-export in `renderer/components/plan-tab.tsx:4` | small | `usingMocks` removed 2026-12-17; `stopAfterMs` is used by the `wireshark-dumpcap` plugin and stays; `llm/replay.ts` is used; the re-export no longer exists |

Two things that are not dead but worth knowing:

- 17 files in the production tree (about 4,900 lines) are reachable only behind `__VERA_TEST__`,
  `__VERA_SESSION_PERF__` or the mock API switch: `renderer/mocks/*` (3,906 lines),
  `main/browser/fixture.ts`, `main/session-performance.ts`, `main/packaging/*`,
  `main/chatgpt-probe.ts`, `main/file-tool-probe.ts`. Confirm that the release build removes them.
- 242 symbols are exported but used only in their own file (97 of them zod sub-schemas in `shared/`).
  Harmless; removing `export` would make the next dead-code pass cheaper.

Duplicated implementations with identical bodies, candidates for one shared helper when the files are
next touched: `serial` (three copies: `main/sessions.ts:226`, `main/workbench-runtimes.ts:240`,
`cli/host-ports.ts:49`), `processAlive` (two copies plus the three unused `isProcessAlive`),
`defineTranslationKeys` (four copies), the queue helpers in `main/parts-access.ts` and
`main/web-access.ts`, and the safety-margin formula `Math.max(1024, Math.ceil(contextWindow * 0.05))`
in three places. The desktop app also imports `zod`, `ulid` and `@earendil-works/pi-ai` without
declaring them; they resolve only through hoisting.

### 3.7 Development environment · [X]

Found while building HEAD; not product defects, but they cost time for anyone starting on the
repository.

- `02_Tools/environment/toolchain.json` pins Node 24.24.0; `02_Tools/runtime` contains
  `node-v24.21.0-win-x64`. `npmw.py` then fails with "Node.js is not installed in 02_Tools/runtime",
  which points away from the actual cause (a version mismatch). Fixed 2026-12-17: it names both
  versions.
- 69 installed packages differ from `package-lock.json`: Electron 44.11.4 against 44.12.2, Playwright
  1.64 against 1.66, and `@earendil-works/pi-tui` is missing (installed 2026-12-17, see section 2).
- `libraries/*/dist` declarations are stale relative to source.

The build used for this review therefore ran on Node 24.21.0 and Electron 44.11.4.

### 3.8 Pass with `GPT-6.2-Sol` (ChatGPT subscription) · [L]

Same build, same workbench, permission mode Ask, default reasoning level. One session, six turns; the
context meter read 3% at the end.

| Scenario | Result | Time | Bearing on the findings |
|---|---|---|---|
| `Get-Content -Encoding UTF8 masuratori.txt` through `run_command` | Output again `Tensiune masurata: 3,3 V ?i 10 �F � ?inta`. The model noticed the damage, read the file with `read` and answered "µF" correctly, citing the file. | 14 s | A1 is independent of the model. A strong model can recover only when the same content is reachable another way; output that exists only as command output stays corrupted. |
| "Look at my shared terminal…" with no terminal shared | `discover_tools`, then `terminal_read`. The answer named the exact switch to turn on ("Allow agent to read this terminal"). | 11 s | B1 not reproduced. |
| Same question after sharing the terminal | Correct value and marker read from the terminal. | 13 s | Terminal capture works for plain output. |
| 2,300-row command output (about 95,000 characters), asked for row 1200 and the last row | The model saw the truncated result, opened the run log and quoted both rows correctly with log line references. | 19 s | A4: the marker and log path do their job. The fixed 12,000-character cap and the mid-line tail remain. |
| One `write` call with a 300-line header (15,415 bytes) | File written correctly, 300 `#define` lines. | 127 s | A2 not reproduced: the output cap problem belongs to local and curated-preset defaults. The two minutes passed with a static "Streaming…" (A10). |
| One `write` call with a 150-line header (5,548 bytes) | File written correctly. | 57 s | Used to sample the transcript during the call (A10). |

What this changes:

- **A1 stays first.** It is the only problem in this pass that affects the strongest model.
- **A2 and B1 are local-model problems.** They matter in proportion to how much VERA is used with
  LM Studio or other local servers. The fixes are still small and do not affect hosted models.
- **A10 gains weight.** With a fast hosted model the long silent phase is the writing of large tool
  calls, not reasoning. A byte counter or the growing argument preview on the tool card would be
  enough.
- The approval step for `write` appeared after the whole file had been generated, which is the right
  order for the user (the card shows the full diff) but means the wait comes before the question.

### 3.9 Left on the machine by the test

The isolated test profile lived in the session scratch folder under the user's temporary directory.
After the `GPT-6.2-Sol` pass it held a ChatGPT sign-in token (`credentials.json`); the profile folder
was deleted when the review closed. Deleting the file does not revoke the token on the provider's
side. Nothing was written to the real VERA profile in `%APPDATA%\VERA`.

## 4. What works well

- First start to first answer is short: LM Studio is detected, the loaded model and its real context
  size are filled in, and the default model is set automatically.
- Choosing a folder that is already a workbench offers "Open this workbench" instead of an error.
- The approval card shows the command, the working directory and the shell.
- Truncation of command output is explicit: a marker with the number of omitted characters,
  `truncated: true`, and a log path the agent can read.
- The first chat turn worked without help (27 s, two tool calls); the context meter read 4% afterwards.
- With `GPT-6.2-Sol` the agent loop is quick and self-correcting: 11–19 s for tool turns, it recovered
  a truncated command output from the run log, and it cross-checked a corrupted output against the
  file.
- ChatGPT sign-in worked on the first attempt and the model list appeared without a restart.
- The application quits in about 2 s.
- IPC is type-checked end to end: a channel without a handler is a compile error.
- The codebase has no unused locals, no unreferenced translation keys and almost no orphan files.

## 5. Suggested order of work

1. **A1, A3, A4** — capture correctness. Small, self-contained, and they change what the model sees on
   every command.
2. **A2, B1** — the two dead ends in the agent flow. Mostly wording and defaults.
3. **E1, E2, E3** — first-impression interface problems; each is a few lines.
4. **A10** — show reasoning and live tool output, or remove the unused path.
5. **D1, D2, D3** — per-step and per-send work that grows with session length.
6. **C6, C7** — verify the two reported "never settles" cases; if confirmed they are High.
7. **A8, A9, C1, C3, C4** — robustness.
8. **Dead code (3.6)** — items 1–8 are contract removals and are best done together.
9. **C18** — find out why every document failed to index in the test build, and surface the reason.

Deliberately not recommended: new confirmation dialogs, stricter input validation, or pre-flight checks
before a turn. Each finding above can be fixed by changing a default, a message, or what is kept
during truncation.
