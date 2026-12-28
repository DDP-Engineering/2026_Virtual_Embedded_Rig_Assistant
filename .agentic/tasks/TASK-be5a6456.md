# TASK-be5a6456 - Repair four findings of the 2026-12-28 review that change recorded behaviour

stage: done
type: fix
interaction: autopilot
requirements: REQ-DATA-e47a3e19, REQ-PLAT-98a35a0e, REQ-REL-80cedf22, REQ-FUNC-24f29466, REQ-FUNC-a93d863d, REQ-FUNC-bded1712, REQ-REL-88dd69b2
parent:
branch: master
base: a6c4e1e0834fd432e1875d8b269cf6450a8cc770
opened: 2026-12-28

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

Problem: Four findings of `00_Planning/2026-12-28_VERA_Review.md` describe behaviour that recorded
requirements or tests fix today. (1) C-2: OBSERVED live and in `knowledge/ingest.ts` and
`knowledge/search-ranking.ts:374`: a file whose time changes while its content does not keeps the old
size and time in its document row, and search drops every hit of a row whose size or time differs
from the file; the status stays "indexed". (2) C-3: OBSERVED live on Windows: `docs.include`,
`docs.exclude` and the search path filter match letter case exactly (`docs/**` finds nothing in
`Docs/`), while `glob` and `grep` ignore case there (`tools/discovery.ts:9`). (3) C-6: OBSERVED in
`plugins/dependency-kit.ts:80`: the wheel check of a dependency kit reports "nothing changed" when
`kit.json` is missing, unreadable or lists no wheel array. (4) S-3: OBSERVED live: `vera-cli run`
without a terminal and without `--approve` denies every approval request and exits with 0.
Desired outcome: STATED (user, 2026-12-28, answering the question which contracts may change: all
four): the row of an unchanged file follows the file's size and time; on Windows the document
patterns and the search path filter ignore letter case; a kit without a readable `kit.json` fails
the check; a run that denied a request only because nobody could be asked ends non-zero.
Actors: a user who edits, restores or checks out project files; a user on Windows who writes
patterns by hand; a user installing plugin programs from an offline kit; a script or CI job that
calls `vera-cli run`.
Primary scenario: `git checkout` rewrites `docs/notes.md` with the same bytes; the next search for
its text still returns it.
Examples: `touch docs/a.md` then search -> hit returned, row has the new time, the file is not
processed again. Search with path filter `docs/**` on Windows -> hits in `Docs/TMX2040.PDF`. Kit
folder without `kit.json` -> program reports missing with problem `install` naming the index, no uv
call. `vera-cli run` from a CI job, agent asks to write a file -> denied, exit 1.
Counterexamples: content changed -> processed again as today. Linux -> patterns stay case-sensitive.
`--approve none` -> exit 0 as today (the user chose the denial). A terminal where the user answers
D -> exit 0 as today.
In scope: the four behaviours above, their tests, the requirements that record them, the knowledge
pages, CHANGELOG and release notes.
Out of scope: wheels in a kit that `kit.json` does not list; the `"by":"user"` field of a denial
record; the Windows console host (second half of S-3, not tested); everything else in the review
(STATED: the user selected these repairs for 0.16.1).
Constraints: branch `master` is the repository's default branch; the user works on master and
pushes nothing (STATED 2026-12-28). No migration or compatibility code (pre-release policy).
C-2 was written and tested before this journal existed; it waits in `git stash` until build.
Success signals: the new tests fail before and pass after each change; the search, ingest,
provisioning and CLI test files of the touched code pass; a real CLI run shows exit 1 for the
unattended denial and 0 with `--approve none`.
Evidence: review document sections 1 and 2; REQ-FUNC-a93d863d (verification says "rewrite identical
bytes and observe unchanged row/events"); REQ-FUNC-41582b95 (checks "every wheel that each kit's
kit.json records"); REQ-FUNC-bded1712 (verification says "all/none (denial end exit 0), nonTTY
default safe denial"); `apps/cli/src/run.ts:53` returns 0 for stop reason `end`, else 1, and 2 is
the usage error.
Assumptions: INFERRED from `run.ts:53`: the non-zero code is 1, the CLI's existing code for a run
that did not end as asked; 2 stays the usage error.
Unknowns: none that change the outcome.
Decision-blocking questions: none; the user accepted the four changes with their boundaries.
Proposed behaviors: none beyond the accepted ones.

## Requirement coverage

| Behavior | Requirement | Note |
|---|---|---|
| Row of an unchanged file follows the file's size and time; no reprocessing | REQ-DATA-e47a3e19 | new |
| Identical rewrite: no processing, no further event | REQ-FUNC-a93d863d | verification revised |
| Document patterns and search path filter ignore case on Windows | REQ-PLAT-98a35a0e | new |
| Kit without a readable `kit.json` fails the wheel check | REQ-REL-80cedf22 | new, error response |
| Unattended denial ends `vera run` with exit 1 | REQ-FUNC-24f29466 | new |
| CLI approval decisions (`--approve none` stays 0) | REQ-FUNC-bded1712 | verification revised |
| CLI exit codes: 1 also for an unattended denial | REQ-REL-88dd69b2 | requirement sentence revised |

## Design

**Approach.** Four local changes, each at the one place that owns the decision; no new module.

- REQ-DATA-e47a3e19: in `Ingester.ingestOnce`, the branch that returns for an unchanged hash first
  saves the row with the file's size and time when they differ (`keepUnchanged`). It saves through
  `rows.save` inside the publication queue, not through `publish`, because `publish` without chunks
  marks the document as not searchable. `indexedAt` moves to now for a row that has one, so the
  size-and-time shortcut applies again once the pass runs more than 2 s after the file's time (the
  existing rule for a file indexed right after its write). The same save runs first when the kept
  index is processed again only for missing embeddings (review round 1). On Windows
  `selectDocuments` spells a pattern's fixed folders as the disk does (`diskSpelling`), because
  tinyglobby reports them in the pattern's spelling. Rejected: a hash check in search, which
  would read files at query time.
- REQ-PLAT-98a35a0e: `knowledge/kinds.ts` exports `documentPatternOptions`
  (`dot`, `posix`, `nocase` on win32). The four picomatch sites (selection, ingest watcher, search
  path filter, document scan) use it, and the tinyglobby call of `selectDocuments` passes
  `caseSensitiveMatch: !nocase`. Technical constraint: the file tools decide case the same way
  (`tools/discovery.ts:9`).
- REQ-REL-80cedf22: `changedKitWheel` returns the path of `kit.json` when it cannot read the index
  or the index has no wheels list. `provisioning.ts` words the failure by file: the index "is
  missing or is not a kit index with a wheels list", a wheel "does not match".
- REQ-FUNC-24f29466: `run.ts` remembers a denial that `flagDecision` returned while no `--approve`
  flag was given, and returns 1 for it after `waitIdle`. `--approve none` and a prompt answer are
  not counted (REQ-FUNC-bded1712 unchanged).

**Interfaces and data.** No stored format changes. `changedKitWheel` keeps its signature
(`string | undefined`). `documentPatternOptions` is new and internal to core. The CLI exit codes
stay 0, 1 and 2; 1 gains one cause.

**Files and test seams.** `knowledge/ingest.ts` + `ingest-unchanged.test.ts` (new case) and
`ingest.test.ts` (identical rewrite); `knowledge/kinds.ts`, `selection.ts`, `ingest.ts`, `search.ts`,
`workbench/documents-scan.ts` + `ingest-selection.test.ts`, `search.test.ts`, `documents-scan` test
(win32 and non-win32 cases); `plugins/dependency-kit.ts`, `provisioning.ts` +
`dependency-kit-wheels.test.ts`, `provisioning.test.ts`; `apps/cli/src/run.ts` + its unit test and
`tests/integration/cli.test.ts`.

**Risks and open decisions.** REQ-DATA-e47a3e19 adds one row write and one document event per
touched file. REQ-PLAT-98a35a0e changes which files a hand-written pattern selects on Windows;
files that differ only in case cannot exist there. No open decision.

**Requirement map.** REQ-DATA-e47a3e19 -> `keepUnchanged`; REQ-FUNC-a93d863d -> its identical-rewrite
test waits for the row to hold the file's time; REQ-PLAT-98a35a0e -> `documentPatternOptions`;
REQ-REL-80cedf22 -> `changedKitWheel` and the failure text; REQ-FUNC-24f29466 -> exit code in
`run.ts`; REQ-FUNC-bded1712 -> no design impact.


## Log

- 2026-12-28 frame: journal opened
- 2026-12-28 frame: DEVIATION frame: the C-2 source change and its test were written before the journal existed and wait in git stash c2-ingest-fix - accepted, restored in build
- 2026-12-28 frame: completed; next specify - scope accepted by the user (7 Done checklist item(s) left unticked)
- 2026-12-28 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-28 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-28 build: red: vitest run src/libraries/core/src/knowledge/ingest-unchanged.test.ts exit 1 - the row keeps the old modification time after a touch (REQ-DATA-e47a3e19)
- 2026-12-28 build: green: vitest run knowledge/ingest-unchanged.test.ts knowledge/ingest.test.ts knowledge/search.test.ts exit 0, 78 passed (REQ-DATA-e47a3e19, REQ-FUNC-a93d863d)
- 2026-12-28 build: red: vitest run knowledge/ingest-selection.test.ts knowledge/search.test.ts workbench/documents-scan.test.ts exit 1 - docs/** and DOCS/case.txt match nothing for Docs/ names on Windows (REQ-PLAT-98a35a0e)
- 2026-12-28 build: green: vitest run knowledge/ingest-selection.test.ts knowledge/search.test.ts workbench/documents-scan.test.ts exit 0, 60 passed on Windows; the exact-case branch for other platforms is asserted by the same tests and was not run on Linux (REQ-PLAT-98a35a0e)
- 2026-12-28 build: red: vitest run plugins/dependency-kit-wheels.test.ts plugins/provisioning.test.ts exit 1 - a kit without kit.json passes the wheel check and uv runs (REQ-REL-80cedf22)
- 2026-12-28 build: green: vitest run plugins/dependency-kit-wheels.test.ts plugins/dependency-kit.test.ts plugins/provisioning.test.ts exit 0, 83 passed; five kit fixtures of provisioning.test.ts got a kit.json without wheels (REQ-REL-80cedf22)
- 2026-12-28 build: red: vitest run src/apps/cli/src/run.test.ts exit 1 - an unflagged denial without a terminal ends with exit 0 (REQ-FUNC-24f29466)
- 2026-12-28 build: green: vitest run src/apps/cli/src/ exit 0, 113 passed; vitest run tests/integration/cli.test.ts exit 0, 42 passed 4 skipped, real CLI process (REQ-FUNC-24f29466, REQ-FUNC-bded1712)
- 2026-12-28 build: static: npm run typecheck exit 0; npm run lint exit 0 (2 warnings, 119 infos, none in changed files); evolution reviewed: 17 files, all named in the Design
- 2026-12-28 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-28 validate: review round 1 findings: (1) REQ-REL-88dd69b2, spec REQ-FUNC-1ed659ec, 05_Software/README.md and headless-cli.md still state exit 0 for every ended turn; (2) keepUnchanged is skipped when the index is retained for missing embeddings, so the row keeps the old time after reprocessing; (3) no test proves chunks and search hit survive a touch; (4) REQ-PLAT-98a35a0e verification does not match its tests, scan matchers and watcher untested; (5) selection stores the pattern's letter case of a folder on Windows; (6) REQ-DATA-e47a3e19 prose wider than the code; (7) --approve all without a terminal boundary unpinned; (8) kit failure text wrong for an index without a wheels list
- 2026-12-28 validate: returned to build - review round 1: eight findings, see Log
- 2026-12-29 build: red: vitest run knowledge/ingest-unchanged.test.ts exit 1 - a touched file processed again for missing embeddings keeps the old time in its row (REQ-DATA-e47a3e19, review finding 2)
- 2026-12-29 build: red: vitest run knowledge/ingest-selection.test.ts -t 'disk spells' exit 1 - include DOCS/sub reports DOCS/Sub/Deep.md for the file Docs/Sub/Deep.md (REQ-PLAT-98a35a0e, review finding 5)
- 2026-12-29 build: green: vitest run src/libraries/core/src/knowledge src/libraries/core/src/workbench src/libraries/core/src/plugins src/apps/cli/src exit 0, 1008 passed 14 skipped; typecheck exit 0; lint exit 0. Round 1 fixes: keepUnchanged before a retained index is processed again; diskSpelling in selectDocuments; tests for kept chunks, search hit, event, retained index, disk spelling, scan matchers, --approve all boundary; REQ-REL-88dd69b2, spec REQ-FUNC-1ed659ec, 05_Software/README.md, headless-cli.md and three requirement texts aligned; kit failure text. Mutation: with keepUnchanged off 3 tests fail, with the scan matchers reverted 1 fails. Limitation: the watcher test (docs/New.MD) passes also with the watcher matcher reverted, another route requests the pass; it proves the behaviour, not that hunk
- 2026-12-29 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-29 validate: review round 2 findings: (1) blocking: no assertion fails without the indexing-time update of keepUnchanged; (2) diskSpelling takes the first case-insensitive sibling in a case-sensitive directory instead of the exact name; (3) the watcher test writes inside the trailing pass that updateConfig already scheduled, so it does not exercise the watcher; (4) two tests compare with the requested time instead of the file's; (5) journal omits REQ-REL-88dd69b2, Design quotes the old kit text, two kit specs lack a reference to REQ-REL-80cedf22
- 2026-12-29 validate: returned to build - review round 2: one blocking finding and four notes, see Log
- 2026-12-29 build: green: vitest run knowledge workbench plugins (core) and apps/cli/src; typecheck; lint - see exit codes in the next line. Round 2 fixes: clock-shifted test pins the indexing time; diskSpelling prefers the exact name (probe in a case-sensitive folder: docs/y.md and Docs/x.md each selected); watcher test waits for the scheduled pass before writing; touch helper returns the file's time. Mutation: without the indexing time 1 test fails, with a case-sensitive watcher matcher 1 test fails
- 2026-12-29 build: green after round 2 fixes: vitest run src/libraries/core/src/knowledge exit 0; typecheck exit 0; lint exit 0. Combined run of knowledge+workbench+plugins+apps/cli (76 files): 1007 passed, 1 failed in 5 of 8 candidate runs - embedding-ingest.test.ts 'keeps extraction and keyword results during a model switch' (poll crashes toBe 2 within 5 s). Pre-existing and out of scope: it fails the same way on the unchanged code at a6c4e1e0 (stash, same command), passes alone (4 of 4) and in the knowledge folder alone; a trace shows its passes never reach keepUnchanged (touched=false) and it also fails with diskSpelling switched off
- 2026-12-29 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-29 validate: review round 3: both approved. Notes kept as recorded limits, no candidate edit after the verdicts: a hand-written backslash escape in a fixed folder keeps the pattern's spelling of that folder; knowledge-ingest.md does not name the indexing-time update; two kit specs say 'missing or has no wheels list' and omit 'unparseable'; a file touched less than 2 s before its pass is hashed again on later passes (existing rule for fresh files)
- 2026-12-29 validate: final: python .agentic/aegis.py check --task TASK-be5a6456 --strict --run exit 0; ran lint, typecheck, i18n, help (all ok), strict ok, errors=0; 42 warnings are older records (ticket-ref, journal-header of other tasks, stale-paths) and layout notes for CHANGELOG.md, release notes and three test files, none from this task's behaviour. Tests are not part of this proof by project policy: focused vitest runs are logged above. Remaining: one pre-existing flaky test in embedding-ingest.test.ts under load; non-Windows letter-case results not run on Linux
- 2026-12-29 validate: completed; next done

## Rulings

- RULING-001 | date=2026-12-28 | decision=Change four recorded behaviours for 0.16.1: the row of an unchanged file follows the file's size and time (C-2); document patterns and the search path filter ignore letter case on Windows (C-3); a dependency kit without a readable kit.json fails the wheel check (C-6); vera-cli run ends non-zero only when a request was denied for lack of a terminal with no --approve flag, --approve none stays 0 (S-3). | reason=User selected all four options when asked which recorded contracts may change. | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-be5a6456.md
changed: Four review findings repaired, with tests, requirements and knowledge pages
evidence: python .agentic/aegis.py check --task TASK-be5a6456 --strict --run exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-29)

- stage: validate; type: fix; branch: master
- requirements:
  - REQ-DATA-e47a3e19 - Follow the size and time of an unchanged indexed file
  - REQ-PLAT-98a35a0e - Ignore letter case in document path patterns on Windows
  - REQ-REL-80cedf22 - Refuse a dependency kit without a readable index
  - REQ-FUNC-24f29466 - End vera run with exit code 1 after an unattended denial
  - REQ-FUNC-a93d863d - Background document synchronization
  - REQ-FUNC-bded1712 - Decide CLI approvals
  - REQ-REL-88dd69b2 - Report CLI outcomes and usage
- deviations: 1 recorded
  - frame: the C-2 source change and its test were written before the journal existed and wait in git stash c2-ingest-fix - accepted, restored in build
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base a6c4e1e: 38 file(s) changed, 735 line(s) added
- checks: errors=0 warnings=42 notes=39
- checklist: 9/9 done
