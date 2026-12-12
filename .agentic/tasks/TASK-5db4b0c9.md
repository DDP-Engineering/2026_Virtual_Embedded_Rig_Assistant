# TASK-5db4b0c9 - Guide terminal work with release highlights, history navigation, shortcuts and transcript import

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-33541f64, REQ-UX-567396e7, REQ-FUNC-22c3e9d8, REQ-UX-ce0349da, REQ-FUNC-33be17de, REQ-UX-880af328, REQ-FUNC-912a32d7, REQ-FUNC-50ef6941, REQ-SEC-6e79dd6e, REQ-REL-f0c42fe7, REQ-SEC-9f2e42da
parent:
branch: master
base: ea8ab1fceae8ce489230d1b9faaca1be6f2abe85
opened: 2026-12-12

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [x] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [x] knowledge pages of changed components current with the reviewed code
- [x] project and environment context reconciled with the candidate
- [x] requirements re-read: status, prose, verification, paths and links true
- [x] manual or inspection verification recorded where applicable
- [x] explicit review approved, when enabled
- [x] final `check --strict --run` result logged truthfully after the last edit
- [x] remaining warnings and pre-existing failures explained
- [x] `report` appended

## Frame

STATED: User requests the terminal experience package on master. See 00_Planning/plan/terminal-experience.md. Only targeted Windows and Ubuntu tests. The coordinator is authorized to commit locally per AGENTS.md.
OBSERVED: terminal-preview.ts, terminal-controls.ts and profile-terminal.ts expose live workbench sessions and session-export.ts writes current JSON. Scrolling, welcome details, aliases and import have no unified interaction.
INFERRED: An engineer should find version and changes, scroll a conversation without losing the draft, resume and import VERA exports as inert messages. Ctrl+End returns to latest. Cancel imports without creating sessions. Changing the reviewed file invalidates confirmation.
STATED: Preserve offline/headless use, permissions, privacy and existing update policy. No releases or unrelated changes. No blocking questions. Verify via synthetic host and keyboard tests plus coordinator native PTYs.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Introduce the terminal with bundled release highlights | REQ-UX-33541f64 | preview |
| Browse terminal changes and key bindings | REQ-UX-567396e7 | preview |
| Announce a known terminal update | REQ-FUNC-22c3e9d8 | updates |
| Read conversation history during streaming | REQ-UX-ce0349da | preview |
| Restore a bound conversation in the terminal | REQ-FUNC-33be17de | host |
| Separate terminal activity from controls | REQ-UX-880af328 | preview |
| Expose terminal convenience aliases | REQ-FUNC-912a32d7 | preview |
| Refresh the bound workbench on terminal request | REQ-FUNC-50ef6941 | host |
| Bind a terminal transcript import to its review | REQ-SEC-6e79dd6e | import |
| Reject unsuitable terminal transcripts | REQ-REL-f0c42fe7 | import |
| Restore only inert conversation text from an export | REQ-SEC-9f2e42da | core |


## Design

### Approach
Extend the profile terminal through existing typed controls. Keep the editor independent from
a bounded transcript viewport. Use local releases and the host updater, never a second feed.
### Interfaces and data
Profile binding returns scrubbed display history. Commands operate on the bound workbench.
Import review issues a single-use token. Confirmation re-reads the source and compares its digest.
The session service stores fresh plain-text messages and safe permissions in one transaction.
### Files and test seams
Use CLI terminal-preview and control tests for keyboard, panels, startup, activity and streaming.
Use desktop profile-terminal, terminal-import and updates tests for binding, local files and offers.
Use core session tests for import identity, persistence, modes and continuation.
### Risks and open decisions
Reject bad and changed files before mutation. Reuse the current lease to avoid provider contact.
The updater must remain opt-in according to profile settings even when Desktop is closed.
### Requirement map
REQ-UX-33541f64 — Welcome with installed localized highlights.
REQ-UX-567396e7 — Offline references with Escape.
REQ-FUNC-22c3e9d8 — Read-only host update check.
REQ-UX-ce0349da — Viewport with manual paging and follow mode.
REQ-FUNC-33be17de — Binding history via host redaction.
REQ-UX-880af328 — Labeled busy status.
REQ-FUNC-912a32d7 — Route aliases through existing provider controls and exit.
REQ-FUNC-50ef6941 — Refresh resources in place.
REQ-SEC-6e79dd6e — Single-use review bound to the session and digest.
REQ-REL-f0c42fe7 — Bound local file and validate before and after review.
REQ-SEC-9f2e42da — Store inert text transactionally with new identifiers.
Diagrams: [diagram_TASK-5db4b0c9.md](diagram_TASK-5db4b0c9.md)


## Log

- 2026-12-12 frame: journal opened
- 2026-12-12 frame: completed; next specify
- 2026-12-12 specify: completed; next design
- 2026-12-12 design: completed; next build
- 2026-12-12 build: red: npx vitest run src/apps/desktop/src/main/updates.test.ts exit 1 - terminalVersion unavailable (REQ-FUNC-22c3e9d8)
- 2026-12-12 build: green: npx vitest run src/apps/desktop/src/main/updates.test.ts exit 0 - 10 tests (REQ-FUNC-22c3e9d8)
- 2026-12-12 build: red: npx vitest run src/libraries/core/src/sessions/compaction-durable.test.ts -t resumes exit 1 - importTranscript unavailable (REQ-SEC-9f2e42da)
- 2026-12-12 build: green: npx vitest run src/libraries/core/src/sessions/compaction-durable.test.ts -t resumes exit 0 - service resumed text with safe permissions (REQ-SEC-9f2e42da)
- 2026-12-12 build: red: npx vitest run src/apps/desktop/src/main/profile-terminal.test.ts -t reviews exit 1 - history missing at first binding of review/import round trip (REQ-FUNC-33be17de, REQ-FUNC-50ef6941, REQ-SEC-6e79dd6e, REQ-REL-f0c42fe7)
- 2026-12-12 build: green: npx vitest run src/apps/desktop/src/main/profile-terminal.test.ts exit 0 - 22 tests (REQ-FUNC-33be17de, REQ-FUNC-50ef6941, REQ-SEC-6e79dd6e, REQ-REL-f0c42fe7)
- 2026-12-12 build: red: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/cli/src/terminal-preview.test.ts exit 1 - highlights and shortcuts absent (REQ-UX-33541f64, REQ-UX-567396e7, REQ-UX-ce0349da, REQ-UX-880af328, REQ-FUNC-912a32d7)
- 2026-12-12 build: green: npx vitest run src/apps/cli/src/terminal-controls.test.ts src/apps/cli/src/terminal-preview.test.ts src/apps/desktop/src/renderer/lib/release-notes.test.ts exit 0 - 39 tests (REQ-UX-33541f64, REQ-UX-567396e7, REQ-UX-ce0349da, REQ-UX-880af328, REQ-FUNC-912a32d7)
- 2026-12-12 build: Evolution reviewed all 35 non-AEGIS paths including coordinator plan progress and shared release reader moved from renderer. check --full errors=0 warnings=709 repository advisory patterns with no new requirement or journal ID. npm run typecheck and check:release-notes exit 0. npx vitest run src/apps/cli/src/profile-terminal.test.ts src/apps/cli/src/run-args.test.ts src/apps/cli/src/session-output.test.ts src/apps/cli/src/terminal-chatgpt.test.ts src/apps/cli/src/terminal-command.test.ts src/apps/cli/src/terminal-decisions.test.ts src/apps/cli/src/terminal-status.test.ts src/apps/cli/src/version.test.ts exit 0 (27 cases). Coordinator WSL2 84 passed in 6 suites covering same production paths.
- 2026-12-12 build: completed; next validate
- 2026-12-12 validate: Review 1 found wrapped lines shift under resize and requested logout and quit checks. Coordinator PTYs also showed crowded history on short screens and slow changelog page redraw, collapse highlights on history and cache pages by width.
- 2026-12-12 validate: returned to build - Preserve passage across wrapped resize. Verify logout and quit. Address observed PTY height and changelog latency.
- 2026-12-12 build: red: npx vitest run src/apps/cli/src/terminal-history.test.ts src/apps/cli/src/terminal-preview.test.ts src/apps/cli/src/terminal-controls.test.ts exit 1 - wrapped passage lost on resize and startup still crowded resumed messages (REQ-UX-33541f64, REQ-UX-ce0349da)
- 2026-12-12 build: green: npx vitest run src/apps/cli/src/terminal-history.test.ts src/apps/cli/src/terminal-preview.test.ts src/apps/cli/src/terminal-controls.test.ts exit 0 - 38 passed including resized passages, shorter header, cached changelog navigation and logout cancel and confirm (REQ-UX-33541f64, REQ-UX-567396e7, REQ-UX-ce0349da, REQ-FUNC-912a32d7)
- 2026-12-12 build: Coordinator Windows and Ubuntu PTYs confirmed /quit, resume, import cancel and changed-file rejection, fresh ask permissions, no replay, streaming scroll, Ctrl+End and multiline paste. Focused controls after await lint fix 23 passed. Biome on changed paths exit 0. 36 paths reviewed in evolution including added history resize test. check errors=0 advisory warnings=710.
- 2026-12-12 build: completed; next validate
- 2026-12-12 validate: Coordinator final Ubuntu WSL2 112 distinct targeted cases passed (65 CLI, 34 desktop, 13 durable). Round 2 independent reviewers approved corrected resize, logout and keyboard tests.
- 2026-12-12 validate: Coordinator Windows test-only feed: exactly one GET /latest.yml for 0.99.97 with notify including /reload, zero with Off, no installer or external notes. Latest Windows and Linux menu probes passed.
- 2026-12-12 validate: final: python .agentic/aegis.py check --task TASK-5db4b0c9 --strict --run exit 0; lint, typecheck, i18n and help. Errors 0, advisory warnings 710. Historical journal and cross-ticket metadata remain outside scope. Help, release notes and changelog follow project layout outside generic globs. Tests are linked in linked_tests despite source-glob overlap. About and shared index only redirect release reader imports covered by REQ-UX-35f4bcf7 and focused release-notes tests.
- 2026-12-12 validate: Read delivery report and completed all nine checklist items, including appending the report. Earlier generated tally preceded the final checklist marks.
- 2026-12-12 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-5db4b0c9.md
changed: Design and diagram_TASK-5db4b0c9.md
evidence: python .agentic/aegis.py check --task TASK-5db4b0c9 --strict --run exit 0. Targeted Windows 100 and Ubuntu WSL2 112, native PTY and synthetic feed checks passed.
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-12)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-33541f64 - Introduce the terminal with bundled release highlights
  - REQ-UX-567396e7 - Browse terminal changes and key bindings
  - REQ-FUNC-22c3e9d8 - Announce a known terminal update
  - REQ-UX-ce0349da - Read conversation history during streaming
  - REQ-FUNC-33be17de - Restore a bound conversation in the terminal
  - REQ-UX-880af328 - Separate terminal activity from controls
  - REQ-FUNC-912a32d7 - Expose terminal convenience aliases
  - REQ-FUNC-50ef6941 - Refresh the bound workbench on terminal request
  - REQ-SEC-6e79dd6e - Bind a terminal transcript import to its review
  - REQ-REL-f0c42fe7 - Reject unsuitable terminal transcripts
  - REQ-SEC-9f2e42da - Restore only inert conversation text from an export
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base ea8ab1f: 56 file(s) changed, 1590 line(s) added
- checks: errors=0 warnings=710 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
