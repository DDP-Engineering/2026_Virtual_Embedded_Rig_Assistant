# TASK-c95f61d8 - Resume browser and dictation downloads, decode ANSI program output, explain an AppImage that cannot start

stage: done
type: fix
interaction: autopilot
requirements: REQ-DATA-c37d8a20, REQ-REL-b8025314, REQ-REL-b42456f7, REQ-REL-67962ba5, REQ-PLAT-5795593c, REQ-PLAT-3ed59662, REQ-PLAT-a58eb108, REQ-PLAT-79b55834
parent:
branch: master
base: 6db4c143238bae32208e32dac41ca0ae5f724f42
opened: 2026-12-30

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

Problem: STATED (review findings D-11, R-3, R-7; the user: "repara tot in afara de R-1"). OBSERVED: an interrupted
Chromium (about 200 MB) or Whisper (up to 250 MB) download starts again from zero; gcc, OpenOCD, findstr and
Python write file names in the ANSI code page, which VERA shows as U+FFFD; electron-builder's AppRun turns the
Chromium sandbox off where user namespaces are refused; VERA needs glibc 2.34 but nothing says or checks it.
Desired outcome: interrupted downloads continue, non-ASCII output is readable, the AppImage keeps its sandbox and
explains a system it cannot run on.
Actors: a user on a slow network; a Windows user with non-English file names; a Linux user of the AppImage or deb.
Primary scenario: the network breaks at 150 MB of the browser; Retry downloads the remaining part.
Examples: `gcc -c mainé.c` shows `mainé.c:1:9: error`. Ubuntu 24.04 without a profile gets a message, not a crash.
Counterexamples: a corrupt archive is never installed; bytes of a multi-byte ANSI code page stay U+FFFD.
In scope: those four behaviors. Added while validating: the trial package showed that the licence check of the
previous commit (6db4c143) refuses packages that were staged without use, so `copyDependency` leaves out
`onnxruntime-web` and type declarations, `sharp-libvips` gets its licence text, and two packaging tests of that commit
are completed. Out of scope: code signing (R-1, excluded by the user); output that a plugin's own
Python script reads and decodes itself.
Constraints: `master` is the default branch and the user asked to work there without pushing. The pre-release policy.
Success signals: the focused tests, and a real AppImage and deb started in Ubuntu 24.04 (WSL).
Evidence: OBSERVED with real programs on ACP 1252 / OEM 437: `cmd` and `where` write OEM (82), gcc, OpenOCD, findstr
and Python write ANSI (E9). VERA runs `cmd` after `chcp 65001`, so the ANSI page is the right fallback; the review
named OEM. OBSERVED: node-pty and better-sqlite3 need GLIBC_2.34 and GLIBCXX_3.4.29.
Assumptions: none. Unknowns: behavior on a distribution other than Ubuntu 24.04 is not observed.
Decision-blocking questions: none.
Proposed behaviors: the requirements below.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Decode ANSI program output on Windows | REQ-DATA-c37d8a20 | byte repair before the UTF-8 decoder |
| Resume an interrupted browser runtime download | REQ-REL-b8025314 | shared resumable download |
| Resume an interrupted dictation model download | REQ-REL-b42456f7 | shared resumable download, kept stage |
| Discard kept download parts | REQ-REL-67962ba5 | install, removal, age |
| Start the AppImage with the Chromium sandbox | REQ-PLAT-5795593c | own AppRun |
| Explain an AppImage that cannot use the sandbox | REQ-PLAT-3ed59662 | own AppRun |
| Name the system VERA for Linux needs | REQ-PLAT-a58eb108 | deb depends, own AppRun |
| Check the glibc need of packaged binaries | REQ-PLAT-79b55834 | symbol scan while packaging |

## Design

**Approach**: reuse core's resumable download (`provision-download.ts`), which already keeps a prefix, validates
ranges and hashes the whole file, instead of a second implementation. A small byte repair turns ANSI bytes into
UTF-8 before the existing decoder. An `AppRun` of our own in the packaged folder replaces electron-builder's, which
is copied first. Rejected: iconv-lite and the OEM page (measured wrong); an AppArmor profile written by VERA (needs root).

**Interfaces and data**: `fetchDependencyArchive(entry, destination, fetch, signal, { partials, progress })`; a full
disk is thrown, so dictation can still report "space". Parts are `resume-<sha256>.part` in the component's own folder;
a dictation stage with finished files stays for seven days. `OutputDecoder(encoding = ansiEncoding)`; the code page
is read once, at the first byte that is not UTF-8.

**Files and test seams**: see `affected_paths`; tests beside the code, the start script in `tests/packaging/`.

**Risks and open decisions**: a kept part is trusted only after the whole SHA-256 matches. The start script waits for
VERA only where namespaces are refused; elsewhere it replaces itself.

**Requirement map**: the design column of the coverage table.

## Log

- 2026-12-30 frame: journal opened
- 2026-12-30 frame: completed; next specify - autopilot; the user asked for these repairs (7 Done checklist item(s) left unticked)
- 2026-12-30 specify: completed; next design - autopilot; the user asked for these repairs (7 Done checklist item(s) left unticked)
- 2026-12-30 design: completed; next build - autopilot; the user asked for these repairs (6 Done checklist item(s) left unticked)
- 2026-12-30 build: red: vitest runtime.test.ts models.test.ts exit 1 - no resume, no kept part (REQ-REL-b8025314, REQ-REL-b42456f7, REQ-REL-67962ba5)
- 2026-12-30 build: green: vitest core plugins exit 0, ANSI output (REQ-DATA-c37d8a20); its tests were written with the code, no red run
- 2026-12-30 build: ruling: REQ-REL-3dbf3b83 and REQ-REL-b48a282e keep Cancel as discard; only network, time limit and closing VERA keep a part
- 2026-12-30 build: green: vitest browser dictation core/plugins packaging exit 0 on Windows (119 + 577 + 26) and Ubuntu 24.04; real 0.16.0 program under the new start script: refused namespaces explained, allowed ones start (REQ-PLAT-*)
- 2026-12-30 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-30 validate: returned to build - round 1: spec 5 (REQ-FUNC-2871462b text, French help, kept part on too little space, executableArgs test, scope note); quality 5 (full disk fails one plugin program only, CXXABI and GLIBC_ABI symbols, host-to-decoder test, signals to the AppImage script, full path of reg.exe)
- 2026-12-30 build: green: vitest core/plugins, packaging, process-hosts, browser, dictation exit 0: 751 passed on Windows, 744 on Ubuntu 24.04 (all requirements)
- 2026-12-30 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-30 validate: after the verdicts: one phrase in knowledge/dictation.md, asked for by the specification review as non-blocking
- 2026-12-31 validate: final: check --strict exit 0 (98 warnings: files of the other session and uncovered paths); typecheck, lint, check:help, check:i18n, check:release-notes exit 0; vitest focused 751 passed Windows, 744 Ubuntu; test:plugins exit 1: 1517 passed, 3 files need asyncua/pymodbus (not installed here), 2 raspberry-pi-linux tests lost the systemd user manager that a cleanup command of this session stopped, probe-rs fails since 7ca66fa9 (other session)
- 2026-12-31 validate: manual: trial packages built on Windows (exe 303 MB, zip 364 MB) and Ubuntu (deb 284 MB, AppImage 328 MB); AppImage content and deb program started; real 0.16.0 program under the final script explained refused namespaces, ended on SIGTERM; package smoke on Windows stops at logman, 11 embeddings were computed in it; DEVIATION validate: no --run and no full suite - verification policy
- 2026-12-31 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-c95f61d8.md
changed:
evidence: focused suites, static checks and both reviews passed; plugin suite failures explained in the log
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-31)

- stage: validate; type: fix; branch: master
- requirements:
  - REQ-DATA-c37d8a20 - Decode ANSI program output on Windows
  - REQ-REL-b8025314 - Resume an interrupted browser runtime download
  - REQ-REL-b42456f7 - Resume an interrupted dictation model download
  - REQ-REL-67962ba5 - Discard kept download parts
  - REQ-PLAT-5795593c - Start the AppImage with the Chromium sandbox
  - REQ-PLAT-3ed59662 - Explain an AppImage that cannot use the sandbox
  - REQ-PLAT-a58eb108 - Name the system VERA for Linux needs
  - REQ-PLAT-79b55834 - Check the glibc need of packaged binaries
- deviations: 1 recorded
  - validate: no --run and no full suite - verification policy
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 6db4c14: 120 file(s) changed, 3893 line(s) added
- checks: errors=0 warnings=110 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
