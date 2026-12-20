# TASK-893fac1b - Remove the privacy masking system

stage: done
type: change
interaction: autopilot
requirements: REQ-DATA-13eeeac5, REQ-DATA-51a33010, REQ-DATA-9a415426, REQ-DATA-9b9ac01e, REQ-DATA-9e60f1c1, REQ-DATA-d9ca38e5, REQ-DATA-ff418cb1, REQ-FUNC-1038fc3b, REQ-FUNC-1b882a4b, REQ-FUNC-2327f8f0, REQ-FUNC-2bd4a3a4, REQ-FUNC-51a33011, REQ-FUNC-53b3527c, REQ-FUNC-5410f307, REQ-FUNC-656d2343, REQ-FUNC-7ddb3926, REQ-FUNC-8bcce7ee, REQ-FUNC-8c00fdea, REQ-FUNC-93ec5cc7, REQ-FUNC-94765114, REQ-FUNC-a1040001, REQ-FUNC-a1040002, REQ-FUNC-a8ca0721, REQ-FUNC-acaeb296, REQ-FUNC-b3d37df6, REQ-FUNC-b5c2fe1e, REQ-FUNC-c07a945e, REQ-FUNC-c21cc184, REQ-FUNC-c76b4c8f, REQ-FUNC-dd416ac8, REQ-FUNC-dd574280, REQ-FUNC-e831e9a4, REQ-FUNC-ed0b45c5, REQ-FUNC-ed2e8564, REQ-NFR-4721c12f, REQ-NFR-8767cf78, REQ-NFR-ff6ac468, REQ-REL-4bea0006, REQ-REL-53b7d5ce, REQ-REL-610a4018, REQ-SEC-01bc890a, REQ-SEC-0634fcfa, REQ-SEC-07759d7a, REQ-SEC-17075aa1, REQ-SEC-1f2e8558, REQ-SEC-22b9e089, REQ-SEC-25008e88, REQ-SEC-292daffe, REQ-SEC-589af804, REQ-SEC-5ac0eca4, REQ-SEC-610a4027, REQ-SEC-65cfbdc5, REQ-SEC-6ae68b15, REQ-SEC-8c40250d, REQ-SEC-96d0e13d, REQ-SEC-a4fbf2c9, REQ-SEC-be0736a5, REQ-SEC-c1ba6fbf, REQ-SEC-d707ed8d, REQ-SEC-d911282c, REQ-SEC-df8a595a, REQ-SEC-ff8ae422, REQ-UX-032aab57, REQ-UX-16e08c34, REQ-UX-3d0691bc, REQ-UX-65f41205, REQ-UX-7f289a2c, REQ-UX-a57996c8, REQ-UX-d753afa4, REQ-UX-f3baa0e6
parent:
branch: master
base: bc039b1507a3e2e93550fdae237caa43e10f88cb
opened: 2026-12-20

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

Problem: VERA masks stored secrets by area (agent, Display, Program runs, exports) through one resolver and the `privacy.mask` settings of the app and each workbench; agent masking is on by default, so the model receives `[REDACTED]` instead of secrets it needs (OBSERVED `05_Software/src/libraries/shared/src/privacy.ts:12`, `core/src/sessions/masking.ts`, `core/src/settings/masking.ts`). The masking contradicts the Security posture (STATED `AGENTS.md` "VERA hides nothing from the model, the user's screen or the user's own exports").
Desired outcome: No area masking exists. The model, the screen (documents, runs, terminals, git views, transcript) and exports receive content unmasked; `settings.json` and `workbench.yaml` have no `privacy` block; the Settings and workbench editors have no privacy controls (STATED plan WP1, `00_Planning/2026-12-20_Security_Privacy_Reduction_Plan.md`).
Actors: the user (Desktop and terminal), the model, exports.
Primary scenario: A stored secret appears in a file, a tool result or a terminal; the model's context, the viewer and a session export show it verbatim.
Examples: a `read` of a file holding a stored 20-character API key returns the key to the model; a Markdown session export contains the key; Program runs output shows it.
Counterexamples: WP2 items stay (STATED coordinator brief): the unconditional refusal of a `run_program` or file change containing a stored secret, the desktop/CLI `containsSecret` refusals, the known-secret registry (`registerSecret`, `scrub`), logger redaction, provider error scrubbing, memory-tool argument scrubbing and the diagnostics sanitizer.
In scope: shared privacy schema and `secretMinLength` users that only exist for masking; core resolver, session masking projection, `maskContent`, tool `mask` hook and `maskText`, model output stream masking, delegation/citation/question masking, artifact masking conflict; desktop main events/display/runs/terminals/exports/git projections and terminal preferences; CLI output and terminal settings; renderer privacy controls, dialogs, masking reload hooks; locale strings (en, ro, de, fr); help sections; the four masking e2e specs; requirements A.1 (retire) and A.2 (amend); knowledge pages; CHANGELOG and release notes.
Out of scope: WP2 secret refusals and registry, WP4 plugin redaction except the wireshark `ToolDefinition.mask` hook if the core field goes (STATED brief).
Constraints: branch master, shared checkout, no commits (STATED brief); pre-release policy: a stored `privacy` block becomes invalid data, no migration, one CHANGELOG line to delete it (STATED `AGENTS.md`); foreign uncommitted files in desktop/src/main (credentials*, chatgpt-auth.test, parts-access.test, plugin-credentials.test, provider-settings.test-support, web-access.test) and parts-search plugin test stay untouched where possible; targeted tests only.
Success signals: no `maskingFor`, `privacy.mask`, `maskContent`, `MaskingArea` remains in product code; targeted tests of changed files pass; `check --task --strict --run` passes lint, typecheck, i18n and help.
Evidence: plan sections 2, 3 (WP1) and appendix A; `git grep -i mask` over `05_Software/src` (about 150 product and test files).
Assumptions: the Settings "Data & privacy" page keeps its other content (INFERRED, to be confirmed in build).
Unknowns: none blocking.
Decision-blocking questions: none; decisions D1-D8 accepted by the user 2026-12-20.
Proposed behaviors: none beyond the plan.

## Requirement coverage

| Behavior | Requirement | Change |
|---|---|---|
| Keep curated credentials out of public provider output | REQ-SEC-1f2e8558 | revised (stream text no longer scrubbed; WP2 retires it) |
| Return packet and stream content only when a call asks for it | REQ-SEC-610a4027 | revised (agent mask clause) |
| Redact sensitive networking evidence fields | REQ-SEC-22b9e089 | revised (agent masking clause) |
| Protect secrets at memory tool and approval boundaries | REQ-SEC-589af804 | revised (masking clause and path; WP2 retires it) |
| Masking preferences persist partial area updates (masking removed) | REQ-DATA-13eeeac5 | retired |
| Invalid masking preferences are rejected (masking removed) | REQ-DATA-9b9ac01e | retired |
| Program run presentation follows live area masking (masking removed) | REQ-FUNC-2bd4a3a4 | retired |
| Session and artifact exports follow independent live choice (masking removed) | REQ-FUNC-656d2343 | retired |
| Cached run presentation refreshes on privacy changes (masking removed) | REQ-FUNC-7ddb3926 | retired |
| Artifact content follows live exports masking (masking removed) | REQ-FUNC-8bcce7ee | retired |
| Streamed model output follows live agent masking (masking removed) | REQ-FUNC-a1040001 | retired |
| Session search and presentation follow live agent masking (masking removed) | REQ-FUNC-a1040002 | retired |
| Display masking retains document entries and original identities (masking removed) | REQ-FUNC-c07a945e | retired |
| Live agent masking at session disclosure boundaries (masking removed) | REQ-FUNC-dd416ac8 | retired |
| Resolve workbench masking from live app defaults (masking removed) | REQ-FUNC-dd574280 | retired |
| Read the agent masking choice once per context preparation (masking removed) | REQ-NFR-ff6ac468 | retired |
| Retain privacy drafts across settings refresh and failed saves (masking removed) | REQ-REL-53b7d5ce | retired |
| Confirm effective agent masking disable before changing the draft (masking removed) | REQ-SEC-01bc890a | retired |
| Confirm disabling profile agent masking in the terminal (masking removed) | REQ-SEC-07759d7a | retired |
| Terminal environment and output masking (masking removed) | REQ-SEC-65cfbdc5 | retired |
| Bind terminal exports to the reviewed masking choice (masking removed) | REQ-SEC-6ae68b15 | retired |
| Apply Display masking to branch review (masking removed) | REQ-SEC-8c40250d | retired |
| Masked shell run presentation (masking removed) | REQ-SEC-96d0e13d | retired |
| Mask encoded secret bytes across window edges (masking removed) | REQ-SEC-d707ed8d | retired |
| Mask commit review replies (masking removed) | REQ-SEC-d911282c | retired |
| Workbench masking choices show live inherited app values (masking removed) | REQ-UX-65f41205 | retired |
| App masking switches use an explicit privacy draft (masking removed) | REQ-UX-a57996c8 | retired |
| Publish verified capture lineage | REQ-DATA-51a33010 | revised (masking text, paths or tests) |
| Export image references as paths | REQ-DATA-9a415426 | revised (masking text, paths or tests) |
| Publish bounded capture comparison evidence and local report | REQ-DATA-9e60f1c1 | revised (masking text, paths or tests) |
| Persist and reuse the compaction summary across restart | REQ-DATA-d9ca38e5 | revised (masking text, paths or tests) |
| Limit delegated results to exact-turn content | REQ-DATA-ff418cb1 | revised (masking text, paths or tests) |
| Select an offline Git branch | REQ-FUNC-1038fc3b | revised (masking text, paths or tests) |
| Search sessions by title and message text | REQ-FUNC-1b882a4b | revised (masking text, paths or tests) |
| Expose a copyable citation for a document tool reference | REQ-FUNC-2327f8f0 | revised (masking text, paths or tests) |
| Export bounded capture data locally | REQ-FUNC-51a33011 | revised (masking text, paths or tests) |
| Bounded hexadecimal selection copy | REQ-FUNC-53b3527c | revised (masking text, paths or tests) |
| Repair unambiguous repeated Markdown heading locators in completed replies | REQ-FUNC-5410f307 | revised (masking text, paths or tests) |
| Export session artifacts | REQ-FUNC-8c00fdea | revised (masking text, paths or tests) |
| Report session activity across open workbenches | REQ-FUNC-93ec5cc7 | revised (masking text, paths or tests) |
| Bounded hexadecimal file rows | REQ-FUNC-94765114 | revised (masking text, paths or tests) |
| Bound large session fields sent to the renderer | REQ-FUNC-a8ca0721 | revised (masking text, paths or tests) |
| Return one session item's full detail | REQ-FUNC-acaeb296 | revised (masking text, paths or tests) |
| Expose validated artifact reads | REQ-FUNC-b3d37df6 | revised (masking text, paths or tests) |
| Report coverage of the published workbench index | REQ-FUNC-b5c2fe1e | revised (masking text, paths or tests) |
| Publish bytes through the opaque Display identity boundary | REQ-FUNC-c21cc184 | revised (masking text, paths or tests) |
| Manage workbench sessions | REQ-FUNC-c76b4c8f | revised (masking text, paths or tests) |
| Dispatch image paths to text models | REQ-FUNC-e831e9a4 | revised (masking text, paths or tests) |
| Keep verified large-text citations on bounded sources | REQ-FUNC-ed0b45c5 | revised (masking text, paths or tests) |
| Explicit plugin dependency recheck | REQ-FUNC-ed2e8564 | revised (masking text, paths or tests) |
| Calibrate the request token count from provider-reported usage | REQ-NFR-4721c12f | revised (masking text, paths or tests) |
| Count whole model request | REQ-NFR-8767cf78 | revised (masking text, paths or tests) |
| Resume renderer session streams | REQ-REL-4bea0006 | revised (masking text, paths or tests) |
| Identify incomplete packet evidence | REQ-REL-610a4018 | revised (masking text, paths or tests) |
| Bind Git comparison responses to the current workbench lease | REQ-SEC-0634fcfa | revised (masking text, paths or tests) |
| Confine session exports | REQ-SEC-17075aa1 | revised (masking text, paths or tests) |
| Scrub headless credentials and diagnostics | REQ-SEC-25008e88 | revised (masking text, paths or tests) |
| Bind asynchronous plan feedback operations to the originating workbench | REQ-SEC-292daffe | revised (masking text, paths or tests) |
| Admit Files history responses | REQ-SEC-5ac0eca4 | revised (masking text, paths or tests) |
| Encode session image identities for the owning workbench | REQ-SEC-a4fbf2c9 | revised (masking text, paths or tests) |
| Keep profile credentials in the trusted session host | REQ-SEC-be0736a5 | revised (masking text, paths or tests) |
| Per-terminal agent read consent | REQ-SEC-c1ba6fbf | revised (masking text, paths or tests) |
| Display identities are confined to their owning workbench | REQ-SEC-df8a595a | revised (masking text, paths or tests) |
| Run presentation refuses foreign workbench ownership | REQ-SEC-ff8ae422 | revised (masking text, paths or tests) |
| Save Settings pages only with the header Save | REQ-UX-032aab57 | revised (masking text, paths or tests) |
| Show unavailable transcript image paths | REQ-UX-16e08c34 | revised (masking text, paths or tests) |
| Edit an open workbench with the creation page's sections | REQ-UX-3d0691bc | revised (masking text, paths or tests) |
| Edit workbench configuration on the creation page | REQ-UX-7f289a2c | revised (masking text, paths or tests) |
| Confirm a local terminal export | REQ-UX-d753afa4 | revised (masking text, paths or tests) |
| Open a pinned commit patch beside Chat | REQ-UX-f3baa0e6 | revised (masking text, paths or tests) |

## Design

Skipped: the plan's WP1 section (`00_Planning/2026-12-20_Security_Privacy_Reduction_Plan.md` section 3) already says how,
file by file: delete the resolver, the session masking projection, the tool `mask` hook, `maskText`, `maskOutput` and the
stream scrubbers, and every area call site in desktop main, CLI and renderer; drop the `privacy` schemas. Two technical
constraints shaped the details: helpers that also serve WP2 protection (memory argument scrubbing, provider error
scrubbing of the model stream, `scrubValue`) move to `core/src/sessions/protected-content.ts`; the Wireshark plugin's
compact rendering and size fitting, which ran inside its `mask` hook, now runs in its `publish` hook with a pass-through
scrub (its own redaction stays for WP4).

## Log

- 2026-12-20 frame: journal opened
- 2026-12-20 frame: Constraint: the user authorized the batch and local commits per ticket; the coordinating chat commits, this implementation chat does not.
- 2026-12-20 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-20 specify: DEVIATION specify: amended REQ-SEC-0634fcfa, REQ-SEC-a4fbf2c9 and REQ-DATA-ff418cb1 instead of retiring them (plan A.1) - each still carries non-masking behavior (retired-lease rejection, per-workbench image identities, bounded exact-turn reply)
- 2026-12-20 specify: DEVIATION specify: retired 23 A.1 requirements without a separate requirement per removal - removal adds no behavior; the coverage table lists each retired and revised id
- 2026-12-20 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-20 design: skipped; next build - the plan's WP1 section names every file and removal; two technical constraints are noted in Design
- 2026-12-20 build: DEVIATION build: anchor recorded after the implementation and no red lines - WP1 removes behavior; the masking tests were deleted or rewritten to assert verbatim output in the same edit, so no test could fail first for missing behavior
- 2026-12-20 build: DEVIATION build: tests/integration/eval-safety.test.ts runs only the injection case - the evaluator's secret-file case and its canary-leak threshold measure agent masking, which no longer exists; evaluators/safety needs rework (follow-up)
- 2026-12-20 build: DEVIATION build: wireshark-tshark keeps model-output.ts and calls it from its publish hook with a pass-through scrub - the removed mask hook also did the compact rendering and size fitting; its redaction and the dead capture_export_masked branch stay for WP4
- 2026-12-20 build: green: npx vitest run <50 changed unit test files incl. core sessions/llm/settings/workbench, shared events, desktop main events/terminals/display-documents/run-presentation/exports/profile-terminal, CLI session-output/terminal-controls, renderer> exit 0 (918 passed, 4 skipped)
- 2026-12-20 build: green: npx vitest run tests/integration/eval-safety.test.ts tests/integration/cli.test.ts -t 'credential file read|MQTT username of pi|short MQTT credential|planted instruction' exit 0 (4 passed)
- 2026-12-20 build: green: npx vitest run tests/plugins/wireshark-tshark.test.ts exit 0 (22 passed, 3 skipped)
- 2026-12-20 build: green: npm run typecheck exit 0; npm run check:release-notes exit 0
- 2026-12-20 build: evolution: anchor taken after the edits, so evolution shows 0 paths; git status shows 299 entries: core/shared/desktop/CLI/renderer sources and tests, 13 deleted files (resolvers, display-bytes, program-statuses, privacy controls, 4 e2e specs), help pages, locales, 67 requirements, 12 specs, 24 knowledge pages, project.md, CHANGELOG and release notes - all within the plan's WP1 list
- 2026-12-20 build: check: errors=0; remaining warnings are pre-existing (ticket-ref, journal-header in other tasks, context-size, outside-layout for help/release-note files)
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: review round 1: spec changes_required - 05_Software/README.md masking text; tests/README eval-safety line; REQ-SEC-1f2e8558, REQ-SEC-610a4027, REQ-SEC-22b9e089 still state agent masking; branch-review-service REQ tag and masked-review test; docs-tab and tree-properties settings.changed reload hooks. quality approved with minors - secretMasking.short notices, dead shared plan-review mappers, use-run-presentation settings.changed reload, stale comments (workbench/service.ts, workbench-folders.ts, plugin-credentials-env.ts), stale in-flight snapshot race test lost with session-privacy.test.ts
- 2026-12-20 validate: returned to build - review round 1 findings (spec): README/docs text, 3 requirements, branch-review tag/test, leftover reload hooks; plus quality minors
- 2026-12-20 build: fix round 1: 05_Software/README.md and tests/README.md no longer describe masking; REQ-SEC-1f2e8558, REQ-SEC-610a4027, REQ-SEC-22b9e089 amended (added to requirements line); branch-review-service drops the retired REQ-SEC-8c40250d tag and its test speaks of labels; short-secret notices (4 locales, CLI) now say log/error redaction; dead shared mapPlanFeedbackEventContent removed; stale comments fixed; session-view.test.ts covers ignoring the old subscription during a model-change reload
- 2026-12-20 build: ruling-free note round 1: docs-tab, tree-properties, document-index-queries and use-run-presentation keep their settings.changed refresh - credential saves emit settings.changed and opaque path identities and plugin program statuses still depend on stored secrets and app plugin settings; not a masking-only hook
- 2026-12-20 build: fix round 1 (found while running cli.test.ts whole): three CLI integration tests measured stream/persistence masking - the replay masking test deleted, the env/key-file test keeps only the invalid-argument scrubbing (logger, WP2), the cross-chunk stream test now asserts verbatim text
- 2026-12-20 build: green: npx vitest run <9 unit files: branch-review-service, shared and core plan-review, plugin-credentials-env, session-view, use-run-presentation, workbench service, workbench-folders, plugin-credentials> exit 0 (118 passed, 3 skipped)
- 2026-12-20 build: green: npx vitest run tests/integration/cli.test.ts exit 0 (44 passed, 4 skipped); npm run typecheck exit 0; check:i18n exit 0
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: review round 2: spec approved, quality approved; optional nits left as they are (REQ-SEC-610a4027 verification 'input masking' refers to the plugin's own redaction, WP4; CLI notice says logs only)
- 2026-12-20 validate: DEVIATION validate: no Manual/Inspection verification run and no e2e run - standing instruction allows only targeted tests; the four deleted e2e specs and the edited e2e specs are not executed in this task
- 2026-12-20 validate: final: python .agentic/aegis.py check --task TASK-893fac1b --strict --run exit 0 (strict: ok); ran lint, typecheck, i18n, help, all ok; tests not in [check] run by design (targeted tests logged above); errors=0, 103 warnings: uncovered-source for files whose requirements were retired or that no requirement lists, pre-existing context-size, ticket-ref, journal-header and outside-layout
- 2026-12-20 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-20 | decision=Implement WP1 of the 2026-12-20 Security and Privacy Reduction Plan: remove all four masking areas and the privacy.mask settings; keep WP2 refusals and the secret registry; decisions D1-D8 accepted; autopilot without stopping; no commit by the implementation agent | reason=Security posture: VERA hides nothing from the model, the screen or exports | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-893fac1b.md
changed: 0 created, 43 revised, 23 retired
evidence: check --task TASK-893fac1b --strict --run exit 0
issues: WP2: stream-scrub.ts unused, memory search/terminal-history/skills/todo scrub, unconditional curated-key refusal, settings.changed identity refreshes; WP4: wireshark capture_export_masked branch and transactionId nulling; evaluators/safety secret kind needs rework; e2e not run
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-20)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-DATA-13eeeac5 - Masking preferences persist partial area updates
  - REQ-DATA-51a33010 - Publish verified capture lineage
  - REQ-DATA-9a415426 - Export image references as paths
  - REQ-DATA-9b9ac01e - Invalid masking preferences are rejected
  - REQ-DATA-9e60f1c1 - Publish bounded capture comparison evidence and local report
  - REQ-DATA-d9ca38e5 - Persist and reuse the compaction summary across restart
  - REQ-DATA-ff418cb1 - Limit delegated results to exact-turn content
  - REQ-FUNC-1038fc3b - Select an offline Git branch
  - REQ-FUNC-1b882a4b - Search sessions by title and message text
  - REQ-FUNC-2327f8f0 - Expose a copyable citation for a document tool reference
  - REQ-FUNC-2bd4a3a4 - Program run presentation follows live area masking
  - REQ-FUNC-51a33011 - Export bounded capture data locally
  - REQ-FUNC-53b3527c - Bounded hexadecimal selection copy
  - REQ-FUNC-5410f307 - Repair unambiguous repeated Markdown heading locators in completed replies
  - REQ-FUNC-656d2343 - Session and artifact exports follow independent live choice
  - REQ-FUNC-7ddb3926 - Cached run presentation refreshes on privacy changes
  - REQ-FUNC-8bcce7ee - Artifact content follows live exports masking
  - REQ-FUNC-8c00fdea - Export session artifacts
  - REQ-FUNC-93ec5cc7 - Report session activity across open workbenches
  - REQ-FUNC-94765114 - Bounded hexadecimal file rows
  - REQ-FUNC-a1040001 - Streamed model output follows live agent masking
  - REQ-FUNC-a1040002 - Session search and presentation follow live agent masking
  - REQ-FUNC-a8ca0721 - Bound large session fields sent to the renderer
  - REQ-FUNC-acaeb296 - Return one session item's full detail
  - REQ-FUNC-b3d37df6 - Expose validated artifact reads
  - REQ-FUNC-b5c2fe1e - Report coverage of the published workbench index
  - REQ-FUNC-c07a945e - Display masking retains document entries and original identities
  - REQ-FUNC-c21cc184 - Publish bytes through the opaque Display identity boundary
  - REQ-FUNC-c76b4c8f - Manage workbench sessions
  - REQ-FUNC-dd416ac8 - Live agent masking at session disclosure boundaries
  - REQ-FUNC-dd574280 - Resolve workbench masking from live app defaults
  - REQ-FUNC-e831e9a4 - Dispatch image paths to text models
  - REQ-FUNC-ed0b45c5 - Keep verified large-text citations on bounded sources
  - REQ-FUNC-ed2e8564 - Explicit plugin dependency recheck
  - REQ-NFR-4721c12f - Calibrate the request token count from provider-reported usage
  - REQ-NFR-8767cf78 - Count whole model request
  - REQ-NFR-ff6ac468 - Read the agent masking choice once per context preparation
  - REQ-REL-4bea0006 - Resume renderer session streams
  - REQ-REL-53b7d5ce - Retain privacy drafts across settings refresh and failed saves
  - REQ-REL-610a4018 - Identify incomplete packet evidence
  - REQ-SEC-01bc890a - Confirm effective agent masking disable before changing the draft
  - REQ-SEC-0634fcfa - Bind Git comparison responses to the current workbench lease
  - REQ-SEC-07759d7a - Confirm disabling profile agent masking in the terminal
  - REQ-SEC-17075aa1 - Confine session exports
  - REQ-SEC-1f2e8558 - Keep curated credentials out of public provider output
  - REQ-SEC-22b9e089 - Redact sensitive networking evidence fields
  - REQ-SEC-25008e88 - Scrub headless credentials and diagnostics
  - REQ-SEC-292daffe - Bind asynchronous plan feedback operations to the originating workbench
  - REQ-SEC-589af804 - Protect secrets at memory tool and approval boundaries
  - REQ-SEC-5ac0eca4 - Admit Files history responses
  - REQ-SEC-610a4027 - Return packet and stream content only when a call asks for it
  - REQ-SEC-65cfbdc5 - Terminal environment and output masking
  - REQ-SEC-6ae68b15 - Bind terminal exports to the reviewed masking choice
  - REQ-SEC-8c40250d - Apply Display masking to branch review
  - REQ-SEC-96d0e13d - Masked shell run presentation
  - REQ-SEC-a4fbf2c9 - Encode session image identities for the owning workbench
  - REQ-SEC-be0736a5 - Keep profile credentials in the trusted session host
  - REQ-SEC-c1ba6fbf - Per-terminal agent read consent
  - REQ-SEC-d707ed8d - Mask encoded secret bytes across window edges
  - REQ-SEC-d911282c - Mask commit review replies
  - REQ-SEC-df8a595a - Display identities are confined to their owning workbench
  - REQ-SEC-ff8ae422 - Run presentation refuses foreign workbench ownership
  - REQ-UX-032aab57 - Save Settings pages only with the header Save
  - REQ-UX-16e08c34 - Show unavailable transcript image paths
  - REQ-UX-3d0691bc - Edit an open workbench with the creation page's sections
  - REQ-UX-65f41205 - Workbench masking choices show live inherited app values
  - REQ-UX-7f289a2c - Edit workbench configuration on the creation page
  - REQ-UX-a57996c8 - App masking switches use an explicit privacy draft
  - REQ-UX-d753afa4 - Confirm a local terminal export
  - REQ-UX-f3baa0e6 - Open a pinned commit patch beside Chat
- deviations: 6 recorded
  - specify: amended REQ-SEC-0634fcfa, REQ-SEC-a4fbf2c9 and REQ-DATA-ff418cb1 instead of retiring them (plan A.1) - each still carries non-masking behavior (retired-lease rejection, per-workbench image identities, bounded exact-turn reply)
  - specify: retired 23 A.1 requirements without a separate requirement per removal - removal adds no behavior; the coverage table lists each retired and revised id
  - build: anchor recorded after the implementation and no red lines - WP1 removes behavior; the masking tests were deleted or rewritten to assert verbatim output in the same edit, so no test could fail first for missing behavior
  - build: tests/integration/eval-safety.test.ts runs only the injection case - the evaluator's secret-file case and its canary-leak threshold measure agent masking, which no longer exists; evaluators/safety needs rework (follow-up)
  - build: wireshark-tshark keeps model-output.ts and calls it from its publish hook with a pass-through scrub - the removed mask hook also did the compact rendering and size fitting; its redaction and the dead capture_export_masked branch stay for WP4
  - validate: no Manual/Inspection verification run and no e2e run - standing instruction allows only targeted tests; the four deleted e2e specs and the edited e2e specs are not executed in this task
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base bc039b1: 310 file(s) changed, 1874 line(s) added
- checks: errors=0 warnings=103 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
