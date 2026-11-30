# TASK-3084d7df - FQA-01 firmware-static-analysis plugin: clang-tidy analysis in the project's real build configuration (#156)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-d96e60f8, REQ-DATA-4dccfd8a, REQ-SEC-f86a5a3f, REQ-SEC-9b988a2f, REQ-REL-74f8a330, REQ-REL-448053cb, REQ-TEST-f6d2b58d
parent:
branch: feature/146-firmware-quality
base: 7a4124f22394c8c7637b528b562fd55b576e80ce
opened: 2026-11-30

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

Problem: VERA cannot statically analyse a user's C/C++ firmware in the configuration it is really built with. An
engineer has no traceable finding list (check, location, analyzer path, source hash), no statement of which
translation units were analysed or skipped, and no way to tell "no findings" from "the parser failed". STATED (ticket
FQA-01 #156, plan 01-FQA.md); OBSERVED: `05_Software/plugins/` holds 44 packages and none runs a C/C++ static analyzer
(binutils reads ELF files only).

Desired outcome: an official `firmware-static-analysis` plugin whose helper `static-analysis` reads the project's
`compile_commands.json`, rebuilds each unit's arguments from an allow-list (never running the recorded command),
runs the pinned clang-tidy 23.1.6 (Clang Static Analyzer included) per unit with bounded jobs and time, and writes a
run folder with a format-1 manifest (engine and check versions, sources and hashes, configuration, every unit's
status, findings with path notes), SARIF 2.1.0, a Markdown report and engine-backed fix candidates that it never
applies. Baseline/compare and visible suppressions keep reruns reviewable. STATED (ticket operations inspect-build,
validate-compilation-db, analyze, compare, report; JSON/SARIF; candidate fixes applied separately; the user allows
changing them: "cerintele din tichet nu sunt obligatorii ... Poti inclusiv sa adaugi functionalitati noi").

Actors: the engineer (builds the project with its own tool or plugin so a compile database exists, chooses checks,
approves a driver query); the agent (runs the helper through run_program, triages with the skill, applies a chosen
fix through VERA's edit tool); VERA's runner (timeout, Stop, tree kill).

Primary scenario: an ESP-IDF or CMake project in the workbench has `build/compile_commands.json`; the agent runs
`static-analysis inspect --compile-db build/compile_commands.json` (units in and outside the project, compiler
families, dropped and refused arguments), then `static-analysis analyze --compile-db ... --query-driver <toolchain
glob>`; the run folder lists 1 analysed unit of 911 (910 outside the project), the findings with analyzer paths, and
the report states `completed` and the verdict. A later run with `--baseline <run>` marks findings new/existing/fixed.

Examples: the planted fixture (use after free, double free, leak, null dereference, unchecked buffer API, a defect
that exists only with `-DCONFIG_DOUBLE_FREE`) yields those checks at the planted lines; the same project analysed
without the define lists the double free as absent and records the different defines. OBSERVED probe in the
scratchpad: clang-tidy 23.1.6 from the PyPI wheel found all four memory defects with path notes in 0.3 s on Windows;
with include paths queried from xtensa-esp32-elf-gcc the real ESP-IDF `blink_counter` unit analysed with exit 0.
Counterexamples: a unit whose headers cannot be found is `failed` and the run `incomplete`, never "0 findings,
pass" (FQA-01-B); `-fplugin=x.dll` or `-Xclang -load` in the database is refused and reported, never passed to clang;
a compile database outside the workbench is refused unless Bypass.

In scope: plugin package `05_Software/plugins/firmware-static-analysis/` (manifest, helper `static-analysis` with
PEP 723 pin clang-tidy==23.1.6, standard library otherwise, support package, skill `static-analysis-triage`, help en/ro/de/fr,
README); catalog.yaml/packs.yaml entries; plugin tests `05_Software/tests/plugins/firmware-static-analysis.test.ts`
with fixtures under `tests/fixtures/static-analysis/`; knowledge page section for the firmware quality plugins.
INFERRED from the placement rules (plan 01-FQA.md section 4) and the existing ngspice/lab-validation packages.

Out of scope: running the project's build (delegated to the existing build plugins; STATED "Build-ul ... se deleagă
pluginului existent și nu pornește implicit"); MISRA conformance claims (STATED "Nu se declară conformitate MISRA
integrală"); MSVC `cl`/`clang-cl` command lines (INFERRED: the clang-tidy wheel parses GCC-style drivers; a cl unit is
reported `unsupported`); applying fixes inside the helper (STATED "aplicare separată"); SBOM (FQA-02) and fuzzing
(FQA-03).

Constraints: plugin.yaml format 1, a helper with finite operations, no shell; persisted formats version 1, no
migrations (project.md L10); results never inside `.vera`; path rules of the shared `workspace.py`; Windows x64 and
Linux x64. OBSERVED project.md, plugins-provisioning.md, ngspice/lab-validation packages.

Success signals: FQA-01-A..E demonstrated: two configurations of the fixture give the expected different findings and
complete unit lists; planted defects found and an incompatible configuration gives `incomplete`; SARIF and manifest
keep locations and source hashes, baseline and suppressions visible; hostile arguments, external paths, a changed
source at fix time and Stop never run a shell or change sources; real runs on Windows and Ubuntu (WSL2) record
checks and versions, including the real ESP-IDF project.

Evidence: OBSERVED ticket/plan files; plugin conventions in `05_Software/plugins/CONTRIBUTING.md`; runner Stop is a
tree kill with no signal on Windows (`.agentic/knowledge/plugins-runner.md`), so a run record is written as
interrupted before work and replaced at the end (arduino-cli `compile.py` precedent); host execution is `device-write`
(platformio rules).

Assumptions: the PyPI `clang-tidy` wheel 23.1.6 stays available for windows-x64 and linux-x64 (OBSERVED on PyPI
2026-11-30); WSL2 Ubuntu 24.04 stands in for native Ubuntu x64 (STATED by the user: "Pentru testare poti folosi pt.
linux: wsl2").

Unknowns: clang's support for every vendor's GCC-only flags; each family's unknown flags are dropped and reported, and
a unit that still fails is `failed` (no behavior is invented for it).

Decision-blocking questions: none. Autopilot; decisions are recorded as rulings.

Proposed behaviors: see the spec of the operations requirement (written in specify).

## Requirement coverage

| Behavior | Requirement |
|---|---|
| Official package: manifest, pinned engine, rules (query-driver device-write), skill, help, catalog, pack | REQ-FUNC-d96e60f8 |
| Operations, options, unit statuses, manifest, SARIF, baseline, suppressions, compare, states, verdicts, exit codes | REQ-DATA-4dccfd8a |
| Allow-listed arguments; refused/dropped reported; no shell; compiler runs only as a matching driver query | REQ-SEC-f86a5a3f |
| Sources never written; fix candidates with base hash; conflict on change | REQ-SEC-9b988a2f |
| A failed/timeout/unsupported in-scope unit makes the run incomplete, never pass | REQ-REL-74f8a330 |
| Stop/timeout leaves an interrupted manifest; report presents it | REQ-REL-448053cb |
| Planted-defect fixture and real-engine runs on Windows and Linux; real ESP-IDF proof | REQ-TEST-f6d2b58d |

## Design

**Approach**: a standard-library Python helper (ngspice/lab-validation shape) that never runs the recorded compile
command: `compdb` tokenizes each entry (Windows or POSIX rules), classifies the compiler family and rebuilds the
argument list from the allow-list (REQ-SEC-f86a5a3f); `driver` supplies toolchain headers from the layout, or from a
`--query-driver` run of a matching gcc (the only process besides clang-tidy). `engine` runs the pinned clang-tidy once
per unit in a bounded thread pool with a per-unit timeout and parses the `--export-fixes` YAML (notes = analyzer
path). Rejected: passing `-p <db>` to clang-tidy (it would accept every recorded flag, including `-fplugin`), and
parsing clang-tidy's text output (fragile; the YAML carries offsets, notes and replacements).

**Interfaces and data**: CLI and documents exactly as spec REQ-DATA-4dccfd8a. Findings are deduplicated by a
content fingerprint (check, file, trimmed line, message) so baseline and compare survive line shifts. The manifest is
pre-written `interrupted` and atomically rewritten after each unit (REQ-REL-448053cb, technical constraint: Windows
Stop is a tree kill with no signal). State/verdict computed only from unit statuses and active findings
(REQ-REL-74f8a330). Fix candidates are whole-line old/new blocks with the base SHA-256; `fixes` re-hashes
(REQ-SEC-9b988a2f).

**Files and test seams**: `plugins/firmware-static-analysis/` (plugin.yaml, README, help x4, skill
static-analysis-triage, scripts/static_analysis.py, scripts/static_analysis_support/{cli,compdb,driver,engine,
findings,sarif,report,fixes,compare,errors,workspace}.py); catalog.yaml, packs.yaml; tests
`tests/plugins/firmware-static-analysis.test.ts` with `tests/fixtures/static-analysis/` (planted project, hostile
database, fake compiler and fake slow engine). Engine-free tests (manifest, refusals, inspect, hostile arguments, fake
engine for Stop) always run; real-engine tests need VERA_TEST_CLANG_TIDY (REQ-TEST-f6d2b58d).

**Risks and open decisions**: clang may reject vendor-specific GCC flags or builtins -> the unit is `failed` and the
run `incomplete` (never hidden). `--query-driver` executes a user toolchain (and a specs file the build wrote): rule
`device-write` so it needs approval (REQ-FUNC-d96e60f8). Include folders outside the workbench are read by clang
(SDKs); they are listed in `externalIncludeRoots`, not refused.

**Requirement map**: REQ-FUNC-d96e60f8 manifest/rules/catalog; REQ-DATA-4dccfd8a cli+documents; REQ-SEC-f86a5a3f
compdb/driver allow-list; REQ-SEC-9b988a2f fixes; REQ-REL-74f8a330 engine/findings state; REQ-REL-448053cb engine
pre-written manifest + report; REQ-TEST-f6d2b58d fixtures and opt-in real engine.

## Log

- 2026-11-30 frame: journal opened
- 2026-11-30 frame: completed; next specify - autopilot: no blocking question (7 Done checklist item(s) left unticked)
- 2026-11-30 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-11-30 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-11-30 build: DEVIATION build: PyYAML dropped from the helper's dependencies; clang-tidy's export-fixes YAML is read by an own parser for LLVM's YAML writer - one dependency fewer and engine-free tests on any Python; costs a parser to maintain, covered by tests on real exports
- 2026-11-30 build: red: npx vitest run --project plugins tests/plugins/firmware-static-analysis.test.ts exit 1 - 11 failed: package, helper and every operation missing (REQ-FUNC-d96e60f8, REQ-DATA-4dccfd8a, REQ-SEC-f86a5a3f, REQ-SEC-9b988a2f, REQ-REL-74f8a330, REQ-REL-448053cb)
- 2026-12-01 build: green: VERA_TEST_CLANG_TIDY=<clang-tidy 23.1.6 wheel> npx vitest run --project plugins tests/plugins/firmware-static-analysis.test.ts exit 0 - 13 passed, 1 skipped (Linux-only query-driver) on Windows x64 (REQ-FUNC-d96e60f8, REQ-DATA-4dccfd8a, REQ-SEC-f86a5a3f, REQ-SEC-9b988a2f, REQ-REL-74f8a330, REQ-REL-448053cb, REQ-TEST-f6d2b58d)
- 2026-12-01 build: green: WSL2 Ubuntu 24.04 (~/vera-rel at 7a4124f2 + patch), VERA_TEST_CLANG_TIDY=~/vera-ct/bin/clang-tidy (wheel 23.1.6) npx vitest run --project plugins tests/plugins/firmware-static-analysis.test.ts exit 0 - 14 passed incl. query-driver marker test (REQ-TEST-f6d2b58d, REQ-SEC-f86a5a3f)
- 2026-12-01 build: manual: real ESP-IDF 6.1.1 project D:/Temp/vera-esp/idf-wb/blink_counter (911 entries, 2 in scope, 908 outside-project, 1 assembler) on Windows, clang-tidy 23.1.6, 236 checks: without --query-driver main/blink_counter.c failed ('inttypes.h' not found, picolibc via specs), state incomplete, verdict unknown, exit 3; with --query-driver 'C:/Espressif/tools/*/xtensa-*-gcc.exe' target xtensa-esp-elf from the query, both units analysed, completed, fail, exit 1: clang-analyzer-core.NullDereference at main/blink_counter.c:33 (the deliberate panic write) and 2 bugprone-signed-bitwise; --baseline marked all 3 new (REQ-TEST-f6d2b58d, REQ-REL-74f8a330)
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 1: spec - untested checks/completed report/unknown verdict/process cleanup, engine imported before db refusals, state error never written, interim verdict and suppressions, define order, design file list; quality - joined -isystem@rsp bypass, -include-pch misparse, uncaught per-unit exceptions, pool not cancelled on error, compare/baseline fixed without re-analysis or with disabled checks, args file named for units without one, unbounded output capture, test gaps (tokenizer, YAML reader, offsets, timeout, limit)
- 2026-12-01 validate: returned to build - review round 1 findings
- 2026-12-01 build: DEVIATION design: fixes and compare live in cli.py/findings.py (no fixes.py/compare.py); exportyaml.py and driver.py added; manifest rewrite throttled to once a second above 200 units - fewer files, same behavior; a Stop on a very large run may lose up to one second of finished units, recorded in the spec
- 2026-12-01 build: green: round-1 fixes - npx vitest run --project plugins tests/plugins/firmware-static-analysis.test.ts exit 0, 17 passed 1 skipped (Linux-only) on Windows with VERA_TEST_CLANG_TIDY (REQ-DATA-4dccfd8a, REQ-SEC-f86a5a3f, REQ-SEC-9b988a2f, REQ-REL-74f8a330, REQ-REL-448053cb)
- 2026-12-01 build: green: WSL2 Ubuntu 24.04 at 7a4124f2 + patch, VERA_TEST_CLANG_TIDY=~/vera-ct/bin/clang-tidy npx vitest run --project plugins tests/plugins/firmware-static-analysis.test.ts exit 0, 18 passed (round-1 fixes)
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: final: python .agentic/aegis.py check --task TASK-3084d7df --strict --run exit 1; typecheck ok, help ok; lint exit 1 (6 errors in src/apps/desktop/src/main/display-documents.ts, git/history.ts, git/safe-history.test.ts and gdb-debug JSON - identical on master bb4f4857, none in this task's files: biome check of the task's files is clean) and i18n exit 1 (unused key errors.providerOffline, identical on master) are pre-existing and out of scope; focused proof after the last edit: vitest plugins firmware-static-analysis 17 passed 1 skipped (Windows, real clang-tidy), WSL2 18 passed; remaining warnings are pre-existing context-size/ticket-ref/stale-paths of other tasks
- 2026-12-01 validate: DEVIATION validate: the strict proof exits 1 on pre-existing lint and i18n failures that master shares; the task's own files lint clean - accepted, fixing unrelated files is outside this scope
- 2026-12-01 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-11-30 | decision=FQA-01..03 are implemented one AEGIS task each, sequentially, on branch feature/146-firmware-quality in worktree _fqa; FQA-01 first. Operations are inspect, checks, analyze, fixes, compare, report (validate-compilation-db folds into inspect). Engine: pinned PyPI clang-tidy 23.1.6 in the helper's PEP 723 environment; results default to firmware-quality-results/<run-id>/. | reason=User: tickets are not binding, take the best implementation decision; the wheel gives the same clang-tidy on Windows and Linux with no system install. | source=user | supersedes=none
- RULING-002 | date=2026-12-01 | decision=Response files keep POSIX word rules on every platform (quality finding 2 not changed) | reason=The files are written for and read by the project's GCC-style compiler, whose libiberty @file reader uses backslash escapes and quotes on Windows too; the real ESP-IDF response file parsed correctly this way. | source=technical | supersedes=none
- RULING-003 | date=2026-12-01 | decision=A -specs file inside the entry folder, build folder or project stays in the --query-driver call (quality finding 10 not changed) | reason=ESP-IDF 6 selects its picolibc headers only through the build's specs file; without it the query gives the wrong headers. The query is device-write, so the user approves running that compiler with that build's specs; the rule note says a specs file can direct the compiler. | source=technical | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-3084d7df.md
changed: plugin firmware-static-analysis (manifest, helper, skill, help x4, README), catalog/packs, fixture, fake engine, test file
evidence: check --strict --run exit 1 (pre-existing lint/i18n only, same on master); typecheck/help ok; focused vitest exit 0 Windows+WSL2
issues: pre-existing lint (6) and i18n (errors.providerOffline) failures on master; native Ubuntu and a VERA session run of the plugin open
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/146-firmware-quality
- requirements:
  - REQ-FUNC-d96e60f8 - Publish the official firmware-static-analysis plugin package
  - REQ-DATA-4dccfd8a - Define the static-analysis operations, unit statuses, documents, verdicts and exit codes
  - REQ-SEC-f86a5a3f - Rebuild compile database arguments from an allow-list and never run the recorded command
  - REQ-SEC-9b988a2f - Keep sources unchanged and give fix candidates with base hashes
  - REQ-REL-74f8a330 - Mark an analysis incomplete when any unit in scope is not analysed
  - REQ-REL-448053cb - Leave an interrupted record after Stop or timeout
  - REQ-TEST-f6d2b58d - Prove static analysis on planted defects and a real embedded project
- deviations: 3 recorded
  - build: PyYAML dropped from the helper's dependencies; clang-tidy's export-fixes YAML is read by an own parser for LLVM's YAML writer - one dependency fewer and engine-free tests on any Python; costs a parser to maintain, covered by tests on real exports
  - design: fixes and compare live in cli.py/findings.py (no fixes.py/compare.py); exportyaml.py and driver.py added; manifest rewrite throttled to once a second above 200 units - fewer files, same behavior; a Stop on a very large run may lose up to one second of finished units, recorded in the spec
  - validate: the strict proof exits 1 on pre-existing lint and i18n failures that master shares; the task's own files lint clean - accepted, fixing unrelated files is outside this scope
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 7a4124f: 47 file(s) changed, 4415 line(s) added
- checks: errors=0 warnings=50 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
