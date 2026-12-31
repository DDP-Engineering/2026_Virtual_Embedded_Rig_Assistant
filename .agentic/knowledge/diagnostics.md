# Diagnostics: logging levels and workbench captures

## Routing

Select for the baseline turn and run lines of the daily log, Extended logging (`extendedLogging`), Keep output
of successful runs (`keepSuccessfulRunLogs`), the diagnostic capture of a workbench (`diagnostics.capture.*`
IPC, `.vera/diagnostics/`), the exported bundle (manifest, summary, timeline) and process failure logging.
Start at `05_Software/src/apps/desktop/src/main/diagnostics.ts` (DiagnosticsHub) and
`05_Software/src/libraries/core/src/diagnostics/`. Focused tests sit beside both. The daily logger itself is
[app data](app-data.md); run logs and records are the [runner](plugins-runner.md); the Edit workbench page is
[workbench editor](workbench-editor.md).

## Purpose and boundaries

Desktop main's `DiagnosticsHub` receives three existing streams of every open workbench — the published
session events (`SessionHost.observeEvent`), each model request (`observeGateway` around the workbench's
gateway) and each run start and end (`ProgramRunner` `observe`) — plus application failures. It turns them
into metadata-only diagnostic events (core `DiagnosticProjector`, `runDiagnostic`), writes baseline and
Extended lines into the existing daily log and records them into the active capture of the event's own
workbench. Core owns the pure projection, the bounded `CaptureRecorder`, the export `createSanitizer` and
`buildDiagnosticBundle`; it reads no settings and opens no files except the given database.

## Public interface

- IPC (shared `diagnostics.ts`, validated): `diagnostics.capture.active {}` → `{captures: [{workbenchId,
  folder, deadline}]}` (the sidebar matches the folder); `diagnostics.capture.status|start|stop {workbenchId[, minutes]}` → `{capture}` (format-1 state
  plus `active`); `diagnostics.capture.runs {workbenchId, captureId}` → runs of the interval;
  `diagnostics.capture.preview {…, runId}` → the masked last 4000 characters of a run log;
  `diagnostics.capture.export {…, excerpts}` → `{exported}` after the native save dialog. Another workbench id
  is CONFLICT; an unknown capture or run is NOT_FOUND; start on a read-only workbench, a second start, and
  runs/preview/export of the active capture are CONFLICT. App event `diagnostics.capture {workbenchId}`.
- Capture files: `<workbench>/.vera/diagnostics/<ULID>/capture.json` (atomic, `diagnosticCaptureSchema`) and
  `timeline.jsonl` (`diagnosticEntrySchema` lines). The newest 5 captures of a workbench are kept.
- Bundle ZIP `vera-diagnostics-<id>/`: `manifest.json` (`diagnosticManifestSchema`: interval, version,
  platform, counts, direct/delegated sessions, sources with included/omitted/truncated/masked/lost, files,
  placeholders, excerpts), `summary.md`, `timeline.jsonl` and `excerpts/<runId>.txt` for chosen runs only.
- Daily log lines carry `workbenchId` and `workbenchKey` (a hash of the canonical folder, so copies of a
  workbench stay apart): `turn.started`, `turn.ended {stopReason, limit, durationMs}`, `turn.interrupted` (warn),
  `run.started`, `run.ended {exitCode, end, durationMs, error, logTruncated, logKept}` (warn when the run
  could not start), `session.error` and `model.request.failed` (warn), `agent.turn.failed` with workbenchId,
  `diagnostics.capture.started|stopped` with workbenchId only, and without a workbench
  `window.renderer.gone|unresponsive|responsive`, `app.child.gone`, `app.uncaughtException {name, origin}`; with Extended logging also `diag.<type>` debug lines.
- Settings → Advanced → Logs and diagnostics: Log retention, Extended logging (off), Keep output of
  successful runs (on), Run logs kept, Run log size. Edit workbench → Advanced (Show advanced settings on)
  holds the capture panel; the sidebar shows a marker beside each workbench with an active capture.

## Invariants

- Diagnostic events carry identifiers, counts, durations, outcomes and codes only: never message, title,
  prompt, argument, command or output text. The model view of a tool call is measured on the text the model
  received (length, tool-result-limit cut, omitted-output count, reported exit code and run id).
- The format-1 timeline timestamps `usage.updated` context samples and `context.compacted` markers per
  session. The usage row carries cumulative counters, context and request-view sizes, limits, the estimate
  flag, compaction status and any calibration ratio. The marker contains only the number of messages
  covered. Prompt IDs, the compaction note, fingerprint, source refs and image notes are excluded.
  For the Context used display, replay usage samples in order. Totals-only updates preserve the previous
  context fields. While status is `running`, the renderer retains the previous occupancy. Otherwise
  it rounds 100 times (request view tokens, falling back to context tokens) divided by the context window.
- Every hub entry point returns at once and never throws; capture writes go through the recorder's queue of
  at most 1000 entries and 32 MiB, one append per drain. Overflow and failed writes count as lost and mark the
  capture incomplete; the size limit stops it with reason `limit`. The daily logger drains in batches and
  keeps at most 5000 waiting debug lines, reporting further ones in one `log.debug.dropped` warning.
- Without a capture or Extended logging, only turn boundaries and errors of session events are projected.
- Starts and stops of one folder are serialized: a second start while one is starting, active or stopping is
  CONFLICT, and a status, runs or export read during a stop waits for its final state. A user stop of a model
  request (`aborted`) is not logged as a failure.
- A capture records only events whose workbench folder is its own (copies share ids, so folders decide);
  application failures go to every active capture with scope `global`. Starting a capture changes no
  setting, workbench configuration, permission mode or Chat detail.
- A capture ends as `user`, `expired` (deadline timer), `limit`, `shutdown` (application quit) or
  `interrupted`: a capture still active on disk with no recorder in this process is closed as interrupted and
  incomplete when its status is next read.
- While a capture is active its workbench keeps every run's full log, whatever Keep output of successful runs
  says. With that switch off a run that exits 0 (not stopped, not timed out, no start error) has its log
  replaced by `RUN_LOG_NOT_KEPT` and its record marked `logKept: false`; Run logs kept and Run log size apply
  unchanged.
- Exports join a tool call to its run by the record's `toolCallId` (`runLink: record`), else by the run id the
  tool result named (`toolResult`); a call of a run-starting tool (`RUN_TOOLS`: run_command, run_program,
  wireshark_dumpcap) with neither is `unknown`, never guessed. HIL plan holds and live Dumpcap runs carry the
  call and turn ids and are observed like other runs; a run stopped before it spawned still reports a start.
  Each source counts the texts it masked and cut. Daily log lines are kept by `workbenchKey`. Stored credential values
  (`credentialSecretValues` over the desktop credential file: values of 16 characters or more, longest first, also in their JSON-escaped form),
  credential-shaped values (bearer and key formats, private key blocks, URL and `curl -u` user:password, cookie
  values, the whole credential of an authorization header), the values assigned to names that end in a secret word (`password`, `token`, `api_key`,
  `private_key`, `_pass`, `auth` and similar, in any letter case) or given to such an option (`--token x`) and the
  workbench, application data and home folders (on Windows also as `/c/…`, `/mnt/c/…` and `/cygdrive/c/…`) are
  replaced in every text, the daily log lines included, which
  the logger writes unredacted; the stored values are read from the credential store each time a preview or
  bundle is built. In prose (`token limit was exceeded`) a value is replaced only when it holds a digit.
  The authorization rules run last: they replace words that the other rules need as names. Text is
  sanitized before it is cut to its exported length, because a rule needs the start of a secret: an excerpt
  sanitizes the last 64 KiB of the log, whose cut start `maskCutStart` replaces, and then keeps 4000 characters. The rules must stay linear on such input;
  sessions without activity in the interval, other workbenches' log lines and plugin-internal logs never
  enter the bundle. Nothing is sent anywhere.
- Process failures are observed with `uncaughtExceptionMonitor` and webContents/app events, so the runtime's
  own handling stays unchanged.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| What an event records | core `diagnostics/events.ts` (`DiagnosticProjector`, `modelView`) | `events.test.ts` |
| Model request timing | core `diagnostics/gateway.ts` | `gateway.test.ts` |
| Queue, limits, write failure | core `diagnostics/recorder.ts` | `recorder.test.ts` |
| Sanitizing of exports | core `diagnostics/sanitize.ts` | `sanitize.test.ts`; `main/diagnostics.test.ts` (logger line to bundle) |
| Bundle contents and correlation | core `diagnostics/bundle.ts` | `bundle.test.ts` |
| Routing, log lines, capture lifecycle, export | desktop `main/diagnostics.ts`, wiring in `main/index.ts` and `main/sessions.ts` | `main/diagnostics.test.ts`, `tests/e2e/diagnostic-capture.spec.ts` |
| Panel and marker | renderer `diagnostic-capture.tsx`, `hooks/use-diagnostic-captures.ts` | `diagnostic-capture.test.ts` |

## Key behaviors

- REQ-FUNC-3d74b52d — baseline turn and run lines with identifiers, outcome, duration and exit code.
- REQ-FUNC-bc5072f7 — Extended logging writes `diag.*` debug lines, off by default.
- REQ-DATA-4b201b44 — a successful run's log is reduced only by the explicit switch and never during a capture.
- REQ-DATA-a539f49a — run records name the starting tool call and turn and whether the log was cut.
- REQ-FUNC-c3ab7fe5 — start, show and stop a capture per workbench without changing settings.
- REQ-REL-219254cd — expiry at the deadline and interrupted after a restart.
- REQ-SEC-c828aa3b — a capture holds only its workbench and global failures.
- REQ-NFR-935d7356 — bounded, non-blocking recording; loss marks the capture incomplete.
- REQ-DATA-c4be21a4 — bundle with manifest, summary, timeline and three result views per call.
- REQ-DATA-aa230106 — timestamped context usage and compaction metadata in the timeline.
- REQ-SEC-e7d03547 — sanitized metadata only, excerpts by explicit choice after a preview, local only.
- REQ-REL-d657bb2b — renderer and process failures logged and captured as global.

## Files

- `05_Software/src/libraries/shared/src/diagnostics.ts` — capture, entry, manifest, IPC schemas and limits.
- `05_Software/src/libraries/core/src/diagnostics/{events,gateway,recorder,sanitize,bundle}.ts` and their tests.
- `05_Software/src/apps/desktop/src/main/diagnostics.ts` and `diagnostics.test.ts` — DiagnosticsHub.
- `05_Software/src/apps/desktop/src/main/diagnostics.measure.test.ts` — overhead measurement, run with
  `VERA_DIAGNOSTICS_MEASURE=1`, results in `test-outputs/diagnostics-overhead/`.
- `05_Software/src/apps/desktop/src/renderer/components/diagnostic-capture.tsx` and its test; `hooks/use-diagnostic-captures.ts`.
- `05_Software/tests/e2e/diagnostic-capture.spec.ts` — delegated failing run traced to its exit code, two
  workbenches, Verbose switch, masking; `VERA_DIAGNOSTIC_EVIDENCE_DIR` keeps the scratch and bundle.
