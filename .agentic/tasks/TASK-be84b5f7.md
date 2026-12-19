# TASK-be84b5f7 - Prefill new workbench instructions from an agent instructions file

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-edbecac8, REQ-FUNC-fb33bffd, REQ-UX-7f289a2c
parent:
branch: master
base: 51730632e7aa55fa406d79b3238df0db6b22e0b6
opened: 2026-12-18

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

Problem: A folder that already carries instructions for another coding agent (AGENTS.md, CLAUDE.md, ...) starts a new VERA workbench from the generic template, so the engineer copies those instructions by hand. (STATED: "la creerea unui new workbench, daca acel folder are in root un fisier agents.md - sa preia acel fisier in instructions, automat"; OBSERVED: `WorkbenchService.inspect` in `05_Software/src/libraries/core/src/workbench/service.ts:766` reads only `.vera/WORKBENCH.md`, and `workbench-create.tsx:136` falls back to `workbenchTemplate(name)`.)
Desired outcome: On New Workbench, for a folder with no `.vera/WORKBENCH.md`, the Instructions draft is the content of the first agent instructions file found in the folder root, in the order AGENTS.md, CLAUDE.md, QWEN.md, GEMINI.md, .github/copilot-instructions.md; with none, the template as today. (STATED: order AGENTS > CLAUDE > QWEN; STATED: "Add Gemini and Copilot" after the proposed order AGENTS, CLAUDE, QWEN, GEMINI, Copilot.)
Actors: The engineer creating a workbench in the desktop app.
Primary scenario: The engineer chooses a folder holding AGENTS.md and CLAUDE.md; the Instructions section shows AGENTS.md's text, editable, with a note naming AGENTS.md; Create writes that text (or the engineer's edit of it) to `.vera/WORKBENCH.md`.
Examples: Root with CLAUDE.md and QWEN.md only -> CLAUDE.md's text. Root with only `.github/copilot-instructions.md` -> that text. Root with no candidate -> the workbench template.
Counterexamples: A folder that already has `.vera/WORKBENCH.md` keeps that file read-only, whatever agent files exist (OBSERVED: REQ-UX-7f289a2c, REQ-FUNC-3815bacc). An `AGENTS.md` in a subfolder is not used (STATED: "in root").
In scope: Detection during folder inspection (core), the inspection result carrying the source file name, the creation page prefill and its note in four languages, help page, requirement updates.
Out of scope: Keeping WORKBENCH.md in sync with the agent file after creation (STATED: "la creerea"); following references or `@path` imports inside the copied file; folder-based rule sets (Cursor `.mdc`, Windsurf, Roo, Kiro) (STATED: the user accepted the five-file list that excluded them).
Constraints: Branch is master, the repository default branch (OBSERVED: `git branch --show-current`). Inspection never writes to the folder (OBSERVED: `inspect` doc comment, REQ-UX-7f289a2c "unsaved draft"). REQ-UX-7f289a2c's "prefilled from the workbench template" changes at the user's request.
Success signals: Unit tests on `inspect` for each priority step and the fallback; renderer test that the draft shows the agent text with the note; creation writes it to WORKBENCH.md.
Evidence: service.ts:766-790, workbench-create.tsx:135-166, ipc.ts `workbenchInspectionSchema`, REQ-UX-7f289a2c, REQ-FUNC-3815bacc, REQ-DATA-446edf2a (WORKBENCH.md context limit 1-128 KiB).
Assumptions: Matching the five names case-insensitively in the root serves the request on case-sensitive file systems too (INFERRED from the user writing "agents.md", "claude" in lower case and the files' usual upper-case names).
Unknowns: Behaviour for an over-large or symlinked candidate was not stated (UNKNOWN); proposals below.
Decision-blocking questions: none.
Proposed behaviors: (1) A candidate that is a symbolic link, not a regular file, larger than 128 KiB (the largest WORKBENCH.md context limit, REQ-DATA-446edf2a), or not valid UTF-8 is skipped and the next one is tried; (2) the note reads "Instructions taken from <file>"; (3) the inspection result names the source file so the renderer can show it.

## Requirement coverage

| Behavior | Requirement | Action |
|---|---|---|
| Inspection returns the first usable agent file in the stated order, case-insensitive, root only, with its name; none when no candidate | REQ-FUNC-edbecac8 | created |
| A symlinked, non-regular, over-128-KiB or non-UTF-8 candidate is skipped without failing inspection | REQ-FUNC-fb33bffd | created |
| The creation page prefills Instructions from that file with a note naming it, else the template; WORKBENCH.md still wins read-only | REQ-UX-7f289a2c | revised |
| Creation writes the draft (prefilled or edited) to WORKBENCH.md | REQ-FUNC-3815bacc | reused, unchanged |

## Design

**Approach.** Detection lives in `WorkbenchService.inspect` (core), which already reads `.vera/WORKBENCH.md` and never writes (REQ-UX-7f289a2c "unsaved draft"). When no WORKBENCH.md is kept, a new private `agentInstructions(folder)` walks the five candidates in order and returns the first usable one. The renderer only chooses what to show: kept WORKBENCH.md, then the engineer's edit, then the agent draft, then the template. Rejected: reading the agent file in the renderer or at Create time — the engineer must see and edit the text before anything is written (REQ-FUNC-3815bacc writes exactly the submitted draft).

**Interfaces and data.** `workbenchInspectionSchema` (shared `ipc.ts`) gains `agentInstructions: { file: string; text: string } | null`; `file` is root-relative with `/` and the file's real letter case (e.g. `CLAUDE.md`, `.github/copilot-instructions.md`). `instructions` keeps its meaning (the kept WORKBENCH.md). Candidates: `agents.md`, `claude.md`, `qwen.md`, `gemini.md` in the root, then `copilot-instructions.md` inside a root `.github` folder; names compared lower-cased, an exact conventional spelling preferred when several spellings exist (REQ-FUNC-edbecac8). Each candidate is `lstat`ed: a link, a non-file, or size above 128 KiB is skipped; the bytes are decoded with a fatal UTF-8 decoder and a decoding error skips it (REQ-FUNC-fb33bffd). A `.github` that is a link or not a folder is skipped. Read errors other than ENOENT on one candidate skip it; inspection never fails because of an agent file.

**Files and test seams.**
- `libraries/shared/src/ipc.ts` — schema field; `workbench-create-ipc.test.ts` round-trip.
- `libraries/core/src/workbench/service.ts` — `inspect` + helper; `service.test.ts` cases for order, case, subfolder, skip rules, kept WORKBENCH.md (REQ-FUNC-edbecac8, REQ-FUNC-fb33bffd).
- `apps/desktop/src/renderer/components/workbench-create.tsx` — prefill and note `create.instructionsFromAgent` ({{file}}) in en/ro/de/fr; renderer mock API returns the field; `session/workspace.test.ts` (REQ-UX-7f289a2c).
- `05_Software/help/*/workbenches.md` — one sentence per language.

**Risks.** Security: links are skipped so the draft cannot pull a file from outside the folder; the text only becomes instructions after the engineer presses Create. Size: 128 KiB matches the largest WORKBENCH.md context limit (REQ-DATA-446edf2a), so the copied text never exceeds what a workbench can use.

**Requirement map.** REQ-FUNC-edbecac8: order, case, root only, name returned. REQ-FUNC-fb33bffd: skip rules. REQ-UX-7f289a2c: prefill precedence and note. REQ-FUNC-3815bacc: no design impact.

## Log

- 2026-12-18 frame: journal opened
- 2026-12-18 frame: completed; next specify - scope recorded (autopilot) (7 Done checklist item(s) left unticked)
- 2026-12-18 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-18 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-18 build: red: npx vitest run src/libraries/core/src/workbench/service.test.ts -t 'agent instructions|inspects a chosen folder' exit 1 - inspection has no agentInstructions (REQ-FUNC-edbecac8, REQ-FUNC-fb33bffd)
- 2026-12-18 build: green: npx vitest run src/libraries/core/src/workbench/service.test.ts -t 'agent instructions|inspects a chosen folder' exit 0 (REQ-FUNC-edbecac8, REQ-FUNC-fb33bffd)
- 2026-12-18 build: red: npx vitest run src/apps/desktop/src/renderer/components/session/workspace.test.ts -t 'agent instructions file' exit 1 - Instructions showed the template instead of the agent file (REQ-UX-7f289a2c)
- 2026-12-18 build: green: npx vitest run workspace.test.ts workbench-create-ipc.test.ts workbench/service.test.ts mockApi.test.ts exit 0, 179 passed 2 skipped; check:i18n, check:help, tsc -b exit 0 (REQ-FUNC-edbecac8, REQ-FUNC-fb33bffd, REQ-UX-7f289a2c)
- 2026-12-18 build: DEVIATION design: diagrams (structure, sequence, state) not drawn before build - build is complete; cost: no visual design review before code
- 2026-12-18 build: check: errors=0; remaining warnings are repository-wide, none on this task's requirements
- 2026-12-18 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-18 validate: review round 1: spec approved (note: informal German wording); quality changes_required - (1) lstat then readFile can follow a swapped link, block on a FIFO or load a grown file; (2) file-link test silently returns on Windows; (3) entryNamed tries only one spelling per name
- 2026-12-18 validate: returned to build - quality review round 1: TOCTOU read, silent Windows skip, one spelling per name
- 2026-12-18 build: fix round 1: agent file read through one handle opened O_NOFOLLOW|O_NONBLOCK, dev/ino compared with lstat, at most 128 KiB+1 bytes read; .github re-lstat after read; every spelling of a name tried; file-link case moved to it.skipIf(win32) test; German note formal. Limitation: the POSIX-only test (file link, two spellings) cannot run on this Windows host, so its red/green is unobserved here; the swap race is covered by inspection, not a test
- 2026-12-18 build: green: npx vitest run workbench/service.test.ts session/workspace.test.ts workbench-create-ipc.test.ts mockApi.test.ts exit 0 (179 passed, 3 skipped incl. the POSIX-only test); tsc -b exit 0; check:i18n exit 0
- 2026-12-18 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-18 validate: DEVIATION validate: check --strict --run (full suite) replaced by focused proof - the user forbids full-suite runs; misses suites outside the four focused files and e2e
- 2026-12-18 validate: final: npx vitest run workbench/service.test.ts session/workspace.test.ts workbench-create-ipc.test.ts mockApi.test.ts exit 0 (179 passed, 3 skipped); tsc -b exit 0; check:i18n, check:help exit 0; lint 2 pre-existing warnings; check --task --strict ok, errors=0, warnings repo-wide from the uncommitted F9/H4/H5 batch. Not executed here: the POSIX-only test (file-link clause of REQ-FUNC-fb33bffd, spelling clause of REQ-FUNC-edbecac8) - no Linux host or CI workflow. CHANGELOG line added after review approval (docs only).
- 2026-12-18 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-be84b5f7.md
changed: service.ts agentInstructions, ipc.ts schema field, workbench-create.tsx prefill and note, 4 locales, 4 help pages, mock, tests
evidence: focused vitest exit 0 (179 passed, 3 skipped); tsc -b exit 0; check --strict ok
issues: POSIX-only test not executed on this Windows host
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-18)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-edbecac8 - Find an agent instructions file when inspecting a folder
  - REQ-FUNC-fb33bffd - Skip an unusable agent instructions file
  - REQ-UX-7f289a2c - Edit workbench configuration on the creation page
- deviations: 2 recorded
  - design: diagrams (structure, sequence, state) not drawn before build - build is complete; cost: no visual design review before code
  - validate: check --strict --run (full suite) replaced by focused proof - the user forbids full-suite runs; misses suites outside the four focused files and e2e
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 5173063: 88 file(s) changed, 2437 line(s) added
- checks: errors=0 warnings=766 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
