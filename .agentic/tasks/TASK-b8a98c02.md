# TASK-b8a98c02 - Review workbench changes by turn and Git branch

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-1038fc3b, REQ-FUNC-0fa72521, REQ-FUNC-9ea1dadf, REQ-FUNC-c22f5248, REQ-REL-f19cbb90, REQ-REL-69266fa3, REQ-SEC-c10a8e90, REQ-SEC-8c40250d, REQ-UX-8ef037df, REQ-FUNC-39b98736, REQ-FUNC-f5c9ab05
parent:
branch: master
base: e58f2dfa184e776a40cf6a19b52ee0ca2999a6ba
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

Problem: STATED: users need clearer differences between implementation turns, local and remote branches, and local and other branches. OBSERVED: Files shows staged/unstaged per-file comparisons; Changes lists applied operations for the session, not a net worktree diff.
Desired outcome: STATED: implement the proposed improvement using AEGIS, on master, without committing. INFERRED from the recommended first delivery: enable local review, browse recorded changes by turn and compare committed Git branch tips from locally available data, keeping their meanings separate.
Actors: Desktop users reviewing their workbench or the active conversation.
Primary scenario: From Files, open a multi-file local or branch review; from Changes and artifacts, locate the recorded edits of a turn and open the stored patch.
Examples: Select origin/master as the base for master, read both exact commit IDs and a changed file's patch without checkout; find two edits to the same file within one turn.
Counterexamples: A clean worktree can differ from another branch. Two edits that undo each other must not be presented as a net diff. A remote-tracking ref is not live server state.
In scope: Local Git review with direct diff access; read-only comparisons of the current committed HEAD with a local or locally known remote branch; recorded session edits grouped by verified turn with an unknown group when necessary; reuse central diff presentation. Exact upstream shortcut and common-base mode if bounded by the existing isolated Git contract.
Out of scope: Snapshot capture or net historical comparison of uncommitted turns (second delivery in the preceding proposal), branch changes, staging, publishing, automatic network activity, migrations. Fetch is not required for offline comparisons; use the existing separately authorized plugin workflow to fetch. Richer split diff and chat anchors are follow-up UI work if not included in this increment.
Constraints: STATED: master, no commit. OBSERVED: base e58f2dfa184e776a40cf6a19b52ee0ca2999a6ba; pre-existing unrelated uncommitted changes overlap release notes, locale catalogs, session service and shared/desktop IPC; preserve all of them. Review full candidate against base with pre-existing work distinguished. Project format-1/no migration, four locales, confined and masked Git paths/patches, isolated read-only Git execution, focused checks and two independent reviews.
Success signals: Local changes open directly and staged/unstaged are distinct. Branch comparison labels show which two immutable commits are compared and remote refs are explicitly local copies. Recorded edits have provable turn attribution or are explicitly unassigned; exact patches and artifact access remain available. No writes to the repository's Git state, and no new commit.
Evidence: User request and preceding product analysis; .agentic/knowledge/{changes,files-git-status}.md; SessionService.listChanges; GitDiffService/GitReader; git status and HEAD at frame.
Assumptions: INFERRED: the preceding response's two-stage first delivery is the initial scope; snapshots need a separate capture and retention design.
Unknowns: Whether all older edits can be attributed by durable tool identity; only exact linkage is admissible. Whether the optional common-base and upstream quick modes can fit without widening the isolated reader unnecessarily.
Decision-blocking questions: None for the bounded offline increment.
Proposed behaviors: Implement the first delivery as above; present operation history distinctly from Git comparisons and from future snapshots.

## Requirement coverage

| Behavior | Requirement | Verification | Design |
| --- | --- | --- | --- |
| Select an offline Git branch | REQ-FUNC-1038fc3b | Arrange loose and packed refs, detached HEAD and a symbolic remote alias; open the catalogue and verify only direct ref tips and the detached OID are shown. | See Design |
| Compare two committed Git tips | REQ-FUNC-0fa72521 | Use diverged refs, an out-of-scope sibling and dirty tracked files; move a ref after selection and verify the admitted comparison is unchanged. | See Design |
| Read a selected committed patch | REQ-FUNC-9ea1dadf | Select a special-character file and a path also used as a directory; verify exact patch signs and no descendant hunks. | See Design |
| Distinguish empty branch review | REQ-FUNC-c22f5248 | Read an empty catalogue or equal committed trees; verify no empty result is interpreted as unavailable. | See Design |
| Report unavailable branch review | REQ-REL-f19cbb90 | Fail a catalogue read with an internal diagnostic; verify the typed unavailable response includes no diagnostic text, unlike a successful empty catalogue. | See Design |
| Report limited branch review | REQ-REL-69266fa3 | Exceed file count or patch length with a real comparison and verify distinct truncation presentation. | See Design |
| Confine offline Git review | REQ-SEC-c10a8e90 | Reject forged and stale tokens, then use an adversarial config fixture to check no repository code, network or out-of-scope file is read. | See Design |
| Apply Display masking to branch review | REQ-SEC-8c40250d | Put a known secret in a ref, path and patch and verify the renderer receives masked labels and hunks. | See Design |
| Reach local comparisons from Files | REQ-UX-8ef037df | Create both states on the same path; expand local review and use each direct action to verify its comparison and that the tree remains available. | See Design |
| Group recorded changes by exact turn | REQ-FUNC-39b98736 | Record multiple edits to one file by exact turn, reload and verify all IDs remain selectable within their respective group. | See Design |
| Group unattributed recorded changes | REQ-FUNC-f5c9ab05 | Record operations without a provable link beside an attributed operation and verify neither timestamps nor paths cause implicit grouping. | See Design |

UNKNOWN: Older operations lacking durable exact ownership will remain unassigned. Optional common-base/upstream controls are not part of this increment.


## Design

**Approach.** STATED: read-only, offline tip-to-tip review, existing local and locally cached remote-tracking branches, no commit. OBSERVED: GitReader prepares private metadata; original config is never a Git runtime config. Extend it only for branch catalogue reads with bounded direct loose refs under `refs/heads` and `refs/remotes`; Git enumerates these plus the existing packed snapshot. Compare selected branch → HEAD with explicit pinned OIDs and fixed commands, no rename inference (add/delete), no filesystem path inputs from IPC. Use raw exact regular-file records, scope prefix and exact pathspecs, then reuse the existing bounded patch extraction (REQ-FUNC-1038fc3b, REQ-FUNC-0fa72521, REQ-FUNC-9ea1dadf, REQ-SEC-c10a8e90).

**Interfaces and data.** Strict catalogue, list and patch IPC; main retains one bounded catalogue and up to eight pinned comparisons for the current activation, addressed by opaque handles. Refresh replaces catalogue handles; current comparison handles survive for central transient patch tabs until activation retirement or bounded eviction. The patch response echoes the selection and carries both Display-projected endpoints. Up to four reads can overlap, but only the newest admitted catalogue generation publishes handles. An empty catalogue retains its known HEAD, including an explicit null OID for an unborn branch with no refs; no committed HEAD in a nonempty catalogue is unavailable. The comparison validates both regular-file sides and requires the zero mode and zero OID together for absence, before issuing selectable rows. Check activation and enablement before and after bounded reads; return distinct empty, unavailable and truncation states (REQ-FUNC-c22f5248, REQ-REL-f19cbb90, REQ-REL-69266fa3). Project all labels and patch using current Display masking (REQ-SEC-8c40250d). Keep Files tree beside review controls; staged and unstaged open existing diff tabs (REQ-UX-8ef037df).

**Files and test seams.** Shared git-review/IPC contract; Desktop main git reader/repository/diff and branch-review service, Display and main routing; Files Git review component and catalogue/selection tests; safe-diff real Git fixture; core SessionService changes projection/SQLite tests; Changes panel tests and four locales, help and release notes.

**Risks and open decisions.** OBSERVED: changes retain `tool_call_id`, and `tool.started` and turn boundary events are persisted transactionally. Match the exact call in the same session and infer only its enclosing persisted turn from sequence, never time. Missing/ambiguous mapping is unassigned. The view sorts newest attributed turn first and unassigned last, preserving operation order within each group; stored edits and artifacts remain separate and no schema changes (REQ-FUNC-39b98736, REQ-FUNC-f5c9ab05). A branch tip pruned between reads yields unavailable, never a floating ref fallback. Configured upstream/common base remain deferred.

**Requirement map.** Catalogue/compare/patch and budget: real Git fixture plus typed IPC. Masking and ownership: Desktop service/Display. Local access: Files renderer. Exact turn and unassigned: SQLite projection plus Changes view. See coverage rows.

Diagrams: [diagram_TASK-b8a98c02.md](diagram_TASK-b8a98c02.md)

## Log

- 2026-12-16 frame: journal opened
- 2026-12-16 frame: completed; next specify - Offline first delivery framed on the recorded master base
- 2026-12-16 specify: Initial complete pre-existing dirty path list captured in .vera/runs/01MA05V8B655ZYNRZATXDQFCV1.log. Overlap: main/index.ts, shared ipc.ts/index.ts, core sessions/service.ts, renderer mockApi.ts, four locales, release notes and CHANGELOG. Explicit user authorization is no stage/commit/fetch/publish; preserve all prior hunks.
- 2026-12-16 specify: completed; next design
- 2026-12-16 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-16 build: red: npmw npx vitest run src/apps/desktop/src/main/git/safe-diff.test.ts -t compares pinned committed tips exit 1, GitReader.branchTips is not implemented (REQ-FUNC-1038fc3b, REQ-FUNC-0fa72521, REQ-FUNC-9ea1dadf, REQ-SEC-c10a8e90)
- 2026-12-16 build: Build steering: selected branch patches open in central transient document tabs with live-masked pinned endpoints; retain up to eight comparison handles per activation. Changes sorts newest attributed turn first, preserves operation order, unassigned last. Red: focused core changes tests exit 1, missing turnNumber.
- 2026-12-16 build: DEVIATION build: UI and part of the IPC regression coverage were added after implementation; branch reader and turn projection have recorded red runs, but not every case has pre-implementation red evidence.
- 2026-12-16 build: Green focused evidence: npmw npx vitest run --maxWorkers=1 --testTimeout=20000 (8 named files) exit 0, 82 tests (.vera/runs/01MA078X1226VH745XRT0637RF.log). Latest diverged Git/same-path unmatched SQLite fixture assertions: two focused tests exit 0 (.vera/runs/01MA07D1PPDWDMP7FVY0VGRNK4.log). Latest Changes markup: one focused newest-turn test exit 0 (.vera/runs/01MA07GC37944D6567KG9ZC1DQ.log). Serial execution avoids Windows worker contention and fixture cleanup races from the first parallel run.
- 2026-12-16 build: Build advisory check exit 0 with zero format errors; existing repository-wide warnings remain. One task-specific uncovered-source heuristic points to branch-review-service.test.ts (a linked, passing regression test, not uncovered production code). Initial spec/design checklist bookkeeping and pre-existing dirty changes are retained. Windows native E2E and the independent review/strict final gate are coordinator work; no full suites or publication requested.
- 2026-12-16 build: Build static evidence: npm run lint exit 0 with repository warnings (01MA07TE829ENYSQY3K109FKV3), npm run typecheck exit 0 (01MA07QB1HPBFBG59F75D5K5B3), i18n exit 0 (01MA07P9YKW6C04WESYNQZRXRT), help and release notes exit 0 (01MA07KB9S4GNJXZ4AZVQWHJS6), git diff --check and final evolution exit 0 (01MA07SVK3QKVN22J6GMFNWTNR). Renderer immediate consumers: git-review.test.ts plus document-tabs.test.ts exit 0, 50 tests (01MA07QH54Q228BZ03FYA26J09).
- 2026-12-16 build: completed; next validate (1 Done checklist item(s) left unticked)
- 2026-12-16 validate: Round 1: fix empty and unborn HEAD presentation, exclude unsupported file modes, preserve typed limits for packed refs and large raw lists, coordinate reads during Display refresh, prove multiple real SQLite turns after reopening, and update the change history spec. Native Windows regression gate before fix: 2 tests passed, git-diff-tabs and changes specs, .vera/runs/01MA07YGCQNEX7WZFA136N53AS.log.
- 2026-12-16 validate: returned to build - Correct independent review findings without changing delivery scope
- 2026-12-16 build: Review round 1 red: focused Vitest exit 1 (.vera/runs/01MA087V0M0FWFFD6AYRTW85M7.log): unborn read failed, link got selectable row, 20,001 raw records yielded unavailable, and overlapping patch/catalogue yielded BUSY. The 513-row cap was already green.
- 2026-12-16 build: Review round 1 green: focused serial Vitest exit 0, 21 tests in 4 suites (01MA08M896182HXCMVDXKF8J1C); three cases rerun after TS-compatible fixture updates (01MA08QG7W5PF5C139KAQDBQGZ), exit 0. Scoped Biome, npm typecheck and check:i18n exit 0 (01MA08QN5FZE9G5NAE4QZ07PWG); diff check, evolution and AEGIS advisory ran (01MA08QWEGMWYQX92ADSJKJC1K, zero AEGIS errors, existing warnings). Completed-change specification now distinguishes wire order, UI grouping and optional turnNumber. No re-run of coordinator native acceptance or final strict gate.
- 2026-12-16 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-16 validate: Independent specification and implementation-quality reviews approved in round 2. Both reconfirmed after doc-only context/contract clarification; code and tests unchanged after review. Optional follow-up: ignore notifications explicitly unrelated to Display; no remaining review blockers.
- 2026-12-16 validate: Final: python .agentic/aegis.py check --task TASK-b8a98c02 --strict --run exit 0; lint, typecheck, i18n and help passed, strict ok, zero errors (.vera/runs/01MA08WJR0VKJ1VK3HN13C5F9B.log). Full-checkout advisory warnings include unrelated historical requirement/journal gaps and layout/coverage heuristics on help, locale, style and verified test files; retained rather than editing unrelated metadata. Candidate diff checked, current branch master, no staged paths. Windows native tests cover existing Git/session flows, not a new native branch-review-specific test; no Linux or full milestone suite in this increment.
- 2026-12-16 validate: completed; next done
- 2026-12-17 done: User authorized committing all remaining changes from the shared master checkout.

## Rulings

- RULING-001 | date=2026-12-16 | decision=Implement on master with AEGIS and leave all changes uncommitted | reason=Explicit instruction for this implementation; preserve pre-existing uncommitted work | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-b8a98c02.md
changed: Offline Git branch and local file review; recorded edits grouped by verified turn
evidence: Strict AEGIS exit 0; two reviews approved; focused Windows tests and native regressions passed
issues: No Linux or dedicated native branch-review acceptance; no staging, commit or fetch
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-16)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-1038fc3b - Select an offline Git branch
  - REQ-FUNC-0fa72521 - Compare two committed Git tips
  - REQ-FUNC-9ea1dadf - Read a selected committed patch
  - REQ-FUNC-c22f5248 - Distinguish empty branch review
  - REQ-REL-f19cbb90 - Report unavailable branch review
  - REQ-REL-69266fa3 - Report limited branch review
  - REQ-SEC-c10a8e90 - Confine offline Git review
  - REQ-SEC-8c40250d - Apply Display masking to branch review
  - REQ-UX-8ef037df - Reach local comparisons from Files
  - REQ-FUNC-39b98736 - Group recorded changes by exact turn
  - REQ-FUNC-f5c9ab05 - Group unattributed recorded changes
- deviations: 1 recorded
  - build: UI and part of the IPC regression coverage were added after implementation; branch reader and turn projection have recorded red runs, but not every case has pre-implementation red evidence.
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base e58f2df: 109 file(s) changed, 3881 line(s) added
- checks: errors=0 warnings=739 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended

## Delivery report (2026-12-16)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-FUNC-1038fc3b - Select an offline Git branch
  - REQ-FUNC-0fa72521 - Compare two committed Git tips
  - REQ-FUNC-9ea1dadf - Read a selected committed patch
  - REQ-FUNC-c22f5248 - Distinguish empty branch review
  - REQ-REL-f19cbb90 - Report unavailable branch review
  - REQ-REL-69266fa3 - Report limited branch review
  - REQ-SEC-c10a8e90 - Confine offline Git review
  - REQ-SEC-8c40250d - Apply Display masking to branch review
  - REQ-UX-8ef037df - Reach local comparisons from Files
  - REQ-FUNC-39b98736 - Group recorded changes by exact turn
  - REQ-FUNC-f5c9ab05 - Group unattributed recorded changes
- deviations: 1 recorded
  - build: UI and part of the IPC regression coverage were added after implementation; branch reader and turn projection have recorded red runs, but not every case has pre-implementation red evidence.
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base e58f2df: 109 file(s) changed, 3903 line(s) added
- checks: errors=0 warnings=739 notes=44
- checklist: 9/9 done
