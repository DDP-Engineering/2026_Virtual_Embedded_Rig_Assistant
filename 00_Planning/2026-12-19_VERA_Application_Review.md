# VERA 0.14.0 — Application Review (third pass)

Date: 2026-12-19
Commit reviewed: `b0ebf9e2` (master). The application source was clean at that commit; about 390
modified files under `.agentic/requirements` belong to other work and were not reviewed.
Scope: the application only — `05_Software/src` (`libraries/shared`, `libraries/core`, `apps/desktop`,
`apps/cli`). The official plugin packages in `05_Software/plugins` are out of scope; the plugin system
in core is included.

This pass follows the review of 2026-12-18 (`2026-12-18_VERA_Application_Review.md`) and the fixes up
to commit `99643338`. It looked for regressions of those fixes, reviewed the code added since (the H4,
H5 and F9 batch, the instructions prefill from agent files), and repeated the live test. Findings of
the earlier reviews are not repeated unless a fix is incomplete or caused a new defect. H3 (search
skips git-ignored files) and E4 are closed decisions and are not listed.

Rule kept for every suggestion: no new confirmation, validation or pre-flight check. Each fix is a
default, a message, a marker, or a few lines.

## 1. Method and coverage

| Pass | What was done |
|---|---|
| Build and checks | HEAD built with Node 24.21.0. Lint, type check, i18n check and tests: section 5. |
| Live test, local model | The built app ran with an isolated profile, driven through the Chromium debugging port. LM Studio on this machine (`127.0.0.1:1234`), `qwen/qwen4-35b-a3b`, 96,000-token context, 14 turns in two sessions: provider setup, New Workbench with the instructions prefill, command capture, file tools, edit, Stop with a queued message, the shared terminal, chat links, context compaction, transcript search, and a reload of the model with an 8,192-token context. Stored tool results were read from the workbench database to see what the model received. |
| Live test, hosted model | `GPT-6.2-Sol` through the ChatGPT subscription, after the user confirmed the sign-in in the browser. Ten turns in one session, one of them on the local model: parallel tool calls, the `glob` and angle-bracket cases, the three capture scripts, a 681-line streamed code block with frame times, Stop during a stream, an image with a follow-up question, an edit with approval, a model change to the local model and back, and a queued message. Section 3.7 has the results. |
| LM Studio at `192.168.1.13` | Does not answer from this machine (its own address is 192.168.1.88). VERA reported "Model discovery did not finish within 10 s." after 10.2 s. |
| Code reading | Six parallel passes: agent loop and sessions, file tools, command and terminal capture, renderer, main process, model layer with knowledge and CLI. The passes ran their own probes in isolation (real `ProgramRunner`, `TerminalService` and `SessionService`, a fake model server). |
| Verification | I repeated in the app, or confirmed in the code, every finding of section 2 that carries L or C. |

Status tags:

- **[L]** seen by me in the running app.
- **[X]** reproduced by me by running code in isolation.
- **[C]** confirmed by me in the code.
- **[P]** found by a review pass, which ran or read the code; not repeated by me. "P ran" means the
  pass executed a probe that shows it. Check the named lines before acting.

Severity: **High** = wrong or lost results, or a dead end; **Medium** = a visible stumble or a real
slowdown; **Low** = polish.

Path shorthands: `core/` = `05_Software/src/libraries/core/src/`, `shared/` =
`05_Software/src/libraries/shared/src/`, `main/` = `05_Software/src/apps/desktop/src/main/`,
`renderer/` = `05_Software/src/apps/desktop/src/renderer/`, `cli/` = `05_Software/src/apps/cli/src/`.

## 2. What to fix first

| # | Finding | Severity | Status | Size of fix |
|---|---|---|---|---|
| 1 | G1 — An LM Studio model loaded with a context below about 17,400 tokens fails every message with "An internal application error occurred" (regression of the H2 fix) | High | L, C | One line |
| 2 | U1 — Text in angle brackets disappears from chat messages: `<port>`, `std::vector<int>`, `x<y and y>z` | High | L, C | One property |
| 3 | S1 — A stdout line without a final newline (a password prompt, "Erasing flash") is lost when the command times out or is stopped, and is invisible while it runs (regression of the H1 fix) | High | L, P ran | Wrapper ending |
| 4 | M1 — `glob`, and the `glob` filter of `grep`, are case-sensitive on Windows: `agents.md` and `**/*.MD` find nothing | High | L, C | Two options |
| 5 | G2 — A tool-call ID the provider repeats or leaves empty ends the turn with an internal error; the ID is a key for the whole workbench | High for such providers | P ran (two passes), C | Three lines |
| 6 | M2 — A tool result that does not fit the context is replaced by a stub that says "success"; reading again returns the same stub | High | P ran, C | One marker text |
| 7 | G3 — Tool-call arguments that are invalid or cut JSON are part-parsed and executed; a `write` with shortened content passes | High | P ran | Small |
| 8 | M3 — `grep` in a large workbench always stops at the 10 s worker limit, at the same place on every retry | High for large trees | P ran, C | Small |
| 9 | S2 — Progress redraws reach the model as one line each: the K8 fix has no effect for stdout under PowerShell | Medium | L, P ran | With item 3 |
| 10 | S3 — Python tools (west, idf.py, esptool, platformio): output arrives late and out of order, and is lost at a timeout | Medium | L, P ran | One variable |
| 11 | U2 — New Workbench: instructions edited for folder A are written into folder B | Medium | L, C | One line |
| 12 | G4 — Chat import fails for any chat that contains U+2028 or U+2029 (F9 fix incomplete) | Medium | P ran | Small |
| 13 | U3 — Commands in inline code become file links that cannot open (F2 fix incomplete) | Medium | L | Small |
| 14 | G5 — The cause of an "internal error" turn is not in the log: "Agent turn failed: [object Object]" | Medium | L, C | Two lines |
| 15 | G13 — A model change inside a session counts the history at two bytes per token and compacts it early; the summary stays after changing back | Medium | L, C | Small |
| 16 | M8 — An image the model viewed is gone in the next turn, with no marker | Medium | L | One marker text |

Items 3 and 9, and S4 and S5 below, have one cause: the ending the H1 fix gave the PowerShell wrapper.
Items 2, 3, 4, 9, 10 and 13 were seen with the local model and with `GPT-6.2-Sol`; items 15 and 16 with
`GPT-6.2-Sol`; items 1 and 11 with the local model.

## 3. Findings

### 3.1 What the model sees

#### M1 — `glob` is case-sensitive on Windows · High · [L] [C]

`core/tools/discovery.ts:51` (picomatch) and `:62-69` (tinyglobby) match with the letter case of the
pattern. Seen in the app, in a workbench that holds `AGENTS.md`, `CLAUDE.md` and `docs/notes.md`:

| Call | Result the model received |
|---|---|
| `glob: "agents.md"` | `{"paths":[],"truncated":false}` |
| `glob: "**/*.MD"` | `{"paths":[],"truncated":false}` |
| `glob: "SRC/*.c"` (folder is `src`) | the three files, correctly |

The local model answered "no matching files". `GPT-6.2-Sol` received the same two empty results and
answered "Neither agents.md nor **/*.MD returned a match". Only the last path segment is affected; the file system
resolves the folders. A project with `Main.C`, `STARTUP.S`, `Makefile` or `README.MD` is searched
wrongly whenever the model guesses the other case, and `read` of the same path works. Fix [P]:
`caseSensitiveMatch: process.platform !== "win32"` for tinyglobby and `nocase` for picomatch.

#### M2 — A tool result that does not fit becomes a "success" stub · High · [P ran] [C]

`core/agent/context.ts:142-150` replaces tool results, oldest first, with `minimumResult` (`:79-93`)
until the request fits. The loop can reach the newest result. What the model then receives:

`{"toolCallId":"c1","toolName":"read","outcome":"success","sourceRefs":["large.txt#L1-L444"],"truncated":true,"marker":"[context truncated]"}`

Probe of the pass (window 32,768, output 16,384, one default `read` of a 700-line file): six repeated
reads gave six identical stubs, the turn ended normally, and each tool card showed `ok` with 30,580
characters. The model cannot read the file and is not told to ask for less; the user sees successful
reads. With the default 96,000-token window I did not reach this case: compaction ran first and the
turn went on correctly [L].

Fix: make the marker an instruction, for example "[removed: did not fit the context window; request a
smaller part (fewer lines, a narrower pattern)]". Better: shorten the newest result to what fits.

#### M3 — `grep` stops at the worker limit in a large workbench · High for large trees · [P ran] [C]

`core/tools/grep-worker.ts:127` reads one file at a time; the worker limit is 10 s
(`core/workers/node-host.ts:44`). Probe of the pass on 20,001 files of about 2 KB: a search with no
match returned `{"matches":[],"truncated":true,"reason":"timeout"}` after 10,010 ms; the full scan
needs 22.3 s. Files are searched in path order, so a retry stops at the same place and later folders
are never searched. The description does not explain `reason`.

Fix [P, measured]: read inside the existing batch of 16 (4,000 files: 0.7 s against 3.1–3.6 s). On a
timeout, add a note that names the last path searched and tells the model to narrow `path` or `glob`.

#### M4 — Other limits and wrong facts

| ID | Finding | Severity | Status | Where |
|---|---|---|---|---|
| M4 | A short text file that is not UTF-8 is reported as binary, and the result does not say how to read it. Seen with a 21-byte cp1252 file (`Price: €10 “quoted”`): the model received `{"binary":true,"bytes":21,…}` and did not try again. `asText` is named only in the tool description. Fix: a `note` in the binary result when the file is small | Medium | L | `core/tools/read.ts:210-219`, `core/tools/binary.ts` |
| M5 | After a binary `read`, `edit` says "Read the file before editing it." After `read asText`, `edit` and `write` say "Cannot change a binary file with text tools." Fix: run the binary check before the read check; record `asText` and skip the binary check for it | Medium | P ran | `core/tools/changes.ts:155-162` |
| M6 | `grep` still decodes files that are not UTF-8 as Latin-1 (H4 fix incomplete): a search for `€` finds nothing, and matched lines hold control characters, so text copied into `edit` is "not found". Fix: `decodeCp1252(bytes)` | Medium | P ran | `core/tools/grep-worker.ts:145` |
| M7 | A `grep` match on a long line returns the first 16,000 characters of the line, which may not contain the match; context lines are cut at 2,000. Neither cut is marked | Medium | P ran | `core/tools/grep-worker.ts:163, 175` |
| M8 | An image the model viewed disappears in the next turn, or after 8 more images, with no marker: the stored result is only `{"path":"…"}`. Seen with `GPT-6.2-Sol`: it read a screenshot correctly in one turn; asked about the same image in the next turn, it answered "I can't reliably identify the model names from what I retained of the image." Fix: append "[image no longer attached; call view_image again]" | Medium | L, P | `core/agent/runtime.ts:428-433, 788-792` |
| M9 | An agent instructions file between 16 KiB and 128 KiB is taken into the New Workbench draft, but the model gets the first 16 KiB. The notice that says so exists only in the workbench editor. Fix: show `workbench.pinnedOversized` on New Workbench too | Medium | P (two passes) | `core/workbench/service.ts:168`, `renderer/components/workbench-create.tsx:266-277` |
| M10 | `terminal_read` reports `running: true` for a shell that waits at its prompt. The model wrote "terminal 1, still running" and, in the same answer, "it's idle now". The flag means the shell process is alive | Low | L | `main/terminals.ts:598, 619` |
| M11 | With one shared terminal, `terminal_read` without an ID returns only the list; the model needed a second call for the text. Returning the text when there is one terminal saves a model step | Low | L | `main/terminals.ts:598` |
| M12 | `list` with depth 2: one folder with 700 files takes the whole budget and a sibling folder looks empty. The top level is now complete (H4); the note does not name where the cut happened. Junctions are left out with no marker. Seen in the app: one `list` call with depth 2 put 38,813 characters into the context | Low | P ran, L in part | `core/tools/list.ts:65-97, 71` |
| M13 | `glob` returns 500 paths of 6,000 with no total; "newest first" holds only for the first 5,000 found | Low | P ran | `core/tools/glob.ts:26-32` |
| M14 | `asText` always decodes as Windows-1252 (a cp1251 file reads as `Ïðèâåò`), and no `read` result names the encoding used | Low | P ran | `core/tools/read-window.ts:89` |
| M15 | A model without image input is told "Image attachment: path", with no word that it cannot see the image | Low | P | `core/agent/message-images.ts:20-27` |
| M16 | `<think>…</think>` inside the reply text of a local model is shown and stored as the answer | Low | P ran | `core/llm/providers.ts:923-940` |
| M17 | Tool descriptions lag the results: `list` does not mention its default depth, `bytes`, `truncated` or `note`; `grep` does not mention `reason`, `found` or `returned`; the `maxResults` schema allows 2,000 while the session setting lowers it to 500 | Low | P | `core/tools/list.ts:25`, `core/tools/grep.ts` |
| M18 | The model must call `discover_tools` again in every turn that needs `glob`, `view_image`, `web_search` or `terminal_read`: they are outside the starter list, and the flag that widens the offer lives for one turn. Seen with `GPT-6.2-Sol`: 4 of 10 turns spent a model step on it, about 3 s each, with the whole context sent once more. Fix: keep the flag for the session, and add `glob` to the starter list | Low | L, C | `core/agent/tool-offers.ts:5-14, 25`, `core/agent/runtime.ts:434` |

### 3.2 Command and terminal capture

Files: `core/plugins/shell.ts`, `command-tools.ts`, `run-output.ts`, `main/terminals.ts`. All probes
ran under Windows PowerShell 5.1 in ConstrainedLanguage mode; PowerShell 7 and FullLanguage are not
available on this machine.

The H1 fix ends the wrapper with `| Out-String -Stream -Width 4096 | ForEach-Object { $_.TrimEnd() }`
(`shell.ts:200`). PowerShell then relays the stdout of a native program line by line. This gives the
complete tables H1 asked for, and four side effects (S1, S2, S4, S5).

S1, S2 and S3 below gave the same three results with `GPT-6.2-Sol` as with the local model. Its
summary of S1 was "the output doesn't establish why it stalled".

#### S1 — An unfinished stdout line is lost at a timeout · High · [L] [P ran]

Seen in the app, `node scripts/prompt.js` with a 6 s timeout; the script prints `Connecting to probe`,
then `Enter password for user@host: ` without a line end, then waits:

`{"exitCode":1,"output":"Connecting to probe\n","timedOut":true,"note":"Stopped after the 6 s timeout…"}`

The prompt text is not in the result. The model cannot see what the program waited for. The pass
showed the same for `Erasing flash` printed without a line end, for a background run
(`Server listening on 8080 > ` never reaches `program_output`, so `until` cannot match it), and that
the text is in neither the result nor the log after `program_stop`. The same text on stderr arrives.

#### S2 — Progress redraws arrive as one line each · Medium · [L] [P ran]

Seen in the app, a script that redraws `Flashing N%` twenty times with a carriage return:

`"Connecting to target\n\nFlashing 5%\nFlashing 10%\n … Flashing 100%\nDone: wrote 65536 bytes\nVerify OK\n"`

The run log holds `\r\n` after every redraw: PowerShell turns the bare carriage return into a line
end before VERA reads the output, so `RedrawCollapser` (`run-output.ts:144`) never sees one. Measured
by the pass: 400 redraws plus three lines give 11,512 characters under PowerShell and 51 under Cmd or
Git Bash. The sentence of the 2026-12-18 report, "a progress line redrawn with a carriage return is
held until its line ends", is wrong. stderr collapses correctly.

#### S3 — Python output is late, out of order and lost at a timeout · Medium · [L] [P ran]

`command-tools.ts:118-122` sets `PYTHONIOENCODING` (the K4 fix) and nothing for buffering. With stdout
piped, Python holds its own output in a block buffer. Seen in the app, a script that prints `step 1`,
runs a child that prints `[tool] compiling`, prints `step 2` and then hangs, with a 6 s timeout:

`{"exitCode":1,"output":"[tool] compiling\n","timedOut":true,…}`

`step 1` and `step 2` are missing. Without the hang they arrive after the child's lines. This applies
to west, idf.py, esptool and platformio, and it leaves the running-command card empty.
Fix, run by the pass: `PYTHONUNBUFFERED: "1"` next to `PYTHONIOENCODING`, so that a value the user
set still wins. Order was then correct and every line was present at the timeout.

#### S4 to S15 — Other capture findings

| ID | Finding | Severity | Status | Where |
|---|---|---|---|---|
| S4 | A command that leaves a helper running waits for the helper: `cmd /c "start /b ping -n 12 127.0.0.1 >nul & echo launched"` took 12.2 s, against 3.1 s with the old ending. A `.cmd` that starts a GDB server this way would hold the turn until the timeout | Medium | P ran | `shell.ts:200` |
| S5 | stdout and stderr written at the same moment arrive reversed. Seen: a script prints a stdout line, then a stderr line, and the result starts with the stderr line. From 2 ms apart the order is right (seen with a build-like script, 0 and 150 ms steps) | Low | L | `shell.ts:200` |
| S6 | `terminal_read` after `cls` or `clear` still returns everything from before; the panel is empty. Fix: start after the last `ESC[3J` | Medium | P ran | `main/terminals.ts:652-665` |
| S7 | `terminal_read` keeps every redraw: 400 redraws cost 11,337 characters and the read was cut. K8 was applied only to runs. Fix, run by the pass in isolation: pass the text through `RedrawCollapser`; the `\r\n` line ends go too | Medium | P ran | `main/terminals.ts:659` |
| S8 | A polled background run shows nothing while a stderr line is being redrawn; `until: "100 %"` cannot match before the line ends. No small fix found | Low | P ran | `run-output.ts:163-164` |
| S9 | A silenced last cmdlet returns `exitCode: 1` with empty output (`Get-Item C:/nope -ErrorAction SilentlyContinue`). Same rule as K13, opposite direction. No small fix | Low | P ran | `shell.ts:210, 220` |
| S10 | Wrapper source in error text: `Write-Error 'boom'` gives `$veraScript = $env:VERA_COMMAND_SCRIPT; … Invoke-Expression $veraScript : boom`; a syntax error still quotes the wrapper (the open part of K1; its exit code is now 1) | Low | P ran | `shell.ts:220, 301` |
| S11 | `NODE_EXTRA_CA_CERTS` is removed from commands and terminals. VERA never sets it, so it is the user's own setting; with a corporate certificate, Node tools fail TLS in VERA and work in the user's terminal | Low | P | `shell.ts:18` |
| S12 | H5 incomplete for Git Bash when text arrives in one write ("Run in terminal"): a 98-character block reads back with wrap marks. Typed key by key, both shells are correct. No fix found | Low | P ran | `main/terminals.ts:162-166` |
| S13 | Under ConstrainedLanguage, "Run in terminal" shows `Invoke-Expression (-join [char[]](87,114,…))` to the user and in `terminal_read` | Low | P ran | `main/terminals.ts:541-543` |
| S14 | Content of a full-screen program stays in the agent's copy of the terminal | Low | P ran | `main/terminals.ts:659` |
| S15 | A command that prints the prompt function makes the terminal "ready" while it runs. Rare | Low | P ran | `main/terminal-command-prompt.ts:110-114` |

**One fix for S1, S2, S4 and S5.** Run by the pass: `mode con cols=4096 >nul &` before PowerShell and
`| Out-Default` again as the ending. All four were fixed, the wide table stayed complete, the error
record was no longer wrapped at 120 columns, and 60,000 lines took 1.25 s against 5.1 s. Cost: a
trivial command took 1,142 ms against 1,049 ms, and built-in views are padded to 4,096 columns, so
line ends must be trimmed before the output buffer. That trim was not run. This is the option the
2026-12-18 report rejected for its 60–90 ms; no fix inside the current ending was found.

Measured in the app: a trivial `run_command` (`echo hi`) takes 1.13–1.25 s. Starting
`powershell.exe -NoProfile` alone takes about 0.87 s on this machine [X], so the wrapper adds little.

### 3.3 Usage flow and interface

#### U1 — Text in angle brackets disappears · High · [L] [C]

`renderer/components/session/markdown.tsx:323` passes `skipHtml` to the Markdown renderer, which drops
anything that looks like an HTML tag. Seen in the app; I sent the left column and the transcript
showed the right one, in my own message and in the model's reply:

| Sent | Shown |
|---|---|
| `Replace <port> with COM3 and <baud> with 115200` | `Replace with COM3 and with 115200` |
| `std::vector<int> v;` | `std::vector v;` |
| `if x<y and y>z.` | `if xz.` |

The model received and returned the full text; the database holds it. A reply of `GPT-6.2-Sol` was
cut the same way, and a later request showed as `#define UART_PORT ""`. Text in code spans and fenced
blocks is not affected, and the diff of the `edit` card showed `<port> x<y and y>z` correctly.
Fix [P ran]: remove `skipHtml`. Without the raw-HTML plugin the renderer then shows such text
literally.

#### U2 — Instructions of folder A are written into folder B · Medium · [L] [C]

`renderer/components/workbench-create.tsx:89-119`: `adopt()` resets the name and the skills for a new
folder, never `instructions`. Seen in the app: I chose a folder with `AGENTS.md`, added one word in
Instructions, then chose another folder that has its own `CLAUDE.md`. Instructions still showed the
first folder's text with my word, the note "Taken from … in this folder" was gone, and Create would
write that text to the second folder's `.vera/WORKBENCH.md`.
Fix: `setInstructions(undefined)` in `adopt()` when the folder changes.

The prefill itself works: `AGENTS.md` won over `CLAUDE.md`, the note named the file, and Create wrote
the text to `WORKBENCH.md` [L]. One more case [P]: an empty `AGENTS.md` wins over a filled `CLAUDE.md`
and leaves an empty box with the note (`core/workbench/service.ts:227`; fix: skip a blank file).

#### U3 — Commands in inline code become file links · Medium · [L]

Seen in the app with both models, in replies that named the commands they had run:

| Inline code in the reply | Result |
|---|---|
| `node scripts/unicode.js` | A link. A click changes its label to "node scripts/unicode.js could not be opened: it is not in this workbench or no longer exists." |
| `echo y \| node scripts/ask.js` | The same |
| `scripts/many.js` | A link; opens Windows Explorer with the file selected |
| `docs/notes.md` | A link; opens the system default application |

The F2 fix refuses a Windows path with a space; inline code with a space and a slash is still taken
for a path (`renderer/components/session/chat-file-links.ts`). Fix: refuse inline code that contains
a space.

Still open from F2: a link to a source file leaves VERA for Explorer, while the citation chip next
to it opens VERA's viewer.

#### U4 — Other flow findings

| ID | Finding | Severity | Status | Where |
|---|---|---|---|---|
| U4 | F1 incomplete: a queued message is lost when its session is stopped from the sidebar while another session is shown. The text is restored only by the subscription of the shown session. (Stop in the shown session restores it: seen) | Medium | P | `renderer/hooks/use-session-events.ts:164-171`, `renderer/App.tsx:813-826` |
| U5 | A queued message stays "Pending delivery" after a turn that ends in an error; nothing runs and nothing says it waits for the next send. Fix: withdraw it as Stop does | Low | P ran | `core/agent/runtime.ts:616, 631, 642` |
| U6 | Transcript search marks the whole message and scrolls to its middle; the word itself is not highlighted (no `<mark>` element after a search: seen). In a reply three screens long the word can be off screen | Medium | P, L in part | `renderer/components/session/workspace.tsx:468-475` |
| U7 | New Workbench reopens on the folder of the workbench just created when the folder came from Open Workbench. Not reproduced through New Workbench alone. Fix: `setCreateFolder(undefined)` after creation | Medium | P | `renderer/App.tsx:649, 1133-1134` |
| U8 | After LM Studio reloads a model with a larger context, the first message still uses the old value (see G1): it failed, and the second one worked | Medium | L | `main/provider-gateway.ts` |
| U9 | Provider discovery with the endpoint down shows "Cannot reach . Retry.": the error carries no endpoint | Medium | P | `main/provider-discovery.ts:76` |
| U10 | A workbench database from another build opens as "The request is invalid."; a locked database shows the internal error. Fix: one message key for the two schema throws | Medium | P | `core/storage/schema.ts:148-175` |
| U11 | Credential problems are generic or silent: a failed write shows the internal error; entries that cannot be decrypted (a portable profile moved to another PC) are dropped with a log line only | Medium | P | `main/credentials.ts:131-133, 235-287` |
| U12 | Editing a read-only file says "The file is open in another program." Read-only files are common with Perforce and vendor SDKs. Fix: check the write bit first | Medium | P ran | `core/artifacts/store.ts:70` |
| U13 | A file dropped on the conversation does nothing; the drop handlers are on the message box only | Low | P | `renderer/components/session/composer.tsx:427-445` |
| U14 | Settings → Providers: 12 models are paged at 10 per page and the list also scrolls inside its box; at 1,280 × 800 the tenth row is cut | Low | L | Providers page |
| U15 | The "Context window" field is 88 px wide; seven digits do not fit (noted under H2, still present) | Low | L | `renderer/components/lmstudio-editor.tsx` |
| U16 | Opening the right panel leaves the transcript above its last line and shows "Jump to latest message" (F9, still present) | Low | L | — |
| U17 | Auto-follow can stay off after scrolling back to the end during a fast stream: it resumes only within 2 px of the end, and the Latest button appears only from 80 px | Low | P | `renderer/components/session/transcript.tsx:387-394` |
| U18 | Cut session titles have no tooltip; Rename, Archive and Delete are disabled while a session runs, and Run on a code block is disabled when the Terminal tab is hidden, each without a reason; "Exported" stays above the session list until the next export | Low | P | `renderer/components/session/session-list.tsx`, `message-actions.tsx:278` |
| U19 | A locked file returns the raw system error (`EBUSY: resource busy or locked, open 'C:\…'`); a file name with `?`, `*`, `<` or `>` returns a raw rename error of about 359 characters | Low | P ran | `core/tools/read-window.ts:74`, `core/workbench/path-guard.ts:68-70` |
| U20 | Error wording: a 404 "model not found", "No models loaded" and a 503 "Loading model" show raw JSON; `insufficient_quota` reads "Provider rate limit."; an unknown `finish_reason` (`eos_token`) turns a complete reply into an error | Low | P ran | `core/llm/errors.ts`, `core/llm/providers.ts` |
| U21 | The start-up failure dialog shows only "type: Error"; the message goes to the log | Low | P | `main/index.ts:2922-2938` |
| U22 | Headless `vera run` in a folder that is not a workbench prints only `errors.NOT_FOUND` | Low | P ran | `cli/run.ts:56-63` |
| U23 | Hard-coded English: `tool.summary = "Interrupted."`; "1 searchable documents" and "up to 1 images" | Low | P | `shared/session-state.ts:447` |
| U24 | Citation markers and Markdown links inside a code block are shown as text. A C file generated by `GPT-6.2-Sol` began with `* [[AGENTS.md#L1-L5]] [[include/config.h#L1-L4]]` and `[ST RM0090](https://…)` in its header comment; the user would copy them with the code. The prompt asks for citations and does not exclude code. Fix: one prompt sentence, "Put citations in the text around a code block, never inside it" | Low | L | `core/agent/prompt.ts:54` |

### 3.4 Bugs

#### G1 — A small loaded context fails every message · High · [L] [C]

`core/llm/providers.ts:105-106`: the H2 fix lowers `contextWindow` to the value LM Studio reports for
the loaded model and keeps the saved `maxTokens`. `limits` (`:156-163`) then computes
`contextWindow − maxOutputTokens − margin`, gets a negative input budget and throws `INVALID`. With
the default output of 16,384 (the B8 fix) this happens for any loaded context at or below about
17,400 tokens.

Seen in the app: I reloaded `qwen/qwen4-35b-a3b` in LM Studio with a context of 8,192. Every message
then ended after 4 ms with "An internal application error occurred. Retry." The context meter read
"Context usage is not available yet". The log held only `agent.turn.failed … "Agent turn failed:
[object Object]"`. Before the H2 fix such a session worked for short prompts. After I reloaded the
model with 96,000, the next message still failed and the one after it worked.

Fix [P]: when the loaded value lowers the window, cap the output as well:
`maxTokens: Math.min(saved, newConnectionOutputTokens(contextWindow))`.

#### G2 — A repeated or empty tool-call ID ends the turn · High for such providers · [P ran] [C]

`core/storage/schema.ts:37`: `tool_calls(id TEXT PRIMARY KEY, …)`. The ID comes from the provider and
is unique per workbench, not per session. Two passes reproduced it separately with a fake server:

- The ID `call_0` in two steps of one turn: the second step ends with `INTERNAL`.
- The ID `functions.read:0` works in the first session and fails in a second session of the same
  workbench.
- No ID at all is stored as `""`; the next session fails.

The user sees "An internal application error occurred. Retry.", and Retry fails again. Servers that
number calls per reply do this. LM Studio returned random 32-character IDs in the live test, and
ChatGPT returned IDs of the form `call_<32 hex digits>|fc_<50 hex digits>`, so neither is affected.
Whether the Moonshot and Kimi presets are was not checked.
Fix: when a reply's call ID is empty or already used, replace it with one of VERA's own before use.

#### G3 — Invalid or cut tool-call JSON is executed · High · [P ran]

`core/llm/providers.ts:923-975`; the only check afterwards is the schema (`core/agent/runtime.ts:737`).
Probe of the pass against a fake server: the raw arguments
`{"path":"a.c","content":"printf("hi");"}` arrive as `content: "printf("`; arguments cut in the middle
of `content`, with the finish reason `tool_calls`, are taken as complete. A `write` or `edit` with
shortened content passes validation, and Auto-edit writes it.
Fix: keep the raw argument text per call; when `JSON.parse` fails at the end of the reply, answer
"Not executed: the arguments were not valid JSON".

#### G4 — Chat import fails on U+2028 and U+2029 · Medium · [P ran]

`main/chat-import-source.ts:150, 310` read the chat file with `readline`, which also splits lines at
U+2028 and U+2029; `JSON.stringify` writes both raw. One record becomes two invalid ones. The pass ran
the import code over the local chat histories of this machine: 69 chats, 68 imported, one failed with
"invalid chat record"; that file holds 27 and 17 of the two characters. The user sees "failed" with no
reason, every time. Fix: split on `\n` only.

#### G5 — The cause of an internal error is not logged · Medium · [L] [C]

- `core/agent/runtime.ts:217`: `String(error)` on an error object that is not an `Error` gives
  "[object Object]". Seen in the log during G1.
- `core/sessions/service.ts:2624`: `processing = next.catch(() => { failed = true; … })` drops the
  exception. In the probes of G2 the SQLite error appeared nowhere.

Fix: log the code and message key of a VERA error, and log the caught error in the second place.

#### G6 to G12 — Other bugs

| ID | Finding | Severity | Status |
|---|---|---|---|
| G6 | `edit` gives inserted lines the wrong ending in two cases: in a pure CRLF file, an `oldString` that starts with a line break yields a bare LF; in an LF file with one CRLF line, a two-line replacement yields one CRLF. Untouched lines are kept (seen in the app: a one-line edit in a mixed file kept every byte) (`core/tools/changes.ts:190-207`) | Medium | P ran |
| G7 | B8 incomplete: headless `run` and `chat --provider custom` without limit flags still reserve 4,096 output tokens (`cli/session-host.ts:205-215`) | Medium | P ran |
| G8 | Every indexing pass reads and hashes again each document that needs OCR, failed or is binary: the size-and-time shortcut requires the status `indexed` (`core/knowledge/ingest.ts:790-799`) | Medium | P |
| G9 | The daily log has no size limit and one repeated entry fills it. Seen: 706 `docs.index.failed` entries and 177 KB after two hours with twelve documents, in a checkout without the embedding model files (`main/logger.ts`). Fix: count an identical consecutive entry | Low | L |
| G10 | B7 partial: the quit budget is about 120 s in the worst case, and closing workbenches waits in the same queue as a hung session close (`main/shutdown.ts:15-23`, `main/workbench-runtimes.ts:164-172`) | Low | P |
| G11 | Notification bookkeeping grows all day on Windows: an unclicked notification is never released, and the `seen` set is never pruned (`main/session-notifications.ts:34, 67-75, 168-170`) | Low | P |
| G12 | Usage of a stopped or timed-out reply is not counted (`core/sessions/timed-gateway.ts:65-73`) | Low | P |

#### G13 — A model change counts the history at two bytes per token · Medium · [L] [C]

`core/agent/compaction.ts:194-198`: `scale()` uses the session's measured ratio only when it belongs
to the current model; otherwise it returns the cold ratio 0.5. `core/sessions/service.ts:1922` loads
the ratio stored for a model only into a fresh session. After a model change inside a session the
history is therefore counted at two bytes per token until the first reply, although the new model has
a stored ratio of its own.

Seen in the app: a session of seven turns with `GPT-6.2-Sol` counted 29,931 tokens. I changed the
model to the local one (stored ratio 0.24, input budget 74,816) and sent one question. Compaction
started before the request, took 17 s and replaced 54 messages with a summary; the meter event
showed 53,954 tokens for the same history. With the stored ratio the history counts about 38,000
tokens (my estimate from these figures), below the trigger of 59,853. The summary is permanent: back
on `GPT-6.2-Sol`, with an input budget of 458,616 tokens, the session continued from 9,605 tokens.
Both replies after the changes were correct.

Fix: on a model change, load the stored ratio of the new model as for a fresh session (`eligible` in
`contextGateway`).

### 3.5 Performance

| ID | Finding | Status |
|---|---|---|
| V1 | The cost of a model step grows with the session. Probe with a fake model that answers at once, 400 turns of one `read` and a reply: 25 ms per turn at the start, 169 ms at turn 200, 453 ms at turn 400 (1,600 messages). Causes read in the code: the history is cloned twice per step (`core/agent/runtime.ts:457, 463`), masked and serialised four times (`core/sessions/compaction.ts:278, 284`, `runtime.ts:496`, `core/sessions/service.ts:2376`), and copied for every `tool.done` (`service.ts:2610`; D2 incomplete) | P ran |
| V2 | Opening a session copies the whole settings object once per masked string: 19,002 copies and 313 ms for a 2,500-item session, against 6 ms. `session.list`, polled every 2 s, uses the same path. Fix: decide masking once per call (`main/index.ts:502-510`) | P ran |
| V3 | A long code block is highlighted again in full on every streamed frame: 17.6 ms per frame at 400 lines, 79.3 ms at 2,000, against 2.3 and 9.0 ms without highlighting. Fix: no highlighting while the message streams; `message.done` renders it once with colours (`renderer/components/session/transcript.tsx:673-675`, `markdown.tsx:322`). **Not visible in the app at this size:** a 681-line block streamed by `GPT-6.2-Sol` at about 7 lines per second kept 60 frames per second, and the longest frame was 33 ms. Low priority | P ran, L |
| V4 | Each `web_read` window fetches the whole page again, up to 4,000,000 characters, to return at most 16,000 (`core/web/exa.ts:108-114`, `core/web/tavily.ts:78`) | P |
| V5 | Still open from 2026-12-18: P5 (context reduction measures the whole request per tool result) and P8 (a ResizeObserver per keystroke, `composer.tsx:159-179`) | P |

Measured in the live test: turns with one to six tool calls took 20–35 s with the local model, almost
all of it model time. The turn that crossed the context limit took 122 s, including one compaction.
Stop settled in 2.6 s.

### 3.6 Dead code

Found by text search in the passes [P]; tests do not count as use. Every item was already listed on
2026-12-18 and is still present, unless marked new.

- `ToolRegistry.specs()` and the `TOOL_RESULT_CAP` re-export (`core/tools/registry.ts:166, 28`);
  `ReadFingerprint.mtimeMs` (`core/tools/context.ts:28`); the `_now` parameter of `buildContext`
  (`core/agent/runtime.ts:92`).
- `SessionService.delegationParent`, `listDelegated`, `inspectDelegated`, `waitCompaction`
  (`core/sessions/service.ts:929, 949, 955, 2963`); `DocumentsRepository.replaceChunks`; type
  `ModelLimit` (`shared/providers.ts:108`); the function-form filter of `KeywordSearch.search`.
- `ProgramRunner.run()` (`core/plugins/runner.ts:1467`), the exported `volumeKeys` (`runner.ts:376`),
  `invocation` at `core/plugins/command-tools.ts:81` and the comment at `:17`.
- IPC channels with no caller in the renderer or the CLI: `skills.toggle`, `plugins.toggle`,
  `docs.read`, `docs.volume`, `indexer.status`.
- All twelve CSS classes of the 2026-12-18 list are still in `renderer/styles.css`.
- New: the `listed.length >= LISTED` branch of `list` cannot be reached (`core/tools/list.ts:10, 87`);
  the `stream` parameter of `validUtf8` has no caller (`core/tools/binary.ts:6`); the guard at
  `core/tools/changes.ts:213` cannot fire; the `tool.update` event has no emitter.
- No new unused IPC channel (218 searched); all four locale files hold the same 2,041 keys and every
  key is used.

### 3.7 Hosted model pass (`GPT-6.2-Sol`)

One session in the test workbench, permission mode Ask, default settings.

| Turn | Request | Time | Tool calls | Result |
|---|---|---|---|---|
| 1 | Two reads, two globs, a line with angle brackets | 11.7 s | 5 (`discover_tools`, two `read`, two `glob`) | Correct on the file content; M1 and U1 seen |
| 2 | Three scripts, two with a 6 s timeout | 28.0 s | 3, each approved | S1, S2 and S3 seen |
| 3 | "Write one fenced C code block of about 700 lines" | stopped at 40 s | 10: three `list`, three `read`, `discover_tools`, three `web_search` | First reply text after 33 s. Stop settled in 0.3 s and the partial text stayed. U24 seen |
| 4 | The same, "without calling any tool" | 103 s | 0 | 681 lines; first code after 10 s; no frame over 33 ms |
| 5 | `view_image` on a screenshot | 9.9 s | 2 | Read the text of the image correctly |
| 6 | A second question about that image | 3.5 s | 0 | M8 seen |
| 7 | An edit of two lines | 14.4 s | 5, one approval | Diff card correct; the file changed exactly, line endings kept |
| 8 | Local model: a question about the edit | 22.0 s | 2 | Correct; G13 seen |
| 9 | `GPT-6.2-Sol` again: run a script | 15.3 s | 3 | Correct; exit code 3 reported |
| 10 | A 40 s command, with a second message queued while it ran | 53.7 s | 3 | The queued message was delivered after the command and answered in the same turn |

Other observations:

- Context: window 500,000, output reserve 16,384, safety margin 25,000. The meter read 6% after
  seven turns (29,931 tokens). The estimate and the provider's count were close: 29,655 estimated
  against 26,545 reported for one request.
- Web access is on by default (Exa, anonymous). In turn 3 the model searched `st.com` three times for
  a request to write code; each result added 5,000 to 9,300 characters. The user saw "Operations: 10"
  for 33 s before the first text. No defect, and no fix proposed.
- The sign-in completed as soon as the browser confirmed it; the provider page then showed the nine
  ChatGPT models and "Token expires at … ; it renews automatically", one hour ahead.

Not covered with the hosted model: token renewal after the hour, rate limits, a context near the
window, the other ChatGPT models, and the effect of the reasoning levels.

## 4. State of the earlier fixes

| Fix | State | See |
|---|---|---|
| H2 (LM Studio loaded context) | Works for a large context: the meter read 5% after the first turn [L]. **New defect** for a small one | G1, U8 |
| H1 (wide output) | Works: a three-column listing arrived complete [L]. **Side effects** | S1, S2, S4, S5 |
| K8 (redraws) | No effect for stdout under PowerShell; not applied to `terminal_read` | S2, S7 |
| F2 (chat links) | Incomplete | U3 |
| F1 (queued message on Stop) | Works in the shown session [L]; incomplete from the sidebar | U4 |
| F9 (chat import of a chat in progress) | Works [P]; a different cause still fails the import | G4 |
| H4 (file tool limits) | Fixed and probed: over-long line continuation (`nextColumn`, also seen in the app), grep counts, `capToolResult`, mixed-ending match, diff budget, cp1252 in `read`, `edit` and `write`. Incomplete: cp1252 in `grep`, `list` below the top level | M6, M12 |
| H5 (terminal wrap marks) | Works: a command of about 150 characters, typed in a panel about 33 columns wide, was read back in one line [L]. Incomplete for Git Bash with one-write input | S12 |
| F5 (running command card) | Works: "Running for 8 s" and the last six lines [L] | — |
| B8 (output default) | Incomplete in the CLI | G7 |
| B7 (quit budget) | Partial | G10 |
| K1 (syntax error) | Exit code fixed; wrapper text still in the message | S10 |
| B6, B1, B3, B4, P2 | Confirmed fixed in the code [P] | — |

## 5. Tests at HEAD

Biome on `05_Software` reports no error (2 warnings, 120 notes). `tsc -b` and the i18n check pass.
The help, release-note and plugin-catalogue checks were not run.

`vitest run --project "!plugins"`, run twice with the same result: 4,734 passed, 15 failed,
45 skipped.

| Failures | Cause |
|---|---|
| 14, in `document-hosts`, `document-cli`, `eval-compaction`, `eval-grounding`, `eval-retrieval-layout`, `eval-safety`, `eval-smoke`, `packaging` and `knowledge/embedding` | The embedding model files are not in this checkout (`npm run prepare:model` was not run). Environment, as in the earlier reviews. |
| 1, `core/sessions/service.test.ts` "keeps the creation-time next-step preference and saves suggestions outside the reply text" | **T2, a timing-dependent test.** It failed in both full runs and passed three times when run alone. It creates two empty sessions and expects `create(null, "ask", true)` to return the newer one; in the failing runs both IDs carry the same millisecond. The 2026-12-18 report saw it fail once. Which of two empty sessions "New session" reuses does not matter to the user; the test needs sessions with different creation times. |

T1 of the 2026-12-18 report (`tests/integration/cli.test.ts`) passes.

## 6. Verified as working

Seen in the app:

- A file with `ă ț µ Ω ✓` read through `read`; `10 µF, țintă ✓, 日本語, emoji 🚀` from a Node script
  through `run_command`; exit codes 3, 2 and 1 reported correctly.
- A 280,000-character output was cut to head and tail at whole lines; the marker's count was exact
  (268,100 characters omitted) and the log path was given.
- `read` of a 6,000-line file returned 560 lines and `nextOffset: 561`; four more pages were
  continuous. `read` of a file with one 377,893-character line returned `lineClipped: true` with
  `nextColumn`. A UTF-16 file was read as text.
- `edit` in a file with mixed line endings changed one line and kept every other byte.
- A program that asks for input got end-of-file at once and exited; it did not hang.
- Context compaction: the session was compacted inside the turn that crossed the input budget, and
  the model still answered a question about the first line of the file correctly.
- Stop during a 40-second command: the queued message came back into the message box.
- `terminal_read` needs the "Allow agent to read this terminal" switch; with it, the text was clean.
- The LM Studio connection test found 12 models; an unreachable address gave a clear message after
  10 s.
- With `GPT-6.2-Sol`: the ChatGPT sign-in and model list; an edit with approval; `view_image`; Stop
  during a stream (0.3 s, partial text kept); a message queued during a command, delivered in the same
  turn; a model change to the local model and back inside one session, with correct answers after
  each change; smooth rendering of a 681-line streamed code block.

Checked by the passes in isolation [P]: stream parsing of split and interleaved tool calls; error
mapping for 401, 403, 413, 429 and context overflow; Stop closes the model connection in 8 ms;
masking with secrets split across 20,000 random chunk boundaries; exit codes of `.cmd` and `.ps1`
shims; `program_output` over nine reads without loss or repetition; per-session state in the
renderer (drafts, attachments, next-turn model); the ChatGPT token refresh under the credential lock;
watchers and caches bounded.

## 7. Not done

- With `GPT-6.2-Sol`: only the ten turns of section 3.7. G1, U2, the terminal read, transcript search
  and context compaction under load were seen with the local model only.
- LM Studio at `192.168.1.13` did not answer; the local instance was used.
- Items marked [P] were not repeated by me.
- The renderer pass did not cover `components/documents/**`, the Git review view, Import chats,
  memory notes, the Settings pages and provider editors, or the plugins interface: its two sub-passes
  for them stopped at a usage limit. The fixes claimed in those files are unverified.
- Not tested live: document search and citations (the embedding model files are not in this checkout,
  so every document of the test workbench showed "Indexing finished with exceptions"), plugins, the
  CLI and the terminal chat, Bypass mode, the Git comparison view, memory, quit time, Linux.
- FullLanguage mode and PowerShell 7 are not available on this machine.
- The fix proposed for S1, S2, S4 and S5 was run by the pass without the trim of padded lines.

## 8. Left on the machine by the test

- The test profile, three test folders (one with a small Git repository) and the probe scripts of the
  passes are in the session scratch folder under the user's temporary directory (about 676 MB).
- Eleven `vera-probe-*` folders dated 2026-12-19 are in the user's temporary directory.
- LM Studio: `qwen/qwen4-35b-a3b` was unloaded and loaded twice for G1. It is loaded again with a
  context of 96,000, as before the test, but without the idle time limit it had ("60m / 1h").
- **The test profile is signed in to ChatGPT.** Its credentials file in the scratch folder holds the
  token, encrypted for this Windows user. Sign out from Settings → Providers of a VERA started with
  that profile, or delete the profile folder. The ten turns used the subscription: about 0.4 million
  input tokens, counted over all model steps, and about 8,000 output tokens.
- Nothing was written to the real VERA profile; one pass read the size and entry counts of its log.
- In the repository only this report and the rebuilt, git-ignored `out` folder changed. Nothing was
  committed or pushed.

## 9. Fix status (2026-12-19, on `master`, not committed)

The fixes were made directly on `master`, without AEGIS. After each fix only its targeted tests ran,
not the full suite; `tsc -b` and `biome check` passed on every changed file. Nothing is committed.

### Fixed

| ID | Fix | Verified by |
|---|---|---|
| G1, U1, S1, M1, G2, M2, G3, M3, S2, S3, U2, G4, U3, G5, M8 | Items 1 to 14 and 16 of section 2 | Targeted tests |
| S4, S5 | Same wrapper ending as S1 and S2: `mode con cols=4096`, `\| Out-Default`, trailing padding trimmed per line across chunks (`run-output.ts` `LineEndTrimmer`) | Tests |
| M2 (regression) | The stub's long note exceeded the budget; it is now one `marker` sentence | Service test |
| M4, M5 | `read` of a single-byte file classed binary says to use `asText`; `edit` and `write` refuse a file with NUL bytes, and ask for an `asText` read for one without | Tests |
| M6, M7 | `grep` decodes non-UTF-8 files as cp1252; a match in a long line returns a window with `column` and `lineChars` | Tests |
| M9 | New Workbench says when the instructions exceed the pinned limit | Renderer test |
| M10, M11, S6, S7 | `terminal_read`: text after a clear only, redraws collapsed, LF endings, `truncated` only when text was dropped, the single shared terminal is used when no ID is given; description updated | Tests |
| M13 | A cut `glob` list returns `found` and a note (the 5,000 cap is named) | Test |
| M15 | A model without image input is told the image is not shown | Tests |
| G6 | `edit` gives inserted lines the ending of the place they go | Tests |
| G7 | Headless `run` and `chat --provider custom` reserve the output of a new connection | **Type check only**: the CLI test project cannot resolve `@vera/core/replay` |
| G8 | A document that needs OCR, failed or is binary is not read again in the same open until its size or time changes; a failure is still tried once per open and after a settings change | Tests |
| G9 | An entry identical to the one before it is counted (`log.repeated`), not written again | Test |
| G10 | At exit the workbench close no longer waits behind a hung session close | Test |
| G11 | At most 100 live notifications and 2,000 alerted events are kept | Test |
| G12 | A stopped or timed-out reply waits up to 0.5 s for the provider's reply so far, which carries its usage | Test |
| U4 | Stop from the sidebar puts the queued text of a session that is not shown back in its composer | Renderer test |
| U5 | A turn that ends in an error withdraws the messages still waiting, as Stop does | Service test |
| U6 | Transcript search marks the word itself (CSS highlight) and scrolls to it | Renderer test with a stand-in highlight registry; **not seen in the app** |
| U7 | New Workbench starts empty after a workbench created from Open Workbench's folder | Renderer test |
| U9 | Provider discovery names the endpoint it cannot reach | Test |
| U10 | A database from another VERA build and a locked database have their own messages (four languages) | Tests, one with a real exclusive lock |
| U11 (part) | A failed write of the credentials file has its own message | Test |
| U12 | A read-only file says "The file is read-only. Make it writable…" | Windows-only test |
| U21 | The start-up failure dialog shows the cleaned error message | Type check only |
| U22 | Headless `run` in a folder that is not a workbench adds a plain sentence after the JSON event | **Type check only** (CLI entry) |
| U23 | Singular forms for "1 image" and "1 searchable document" in four languages; "Interrupted." is translated in the tool row | Locale and renderer tests |
| U24 | The prompt says to put citations around a code block, never inside it | Prompt snapshots updated |
| S11 | `NODE_EXTRA_CA_CERTS` stays in commands and terminals | Test |

Second round (same day, same rules):

| ID | Fix | Verified by |
|---|---|---|
| M12 | Folders of one level share the `list` budget, so a sibling is never shown empty; the note names the folders not listed in full; links and junctions appear as `type: "link"` and are not followed | Test |
| M14 | `read` names the encoding it decoded and takes an optional `encoding`; `edit` and `write` keep the encoding the file was read in (single-byte and UTF-16 with its BOM) and refuse a character it cannot hold instead of writing UTF-8; multi-byte encodings stay read-only | Tests |
| M16 | `<think>…</think>` in the reply text of an OpenAI-compatible model goes to the reasoning channel, also when split across chunks or never closed | Tests |
| M17 | `list` and `grep` descriptions name every result field; `maxResults` stays at 2,000 because the app setting can be raised to 2,000, and the description says the setting caps it | Test |
| M18 | `glob` is in the starter list; after `discover_tools` the session keeps the wider offer for later turns | Service test |
| S8 | A polled background run returns the line being redrawn as `partial`, and `until` also matches it | Tests |
| S9 | A PowerShell run that ends with exit code 1 and no output gets a note that the last statement failed silently; the exit code is PowerShell's and unchanged | Test |
| S10 | Error records no longer quote the wrapper (`$MyInvocation = $null`, wrapper position lines dropped by `LineEndTrimmer`) | Tests, live probe; not for pwsh on Linux/macOS |
| S13 | `terminal_read` shows the block text in place of the encoded `Invoke-Expression` line. **The panel still shows the encoded line** | Test |
| S14 | The agent's copy of a terminal drops what a full-screen program drew once it leaves the alternate screen | Test |
| S15 | The prompt marker is built from character codes at run time, so printing the prompt function cannot fake it | Test, live probe |
| U11 (rest) | A saved key that cannot be read is flagged, and the Providers, Web access, parts search and plugin credential screens say "The saved key could not be decrypted on this computer. Enter it again." | Tests |
| U13 | A file dropped anywhere on the conversation is attached | Renderer test |
| U14, U15 | The paged model list no longer scrolls inside its own box; number fields fit seven digits | Layout only, **not seen in the app** |
| U16 | The transcript stays at its end when the right panel opens | Renderer test; **not seen in the app** |
| U17 | One 80 px threshold for following the stream and for the Latest button | Renderer test |
| U18 | Tooltips for cut session titles and for disabled Rename, Archive, Delete and Run; "Exported" clears after 5 s | Renderer tests |
| U19 | A locked file says it is locked by another program; a name with characters Windows forbids names them | Tests |
| U20 | Model not found, no model loaded, model loading and exhausted quota have their own messages (four languages); an unknown finish reason such as `eos_token` ends the reply normally | Tests |
| F2 (rest) | A link to a workbench file the viewer can show opens in VERA's viewer | Renderer test |
| G13 | A model change in a session counts with the ratio saved for the new model. REQ-NFR-4721c12f (requirement, verification and `.agentic/specs/REQ-NFR-4721c12f.md`) was updated to match | Tests (two new, one updated) |
| V1 | One history copy per model step, no second measurement when nothing changed, no transcript copy per `tool.done`: turn 400 of the probe 274 → 208 ms, 400 turns 49.9 → 34.1 s (machine under load). The cost still grows with the session | Tests, probe |
| V2 | Session masking is decided once per call | Test (output identical, settings read once) |
| V3 | Code is highlighted once the reply is done, not on every streamed frame | Renderer test |
| V4 | `web_read` keeps the last 4 pages for 10 minutes, so later windows do not fetch again | Tests |
| V5 | Context reduction measures the request twice at most (400 results: 873 → 16 ms, same result); one composer resize observer | Tests |

The starter tools grew (`glob` added, longer `read`, `list` and `grep` descriptions), so three tests
sized at the edge of their window were widened: `compaction-durable.test.ts` and
`compaction-advanced.test.ts` from 60,000 to 64,000 tokens, and the BMP/TIFF case of
`view-image.test.ts` from 32,768 to 36,000. For a 32K model the starter tools now take a little more
of the budget.

**Dead code (3.6).** Only items that no test, script or end-to-end spec references were removed:
`ModelLimit`, `invocation` and its stale comment in `command-tools.ts`, the unreachable
`listed.length >= LISTED` branch of `list`, the `stream` parameter of `validUtf8`, and the twelve CSS
classes. Kept because tests use them: `ToolRegistry.specs()`, `TOOL_RESULT_CAP`,
`ReadFingerprint.mtimeMs`, `_now` of `buildContext`, `waitCompaction`, `listDelegated`,
`inspectDelegated`, `delegationParent`, the function filter of `KeywordSearch.search`,
`ProgramRunner.run()`, `volumeKeys`, and the IPC channels `skills.toggle`, `plugins.toggle`,
`docs.read`, `docs.volume`, `indexer.status` (mock and Playwright specs). Kept for other reasons:
`replaceChunks` (retrieval evaluation script), the guard in `changes.ts` (now reached by the M14 fix),
and the `tool.update` event (renderer and replay handle it).

### No change

| ID | Why |
|---|---|
| U8 | The failure came from G1. With G1 fixed, the first message after a reload works; it only budgets with the old, smaller context until the background read brings the new one |
| S12 | Not reproduced: Git Bash through ConPTY echoed a one-write command as one clean line at 33, 50 and 80 columns |

### Not done

- The full test suite has not run on this state. The 51 changed test files ran together: 1,115
  passed, 7 skipped, 1 failed (the `view-image` case above; after widening its window its two image
  test files pass, 24 tests). `tsc -b` exits 0 and `biome check` is clean on the 136 changed files.
- Not seen in the running app: U6, U14, U15, U16 (layout and scrolling).

### Tests outside these fixes

- `service.test.ts` "keeps the creation-time next-step preference…" fails at random: two sessions
  created in the same millisecond get ULIDs whose order depends on the random part.
- `embedding.test.ts` "runs local CPU batches…" fails in this checkout: the embedding model files are
  missing (`npm run prepare:model`).
- `runs-tab.test.ts` "follows live output only while the view is at its end" failed once under load
  (897 instead of 900) and passed twice alone.
- `tests/plugins/wireshark-tshark.test.ts` "reconciles typed offline traffic statistics…" fails at HEAD
  as well (checked in a clean copy of HEAD): it asks for `response_timing` with `protocol: "quic"`,
  which the shared schema does not allow (`dns`, `http`). Plugin scope, not changed.
