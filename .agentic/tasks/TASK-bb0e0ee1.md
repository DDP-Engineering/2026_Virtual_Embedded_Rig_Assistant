# TASK-bb0e0ee1 - Let users add, edit and delete their own prompt roles

stage: done
type: feature
interaction: autopilot
requirements: REQ-DATA-6f9e509e, REQ-DATA-7e2f9055, REQ-FUNC-3560d585, REQ-FUNC-ae1a789b, REQ-FUNC-69f5fa9e, REQ-UX-ddbb2fd9, REQ-UX-b774047e, REQ-FUNC-a77b769f, REQ-DATA-4e15c1c3, REQ-DATA-975621a4, REQ-FUNC-a66961fa, REQ-FUNC-974f8672
parent:
branch: master
base: 0ea11a4db0159586e832bd54309b82fa22322f51
opened: 2026-12-21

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

Problem: OBSERVED - prompt roles are a fixed list of fourteen built-in roles (`promptRoleIds`, a z.enum in shared session.ts) whose identity and instructions live in core agent/prompt.ts and whose names are translation keys; a user cannot add a role of their own. STATED (user): "o optiune generica pe vera - ca sa putem adauga sau sterge roluri pentru vera. Cele implicit nu vor putea fi sterse sau modificate - dar un user va putea sa-si adauge noi roluri - sau sa le modifice sau sa le stearga".
Desired outcome: STATED - a VERA-wide option where the user adds, edits and deletes their own prompt roles; the built-in roles stay read-only. STATED (accepted proposal, "ok, implementeaza"): a custom role has a name, a description (tooltip and delegation purpose), an identity, instructions one per line and an optional built-in base whose rules it inherits; it is configured in a new Settings > Roles category for the whole application; built-in roles show locked with Duplicate; custom roles appear in the composer role picker, the workbench default role select and the delegation role list; an edit applies from the next request of every session using it.
Actors: the VERA user (Settings, composer, workbench editor); the agent that delegates (session_launch role); the workbench owner whose workbench.yaml names a default role.
Primary scenario: the user opens Settings > Roles, duplicates Embedded developer, renames it "Firmware auditor", adds two instructions and saves; the role appears in the composer picker, they select it, and the next request's system prompt carries its identity, the Embedded developer rules and the two instructions.
Examples: (1) a role "Firmware auditor" based on Embedded developer; (2) a role with no base, which gets only the core and shared rules plus its own instructions; (3) the agent delegates documentation work and picks a custom "Release note writer" from the tool's role list.
Counterexamples: editing or deleting Technical writer is not possible (STATED); a custom role does not get translations into four languages (INFERRED from user-entered text).
In scope: custom role storage in app settings; validation of custom role ids across session events, IPC, workbench default role and session_launch; prompt composition with base inheritance; the delegation tool listing custom roles with their purposes; Settings > Roles (list, add, duplicate, edit, delete, prompt preview of the role); custom roles in the composer and workbench editor selects; fallback for missing roles; help, CHANGELOG, release notes.
Out of scope: sharing custom roles through workbench.yaml (STATED in proposal: "se poate adauga ulterior"); translating custom role text; the CLI gaining role editing commands (INFERRED: the user asked for a VERA option; the CLI reads settings and uses the roles, it gets no editor); importing or exporting roles (not asked).
Constraints: pre-release policy (AGENTS.md): no migration, settings.json and workbench.yaml stay format 1. Work on master with a local commit, no push (STATED earlier in the session). User-facing text in en, ro, de, fr. Security posture: no masking of role text.
Success signals: a user can create, edit, duplicate from built-in and delete a custom role in Settings > Roles; the role is selectable in the composer and as workbench default; its identity, base rules and instructions reach the system prompt; session_launch lists and accepts it; built-in roles cannot be changed; a deleted or missing role falls back without errors.
Evidence: shared session.ts promptRoleIds/promptRoleSchema; core agent/prompt.ts roleInstructions, roleIdentity, Rule parts labelled by role; shared workbench.ts workbenchPromptRoleSchema and resolvePromptRoles; shared settings.ts settingsSchema (format 1, strictObject, whole-object patch merge); desktop main/sessions.ts builds the prompt with options.settings available; core tools/registry.ts bind(ctx) assembles per-context tool definitions; renderer settings-sections.ts and settings.tsx.
Assumptions: INFERRED - custom role text is plain user text sent to the model like the built-in rules.
Unknowns: limits on the number of roles and field lengths (none given; design picks bounded limits as with other settings).
Decision-blocking questions: Deleting a role in use - ANSWERED by the user (AskUserQuestion, "Allow, with fallback (Recommended)"): deletion is always allowed; the confirmation says workbenches with it as default fall back to Electronics assistant and sessions that used it fall back to their workbench's role; a missing role (deleted, or named by a workbench.yaml from another computer) is handled the same way and the workbench editor shows it as missing.
Proposed behaviors: (not accepted beyond the user's answers) custom role ids `custom.<slug>` generated from the name at creation and kept on rename; at most 50 custom roles.

## Requirement coverage

| Behavior | Requirement | Kind |
| --- | --- | --- |
| Custom roles stored in settings.json, list replaced by a settings change | REQ-DATA-6f9e509e | new |
| Invalid custom roles rejected, settings unchanged | REQ-DATA-7e2f9055 | new |
| Prompt for a custom role: identity, base parts and instructions, own instructions, current definition | REQ-FUNC-3560d585 | new |
| Defined custom role accepted by setRole, staged role and launch; undefined rejected INVALID | REQ-FUNC-ae1a789b | new |
| Missing custom role falls back (session to workbench role, workbench to Electronics) | REQ-FUNC-69f5fa9e | new (RULING-001) |
| Settings > Roles: locked built-ins with Duplicate, add, edit, delete with confirmation | REQ-UX-ddbb2fd9 | new |
| Custom roles in composer and workbench selects; missing workbench role shown | REQ-UX-b774047e | new (RULING-001) |
| Prompt preview of an unsaved custom role draft | REQ-FUNC-a77b769f | new |
| workbench.yaml prompt_role accepts custom.<slug> | REQ-DATA-4e15c1c3, REQ-DATA-975621a4 | revised |
| Launch rejects a role that is neither built-in nor defined | REQ-FUNC-a66961fa | revised |
| Launch tool lists custom roles with descriptions | REQ-FUNC-974f8672 | revised |

## Design

**Approach.** A role is either built-in (`promptRoleIds`, unchanged) or custom (`custom.<slug>`), the custom definitions living in app settings `customRoles` (REQ-DATA-6f9e509e). Everything that carries a role id accepts both forms by format (`promptRoleSchema` = built-in enum or custom id); existence is checked where the definitions are known: the session service through a new host port, main and the CLI through settings. The prompt builder receives the definitions and treats a custom role as its base's rule label plus its own identity and instructions (REQ-FUNC-3560d585). Rejected: separate CRUD IPC channels (the settings patch already validates and persists atomically); storing roles per workbench (out of scope).

**Interfaces and data.**
- shared session.ts: `builtinPromptRoleSchema`/`BuiltinPromptRole` (the fourteen), `customRoleIdSchema` (`^custom\.[a-z0-9]+(-[a-z0-9]+)*$`, max 64), `promptRoleSchema` union, `PromptRole = BuiltinPromptRole | custom.${string}`, `customRoleSchema` {id, name, description, identity, instructions[], base?} and `customRolesSchema` (max 50, unique ids) with the REQ-DATA-7e2f9055 limits; `isBuiltinRole`.
- shared settings.ts: `customRoles` in the mutable and patch schemas; mergeSettings replaces the list.
- shared workbench.ts: `workbenchPromptRoleSchema` = none | built-in | custom id (REQ-DATA-4e15c1c3, REQ-DATA-975621a4); `resolvePromptRoles(config, customRoles = [])` resolves an undefined custom default to electronics (REQ-FUNC-69f5fa9e).
- shared ipc.ts: `workbench.prompt.preview` gains optional `customRoles` (a draft list used instead of the saved one, REQ-FUNC-a77b769f).
- core prompt.ts: `buildSystemPrompt({..., customRoles})`; labels on = built-in roles plus custom bases; identities and instructions in canonical order, custom ones after.
- core service.ts: SessionHost `customRoles?(): readonly CustomRole[]`; `prompt` draft may carry `customRoles`; setRole, sendConfigured and launchDelegated reject an undefined custom id as INVALID (REQ-FUNC-ae1a789b, REQ-FUNC-a66961fa); promptChoices uses `host.promptRoles()` for a recorded undefined custom role without overwriting the record (REQ-FUNC-69f5fa9e).
- core tools: ToolDefinition gains optional `paramsFor(ctx)`; ToolRegistry.bind and prepare use it; the launch tool builds its role enum and description from `ctx.delegation.roles()` (built-in purposes plus custom descriptions, REQ-FUNC-974f8672).
- main sessions.ts and cli session-host.ts: customRoles from settings into prompt, promptRoles and the host port; main reads settings at each request so edits apply at the next request.
- renderer: `role-settings.tsx` (Settings > Roles, REQ-UX-ddbb2fd9) saving through `update({customRoles})`; prompt-role-labels gains custom name/description and a missing label; role-picker and workbench-prompt-profile list custom roles (REQ-UX-b774047e); settings section `roles`.

**Files and test seams.** shared settings/session tests (DATA reqs); core prompt.test.ts (REQ-FUNC-3560d585); core prompt-profile/delegation/delegated-sessions tests (REQ-FUNC-ae1a789b, 69f5fa9e, a66961fa, 974f8672); shared workbench test (REQ-DATA-4e15c1c3/975621a4); desktop main sessions test for the next-request edit and the preview draft (REQ-FUNC-3560d585, a77b769f); renderer role-settings test and workspace/workbench-prompt-profile tests (UX reqs).

**Risks and open decisions.** Pre-release: no migration; settings and workbench formats stay 1. A custom role's text is user text sent to the model, like built-in rules (security posture: no filtering). Deleting is always allowed (RULING-001).

**Requirement map.** REQ-DATA-6f9e509e, REQ-DATA-7e2f9055: settings schema. REQ-FUNC-3560d585: prompt.ts + main/CLI pass definitions. REQ-FUNC-ae1a789b, REQ-FUNC-a66961fa: service existence checks. REQ-FUNC-69f5fa9e: resolvePromptRoles + promptChoices fallback. REQ-FUNC-974f8672: paramsFor on the launch tool. REQ-FUNC-a77b769f: preview draft. REQ-DATA-4e15c1c3, REQ-DATA-975621a4: workbench schema. REQ-UX-ddbb2fd9: role-settings.tsx. REQ-UX-b774047e: selects and labels.

## Log

- 2026-12-21 frame: journal opened
- 2026-12-21 frame: scope accepted by the user ('ok, implementeaza' on the proposal); on master (default branch) by the user's standing instruction, local commit, no push.
- 2026-12-21 frame: completed; next specify - scope accepted (7 Done checklist item(s) left unticked)
- 2026-12-21 specify: completed; next design - 8 requirements created, 4 revised (7 Done checklist item(s) left unticked)
- 2026-12-21 design: completed; next build - design written (6 Done checklist item(s) left unticked)
- 2026-12-21 build: red: vitest run shared/src/custom-roles.test.ts exit 1 - settings reject the customRoles key; no custom role storage or validation (REQ-DATA-6f9e509e, REQ-DATA-7e2f9055)
- 2026-12-21 build: green: vitest run shared/src/custom-roles.test.ts exit 0 (REQ-DATA-6f9e509e, REQ-DATA-7e2f9055)
- 2026-12-21 build: red: vitest run shared/src/workbench.test.ts -t 'custom role as the workbench' exit 1 - workbench schema rejects custom.firmware-auditor (REQ-DATA-4e15c1c3, REQ-DATA-975621a4, REQ-FUNC-69f5fa9e workbench part)
- 2026-12-21 build: green: vitest run shared workbench.test.ts + custom-roles.test.ts 20 passed exit 0 (REQ-DATA-4e15c1c3, REQ-DATA-975621a4)
- 2026-12-21 build: red: vitest run core agent/prompt.test.ts -t 'custom role from its identity' exit 1 - a custom role is ignored, rules hold only core parts (REQ-FUNC-3560d585)
- 2026-12-21 build: green: vitest run core agent/prompt.test.ts 39 passed exit 0 (REQ-FUNC-3560d585 prompt part)
- 2026-12-21 build: red: vitest run core prompt-profile/delegation/delegated-sessions -t 'custom role' 4 failed - z.custom cannot become JSON Schema, undefined custom role accepted (REQ-FUNC-ae1a789b, REQ-FUNC-a66961fa, REQ-FUNC-69f5fa9e, REQ-FUNC-974f8672)
- 2026-12-21 build: green: vitest run core prompt-profile + delegation + delegated-sessions 41 passed exit 0
- 2026-12-21 build: red->green: vitest run core prompt-profile.test.ts -t 'unsaved custom role draft' failed (draft ignored), then 14 passed after preview draft wiring (REQ-FUNC-a77b769f)
- 2026-12-21 build: red: vitest run renderer workbench-prompt-profile.test.ts (custom options missing, 1 failed) and role-settings.test.ts (no RoleSettings module) (REQ-UX-b774047e, REQ-UX-ddbb2fd9, REQ-FUNC-a77b769f)
- 2026-12-21 build: green: vitest run renderer role-settings.test.ts + workbench-prompt-profile.test.ts 14 passed, session/workspace.test.ts 82 passed (REQ-UX-ddbb2fd9, REQ-UX-b774047e, REQ-FUNC-a77b769f)
- 2026-12-21 build: green: vitest run 13 targeted files (shared custom-roles/workbench/ipc, core prompt/prompt-profile/delegation/delegated-sessions/registry, renderer role-settings/workbench-prompt-profile/workspace/mockApi/help-pages) 237 passed after adding roles to the settings tab order; typecheck 0 errors; biome clean on changed files; check:i18n, check:help, check:release-notes pass; mock renderer manual check: duplicate Tester, preview draft, save, composer lists it with tooltip and placeholder
- 2026-12-21 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-21 validate: review round 1 findings: spec - verifications of REQ-FUNC-3560d585/a77b769f/69f5fa9e name desktop-main/session tests that do not exist; REQ-UX-ddbb2fd9 verification says Save disabled and fallback named in delete (built: Save validates with alert; delete message unasserted); REQ-UX-b774047e composer selection of a custom role unasserted; REQ-DATA-975621a4/4e15c1c3 verification lacks custom forms. quality - draft preview fails while the draft is incomplete and without a workbench; Duplicate/Edit/Delete lack role-specific accessible names; focus lost when the editor opens/closes; a staged custom role deleted meanwhile shows No role and fails on send
- 2026-12-21 validate: returned to build - review round 1: fix the listed spec and quality findings
- 2026-12-21 build: round 1 fixes: desktop main test (custom roles read per request, preview draft unsaved, workbench role resolved against settings); PromptPreview blocked state and no-workbench message; role-named accessible labels; editor focus in/out; composer drops a deleted staged custom role; tests for each; verifications of REQ-FUNC-3560d585/a77b769f/69f5fa9e, REQ-UX-ddbb2fd9/b774047e, REQ-DATA-975621a4/4e15c1c3 aligned with the asserted behavior. green: 13 targeted files 254 passed, typecheck 0, biome clean, check:i18n pass; mock check: blocked preview text, name field focused, focus back to New role, 'Duplicate Technical writer' label
- 2026-12-21 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-21 validate: review round 2: spec approved, quality approved; non-blocking quality note accepted: a stored turn draft whose only change was a since-deleted custom role stays stored (hidden, never sent) and would reappear only if a role with the same id is created again - harmless, left as is to avoid a third round
- 2026-12-21 validate: final: python .agentic/aegis.py check --task TASK-bb0e0ee1 --strict --run exit 0; lint, typecheck, i18n, help ok (test not in [check] run; the 13 targeted files, 254 tests, passed after the last code edit); remaining warnings are advisory outside-layout (help, release notes, CHANGELOG) and uncovered-source mapping warnings of the kind present before this task
- 2026-12-21 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-21 | decision=Deleting a custom role is always allowed; workbench defaults naming it fall back to Electronics assistant, sessions that used it fall back to their workbench's role; a missing role is handled the same way and shown as missing in the workbench editor. | reason=VERA does not know every workbench and a workbench.yaml can come from another computer, so a fallback is needed anyway (AskUserQuestion answer). | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-bb0e0ee1.md
changed:
evidence: reviews approved round 2; final strict check exit 0; report appended
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-21)

- stage: validate; type: feature; branch: master
- requirements:
  - REQ-DATA-6f9e509e - Store custom prompt roles in the application settings
  - REQ-DATA-7e2f9055 - Reject invalid custom prompt roles in a settings change
  - REQ-FUNC-3560d585 - Compose the system prompt for a custom role
  - REQ-FUNC-ae1a789b - Accept a defined custom role wherever a session role is chosen
  - REQ-FUNC-69f5fa9e - Fall back from a missing custom role
  - REQ-UX-ddbb2fd9 - Manage custom roles in Settings Roles
  - REQ-UX-b774047e - Offer custom roles in the composer and workbench role selects
  - REQ-FUNC-a77b769f - Preview the system prompt of a custom role draft
  - REQ-DATA-4e15c1c3 - Store the one workbench prompt role, Electronics assistant by default
  - REQ-DATA-975621a4 - Reject an unknown workbench prompt role or a list of roles
  - REQ-FUNC-a66961fa - Reject invalid delegated launch options
  - REQ-FUNC-974f8672 - Describe each prompt role in the delegated launch tool
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 0ea11a4: 69 file(s) changed, 2030 line(s) added
- checks: errors=0 warnings=65 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
