# TASK-1a23ec4a - Offer the Windows portable ZIP for portable updates

stage: done
type: change
interaction: autopilot
requirements: REQ-PLAT-f905ba1a
parent:
branch: master
base: 107113444b716e586fc18a78c9732784f9fc6a04
opened: 2026-12-16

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

Problem: STATED A portable update opens the Windows installer. OBSERVED The backend chooses `.exe` for every Windows distribution and 0.14.0 `latest.yml` contains only the installer.
Desired outcome: STATED A portable update downloads the matching portable package. STATED REQ-PLAT-f905ba1a requires confirmation before opening the current offer and denies in-app download or install for portable copies.
Actors: A user running Windows VERA from an extracted portable ZIP.
Primary scenario: A newer version appears and the user confirms the download link. The browser receives the ZIP URL.
Examples: With both `VERA-1.2.0-win-x64.exe` and `VERA-1.2.0-win-x64.zip` in the feed, the portable edition links the ZIP.
Counterexamples: The installed Windows edition uses NSIS. Managed Linux continues to offer the `.deb`.
In scope: Windows channel metadata, portable link selection, delivery verification, regression tests and release notes.
Out of scope: Replacing files automatically, changing profile data, changing a published release or retagging.
Constraints: STATED AGENTS.md uses local master with a recorded base. Existing feed origin checks, digest metadata and approval remain in effect.
Success signals: Release channel includes both real Windows files with sizes and SHA-512 digests. A missing or unsafe ZIP leaves the version notice with no download link.
Evidence: OBSERVED `update-backend.ts`, released Windows `latest.yml` and the existing `VERA-0.14.0-win-x64.zip`.
Assumptions: INFERRED The requested package change retains the current confirmation and manual extraction flow.
Unknowns: None affecting the scoped change.
Decision-blocking questions: None.
Proposed behaviors: Publish the existing ZIP in each Windows channel manifest and select it only for portable Windows.

## Requirement coverage

| Behavior | Requirement | Design | Verification |
| --- | --- | --- | --- |
| Confirmed update link matches the running distribution | REQ-PLAT-f905ba1a | Portable selects the ZIP entry from the channel. The Windows build lists both artifacts. | Backend selection and missing/unsafe ZIP checks, channel manifest and delivery checks, packaged portable probe. |

## Design

**Approach.** After Electron Builder creates both Windows artifacts, append the ZIP to each Windows channel's existing `files` list. Keep the primary installer fields and NSIS metadata intact. The portable backend resolves only the ZIP entry through the existing feed boundary.

**Interfaces and data.** The ZIP entry uses the existing `url`, `size`, and `sha512` fields. The build hashes the actual archive. Delivery verification checks that Windows channel metadata names both artifacts. Missing or unsafe portable links appear as absent while version detection still works.

**Files and test seams.** `package.mjs` emits metadata, `delivery-common.mjs` checks it, and `update-backend.ts` selects the matching file. Test selectors are in `update-backend.test.ts`, `delivery.test.ts` and the packaged updater probe.

**Risks and open decisions.** Keep the ZIP after the NSIS entry so legacy metadata and installed Electron Updater consumers keep the installer. Preserve confirmed external opening and existing trust checks. Published 0.14.0 source and assets are outside this task.

**Requirement map.** REQ-PLAT-f905ba1a ties producer, verifier, distribution selection, and the confirmed external download.

## Log

- 2026-12-16 frame: journal opened
- 2026-12-16 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-16 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-16 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-16 build: red: focused Windows updater Vitest exit 1; portable got the EXE instead of the ZIP (REQ-PLAT-f905ba1a)
- 2026-12-16 build: green: focused Windows Vitest exit 0, 41 passed across update backend/service, update packaging, delivery, and GitHub release (REQ-PLAT-f905ba1a)
- 2026-12-16 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-16 validate: Windows final strict check exit 0: lint, typecheck, i18n and help passed; 0 errors, advisory warnings include shared-tree edits and historical records. Release-notes check exit 0 and focused backend plus delivery rerun exit 0 with 20 passing tests. Independent reviewers reconfirmed after adding the delivery helper to the package input fingerprint.
- 2026-12-16 validate: The native build created both NSIS and ZIP targets for 0.31.0 and 0.31.1. Initial probe verified the ZIP offer then timed out before confirming because the Updates section was not selected. Fixed the probe navigation. The focused Windows native replay verified the original app, ASAR, EXE and ZIP digests; only metadata was requested in automatic mode, in-app download was denied, and the window opened the exact ZIP link only after confirmation. Replay exit 0; probe and package Node syntax checks and git diff --check exit 0.
- 2026-12-16 validate: completed; next done (9 Done checklist item(s) left unticked)
- 2026-12-16 done: The user explicitly authorized a local commit on master for the validated Windows portable updater correction.

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-1a23ec4a.md
changed: Windows portable updates now offer the release ZIP, with both Windows assets verified in channel metadata
evidence: Focused Windows Vitest 41 passed; strict static checks exit 0; verified packaged Windows portable ZIP confirmation, exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 3

## Delivery report (2026-12-16)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-PLAT-f905ba1a - Announce portable and managed updates
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=3
- diff vs task base 1071134: 79 file(s) changed, 2182 line(s) added
- checks: errors=0 warnings=724 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
