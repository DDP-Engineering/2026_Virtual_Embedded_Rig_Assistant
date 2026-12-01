# TASK-052cfe1a - FQA-03 firmware-fuzzing plugin: bounded libFuzzer runs on host-portable firmware modules (#158)

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-dd58f0c1, REQ-DATA-19157fe0, REQ-SEC-5e56602d, REQ-REL-2003a12d, REQ-REL-c3ebe790, REQ-TEST-97d56160
parent:
branch: feature/146-firmware-quality
base: cb7fb66bd00d23a444fb294270d52010883512ed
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

Problem: VERA cannot fuzz a firmware module that also compiles for the host. A parser defect that only malformed
input triggers stays hidden: there is no bounded fuzzing run, no reproducible crash input tied to an identified build,
and no way to tell a timeout or out-of-memory ending from an application defect. STATED (ticket FQA-03 #158, plan
01-FQA.md); OBSERVED: no plugin in `05_Software/plugins/` builds or runs fuzz targets.

Desired outcome: an official `firmware-fuzzing` plugin whose helper `fuzz` checks a harness and module (refusing
MCU-dependent code), builds a libFuzzer target with sanitizers with a pinned/identified clang, runs it within declared
time, memory, input-time and corpus budgets, and records findings with the reproducing input, stack, toolchain and
source hashes; reproduces and minimizes a crash input; refuses a build whose sources changed. STATED (ticket operations
validate-harness, build-target, run-bounded, reproduce, minimize, report; "Lipsa crash-urilor nu certifică parserul").

Actors: the engineer (writes or reviews the harness, approves running project code); the agent (run_program, triage);
VERA's runner (approval, Stop).

Primary scenario: `fuzz inspect --harness fuzz/fuzz_tlv.c --source src/tlv.c` reports supported; `fuzz build ...`
writes a build run with the target and build.json; `fuzz run --build <id> --corpus fuzz/seeds --seconds 60` finds the
planted out-of-bounds read with its stack and crash input; `fuzz minimize` shrinks the input and confirms the same
finding; `fuzz reproduce` replays it.

Examples: OBSERVED probes: llvm-mingw 20261117 (clang 23) on Windows rejects `-fsanitize=fuzzer` for the mingw target but
builds a working target with SanitizerCoverage flags plus `libclang_rt.fuzzer-x86_64.a` whole-archive; with the
runtime DLLs next to it, libFuzzer found the planted heap-buffer-overflow in under a second. Ubuntu clang 18 with
`-fsanitize=fuzzer,address,undefined` found it with a symbolized stack (tlv.c:8:46).
Counterexamples: a module including `stm32f4xx.h` or writing `*(volatile uint32_t *)0x40021000` is refused before any
compiler runs; a harness with `main` is refused; a run without crashes is never a pass.

In scope: package `05_Software/plugins/firmware-fuzzing/` (manifest, helper, skill `fuzz-portable-module`, help
en/ro/de/fr, README); catalog/packs; tests `tests/plugins/firmware-fuzzing.test.ts` with fixtures `tests/fixtures/fuzzing/`;
knowledge page section.

Out of scope: fuzzing on a device, network or live bus (STATED "nu se oferă ... fuzzing pe o rețea/dispozitiv live");
a C++/Python console (STATED); treating an MCU firmware image as a host executable (STATED "Un firmware MCU arbitrar
nu este tratat ca executabil host"); MemorySanitizer (INFERRED: it needs an instrumented C/C++ library; not verified).

Constraints: as FQA-01/02; the Windows compiler is a pinned download because no MSVC is assumed; Linux uses the
user's clang (no root install, as ngspice on Ubuntu).

Success signals: FQA-03-A..E: planted defect found with a reproducible input on the recorded configuration; minimization
preserves it and a changed source invalidates the build; budgets bound execution and corpus, Stop/timeout/OOM classified
and partial records correct; incompatible harness, hostile inputs and MCU modules refused; Windows and Ubuntu runs with
the verified sanitizer matrix.

Evidence: OBSERVED probes above; FQA-01/02 conventions.

Assumptions: Ubuntu's clang packages hold libFuzzer in the compiler runtime package (OBSERVED libclang-rt-18-dev).

Unknowns: none blocking.

Decision-blocking questions: none. Autopilot.

Proposed behaviors: see spec REQ-DATA-19157fe0.

## Requirement coverage

| Behavior | Requirement |
|---|---|
| Official package: clang (Linux find, Windows llvm-mingw download) blocked, fuzz helper, rules, skill, help, catalog, pack | REQ-FUNC-dd58f0c1 |
| Operations, options, build record, run/reproduce/minimize documents, classification, states, verdicts, exit codes | REQ-DATA-19157fe0 |
| Harness/MCU/path/define checks before any compiler runs | REQ-SEC-5e56602d |
| Budgets (time, input time, memory, corpus) and endings classified; Stop leaves interrupted | REQ-REL-2003a12d |
| Stale build refused; minimization proven to preserve the finding | REQ-REL-c3ebe790 |
| Fixtures and real-clang runs on Windows and Linux | REQ-TEST-97d56160 |

## Design

**Approach**: standard-library helper like FQA-01/02. `check.py` scans harness and sources as text (comments and
strings stripped) for the entry point, `main` and MCU markers before anything runs (REQ-SEC-5e56602d). `build.py` runs the
compiler with fixed flags per platform (Windows: coverage flags + fuzzer runtime archive, DLLs copied; Linux:
`-fsanitize=fuzzer`) and writes build.json with all hashes. `runner.py` runs the target with libFuzzer's own limits plus a
wall deadline and a corpus-count watch, killing the process tree on any breach (REQ-REL-2003a12d). `classify.py` parses
sanitizer/libFuzzer output into typed findings with frames and the top project frame. Rejected: running libFuzzer with
`-fork`/`-jobs` (child processes complicate Stop and bounds).

**Interfaces and data**: spec REQ-DATA-19157fe0. A run refuses a build whose harness or sources changed
(REQ-REL-c3ebe790).

**Files and test seams**: `plugins/firmware-fuzzing/` (plugin.yaml, README, help x4, skill, scripts/fuzz_tool.py,
scripts/fuzz_support/{cli,check,build,runner,classify,report,errors,workspace}.py); catalog/packs;
`tests/plugins/firmware-fuzzing.test.ts`, `tests/fixtures/fuzzing/`, `tests/support/fuzz-units.py` (classifier on recorded
logs); real compiler through VERA_TEST_FUZZ_CLANG (REQ-TEST-97d56160).

**Risks and open decisions**: run/reproduce/minimize execute project code: device-write rules need approval. Windows uses
the dynamic ASan runtime: the DLLs must sit next to the target.

**Requirement map**: REQ-FUNC-dd58f0c1 manifest; REQ-DATA-19157fe0 cli/documents; REQ-SEC-5e56602d check.py;
REQ-REL-2003a12d runner.py/classify.py; REQ-REL-c3ebe790 cli stale check and minimize; REQ-TEST-97d56160 fixtures.

## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify - autopilot (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design - autopilot (7 Done checklist item(s) left unticked)
- 2026-12-01 design: completed; next build - autopilot (6 Done checklist item(s) left unticked)
- 2026-12-01 build: red: npx vitest run --project plugins tests/plugins/firmware-fuzzing.test.ts exit 1 - package, checks, stale build and classifier tests fail: plugin and helper missing (REQ-FUNC-dd58f0c1, REQ-DATA-19157fe0, REQ-SEC-5e56602d, REQ-REL-2003a12d, REQ-REL-c3ebe790)
- 2026-12-01 build: green: Windows VERA_TEST_FUZZ_CLANG=llvm-mingw 20261117 clang 23.1.6 npx vitest run --project plugins tests/plugins/firmware-fuzzing.test.ts exit 0, 11 passed; WSL2 Ubuntu 24.04 with Ubuntu clang 18.1.3 (unpacked debs) 11 passed - planted defect found, reproduced, minimized (preserved), stale build refused, clean run unknown, corpus limit, hang=timeout, bomb=oom, harness defect, Stop leaves interrupted and no target (REQ-FUNC-dd58f0c1, REQ-DATA-19157fe0, REQ-SEC-5e56602d, REQ-REL-2003a12d, REQ-REL-c3ebe790, REQ-TEST-97d56160)
- 2026-12-01 build: discovery: on Linux a target started in its own session escaped VERA's process-group Stop; the target now stays in the helper's group (fixed and proven by the Stop test in WSL2)
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review round 1: quality - forged build.json target/symbolizer could run any file, nonzero exit without finding reported as no-crash, frames stop at unmatched lines, stale ignores headers (document), corpus bytes/seed count, unbounded fuzz.log, post-run exceptions leave interrupted, leak summary, comment/string tokenizer order; spec - verdict for class unknown, reproduce field, stats.seconds, fuzz-target-exited class, flags text, preserved definition, missing assertions (minimized reproduce, document fields, bounds, dict, Stop findings), catalog check evidence
- 2026-12-01 validate: returned to build - review round 1 findings
- 2026-12-01 build: green: round-1 fixes - Windows npx vitest run --project plugins tests/plugins/firmware-fuzzing.test.ts exit 0, 13 passed (llvm-mingw) incl. forged build.json, silent non-zero exit, option bounds, document fields, dictionary, minimized reproduce
- 2026-12-01 build: green: WSL2 Ubuntu 24.04 (7a4124f2 + patch) clang 18.1.3 tests/plugins/firmware-fuzzing.test.ts exit 0, 13 passed; vera catalog check --source plugins exit 0 (no line for firmware-fuzzing)
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: DEVIATION validate: --max-corpus-mb and the 256 MiB output cap (state limit) are verified by inspection of runner.py only, not by a test; seeds larger than --max-corpus-mb end in state limit at the first poll instead of a refusal; runtime DLLs next to target.exe are not hashed - accepted minor limits from review round 2
- 2026-12-01 validate: final: python .agentic/aegis.py check --task TASK-052cfe1a --strict --run exit 1; typecheck ok, help ok; lint (6 errors) and i18n (errors.providerOffline) fail exactly as on master bb4f4857, none in this task's files (biome check of plugins/firmware-fuzzing and the test is clean); vera catalog check exit 0; focused proof after the last code edit: Windows 13 passed (llvm-mingw 20261117), WSL2 13 passed (clang 18.1.3); only the spec text changed after that
- 2026-12-01 validate: DEVIATION validate: strict proof exits 1 on pre-existing lint/i18n failures shared with master - accepted, out of scope
- 2026-12-01 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=FQA-03 operations are inspect, build, run, reproduce, minimize, report; Windows clang is the pinned llvm-mingw 20261117 download (SanitizerCoverage + libFuzzer runtime archive), Linux uses the user's clang; verified sanitizers address and address,undefined; run/reproduce/minimize are device-write. | reason=User: tickets are not binding, best implementation; probes proved both platforms; llvm-mingw needs no MSVC. | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-052cfe1a.md
changed:
evidence: check --strict --run exit 1 (pre-existing lint/i18n only); typecheck/help ok; catalog check exit 0; vitest Windows+WSL2 13 passed exit 0
issues: pre-existing lint/i18n failures on master; native Ubuntu and a VERA session run open; corpus-bytes/output caps verified by inspection only
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/146-firmware-quality
- requirements:
  - REQ-FUNC-dd58f0c1 - Publish the official firmware-fuzzing plugin package
  - REQ-DATA-19157fe0 - Define the fuzzing operations, build record, run results, findings and exit codes
  - REQ-SEC-5e56602d - Refuse MCU-dependent modules, incompatible harnesses and inputs outside the workbench before compiling
  - REQ-REL-2003a12d - Bound fuzzing time, memory, input time and corpus size and keep a correct partial record on Stop
  - REQ-REL-c3ebe790 - Invalidate a build whose sources changed and prove a minimized input still reproduces
  - REQ-TEST-97d56160 - Prove fuzzing with planted defects on Windows and Linux with a real clang
- deviations: 2 recorded
  - validate: --max-corpus-mb and the 256 MiB output cap (state limit) are verified by inspection of runner.py only, not by a test; seeds larger than --max-corpus-mb end in state limit at the first poll instead of a refusal; runtime DLLs next to target.exe are not hashed - accepted minor limits from review round 2
  - validate: strict proof exits 1 on pre-existing lint/i18n failures shared with master - accepted, out of scope
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base cb7fb66: 51 file(s) changed, 2735 line(s) added
- checks: errors=0 warnings=59 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
