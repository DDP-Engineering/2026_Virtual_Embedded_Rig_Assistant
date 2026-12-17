# TASK-8647fdc4 - Open scoped local file links from chat

stage: done
type: feature
interaction: autopilot
requirements: REQ-UX-b97e0d0c, REQ-SEC-ef116f9a, REQ-UX-5c3a76db, REQ-UX-442043ad
parent:
branch: master
base: 0d07726f81a3cfba178782f281c038f86c40676b
opened: 2026-12-16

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

Problem: OBSERVED — Chat Markdown handles relative workbench links, but displays local absolute destinations and inline-code paths as text. HTML is excluded from automatic shell opening.
Desired outcome: STATED — clickable local paths and Markdown links in Chat, scoped to the workbench and its approved folders, with an explicit browser action for HTML reports.
Actors: OBSERVED — a Desktop user, the transcript renderer and the owning session host.
Primary scenario: STATED — click a local HTML report in Chat and open it in a browser.
Examples: STATED — D:\swap\Vision-C\Raport.html; INFERRED — a relative report in the workbench and a Markdown link using a local file URL.
Counterexamples: INFERRED — an unapproved path, program, network share or redirected file never becomes a shell launch.
In scope: STATED — workbench files and explicitly approved additional local roots on local master, using AEGIS.
Out of scope: INFERRED — changes to Files and its generic shell allowlist, launching executables, network shares, and running HTML in VERA’s renderer.
Constraints: OBSERVED — preserve the existing Markdown renderer, root restrictions, explicit approval grants, Display masking, and unrelated pending master changes.
Success signals: INFERRED — local text and Markdown targets produce click actions; the session host revalidates the target; an HTML confirmation displays the canonical target and opens it only on accept.
Evidence: OBSERVED — markdown.tsx, main/reveal-path.ts, workbench/path-guard.ts, REQ-UX-442043ad, and the user’s image.
Assumptions: INFERRED — keep the current default-app/reveal split for ordinary files and use the desktop’s HTML file association for the explicit report action.
Unknowns: No scope-blocking unknowns.
Decision-blocking questions: None.
Proposed behaviors: Implement the accepted scoped chat links and the explicit HTML browser action.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Recognize paths and explicit links in Chat | REQ-UX-b97e0d0c | Markdown AST nodes |
| Validate ownership and folder grants | REQ-SEC-ef116f9a | Session membership and PathGuard |
| Explicit HTML action with confirmation | REQ-UX-5c3a76db | Native modal with canonical file |
| Preserve source and workbench actions | REQ-UX-442043ad | Existing HTTP, default-app and reveal behaviors |


## Design

### Approach

Detect recognized local destinations in the Markdown AST of scoped completed chat messages.
Use file action buttons, preserving code fences, web links, citations and relative Files menus.
Keep the generic Files allowlist unchanged and route HTML through its own confirmed action.

### Interfaces and data

`session.localFile.open` carries a strict local path plus workbench and session IDs. Main uses
the owning workbench’s live additional-folder grants, PathGuard and protected application roots.
Regular allowlisted documents open through the OS, other files are revealed, and HTML opens via
the OS file association only after confirmation displaying its canonical path.

### Files and test seams

Shared path grammar and IPC, renderer Markdown and transcript, main scoped action and native
dialog integration. Renderer tests observe click requests; file action tests use real files
and injected confirmation/launch callbacks. Use existing browser and host test infrastructure.

### Risks and open decisions

Reject UNC and device forms, traversal, redirects, stale grants and protected paths. On HTML
confirmation acceptance, revalidate the canonical identity and file metadata before launching.
Known credentials are rejected before displaying a path or launching. The renderer never
navigates to the report. The operating system controls the associated HTML application.

### Requirement map

- REQ-UX-b97e0d0c — message-local Markdown AST transformation.
- REQ-SEC-ef116f9a — session-bound path resolution and grant rechecks.
- REQ-UX-5c3a76db — named browser action and native confirmation.
- REQ-UX-442043ad — retain web links and Files context actions.

Diagrams: [diagram_TASK-8647fdc4.md](diagram_TASK-8647fdc4.md).


## Log

- 2026-12-16 frame: journal opened
- 2026-12-16 frame: completed; next specify - User authorized the scoped chat link feature and HTML browser action (7 Done checklist item(s) left unticked)
- 2026-12-16 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-16 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-16 build: red: targeted Markdown and scoped file action test command exited 1; absolute/raw links were missing and the scoped action did not exist
- 2026-12-16 build: green: focused Vitest seven files exit 0 (73 passed, one platform skip), i18n/help/release notes exit 0, and built Windows additional-folders Electron E2E exit 0 (transcript click, canonical dialog path, cancel, accepted shell handoff, and denial after grant removal)
- 2026-12-16 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-16 validate: returned to build - Recognize bare document names and bind approved roots to saved canonical identities before opening.
- 2026-12-16 build: Round 1 red: both new bare-name and retargeted-grant regression assertions failed on the initial candidate. The correction recognizes bare document names and pins grant/workbench roots, then re-resolves the file after stat.
- 2026-12-16 build: Round 1 corrections green: the focused seven-file suite passed with 74 passes and one platform skip. Saved roots cannot be retargeted and bare document/HTML filenames are recognized without swallowing prose punctuation.
- 2026-12-16 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-16 validate: final: check --strict --run --full exit 0; lint, TypeScript, four locale catalogs and help passed. Strict reports zero errors. Two task-relevant uncovered-source advisories name test files already linked as tests in the requirements. Final focused Vitest passed 74, one platform skip. Built Windows Electron additional-folder E2E passed with the native dialog and launch intercepted, proving the handoff path and refusal after grant removal.
- 2026-12-16 validate: completed; next done
- 2026-12-17 done: User authorized committing all remaining changes from the shared master checkout.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-8647fdc4.md
changed: Scoped clickable Chat paths and confirmed HTML report opening
evidence: Strict AEGIS, 74 focused tests and Windows Electron E2E passed
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-16)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-UX-b97e0d0c - Activate local file paths in chat
  - REQ-SEC-ef116f9a - Confine chat file actions to the owning workbench grants
  - REQ-UX-5c3a76db - Confirm the local HTML browser action
  - REQ-UX-442043ad - Expose web tools and source links in the desktop
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 0d07726: 111 file(s) changed, 2305 line(s) added; 16 file(s) not content-scanned
- checks: errors=0 warnings=761 notes=44
- checklist: 9/9 done
