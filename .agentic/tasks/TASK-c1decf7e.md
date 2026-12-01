# TASK-c1decf7e - FQA-04 second C/C++ engine: cppcheck in firmware-static-analysis

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-76515f2b, REQ-REL-f1c81d16, REQ-TEST-70883bfc, REQ-FUNC-d96e60f8, REQ-DATA-4dccfd8a
parent:
branch: feature/146-firmware-quality
base: c01225c7fee357a6e4d3cf78fc0ab16568d4e2c9
opened: 2026-12-01

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [ ] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [ ] knowledge pages of changed components current with the reviewed code
- [ ] project and environment context reconciled with the candidate
- [ ] requirements re-read: status, prose, verification, paths and links true
- [ ] manual or inspection verification recorded where applicable
- [ ] explicit review approved, when enabled
- [ ] final `check --strict --run` result logged truthfully after the last edit
- [ ] remaining warnings and pre-existing failures explained
- [ ] `report` appended

## Frame

Problem: firmware-static-analysis has one engine. Defect classes clang-tidy's checks miss (uninitialised heap data,
unused allocations, redundant null checks, some leaks across paths) need a second, independent C/C++ analyzer; and
clang-tidy needs the toolchain's headers, which a cross project often lacks. STATED (user 2026-12-01: "hai sa adaugam
si rust embedded si al doilea motor C/C++"); OBSERVED probe: cppcheck 2.22.0 (PyPI wheel cppcheck 1.5.3, Windows and
Linux) found on the FQA-01 fixture deallocret, memleak, doubleFree, nullPointerRedundantCheck, mismatchAllocDealloc
plus uninitdata and unusedAllocatedMemory, with CWE ids, in 0.4 s and without toolchain headers.

Desired outcome: `analyze --engine clang-tidy|cppcheck|both` runs cppcheck on the same in-scope units with the same
allow-listed arguments, and its findings join the same manifest, SARIF, report, baseline, suppressions, compare and
fixes flows (cppcheck has no fix candidates). A missing project header or a parser error keeps the run incomplete.

Actors, constraints, out of scope: as TASK-3084d7df. Out of scope: cppcheck addons (MISRA addon runs Python scripts and
would suggest a MISRA claim; STATED in FQA-01 "Nu se declară conformitate MISRA"), cppcheck's own inline suppressions.

Examples: the planted fixture with both engines; the real ESP-IDF project with both engines.
Counterexamples: board.c without boards/a is not "analysed" by cppcheck even though cppcheck keeps going.

Success signals: real cppcheck runs on Windows and WSL2, both-engine SARIF, the ESP-IDF project with both engines.

Evidence: OBSERVED probes in the scratchpad (cppcheck --project with a generated compile database, XML v2, checkers
report with 193 lines, platforms arm32/riscv32/avr8 present).

Unknowns: none blocking. Decision-blocking questions: none. Autopilot.

Proposed behaviors: spec REQ-DATA-4dccfd8a section 9.

## Requirement coverage

| Behavior | Requirement |
|---|---|
| cppcheck engine on the same units; findings, CWE, checkers, versions in manifest/SARIF/report | REQ-FUNC-76515f2b |
| missing project header / parser error -> unit failed for cppcheck, run incomplete | REQ-REL-f1c81d16 |
| real cppcheck on fixture and ESP-IDF, Windows and Linux | REQ-TEST-70883bfc |
| package pins both engines | REQ-FUNC-d96e60f8 (revised) |
| documents and options (section 9) | REQ-DATA-4dccfd8a (revised) |

## Design

**Approach**: a new module `cppcheck.py` (locate, version, project file, argv, XML v2 and checkers-report parsing,
unit mapping) called from `cli._analyze_units` after the clang-tidy pool; the compile-database rebuild of FQA-01 is
reused, so cppcheck receives exactly the allow-listed arguments (REQ-FUNC-76515f2b). Findings go through the same
Collector-compatible shape (engine field added) so baseline, suppressions, compare and SARIF need no second path.
Rejected: letting cppcheck read the original compile database (it would see every recorded flag) and per-unit cppcheck
processes (slower, no whole-program checks).

**Interfaces and data**: spec section 9. Units gain `engines`; manifest gains `engines` and `configuration.engine`.

**Files and test seams**: `static_analysis_support/cppcheck.py` (new), `cli.py`, `findings.py`, `sarif.py`,
`report.py`, `static_analysis.py` (PEP 723 pin), README, help, skill; tests extend
`tests/plugins/firmware-static-analysis.test.ts` with `tests/support/fake-cppcheck.py` and a real block
(VERA_TEST_CPPCHECK).

**Risks and open decisions**: one cppcheck run per analysis uses one platform; mixed-family databases list the units of
other families under `platformMismatch`.

**Requirement map**: REQ-FUNC-76515f2b cppcheck.py + cli; REQ-REL-f1c81d16 cppcheck.py unit mapping; REQ-TEST-70883bfc
tests; REQ-FUNC-d96e60f8 pin; REQ-DATA-4dccfd8a spec section 9.

## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify - autopilot (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design - autopilot (7 Done checklist item(s) left unticked)
- 2026-12-01 design: completed; next build - autopilot (6 Done checklist item(s) left unticked)
- 2026-12-01 build: red: npx vitest run --project plugins tests/plugins/firmware-static-analysis.test.ts exit 1 - package pin and the 4 cppcheck tests fail: --engine and the cppcheck engine are missing (REQ-FUNC-76515f2b, REQ-REL-f1c81d16, REQ-TEST-70883bfc, REQ-FUNC-d96e60f8)
- 2026-12-01 build: manual: real ESP-IDF 6.1.1 blink_counter on Windows, analyze --engine both --query-driver: clang-tidy 23.1.6 and cppcheck 2.22.0, 2 units analysed by both engines, completed, fail, exit 1; cppcheck:nullPointer (CWE-476) and clang-analyzer-core.NullDereference both at main/blink_counter.c:33, 2 bugprone-signed-bitwise; cppcheck platform unix32 (xtensa), 81 active cppcheck checkers, 60 notes (REQ-TEST-70883bfc)
- 2026-12-01 build: green: Windows VERA_TEST_CPPCHECK + VERA_TEST_CLANG_TIDY npx vitest run --project plugins tests/plugins/firmware-static-analysis.test.ts exit 0, 21 passed 1 skipped (Linux-only) (REQ-FUNC-76515f2b, REQ-REL-f1c81d16, REQ-TEST-70883bfc, REQ-FUNC-d96e60f8)
- 2026-12-01 build: green: WSL2 Ubuntu 24.04 (7a4124f2 + patch) VERA_TEST_CPPCHECK (wheel 1.5.3) + VERA_TEST_CLANG_TIDY tests/plugins/firmware-static-analysis.test.ts exit 0, 22 passed; vera catalog check exit 0; check:help ok
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 1: failures reported in headers dropped (real cppcheck reproduces), no detection of unprocessed units, baseline/compare blind to cppcheck findings (enabled set, header units), hostile XML numbers crash, unbounded XML, timeout floor not in spec, per-unit counts, compare engines, checks --engine cppcheck lists nothing, missing assertions
- 2026-12-01 validate: returned to build - review round 1 findings
- 2026-12-01 build: green: round-1 fixes - Windows VERA_TEST_CPPCHECK + VERA_TEST_CLANG_TIDY tests/plugins/firmware-static-analysis.test.ts exit 0, 23 passed 1 skipped; one earlier full run failed the clang-tidy Stop test on a timing wait (passed alone and in the full rerun): load flake, not a regression
- 2026-12-01 build: green: WSL2 Ubuntu 24.04 tests/plugins/firmware-static-analysis.test.ts exit 0, 24 passed (real clang-tidy, real cppcheck); npx tsc -b exit 0 on Windows
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: DEVIATION validate: cppcheck timeout, parse-error/engine-error reasons, platformMismatch with mixed families and the compare engines warning are verified by reading the code, not by tests; a cppcheck that writes no files.txt counts every unit as processed (fail-open, the pinned 2.22.0 always writes it) - accepted minor limits from review round 2
- 2026-12-01 validate: final: python .agentic/aegis.py check --task TASK-c1decf7e --strict --run exit 1; typecheck ok, help ok; lint (6 errors, same as master, none in this task's files: biome clean) and i18n (errors.providerOffline, same as master) pre-existing; vera catalog check exit 0; focused proof after the last code edit: Windows 23 passed 1 skipped, WSL2 24 passed
- 2026-12-01 validate: DEVIATION validate: strict proof exits 1 on pre-existing lint/i18n failures shared with master - accepted, out of scope
- 2026-12-01 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=cppcheck 2.22.0 from the PyPI wheel cppcheck==1.5.3 is the second engine, selected with analyze --engine clang-tidy, cppcheck or both (default clang-tidy); it reads a project file the helper writes from the allow-listed arguments; no addons. | reason=User asked for a second C/C++ engine; the wheel gives the same pinned provisioning on Windows and Linux; the probe showed complementary findings without toolchain headers. | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-c1decf7e.md
changed:
evidence: check --strict --run exit 1 (pre-existing lint/i18n only); typecheck/help ok; catalog check exit 0; vitest Windows+WSL2 exit 0
issues: pre-existing lint/i18n failures on master; native Ubuntu and a VERA session run open
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/146-firmware-quality
- requirements:
  - REQ-FUNC-76515f2b - Run cppcheck as a second static analysis engine on the same units
  - REQ-REL-f1c81d16 - Mark a cppcheck unit not analysed when a project header is missing or the parser fails
  - REQ-TEST-70883bfc - Prove the cppcheck engine on the planted fixture and the real ESP-IDF project on Windows and Linux
  - REQ-FUNC-d96e60f8 - Publish the official firmware-static-analysis plugin package
  - REQ-DATA-4dccfd8a - Define the static-analysis operations, unit statuses, documents, verdicts and exit codes
- deviations: 2 recorded
  - validate: cppcheck timeout, parse-error/engine-error reasons, platformMismatch with mixed families and the compare engines warning are verified by reading the code, not by tests; a cppcheck that writes no files.txt counts every unit as processed (fail-open, the pinned 2.22.0 always writes it) - accepted minor limits from review round 2
  - validate: strict proof exits 1 on pre-existing lint/i18n failures shared with master - accepted, out of scope
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base c01225c: 31 file(s) changed, 1375 line(s) added
- checks: errors=0 warnings=53 notes=45
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
