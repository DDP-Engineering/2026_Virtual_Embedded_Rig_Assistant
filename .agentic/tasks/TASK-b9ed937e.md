# TASK-b9ed937e - Copy images, artifacts and capture evidence into a branch (#449)

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-f80afabb, REQ-REL-4c1f705f, REQ-DATA-2212c81e, REQ-DATA-74c8f1c8, REQ-DATA-58faffa8, REQ-DATA-a8302e85, REQ-DATA-4d662bc2, REQ-FUNC-d4eb6db7, REQ-FUNC-b8ab045f, REQ-FUNC-2b3b35c4, REQ-REL-a530a245
parent:
branch: develop
base: 96e969cb91d1fa6dbf164742b297a9dbf6a4435e
opened: 2026-12-25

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

Problem: STATED (#449): `SessionService.branch` leaves the paths of pasted images pointing to the original's folder and leaves out its artifacts and all `tool_calls` rows. OBSERVED: `writeBranch` in `sessions/branch.ts`; `SessionService.delete` removes `.vera/attachments/<session>/`, `.vera/artifacts/<session>/` and the rows, so a branch loses them when its original is deleted.
Desired outcome: STATED (#449): "A branch keeps its images, artifacts and network capture citations after the original session is deleted."
Actors: The desktop user, later through the interface of #450; the model, which receives the image paths; `ArtifactStore`, the pasted-image code and `networkCaptureContext`.
Primary scenario: STATED (#449): the user branches a session with a pasted image, an artifact and a capture citation, then deletes the original; the branch still shows and opens them.
Examples: STATED (#449): a pasted image, an image from Files, an artifact, a replaced artifact and a capture citation, also after the original is deleted; `view_image` under the branch's path; a summary that covers a pasted image.
Counterexamples: STATED (task brief): a text that merely contains the original's session ID does not change; without a pasted image in the kept part, the copied rows stay byte for byte the same. STATED (#449): an artifact replaced after the cut is left out; no other `tool_calls` row is copied; an image from Files is not copied.
In scope: STATED (#449): changes 1 to 5, tests for each "Done when" item, the new requirement and the component description of sessions.
Out of scope: STATED (task brief): IPC channel, interface, CHANGELOG and release notes (#450), the database schema, the version.
Constraints: STATED (#449): never write to the original; copy, no hard links; use the existing path checks of the pasted-image code and of `ArtifactStore`; the core imports nothing from Electron; no migration. STATED (BRN-01 hand-over): no other `session.updated` between `session.branched` and the one with the title. STATED (task brief): work on `develop`, base `96e969cb`; the user authorized one local commit per ticket on `develop`, made by the coordinating session, so this task leaves its candidate uncommitted; only focused tests, the Wireshark plugin's own test file once; no Gitea write. `check` measures its diff against `master`, which is many commits behind; this change is the diff against `96e969cb`.
Success signals: STATED (#449): the five "Done when" items, on Windows and Linux.
Evidence: OBSERVED: `sessions/branch.ts`, `sessions/service.ts` (`branch`, `delete`, `networkCaptureContext`, `transcript`, `compactor`, `close`), `sessions/composer-images.ts`, `sessions/session-images.ts`, `artifacts/store.ts`, `agent/compaction.ts`, `wireshark/citations.ts`, `tools/view-image.ts`, `storage/repos/messages.ts`, `shared/src/events.ts`, `shared/src/session-state.ts`, tickets #447, #449, #450 and the BRN-01 hand-over.
Assumptions: INFERRED: a tool result is JSON text inside a JSON row, so a Windows path in it has four backslashes; the replacement accepts any number. INFERRED from "its earlier content no longer exists on disk": an artifact that the original cannot open any more is left out like a replaced one, and a system error of a copy stops the branch.
Unknowns: none that change the outcome.
Decision-blocking questions: none
Proposed behaviors: accepted in autopilot, each a consequence of the goal: (1) branching a branch before a copied turn keeps the artifacts saved before that turn, as BRN-01 already does for the conversation; (2) a summary that no longer fits the original's messages does not become valid in the branch; (3) a turn that starts and ends in the original while the files are copied does not enter the branch.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| Own copies of pasted images, under the branch's path | REQ-DATA-f80afabb | `usedImages`, `copySessionImages`, `moveStoredImages` |
| A missing image file does not stop the branch | REQ-REL-4c1f705f | `copySessionImages` skips ENOENT |
| Own copies of artifacts | REQ-DATA-2212c81e | `copyArtifacts`, `ArtifactStore.copy`, `artifact.saved.turnId` |
| Replaced, missing or changed artifacts are left out | REQ-DATA-74c8f1c8 | `copyArtifacts`; every refusal of `ArtifactStore.verified` |
| Capture citations open in the branch | REQ-DATA-58faffa8 | `writeBranch` copies the rows; `networkCaptureContext` accepts both IDs |
| Same history and saved summary, apart from the image folder | REQ-DATA-a8302e85 (revised) | `moveStoredImages` computes the fingerprint again |
| The original's rows and files stay as they are | REQ-DATA-4d662bc2 (revised) | only reads of the original |
| Events and rows before the cut | REQ-FUNC-d4eb6db7 (verification revised) | unchanged copy; `moveStoredImages` changes only rows with an image path |
| The returned message names the branch's images | REQ-FUNC-b8ab045f | `moveDraft`: the same replacement |
| A turn that starts during the copy: BUSY | REQ-FUNC-2b3b35c4 (verification revised) | checks repeated in the transaction |
| A failure leaves no folder and no session | REQ-REL-a530a245 (revised) | `SessionService.branch` removes both folders |

## Design

**Approach**

- `SessionService.branch` checks the request, then runs in the write queue: fix the cut, copy the files, and write everything in the transaction of #448, which repeats the checks (REQ-FUNC-2b3b35c4). Saving an artifact and deleting a session use the same queue, so neither can happen between the copy and the rows. On any error the two folders of the branch are removed before the queue goes on (REQ-REL-a530a245); `close` waits for the queue, so this also holds when VERA closes.
- A pasted image is recognized by its path: `.vera`, `attachments`, the original's ID, and a file name that starts with a UUID, with `/` or any number of `\` between them. The same pattern, applied to the stored JSON text, finds the images in use and replaces the folder name (REQ-DATA-f80afabb). Only rows that contain such a path are written again; the rest stays the copy that SQLite made (REQ-FUNC-d4eb6db7).
  Rejected: parsing the JSON and changing `images` arrays; tool arguments, tool results and summaries also hold the path, and writing the JSON again could change other bytes.
- The cut at the end is a fixed event and row number, no longer "everything": a turn may start and end while files are copied, and its images would not be copied.

**Interfaces and data**

- `copySessionImages(root, from, to, ids, managedRoots, authorize)` in `composer-images.ts` reads with `readGuardedFile` and writes with the existing `storeOriginal`, which now takes the complete file name. A missing file or folder is skipped (REQ-REL-4c1f705f); any other error stops the branch.
- `ArtifactStore.copy(id, sessionId)` verifies the file, writes it under the same name and returns the new row, not yet saved. The branch leaves out an artifact that `verified` refuses, because the original cannot open it either (REQ-DATA-74c8f1c8); a system error, such as a full disk, stops the branch. The date stays the date of the save.
- `copyArtifacts` compares the turn of the last `artifact.saved` with the turns before the cut (REQ-DATA-2212c81e). The branch records its `artifact.saved` events after the copied events, as the ticket asks. There their position no longer tells when the artifact was saved, so these events carry the new optional `turnId`. Without it, a branch of the branch before a copied turn would lose every artifact. The reducer drops the field: the snapshot does not change.
  Rejected: leaving the original's events in place with a new ID; the ticket asks for new events after the copied ones.
- Capture rows are copied for every `tool.done` of the branch whose stored call is a successful `wireshark_capture`, as `<branch ID>/<call ID>`. `networkCaptureContext` looks for both IDs, so a branch of a branch works the same way (REQ-DATA-58faffa8).
- `messagesFingerprint` is exported from `agent/compaction.ts`, and `storedTranscript`, the messages as the runtime receives them, moves from the session service to `agent/message-images.ts`. A fingerprint covers the history as a turn builds it, with a reply added after a stopped turn and a note in the result of an earlier `view_image`; so `turnHistory` uses the runtime's `buildContext` and its `withoutResultImage`, which is moved out of `run`. When a copied message changed, each saved summary whose fingerprint fits the original's history gets the fingerprint of the branch's history; one that did not fit stays invalid (REQ-DATA-a8302e85).
- Order of the last events: `message.withdrawn`, `artifact.saved`, `session.branched`, `session.updated`.

**Files and test seams**

- core `sessions/branch.ts`, `sessions/service.ts`, `sessions/composer-images.ts`, `artifacts/store.ts`, `agent/compaction.ts`, `agent/message-images.ts`, `agent/runtime.ts`; shared `events.ts`, `session-state.ts`.
- `sessions/branch-files.test.ts` (new): `SessionService.branch` with real files, a scripted model that accepts images, and a stored `wireshark_capture` result. `sessions/branch.test.ts` keeps the text cases. `shared/src/session-state.test.ts`: `turnId` of `artifact.saved`.

**Risks and open decisions**

- The branch now waits for the write queue, for example for a file change that is being applied.
- VERA stops between the copy and the transaction: an unused folder stays under `.vera/` (accepted in #447).
- The model's requests in a branch with pasted images differ from the original's from the first image on (accepted in #449).
- An artifact's own text is copied unchanged, also when it mentions the path of a pasted image.

**Requirement map**

The design column of the coverage table names the decision for each requirement. REQ-SEC-86010eb5 (artifact files stay in their own session's folder and are removed with it) stays as it is: the copy lies in the branch's folder and uses the store's own path checks.

Diagrams: [diagram_TASK-b9ed937e.md](diagram_TASK-b9ed937e.md)

## Log

- 2026-12-25 frame: journal opened
- 2026-12-25 frame: completed; next specify
- 2026-12-25 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-25 design: completed; next build
- 2026-12-25 build: red: npx vitest run src/libraries/core/src/sessions/branch-files.test.ts exit 1, 11 failed of 11 - a branch has no image, artifact or capture copies, its paths name the original, and ArtifactStore.copy does not exist (all requirements of this task)
- 2026-12-25 build: green: npx vitest run src/libraries/core/src/sessions/branch-files.test.ts exit 0, 11 passed (all requirements of this task)
- 2026-12-25 build: green: npx vitest run of branch, branch-files, branch-turn, artifacts, composer-images, session-images, view-image, compaction-durable, compaction-advanced, service, export, bookmarks (core sessions), citations and compaction (core agent), shared session-state and renderer artifacts-tab exit 0, 247 passed, 1 skipped; npm run typecheck exit 0; npm run lint exit 0
- 2026-12-25 build: green: npx vitest run --project plugins tests/plugins/wireshark-tshark.test.ts exit 0, 22 passed, 3 skipped (REQ-DATA-58faffa8); run once, as the ticket asks
- 2026-12-25 build: evolution reviewed: the 10 changed files are those of the design; check: errors=0, the warnings are size and ticket-pattern notes on records this task did not add
- 2026-12-25 build: completed; next validate
- 2026-12-25 validate: review round 1 (two independent subagents, behavior and code): (1) blocking: a summary that covers a stopped turn or a view_image result is not reused in the branch, because the fingerprint is computed over the messages as the runtime builds them, not over the stored rows (REQ-DATA-a8302e85); (2) blocking: an artifact file above 5 MiB or a folder in its place refuses the branch (REQ-DATA-74c8f1c8); minor: REQ-FUNC-b8ab045f does not mention the branch's image paths, the file comparison of REQ-DATA-4d662bc2 lacks archived and running originals, agent-runtime.md line 43 is out of date, no test for imagesRejected in a covered message, for an image that only an event names and for one that only the returned text names
- 2026-12-25 validate: Linux (WSL2 Ubuntu-24.04, own copy in the home folder, setup.py), candidate of round 1: vitest run of the new and changed core and shared test files exit 0, 143 passed; branching a session with 700 turns, 2100 captures, 23 summaries and 17 MB of transcript takes 1.1 s
- 2026-12-25 validate: returned to build - review round 1: summary fingerprint over the runtime's view, unreadable artifact files, test gaps
- 2026-12-25 build: red (round 1 findings, Linux copy): npx vitest run src/libraries/core/src/sessions/branch-files.test.ts exit 1, 3 failed of 13 - both summary cases make new summary calls in the branch (REQ-DATA-a8302e85), an oversized artifact file refuses the branch with INVALID (REQ-DATA-74c8f1c8)
- 2026-12-25 build: green (round 1 findings, Windows): npx vitest run of the branch tests exit 0, 40 passed; of 19 files (core agent runtime, compaction, context; sessions branch, view-image, session-images, compaction, artifacts, composer-images, service; shared session-state) exit 0, 296 passed, 1 skipped; typecheck exit 0; lint exit 0. Single-fault checks in a copy: 9 of 10 caught; the tenth showed that a second view of the history was needless, and it was removed
- 2026-12-25 build: found outside the scope, not changed: a summary written between turns that covers a view_image result never fits the next turn, because ContextCompactor.background gets the history without the note withoutResultImage adds. Measured in an ordinary session in a copy: 16 summary calls instead of 6. Proposed as a follow-up
- 2026-12-25 build: completed; next validate
- 2026-12-25 validate: Linux (WSL2 Ubuntu-24.04), corrected candidate: npx vitest run of branch, branch-files, branch-turn, artifacts, composer-images, session-images, view-image, compaction-durable, compaction-advanced (core sessions), core agent runtime and shared session-state exit 0, 152 passed
- 2026-12-25 validate: difference from the ticket: artifact.saved has a new optional turnId, used only in a branch. The ticket puts these events after the copied events, where their position no longer tells when the artifact was saved; without turnId a branch of a branch before a copied turn would lose every artifact
- 2026-12-25 validate: review round 2: both approved. Left as they are, not blocking: an existing but unreadable pasted image (a folder in its place, a file above 64 MiB) stops the branch with an ordinary error; Compact now in a branch may make a summary call where the original answers unavailable. The task diagram now lists runtime.ts and message-images.ts
- 2026-12-25 validate: context pages: project.md and environment.md say nothing about branching a session, so nothing in them changed
- 2026-12-25 validate: final: python .agentic/aegis.py check --task TASK-b9ed937e --strict --run exit 0; lint, typecheck, i18n and help ok; errors=0 warnings=38 notes=39. The warnings are page sizes, ticket patterns and journal headers of other records, and uncovered-source for the two test files, which the requirements name in linked_tests. test is not in [check] run; the full suite was not run, as the task brief asks
- 2026-12-25 validate: completed; next done

## Rulings

- RULING-001 | date=2026-12-25 | decision=One local commit per ticket on develop, made by the coordinating session; this task leaves its candidate uncommitted | reason=The user authorized it for the epic; relayed in the task brief | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-b9ed937e.md
changed: .agentic/tasks/diagram_TASK-b9ed937e.md
evidence: check --strict --run exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-25)

- stage: validate; type: feature; branch: develop
- requirements:
  - REQ-DATA-f80afabb - Give a branch its own copies of pasted images
  - REQ-REL-4c1f705f - Branch a session whose pasted image file is missing
  - REQ-DATA-2212c81e - Copy artifacts into a branch
  - REQ-DATA-74c8f1c8 - Leave replaced artifacts out of a branch
  - REQ-DATA-58faffa8 - Copy capture evidence into a branch
  - REQ-DATA-a8302e85 - Send the copied history of a branch unchanged
  - REQ-DATA-4d662bc2 - Leave the original session unchanged when it is branched
  - REQ-FUNC-d4eb6db7 - Branch a session before a turn or at its end
  - REQ-FUNC-b8ab045f - Return the message of the turn a branch leaves out
  - REQ-FUNC-2b3b35c4 - Refuse to branch the end of a working session
  - REQ-REL-a530a245 - Leave no session behind when a branch fails
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 96e969c: 46 file(s) changed, 3759 line(s) added
- checks: errors=0 warnings=38 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
