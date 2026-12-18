# VERA 0.14.0 — Application Review (second pass)

Date: 2026-12-18
Commit reviewed: `a7557b5c` (master, clean tree)
Scope: the application only — `05_Software/src` (`libraries/shared`, `libraries/core`, `apps/desktop`,
`apps/cli`). The official plugin packages in `05_Software/plugins` are out of scope; the plugin system
in core is included.

This pass follows the review of 2026-12-16 (`2026-12-16_VERA_Application_Review.md`) and the fixes of
commit `b8a258d8`. It looked for regressions of those fixes, reviewed the features added since
(workbench memory, local chat links, next-turn settings, Git changes view), and repeated the live test.
Findings of the first review are not repeated unless a fix is incomplete.

Rule kept for every suggestion: no new confirmation, validation or pre-flight check. Each fix is a
default, a message, a marker, or what is kept.

## 1. Method and coverage

| Pass | What was done |
|---|---|
| Build and checks | HEAD built with Node 24.21.0 and Electron 44.11.4. Lint, `tsc -b` and the i18n check pass. Unit and integration tests: 4,641 pass, 18 fail (section 4). |
| Live test, hosted model | The built app ran with an isolated profile, driven through Playwright. ChatGPT subscription, `GPT-6.2-Sol`, about 12 turns: command capture, file tools, edit and write, Stop, queued message, shared terminal, memory, chat links. Stored tool results were read from the workbench database to see what the model received. |
| Live test, local model | LM Studio, `qwen/qwen4-35b-a3b`, four turns: search in git-ignored files and the command capture edge cases of section 3.2. LM Studio answered on this machine (`127.0.0.1:1234`); the address `192.168.1.13` did not answer. |
| Code reading | Six parallel passes: agent loop and tools, model layer and sessions, renderer, main process, CLI and plugin system, command and terminal capture. The passes also ran probes in isolation. |
| Verification | I repeated the findings listed under "What to fix first" myself, live or in the code, and a sample of the others. |

Status tags:

- **[L]** seen by me in the running app.
- **[X]** reproduced by me by running code in isolation.
- **[C]** confirmed by me in the code.
- **[P]** found by a review pass, which ran or read the code; not repeated by me. Check the named
  lines before acting.

Severity: **High** = wrong or lost results, or a dead end; **Medium** = a visible stumble or a real
slowdown; **Low** = polish.

Path shorthands: `core/` = `05_Software/src/libraries/core/src/`, `shared/` =
`05_Software/src/libraries/shared/src/`, `main/` = `05_Software/src/apps/desktop/src/main/`,
`renderer/` = `05_Software/src/apps/desktop/src/renderer/`, `cli/` = `05_Software/src/apps/cli/src/`.

## 2. What to fix first

| # | Finding | Severity | Status | Size of fix |
|---|---|---|---|---|
| 1 | H1 — PowerShell formats command output for a 120-column console: columns are dropped and values cut with `...`, with `truncated: false` | High | L, X | One line in the wrapper |
| 2 | K1 — A command with a syntax error returns `exitCode: 0` | High | L | Two lines in the wrapper |
| 3 | K2 — Text piped into a native program starts with a byte-order mark (regression of the A1 fix) | High | L | One line (FullLanguage); a prompt sentence otherwise |
| 4 | H2 — LM Studio context window is saved from the model's maximum, not from what the server loads (1,048,576 saved, 96,000 loaded) | High | L, C | Small |
| 5 | H3 — `grep` and `glob` skip git-ignored files without saying so; the model answered "no file defines it" | High | L, C | Small |
| 6 | F1 — A queued message disappears when the user presses Stop | High | L, C | Small |
| 7 | F2 — Chat file links: identifiers, voltages, IP addresses and version numbers become links; `file:line` does not | High | L | Small |
| 8 | B1 — Git inline comparison fails when a modified file has LF endings and `core.autocrlf=true` (regression of the C10 fix) | High | X, C | One setting |
| 9 | K3 — `run_command` runs in `C:\Windows` when the workbench is on a network path (regression of the A1 fix) | High | P | Small |
| 10 | K4 — Python output with non-ASCII characters fails in `run_command` | Medium | L | One variable |
| 11 | F3 — With memory on, the model is not told memory exists; it edited a project file instead | Medium | L, C | One prompt line |
| 12 | F5 — A running command shows no output and no elapsed time on its card | Medium | L | Medium |
| 13 | F6 — Focus is lost after Approve, Deny, Save note, session selection and Stop through the dialog | Medium | L | Small |
| 14 | T1 — One integration test fails since the C17 fix | Medium | X | Small |

Items 1, 2, 3, 9 and 10 are all in the `run_command` wrapper (`core/plugins/shell.ts`,
`core/plugins/command-tools.ts`) and can be done as one change.

## 3. Findings

### 3.1 Hidden truncation

#### H1 — Cmdlet output is fitted to a 120-column console · High · [L] [X]

`core/plugins/shell.ts` (`shellArguments`) ends the wrapper with `| Out-Default`, in both the
ConstrainedLanguage and the FullLanguage branch. With stdout piped, PowerShell formats tables for a
buffer 120 columns wide (`$Host.UI.RawUI.BufferSize.Width` returned 120 in the app).

Seen in the app, command `Get-ChildItem -Recurse -File | Select-Object FullName, Length, LastWriteTime`:
the result held only the `FullName` column, long paths ended in `...`, and the result said
`exitCode: 0, truncated: false`. `Length` and `LastWriteTime` were not there at all. In a shorter folder
the third column read `12/18/2026 12:...`. Error records are wrapped the same way, inside words
(`ItemNotFoundEx` / `ception`).

Fix: `| Out-String -Stream -Width 500 | ForEach-Object { $_.TrimEnd() }` in place of `| Out-Default`.

| Checked | Result |
|---|---|
| All three columns, under ConstrainedLanguage, Windows PowerShell 5.1 | Complete [X] |
| Native program output | Identical [P] |
| Output of a long-running command still arrives while it runs | Yes [P] |
| Exit codes 0, 1, 3, 4, 5, 7, including a table followed by `exit 5` | Unchanged [P] |
| Padding | Without `TrimEnd`, built-in views are padded to the full width (a 3-file listing grew from 644 to 2,549 characters). With it, 338 characters. Today's output is itself 47% trailing spaces [P] |
| Side effect | With `2>&1`, native stderr lines arrive on stdout; the exit code is the same [P] |
| FullLanguage mode, PowerShell 7 | Not run: neither is available on this machine |

#### H2 — LM Studio context window comes from the model's maximum · High · [L] [C]

`renderer/components/lmstudio-editor.tsx:17` and `cli/terminal-provider-editor.ts:29`:
`loadedContextWindow ?? maxContextWindow ?? 32768`. When the model is not loaded at setup, the saved
value is the architecture maximum. The value is never read again.

Seen in the app twice: the dialog saved 1,048,576 tokens for `qwen/qwen4-35b-a3b`; LM Studio then
loaded the model on the first request and reported `context_length: 96000`. The context meter read 0%.
VERA therefore budgets and compacts for a window eleven times larger than the real one.

Not tested: what the server does when the request passes 96,000 tokens (error or silent cut).

Fix: read the loaded context length from the discovery call VERA already has and use the smaller
value; when the model is not loaded, do not take the maximum as the default.

Related, [L]: the "Context window" field is too narrow for seven digits; `1048576` is shown cut.

#### H3 — `grep` and `glob` hide git-ignored files silently · High · [L] [C]

`core/tools/discovery.ts:73-85` removes what `.gitignore` names from a workbench search. Neither tool
description says so (`core/tools/grep.ts:33`, `core/tools/glob.ts:13`).

Seen in the app, with `build/`, `sdkconfig` and `*.map` in `.gitignore`:

| Call | Result the model received |
|---|---|
| `grep GENERATED_MARKER` (defined in `build/sdkconfig.h`) | `{"matches":[],"truncated":false,"skippedFiles":1}` |
| `grep CONFIG_UART_BAUD` (set in `sdkconfig`) | The same |
| `glob *.map` (`firmware.map` exists) | `{"paths":[],"truncated":false}` |
| `read sdkconfig` | The file, correctly |

The model answered: "no file defines it … one file was skipped as too large/binary" and "No .map file
exists". Both are wrong, and `skippedFiles: 1` (an unrelated large file) made it name a false cause.

The filter is intended and a test pins it; the silence is the defect. For an embedded project this
covers generated headers, `sdkconfig` and map files. Fix: one sentence in both descriptions and a count
of ignored files in the result, with a hint to name the folder in `path`.

#### H4 — Other limits the model does not see

| Finding | Severity | Status | Where |
|---|---|---|---|
| `list` cuts depth-first: one folder with 700 files hides every other top-level folder | Medium | C | `core/tools/list.ts:28-73` |
| `capToolResult` empties an array it cannot shrink: one very long grep match returns `{"matches":[]}` | Medium | P | `core/tools/result-bounds.ts:178-232` |
| The default of 500 grep matches never fits; the result does not say how many were dropped | Medium | P | `core/tools/grep-worker.ts:160-167` |
| `edit` fails across mixed CRLF and LF lines with "oldString was not found" | Medium | P | `core/tools/changes.ts:190-203` |
| The rest of an over-long line cannot be read: `lineClipped: true` and no way to continue. Seen with a 226,900-character JSON line | Low | L | `core/tools/read-window.ts:103-116` |
| `write` and `edit` refuse UTF-16 files, which Windows PowerShell 5.1 `>` produces | Low | P | `core/tools/changes.ts:159-160` |
| cp1252 files are decoded as Latin-1: `€` and curly quotes arrive as control characters | Low | C | `core/tools/read-window.ts:81` |
| A short text file with more than 10% non-ASCII bytes (any Cyrillic or Greek single-byte file) is reported as binary. Seen with a 17-byte Latin-1 file. The viewer offers "Show as text"; the `read` tool does not | Low | L | `core/tools/binary.ts` |
| `edit` reports `added: 0, removed: 0` when the diff time budget runs out | Low | P | `core/tools/changes.ts:213-221` |
| On an output-limit stop every tool call of the reply is told it was cut, including complete ones | Low | C | `core/agent/runtime.ts:672-680` |
| Tool details cut a snippet at 2,000 characters with no marker | Low | P | `renderer/components/session/tool-details.tsx:271` |

#### H5 — The agent's copy of the terminal depends on the panel width · Low · [L]

`terminal_read` returned the typed command with wrap marks inside words:
`Write-Output 'T \rERMINAL-MARKER-7731'; Get-Content \r -Encoding UTF8 …`. At a 1,280-pixel window the
terminal panel is about 36 columns wide, so any command longer than that is broken this way. Program
output lines were intact. `main/terminals.ts:469-486` only strips escape sequences. This confirms the
item marked [R] in the first review.

#### H6 — Short credentials are not masked · Medium · [C]

`SECRET_MIN_LENGTH = 16` (`core/llm/scrub.ts:8`) is used by the desktop store and, since `b8a258d8`, by
the CLI. A credential shorter than 16 characters (many MQTT and Wi-Fi passwords) is not masked for the
model, on screen or in exports, and nothing tells the user. Suggested: a lower bound, or one line in the
credential editor saying that the value is too short to be masked.

### 3.2 Command and terminal capture

Files: `core/plugins/shell.ts`, `command-tools.ts`, `program-tools.ts`, `runner.ts`, `run-output.ts`,
and `main/terminals.ts`, `main/terminal-command-prompt.ts`.

#### K1 — A syntax error returns `exitCode: 0` · High · [L]

`shell.ts:204-211`: `$global:veraOk` starts as `$true`, and a parse error never reaches the line that
updates it.

Seen in the app, command `Write-Output 'a' ) }`: the result was `exitCode: 0`. The error text was in
`output`, and it quoted the wrapper's own source (`… | Out-Default } else { Invoke-Expression
$veraCommand | Out-D …`, "At line:2 char:297"), which the model cannot relate to its command.

Fix, run by the review pass over 12 cases under ConstrainedLanguage: start with `$null`, and after the
`Invoke-Expression` statement add
`$veraRan = $?; if ($null -eq $global:veraOk) { $global:veraOk = $veraRan }`. A syntax error then
gives 1; `return`, `exit 4`, a native exit 3 and `2>&1` are unchanged.

#### K2 — A pipe into a native program starts with a byte-order mark · High · [L]

`shell.ts:256`: the A1 fix runs `chcp 65001`, which also sets the input code page. Windows PowerShell
5.1 then writes U+FEFF at the start of what it pipes to a native program.

Seen in the app: `'{"a":1}' | node -e "…JSON.parse…"` failed with
`SyntaxError: Unexpected token '﻿'`, exit code 1. Any `… | python`, `… | jq` or `… | node` is affected.

| Mode | Fix |
|---|---|
| FullLanguage | Add `[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)` to that branch. Not run here |
| ConstrainedLanguage | No fix inside the shell. One sentence in the prompt's shell line: pass a file, not a pipe, to a native program |

Under ConstrainedLanguage, non-ASCII text is also still lost in such a pipe
(`Get-Content ro.txt \| findstr .` gives `Tensiune m?surat?`) [P].

#### K3 — A workbench on a network path runs commands in `C:\Windows` · High · [P]

`shell.ts:245-259`, `runner.ts:599-600`. Since the A1 fix PowerShell starts under `cmd.exe`, and
`cmd.exe` refuses a UNC working directory. The review pass ran `(Get-Location).Path` with the working
directory `\\localhost\c$\Windows\Temp`: the wrapped start printed "UNC paths are not supported.
Defaulting to Windows directory." and returned `C:\Windows`; a direct start returned the UNC path.

The path guard returns the real path (`core/workbench/path-guard.ts:302`), which should turn a mapped
network drive into its UNC path as well. That part is not reproduced: the mapped drives of this
machine are disconnected.

Fix, run by the pass under ConstrainedLanguage: start `cmd.exe` in `SystemRoot`, carry the approved
directory in a second environment variable and `Set-Location -LiteralPath` it in the bootstrap.

#### K4 — Python output with non-ASCII characters fails · Medium · [L]

Plugin programs get `PYTHONUTF8=1` (`runner.ts:434`); `run_command` does not
(`command-tools.ts:110`).

Seen in the app: `python p.py`, printing `10 µF, țintă ✓`, ended with
`UnicodeEncodeError: 'charmap' codec can't encode character '\u021b'` and exit code 1. Fix: put
`PYTHONUTF8: "1"` first in that environment, so a value set by the user still wins.

#### K5 — Other capture findings

| ID | Finding | Severity | Status | Where |
|---|---|---|---|---|
| K5 | Foreground `run_program` has no bounded stop: it awaits `run.done`, while `run_command` uses `waitForResult()`. An unconfirmed kill after Stop or a timeout leaves the turn "running" until the process exits. The C6 fix is incomplete | Medium | C | `program-tools.ts:677`, `command-tools.ts:127` |
| K6 | A timeout tells the model nothing useful. A requested timeout above the ceiling (600 s) is lowered silently, and the result is only `timedOut: true`. A child that reads the console (a password or host-key prompt) never gets end-of-file and waits for the whole timeout. Fix: on `timedOut`, one sentence with the applied limit, `background: true`, and that the program may have waited for input | Medium | P | `command-tools.ts:44-49`, `program-tools.ts:152-162, 430-444` |
| K7 | One keystroke while a command runs disables "Run in terminal" for that terminal for good: the state `unverified` has no way out. Answering `y` to a prompt, a Python REPL or a two-line paste is enough. Run then opens a new terminal each time, without the user's `cd` or virtual environment, up to the limit of 8. Fix: from `unverified`, an input that ends in a line break moves to `running`, so the next prompt marker proves readiness | Medium | C | `main/terminal-command-prompt.ts:66-86, 102-106` |
| K8 | Progress redraws (`\r`) and CRLF are kept as they are and use up the output budget: 400 redraws plus three result lines filled all 12,000 characters. Fix: in the decoder, turn `\r\n` into `\n` and drop text overwritten by a bare `\r` | Medium | P | `run-output.ts:69-74` |
| K9 | The whole-line start of a cut output (A4) exists in one of four places: `program_output`, `program_stop`, `terminal_read` and the Runs preview can start in the middle of a line | Low | P | `run-output.ts:99-115`, `main/terminals.ts:478`, `renderer/…/runs-tab.tsx:116` |
| K10 | The Runs preview and the log dialog can be empty when a log ends in one long line (minified JSON, a progress bar): everything up to the first line break of the window is dropped. Fix: the 4,096 bound already used in `terminals.ts:261` | Low | P | `runner.ts:1599` |
| K11 | "The log has all of them" is false when successful logs are not kept: the result text is built before the log is reduced to one line. Opt-in setting | Low | P | `runner.ts:862-863, 893-905` |
| K12 | The A1 fix covers only the PowerShell kind. Git Bash and Cmd still give `10 �F ?inta` for `10 µF țintă` (code page 437) | Low | P | `shell.ts:198-203, 240-241` |
| K13 | A failing cmdlet after a successful native command exits 0 (`cmd /c exit 0; Get-Item C:/nope`). The same rule keeps `git … 2>&1` at 0; no small fix found | Low | P | `shell.ts:204-211` |
| K14 | With "Mask stored secrets in program runs" on, a typed character that matches the first letter of a secret is held back in the terminal (`ls` shows `l`) and the frame loses its colours. Fix: hold a prefix only from about 4 characters | Low | P | `main/terminals.ts:290-324` |

### 3.3 Usage flow and interface

#### F1 — Stop removes a queued message · High · [L] [C]

`core/sessions/service.ts:2933-2947` records `message.withdrawn`; `shared/session-state.ts:493-500`
removes the item; no file in the renderer handles the event.

Seen in the app: a message sent while a command ran showed "Pending delivery". After Stop it was gone
from the transcript and the composer was empty. Fix: put the text back in the composer when it is
empty, or keep the item with a "Not sent" label.

#### F2 — Chat file links · High · [L]

`renderer/components/session/chat-file-links.ts:24-45, 63-67`. Seen in the app:

| Text in the reply | Result |
|---|---|
| `GPIOA.ODR`, `huart1.Init`, `192.168.1.10`, `3.14` (inline code) | Links. A click fails: "could not be opened: it is not in this workbench". |
| `.map`, `*.map` (inline code) | Links. |
| `3.3V/5.0V`, `9600/115.2k` (prose) | Links, same failure. |
| `5.1.26100.10068` (a version number) | Link. |
| `C:\Program Files\App\x.txt` | Links only `Files\App\x.txt`. |
| `src/main.c:5`, `src/config.h:3` | Not linked. |

The user's own messages are linked the same way. Fix: apply the prose rule (a slash or a known
document extension) to inline code, require the extension to start with a letter, refuse values with
spaces, and strip `:line` before the test.

Second point, [L]: a link to `src/main.c` opens Windows Explorer, and a link to `docs/notes.md` opens
the system default application. The citation chip next to it (`main.c L1–8`) opens VERA's viewer.
This is the documented behaviour of `session.localFile.open`, but two adjacent references to one file
behave differently and the link leaves VERA. Opening viewable files in the built-in viewer would match
the Files tree.

#### F3 — Memory is invisible to the model and hard to find for the user · Medium · [L] [C]

- Memory is off by default and its switch is under Edit workbench → Data & privacy, not under
  Agent and chat.
- With memory off, "Remember for this workbench: …" took 8 operations and ended with advice to edit
  the workbench instructions. Nothing mentioned memory.
- With memory on, the same request made `GPT-6.2-Sol` propose an edit of `docs/notes.md`. The system
  prompt has no memory rule and `memory_search` / `memory_save` are not starter tools
  (`core/agent/tool-offers.ts:5-14`, `core/agent/prompt.ts:51-69`). Asked by tool name, it worked.
- The tool schema advertises limits the save refuses: body 8,192 characters against 4,096 bytes, title
  1,024 against 120, tag 256 against 32 (`core/tools/memory.ts:41-45`,
  `shared/memory-notes.ts:33-37`) [C]. A conflict reaches the model as "Tool failed" [P].

Fix: one prompt line when memory is on, the real limits in the schema, and a hint in the prompt when
memory is off.

#### F4 — Memory proposal card · Medium · [L]

- The card "Memory proposal — Note saved." stays between the transcript and the composer after the
  note is saved and after later turns. It was still there after the app was restarted
  (`renderer/components/session/workspace.tsx:512-520`; nothing clears `memoryReview`).
- While the proposal waits, the status line reads "VERA is working. Stop ends the turn." and the
  sidebar shows the working spinner, not the pending-decision mark.
- The card pushes the transcript up; "Jump to latest message" appears and the user's last message is
  out of view.
- In the terminal chat the proposal is not shown at all and the turn waits until Esc
  (`cli/terminal-preview.ts:444`) [P].

#### F5 — A running command shows nothing · Medium · [L]

During a 40-second `run_command` the card showed only "Approved · user". The line "started", printed
in the first second, was not shown, and there was no elapsed time on the card. This is the open part
of A10 in the first review. The Runs tab already polls a 48 KiB tail of the run log every second; the
same preview on the running card would be enough.

#### F6 — Focus is not returned to the composer · Medium · [L]

| Action | Focus afterwards |
|---|---|
| Approve, Deny (`approval-card.tsx:191-225`) | `<body>` |
| Save note on a memory proposal | The card heading |
| Selecting a session in the sidebar (`App.tsx:268-287`) | The session row |
| Stop through the Escape dialog | `<body>` |
| Stop button | The composer (correct) |

#### F7 — Escape opens the Stop dialog from anywhere · Medium · [L]

With focus on the Model picker during a turn, Escape opened "Stop the running turn?". The Stop button
stops without asking. This is E4 of the first review, still open; the live case shows the dialog also
catches an Escape meant for something else. Acting on Escape only when focus is in the composer or
the transcript would allow removing the dialog.

#### F8 — A provider without its sign-in gives an internal error · Medium · [L]

Seen after the sign-in file of the ChatGPT provider was removed from the test profile and the app
restarted. I removed the file by hand; an expired or revoked sign-in may or may not take the same
path — not tested.

- The provider was gone from Settings → Providers without a word.
- The session kept `chatgpt/gpt-6.2-sol` selected, and the Model picker still offered it.
- Sending a message returned "An internal application error occurred. Retry." after 1.6 s. Retry
  cannot help. The sidebar marked the session "Error".

Fix: for a session model whose provider is missing, say "Sign in to ChatGPT again in Settings →
Providers" in place of the internal error, and drop the model from the picker.

#### F9 — Smaller observations

| Finding | Severity | Status |
|---|---|---|
| Documents fail with "Processing failed" when the embedding tokenizer file is missing: the keyword-only fallback of the first review covers the model, not the tokenizer used for chunking (`core/knowledge/token-budget.ts:28`). Affects a source checkout without `prepare:model` or a damaged install | Medium | L, C |
| After a restart the app opens on an empty page: the workbench is collapsed and the last session is not reopened | Low | L |
| The chat view is unmounted behind Settings, Help and Plugins: transcript search text and open disclosures are lost (`App.tsx:1156-1191`) | Medium | P |
| The Runs tab scrolls live output to the bottom every second while the user reads back (`runs-tab.tsx:115-119`) | Medium | P |
| "Local changes" omits new, untracked files (`documents/git-review.tsx:59-61`) | Medium | P |
| The terminal takes keyboard focus whenever it mounts (`terminal-tab.tsx:318`) | Medium | P |
| Below 1,280 pixels the right panel covers Send and Stop (seen at 1,024, the minimum width). Documented overlay | Low | L |
| Opening the right panel leaves the transcript above its last line | Low | L |
| Copy gives no "copied" feedback (`message-actions.tsx:22-41`) | Low | P |
| Icon-only buttons in the sidebar menus have no accessible name | Low | L |
| The folder path in New Workbench wraps inside a word | Low | L |
| An HTML chat link asks on every click, with Cancel as the default button (`main/index.ts:1819-1846`) | Low | P |
| Chat import fails with no reason on a chat still being written or a rewound Claude chat (`main/chat-import-source.ts:293, 322`) | Medium | P |
| On the Windows portable build the notification and sound settings do nothing and say nothing (`main/session-notifications.ts:57`) | Low | P |

### 3.4 Bugs

| ID | Finding | Severity | Status |
|---|---|---|---|
| B1 | Regression of the C10 fix. With `core.autocrlf=true` inherited (the Git for Windows installer default), every `git diff` form prints "LF will be replaced by CRLF the next time Git touches it" on stderr for a modified LF file; `git status` does not. `main/git/read.ts:94-106` treats any stderr as failure, so the status list works and the inline comparison does not. Reproduced with Git 2.56.1; with `-c core.safecrlf=false` added, stderr was empty. Fix: add that pair to `fixedSettings` (`read.ts:161-170`). Not seen in the app: this machine's global setting is `false` | High | X, C |
| B2 | More than 20,000 status records read "Git status could not be read" (`main/git/status.ts:38` throws `failed`, not `output-limit`) | Medium | C |
| B3 | Terminal chat: a model step with about 31 or more parallel tool calls sends one status request per event; the host answers BUSY at 32 pending and destroys the socket, so the chat ends while the turn runs on (`cli/terminal-preview.ts:204-221`, `main/profile-terminal.ts:88-89`) | High, rare | P |
| B4 | Terminal chat: a prompt over 1,000,000 characters closes the connection instead of returning an error (`main/profile-terminal.ts:88`) | Low | P |
| B5 | Terminal chat: a typed prompt is discarded when no model is selected yet (`cli/terminal-preview.ts:483-497`) | Low | P |
| B6 | One failed read of the credential file disables credentials until restart (`main/credentials.ts:112` keeps the rejected promise) | Low | P |
| B7 | Quit: nine steps share 60 s, then sixteen steps get 60 s each; a relaunch during the drain is ignored (`main/shutdown.ts`, `main/index.ts:2632-2738`) | Medium | P |
| B8 | A2 incomplete: the 4,096-token output default remains in the CLI provider editor (`cli/terminal-provider-editor.ts:35`) and for generic custom endpoints (`shared/providers.ts:90`) | Medium | P |
| B9 | Send is blocked while a turn runs and a next-turn model or reasoning level is staged (`composer.tsx:193, 265, 643`); documented | Low | P |
| B10 | Imported chat titles are cut at 60 characters inside a word (`core/sessions/service.ts:645`) | Low | P |
| B11 | `README.md:35-36` says "A reply cut at the model's output limit goes on by itself". It does not: the turn ends with `limit` (`core/agent/runtime.ts:672-681`) and the message is "The model reached its output limit. Continue to finish the answer." Correct the sentence | Low | C |

### 3.5 Performance

| ID | Finding | Status |
|---|---|---|
| P1 | D3 incomplete: each ordinary send reads and hashes every enabled plugin three times. `main/sessions.ts:286` calls `getConfig()`, whose `warnings()` loads the plugins twice (`core/workbench/service.ts:263, 272`); `skills.list()` loads them again. Use `readConfig()` for ordinary sends, as the review path does | C |
| P2 | Every Git read spends about 0.5 s on setup: three `git config` spawns (293 ms, added by `b8a258d8`) and 257 junctions (193 ms) (`main/git/read.ts:285-337`). Cache the line-ending result per config file size and modification time | P |
| P3 | Keyword-only documents are hashed, chunked and embedded again on every indexing pass (`core/knowledge/ingest.ts:704-723`); with the model missing this is every document on every file save | P |
| P4 | Each `message.done`, `tool.done` and `turn.done` loads all messages of the session to learn their count (`this.messages.list(id).length`, `core/sessions/service.ts:1628, 1652`). The pass measured 6.0 ms against 0.02 ms for `COUNT(*)` on a 1,500-message session | C |
| P5 | Context reduction measures the whole request once per tool result: 927 ms for 400 results of 8,000 characters (`core/agent/context.ts:142-150`) | P |
| P6 | The workbench lock file is read on every streamed delta (`core/sessions/service.ts:2740`): 0.19 ms on a local SSD, not measured on a network drive | P |
| P7 | The terminal tab polls 4 + 1 times per second while idle (`terminal-tab.tsx:370, 456`) | P |
| P8 | The composer creates a ResizeObserver on every keystroke (`composer.tsx:162-182`) | P |

Measured in the live test: a trivial `run_command` takes 650–750 ms (Cmd, code page, PowerShell
start); the wrapper itself adds about 150 ms. Stop settled in 2.7 s. The capture path has no
performance finding: 60,000 output chunks cost 43 ms in the runner, and masking a full 256 KiB
terminal buffer took 1.6 ms [P].

### 3.6 Dead code

Found by text search in the review passes [P]; tests do not count as use.

- `ToolRegistry.specs()` and the `TOOL_RESULT_CAP` re-export (`core/tools/registry.ts:166-176, 28`);
  the literal 32000 is repeated at `core/agent/runtime.ts:759` and `core/sessions/masking.ts:62`.
- `ReadFingerprint.mtimeMs` (written, never read); the inline-publish branch of
  `ToolRegistry.execute` (`registry.ts:264`); the function-form filter of `KeywordSearch.search`
  (`core/knowledge/keyword.ts:38-46`); the `_now` parameter of `buildContext`.
- `SessionService.delegationParent`, `listDelegated`, `inspectDelegated`, `waitCompaction`;
  `DocumentsRepository.replaceChunks`; type `ModelLimit` (`shared/providers.ts:100`).
- `ProgramRunner.run()` (`core/plugins/runner.ts:1449-1451`) and the exported `volumeKeys`
  (`runner.ts:369-371`) have test callers only; `invocation` in the object returned at
  `core/plugins/command-tools.ts:81` is not read since the A1 fix; `command-tools.ts:17` is a doc
  comment with no declaration after it.
- CLI: the `chatgpt` branch at `cli/session-host.ts:126` is unreachable; `previewCopy.*.waiting` in
  `cli/terminal-copy.ts` is unused; `--advanced` works for `chat` but is not in its usage text.
- CSS with no reference (`renderer/styles.css`): `.scale-options`, `.language-field`,
  `.provider-list`, `.provider-group`, `.workbench-config-summary`, `.delegation-row`,
  `.activity-preview`, `.activity-prompt-usage`, `.plugin-card-header`, `.plugin-actions`,
  `.plugin-enable`, `.plugin-discovery`.
- No new unused IPC channel; no orphan renderer file; all four locale files have the same 2,030 keys.

## 4. Tests at HEAD

`vitest run --project "!plugins"`: 4,641 passed, 18 failed, 44 skipped.

| Failures | Cause |
|---|---|
| 14, in `document-hosts`, `document-cli`, `eval-*`, `packaging` and `knowledge/embedding` | The embedding model files are not in this checkout (`npm run prepare:model` was not run). Environment, as in the first review. |
| 3, in `main/chatgpt-auth.test.ts` | Port 1455 was in use by my live sign-in at that moment. They pass when run alone. |
| 1, `tests/integration/cli.test.ts` "CLI model references honor agent=true for a later registered MQTT credential" | **T1, real.** The test registers the 6-character credential `script` and expects `replay/[REDACTED]`; since the C17 fix the CLI does not mask values under 16 characters. Fails alone as well. Either the test or the bound must change (see H6). |

## 5. Verified as working

Seen in the app:

- A1: `Get-Content` of a file with `ă ș ț µ Ω ✓` through `run_command` arrived intact on this machine,
  whose PowerShell is in ConstrainedLanguage mode.
- Exit codes 3, 1 and 128, stderr, quoting with `%`, `&` and both quote kinds, and output without a
  final newline were all captured correctly. A stopped command returned `stopped: true`.
- A3 and A4: a 127,693-character output was cut to head and tail at whole lines with the log path;
  `read` of a 6,000-line file returned 771 lines and `nextOffset: 772`.
- `edit` kept CRLF and a mixed LF line byte for byte; `write` produced UTF-8.
- E1: at 1,280 pixels the right panel docks beside the chat. E3: the draft survives approval and Stop.
- B1 of the first review: `discover_tools` now says the tools can be called next, and the model did.
- ChatGPT sign-in completed without help; LM Studio discovery found 12 models.
- The file viewer offers Text, Hex and an encoding choice, and "Show as text" for a file it takes for
  binary.
- Settings: Providers, Commands, Web access, Updates, Data & privacy and Appearance opened without
  errors. Commands lists the shells found and marks PowerShell 7 "not installed".

Checked by the capture pass in isolation [P]:

- UTF-8, CRLF and escape sequences split at every chunk size from 1 to 12 gave identical output.
- Head, tail and omitted count of a cut output were exact for line output, one 95,000-character line
  and emoji; the result never exceeded the limit.
- 60,000 lines arrived complete; the last lines were present on an immediate exit.
- `Read-Host` and `set /p` fail at once instead of hanging.
- The process-tree kill ended cmd → powershell → ping in 2.4 s and left nothing.
- C1, C15 and C16 of the first review: no defect found.

## 6. Not done

- Items marked [P] were not repeated by me.
- Not tested live: document search and citations (the embedding model files are absent), context
  overflow and output limits with the local model, Bypass mode, plugins, the Git status and comparison
  views, the Advanced settings page, the CLI and terminal chat, quit time, Linux.
- FullLanguage mode and PowerShell 7 are not available on this machine, so the fixes proposed for H1,
  K1, K2 and K3 ran only under ConstrainedLanguage with Windows PowerShell 5.1.
- A second ChatGPT sign-in, after the restart of the test app, needed the browser and was cancelled;
  the last four live turns used the local model.

## 7. Left on the machine by the test

- The test profile and workbench are in the session scratch folder under the user's temporary
  directory. The ChatGPT sign-in file of the test profile was deleted. Deleting the file does not
  revoke the token on the provider's side.
- The cancelled second sign-in may have left a sign-in page open in the system browser.
- LM Studio loaded `qwen/qwen4-35b-a3b` for the test and still has it loaded.
- Nothing was written to the real VERA profile. Nothing in the repository was changed except this
  report and the rebuilt, git-ignored `out` and `dist` folders. Nothing was committed or pushed.

## 8. Fixes applied after the review

Applied in the working tree on 2026-12-18, not committed. Files: `core/plugins/shell.ts`,
`command-tools.ts`, `runner.ts` and their tests, `CHANGELOG.md`,
`.agentic/knowledge/plugins-program-tools.md`, and the shell line of the prompt in `main/sessions.ts`.

| Finding | Change | Checked |
|---|---|---|
| H1 | The wrapper ends in `\| Out-String -Stream -Width 4096 \| ForEach-Object { $_.TrimEnd() }` | Native test: a 150-character column keeps the columns after it, no `...`, no padding; a 5,000-character line is not wrapped. Eight cmdlet cases: no `...`, output the same size or smaller |
| K1 | `veraOk` starts as `$null`; the status of the statement that ran the command decides when it was never set | Native test: syntax error exits 1; `return` 0; `exit 5` after a table 5. 15 commands compared with the old wrapper: only the syntax error changed |
| K2 | Full Language sets a no-BOM console input encoding, inside `try`/`catch` | **Not run**: this machine has only ConstrainedLanguage. Under ConstrainedLanguage the byte-order mark is still there (measured) and cannot be removed inside the shell |
| K3 | For a working directory that starts with `\\`, Cmd starts in its own folder and PowerShell enters the directory with `-ErrorAction Stop` | Probe with `\\localhost\c$\…`: PowerShell and a native child ran in the network path; a missing path ended with exit 1 and the command did not run. A mapped drive was not available to test |
| K4 | `run_command` adds `PYTHONIOENCODING=utf-8` unless the user set it | Probe: `python p.py` printed `10 µF, țintă ✓`, exit 0 |

`PYTHONIOENCODING` was chosen over `PYTHONUTF8`: it changes only stdin and stdout, not the default
encoding of files the user's scripts open.

Cost of H1, measured: PowerShell lets a native program write straight to stdout only when the next
pipeline element is `Out-Default`. With the new ending it relays each native line, about 55 µs per
line: 60,000 lines took 4.2 s against 0.8 s. First output still arrives at once (0.6 s of a 3.7 s
command), and stderr is unchanged. A progress line redrawn with a carriage return is held until its line ends.
Widening the hidden console (`mode con cols=4096`) keeps the direct path but adds 60–90 ms to every
command and pads each table row to the full width, so it was not used.

Still open after these fixes:

- K2 under ConstrainedLanguage stays in the shell. Mitigation added: the prompt's shell line for
  Windows PowerShell 5.1 now tells the model to give a native program a file argument, not piped
  text (`main/sessions.ts`, `refreshShell`). It is shown in every language mode, since VERA does not
  know the mode when it builds the prompt. `sessions.test.ts` and `prompt.test.ts` pass; no test pins
  the wording, and its effect on a model was not tried.
- Error records on stderr are still wrapped at 120 columns.
- The fixed wrapper was not run in the app: LM Studio stopped answering (a direct request also timed
  out after 60 s) and the ChatGPT sign-in needs the browser. It was run through the compiled
  `commandInvocation`, the runner tests and the native shell test.

Tests run: `shell.test.ts`, `shell-native.test.ts`, `command-tools.test.ts`, `runner.test.ts` —
107 passed, 1 skipped (PowerShell 7 is not installed). `tsc -b` and Biome on `core/plugins` pass.
The full suite was not run.

### Second batch: H2, F1, F2, B1

Applied in the working tree on 2026-12-18, not committed. H3 will not be fixed (decision of the
user); the filter stays as it is.

| Finding | Change | Checked |
|---|---|---|
| H2 | The core gateway takes the context LM Studio reports for a loaded model and uses the smaller of it and the saved value. The desktop gateway reads it in the background whenever a model's limits are read or a request to it ends (5 s limit; a failure keeps the last value). Nothing waits for it. The value is only lowered: a saved value below the loaded one stays, as the user's ceiling. Files: `core/llm/providers.ts`, `main/provider-gateway.ts` | Core test: 1,048,576 saved, 96,000 loaded gives 96,000 for limits and model list; 2,000,000 loaded keeps 1,048,576. Desktop test with a fake LM Studio: the value changes after the first request and survives a failed read |
| F1 | When Stop withdraws queued messages, their text goes back into the message box if it is empty; a draft started since is kept. The draft store moved from `composer.tsx` to `composer-drafts.ts`; `hooks/use-session-events.ts` restores the text | Hook test: two withdrawn messages come back joined by a blank line; an existing draft is not replaced. Composer and workspace tests pass |
| F2 | An extension must start with a letter. Inline code is linked only when it is a path (has a folder) or a document VERA opens in another app, as prose already was. `:5`, `:5:2` and `#L5-L9` are removed before the test. A Windows path with a space is no longer linked from its second word. Glob patterns are not linked. File: `renderer/components/session/chat-file-links.ts` | Markdown test with the cases seen live: `GPIOA.ODR`, `huart1.Init`, IP, `3.14`, version, `*.map`, `3.3V/5.0V`, `9600/115.2k` and `Files\App\x.txt` stay text; `src/main.c:5`, `src/config.h:3`, `src/uart.c#L10-L20` link to the file and show the line |
| B1 | `-c core.safecrlf=false` in the fixed Git settings (`main/git/read.ts`) | New test in `safe-diff.test.ts` with `core.autocrlf=true` and `core.safecrlf=true`: failed before the change (`unavailable`), passes after. All 64 Git tests pass |

Trade-off in F2: a bare file name in inline code without a folder, such as `main.c`, is no longer a
link. It opened only when the file was at the workbench root; `src/main.c` and documents such as
`notes.md` still link.

Not covered:

- H2 in the terminal chat: the CLI builds its own gateway without the background read, so it keeps
  the saved value. The first request after the app starts also uses the saved value until the server
  has loaded the model. The setup default (the maximum when the model is not loaded) is unchanged;
  the correction happens at run time.
- None of the four was run in the app. LM Studio was not answering at the time.

Tests run: `main/git/*` (7 files), `markdown.test.ts`, `use-session-events.test.ts`,
`workspace.test.ts`, `chatgpt.test.ts`, `core/llm/gateway.test.ts`,
`provider-gateway-lmstudio.test.ts`: all pass. `tsc -b` passes; Biome reports only an older warning
in `renderer/mocks/documents.ts`. The full suite was not run.

### Third batch: F3, F4, F6, F7, F8

Applied in the working tree on 2026-12-18, not committed. F5 (output preview on a running command)
is not done.

| Finding | Change | Checked |
|---|---|---|
| F3 limits | The `memory_save` schema now offers the save's real limits: title 120, body 4,096 (bytes, said in the description), tag 32. File: `core/tools/memory.ts` | New `core/tools/memory.test.ts`: the longest offered note saves; one character more is refused by both |
| F3 prompt | AEGIS task TASK-273d1a30 (REQ-FUNC-1fcffbaf, REQ-FUNC-91bd590f, REQ-FUNC-9441c5d6 revised). With memory on, one rule asks for `memory_save` / `memory_search` and `discover_tools` when they are not offered; with memory off, one sentence names Edit workbench > Data & privacy. Reviews and the CLI get neither. Files: `core/agent/prompt.ts`, `main/sessions.ts` | `prompt.test.ts` (each rule only in its state, its position, the rest unchanged); `plan-review.test.ts` (no rule in a review). Two independent reviews approved. Desktop on/off wiring checked by inspection |
| F4 | The card is removed when its turn ends (`shared/session-state.ts`). While the proposal waits, the status line says "VERA is waiting for your decision on the memory proposal above." (four languages) | `session-state.test.ts`: settled, stopped and later-turn cases |
| F6 | After Approve or Deny, Save note or Reject, focus goes to the message box unless the user moved it meanwhile (`composer-focus.ts`). Closing the Stop dialog returns focus to where Escape was pressed, or the message box when that was nothing. Choosing a session focuses its message box when Chat is shown; a session showing a document keeps its tab | `approval-card.test.ts` (both cases); `workspace.test.ts` (session click) |
| F7 | Escape opens the Stop dialog only when focus is not in a select, input, other text field, menu, listbox or open details | `workspace.test.ts`: Escape in the model picker opens nothing; from Stop it still opens the dialog |
| F8 | A ChatGPT model without a sign-in gives "The sign-in for this model's subscription is missing or has ended. Sign in again in Settings > Providers." with the Providers button, not retryable. The runtime no longer turns a provider error thrown before the request into INTERNAL. The picker shows the model as "(unavailable)" while signed out | Gateway test (prepare and stream give `provider.signedOut`); runtime test (signed-out and generic provider errors keep their key) |

Not covered: none of these was run in the app. An expired or revoked sign-in may take another path
than a missing one (F8). The proof wrapper of AEGIS could not start (it pins Node 24.24.0; 24.21.0 is
installed); lint, typecheck, i18n and help were run directly and pass.

Tests run: `session-state.test.ts`, `runtime-edge.test.ts`, `gateway.test.ts`, `tools/memory.test.ts`,
`sessions/memory.test.ts`, `prompt.test.ts`, `plan-review.test.ts`, `approval-card.test.ts`,
`workspace.test.ts`, `session-list.test.ts`, `chatgpt.test.ts`, `use-session-events.test.ts`: all
pass. The full suite was not run.

### Fourth batch: F5

The card of a running `run_command` or `run_program` call (and a closed group that contains it) shows
"Running for N s" and the last six lines of its run log, refreshed every second, until the call ends.
It finds the run by its tool call ID in the list the Runs tab already polls, and reads the same short
log tail. Files: `renderer/components/session/running-command.tsx`, `transcript.tsx`, `styles.css`,
four locales. Checked by `running-command.test.ts` (the matching run's time and last lines, CRLF
read as one line break; nothing for another call or an ended run) and the transcript and workspace
tests. Not run in the app.

### Fifth batch: K6, K7, K8

| Finding | Change | Checked |
|---|---|---|
| K6 | A timed-out `run_command` or `run_program` result carries a `note`: the limit that applied, the requested value when the ceiling lowered it, `background: true` for longer work, and that a program may have waited for input on its closed stdin. Files: `core/plugins/program-tools.ts`, `command-tools.ts` | `program-tools.test.ts`: the note of a real 1 s timeout; a 3,600 s request lowered to 600 s; no note without a timeout |
| K7 | From `running` or `unverified`, input that ends in a line break moves the terminal to `running`, so the next prompt marker makes it eligible again. Input without a line break still leaves it unverified. File: `main/terminal-command-prompt.ts` | `terminal-command-prompt.test.ts`: an answer `y` + Enter, a REPL with a two-line paste; typed text without Enter stays ineligible. All terminal tests pass |
| K8 | A `RedrawCollapser` per stream feeds only the model's output buffer: CRLF becomes LF, a line redrawn with bare CRs keeps its last state until it ends. The run log keeps every redraw, so the Runs tab and the running card still show progress live. Files: `core/plugins/run-output.ts`, `runner.ts` | `run-output.test.ts`: 400 redraws plus result lines give one progress line; CRLF split across chunks; a line partly passed on before its first CR; release at the end. Runner tests pass |

Not covered: none was run in the app. K8 does not cover plugin installation output (`provisioning.ts`),
which has its own buffer. The full suite was not run.

### Sixth batch: P1, P4, B2, B7, B8

| Finding | Change | Checked |
|---|---|---|
| P1 | An ordinary send reads the configuration with `readConfig()`, as the review path does; `getConfig()` also computed the editor's warnings, which load and hash every enabled plugin twice. `skills.list()` still loads them once. File: `main/sessions.ts` | `sessions.test.ts`: its workbench doubles now offer only `readConfig`, so a `getConfig` call on a send fails them; plan review tests pass |
| P4 | `MessagesRepository.count()` runs `COUNT(*)`; `sync` and `syncToolResults` use it instead of loading every message. Files: `core/storage/repos/messages.ts`, `core/sessions/service.ts` | `repositories.test.ts`: count per session and for an unknown one; session service tests pass |
| B2 | More than 20,000 status records throws `output-limit`, so the Files view says the repository is too large. File: `main/git/status.ts` | `safe-status.test.ts`: a stubbed status of 20,001 records reads `too-large` (it read `failed` before the change) |
| B7 | All quit steps share a 90 s budget; once it is spent each remaining step still gets 2 s, so writes are attempted. Worst case: about 96 s instead of about 17 min. A start of VERA during the drain is remembered and VERA relaunches after it, without the `--vera-terminal` switch. Files: `main/shutdown.ts`, `main/index.ts` | `shutdown.test.ts`: five hung steps finish at 96 s, each reported as timed out. The relaunch was not exercised |
| B8 | `newConnectionOutputTokens(context)` (16,384, at most a quarter of the context) is the default for new LM Studio, custom and CLI connections. Saved values, curated limits and the schema default of 4,096 for old configurations stay. Files: `shared/providers.ts`, `cli/terminal-provider-editor.ts`, `renderer/components/custom-provider-editor.tsx`, `lmstudio-editor.tsx` | `providers.test.ts`: 16,384, 8,192, 2,048 and 1 for four contexts; provider editor and CLI tests pass |

Not covered: none was run in the app, and the relaunch during a drain was not tested. One run of the
combined targeted set failed once in `service.test.ts` ("keeps the creation-time next-step
preference..."); it passed in four later runs and was not investigated. The full suite was not run.

### Seventh batch: K5, P2, P3; the tokenizer finding withdrawn

| Finding | Change | Checked |
|---|---|---|
| K5 | A foreground `run_program` waits with `waitForResult()`, as `run_command` does, so an unconfirmed Windows stop after a timeout ends the turn with `STOP_UNCONFIRMED`; the runner keeps tracking the process. Files: `core/plugins/program-tools.ts` | `program-tools.test.ts`: a run whose process has not exited returns the unconfirmed result; without the change the test hangs. Runner and command tests pass |
| P2 | `inheritedLineEndings` keeps the settings per config file path and content (SHA-256 of at most 64 KiB); `GitReader` holds the cache, so an unchanged system or global file starts no `git config`. An edited file is parsed again whatever its modification time. Files: `main/git/repository.ts`, `read.ts` | `safe-status.test.ts`: two reads of one file start one parse; a same-size edit starts a second and gives the new value. The inherited `core.autocrlf` test passes. The 0.3 s was not measured again |
| P3 | The ingester remembers, in memory, when the embedding of a document content failed for a model. `needsEmbedding` skips it for 10 minutes unless an explicit rebuild runs; a success clears the entry. Files: `core/knowledge/ingest.ts` | `embedding-ingest.test.ts`: with a failing model, three later passes embed nothing and the pass after 10 minutes tries again; the keyword index stays. Without the change the test fails |

**Tokenizer finding withdrawn.** A missing tokenizer failing the document is specified behaviour:
REQ-FUNC-7c394cbe verifies that "a missing manifest or tokenizer reports a terminal processing failure
for a new document", and REQ-DATA-1ef1cbb5 bounds chunks with the configured model's tokenizer. The
fallback to the bundled budget was written, then reverted. Changing it needs an AEGIS change to both
requirements.

Not covered: none was run in the app. The full suite was not run.
