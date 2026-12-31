# Chat UI

## Routing

Select for session navigation/CRUD, transcript, Markdown/code/citations, reasoning/tool rows,
composer, @ completion, models, Stop, context usage and renderer resume. Start with
05_Software/src/apps/desktop/src/renderer/components/session/workspace.tsx and App.tsx.
Focused tests: components/session/workspace.test.ts; tests/e2e/chat-ui.spec.ts and mock.spec.ts.
[Sessions](sessions.md) owns persistence/runtime; [renderer foundation](renderer-foundation.md)
owns geometry/preferences; [workbench](workbench.md) owns folder lifecycle/pinned edits;
[transcript navigation](chat-ui-transcript-navigation.md) owns the scroll rail, the user-message
navigator lane and bookmarks.

[Verification fixtures](demo-onboarding.md) routes the fictional board corpus and PDF sources under tests/fixtures, used by isolated tests and evaluation/smoke harnesses.

## Purpose and boundaries

React presents durable backend session state through the shared API/reducer; reasoning and live
tool-update presentation are transient renderer state. Main/core own persistence, tools, models,
budgets and abort. The browser mock seeds seven selectable states and an edit approval scenario through the same API.

## Public interface

- The originating chat uses the latest memory proposal and receipt from the session projection. The card loads its exact pending draft through owned IPC, presents the current and proposed versions for updates, and routes explicit Save and Reject to the active proposal ID.

- The memoized transcript projection shows one notice per affected turn in all chat detail
  modes. It uses saved `search_docs` coverage and actual ranking metadata. Ordinary chat
  and fully covered retrieval remain quiet. Live Files/sidebar progress updates use separate
  query data and do not reload the transcript (REQ-UX-1c0aac4b, REQ-NFR-3a560b62).
- Advanced settings UI (ADV-01):
  - **Settings > Advanced** (`advanced-settings-panel.tsx`) always holds the Show advanced settings switch, which saves at once. When the switch is on, it also shows the application fields, which save with the page's Save.
  - **Edit workbench > Advanced** (`workbench-advanced.tsx`) is a config section shown only when the switch is on. Its draft fields save with the workbench Save, and an out-of-range value keeps Save off. The patch comes from `advancedEditPatch`.
  - **Session menu > Advanced settings** (`session/session-advanced.tsx`) is a dialog that calls `session.advanced.set`.
  - **Shared `AdvancedField`:**
    - an empty value inherits, and the placeholder shows the inherited value and its source;
    - Reset clears the value;
    - a Zap icon carries the apply-timing tooltip;
    - an out-of-range value shows a localized message (`role=alert`).
  - Texts are in en/ro/de/fr. The help page is `advanced-settings`.
  - Tests: `advanced-settings.test.ts`, `workbench-advanced.test.ts`, `tests/e2e/advanced-settings.spec.ts`.

- Completed, decided program and shell approval cards have a closed, expandable summary; pending approvals and running calls stay expanded. Program and shell field labels and values are visually distinct. Shell approval cards show exact command/cwd/shell and, for eligible literal syntax, a chosen-prefix selector with Always allow, in Ask and Auto-edit alike; a device-write program offers it in Auto-edit only. session.approval.decide carries the prefix only on that explicit user action. The [workbench editor](workbench-editor.md) owns the Agent editor list of saved prefixes. The card has four locales. Tests: tests/e2e/command-prefixes.spec.ts.

- Interactive Browser presents the selected chat's grants, operation activity and current authorized URL. Show, Stop, Revoke and Close act on that chat. Localized browser errors are rendered from typed codes. [Desktop browser runtime](browser-runtime.md) owns authority and lifecycle. Proof: `tests/e2e/browser-controls.spec.ts`.

- Markdown HTTP(S) source buttons open the system browser directly through `app.openExternal`; when that call fails, a translated dialog shows the address and offers Open again or Cancel, and cancel/Escape restore focus. A body portal preserves valid Markdown nesting; stable source components survive transcript refresh. [Web search](web-search.md) owns source handling.

- WorkbenchNavigation coordinates session/workbench action details through one sidebar scope. Opening a trigger closes others; outside pointer/focus dismisses and Escape restores trigger focus. Archived expansion is independent. New session/shortcut opts into server-side unused-session reuse, retains the synchronous operationBusy guard, deduplicates the cache and focuses the selected composer through a consumed session-scoped request; same-session unsent drafts remain intact. Tests: workspace.test.ts, native navigation-actions.spec.ts.

- Each user message shows, only at the Verbose chat detail level, a muted, wrapping statistics line (`PromptUsage`, session/prompt-usage.tsx) per user prompt: the send date and time to the minute (`Intl.DateTimeFormat` short date and time, a `<time>` element, omitted when the item has no valid timestamp; the line also shows for a timed prompt before usage arrives), reported input/output, frozen initial normal-request context (estimated when applicable), unavailable dashes and explicitly shared batch consumption. Locale-aware formatters are memoized per language. Source is the shared user-item usage and timestamp projection, not the changing global meter; strings are en/ro/de/fr. Tests: activity-usage.test.ts, transcript-detail.test.ts, native prompt-usage.spec.ts.

- PermissionPicker offers read-only, Ask, Auto-edit and marked Bypass. Each Bypass change first opens one localized confirmation naming read/change/run in any OS-accessible folder. Confirm saves the mode; Cancel/Escape keeps the prior mode and restores focus. Save errors retain the dialog for retry/cancel and pending saves prevent duplicates. Bypass remains red/bold, and its enabled ordinary file tools can use outside paths; application data is excluded. Other mode changes remain available during active turns, with core revocation on downgrade.

- The composer opens its control row with a compact Role select (components/session/role-picker.tsx, REQ-UX-2428a0e0): a person icon, the localized role name cut to 9.5rem, the role's description as tooltip, No role plus the fourteen roles and then the custom roles from settings (`useCustomRoles`, query `app.settings`; name as label, description as tooltip; REQ-UX-b774047e) (labels shared with the workbench editor through `roleName`/`roleDescription` in components/prompt-role-labels.ts, which keeps the `defineTranslationKeys` lists and their dynamic `t` calls in one file as check:i18n requires). It shows the recorded `promptRoles` (a custom role no longer defined shows the workbench's role, as core does; a staged custom role deleted before sending is dropped from the turn draft once the settings have loaded), else Electronics for a session with a recorded turn (`turns`, like core `hasTurn`; an imported transcript has none), else the workbench's resolved role. A failed save shows its error and the recorded role. Idle changes call `session.role.set`; during an ordinary turn the choice is staged as `TurnConfiguration.role` and sent with the next turn, like model and reasoning. It is disabled when archived or read-only. With a role, the empty message box's placeholder is `chat.messagePlaceholderRole` (`<role>: ask about your project…`), else `chat.messagePlaceholder`; a next-step suggestion still wins. Below a 46rem `composer-controls` container the select narrows to its icon and arrow (`text-indent` hides the name, since the native arrow takes the text color). The composer places a localized reasoning picker immediately after Model. It offers Default plus the model-declared native levels and hides for models without declared support. Its metadata follows the draft model or effective session/workbench/app configuration. Idle saves use an expected-model guard and confirmed responses. Edits made during an ordinary turn stage reasoning for the next turn. No polling or full-history replay is needed for reasoning metadata.
- The composer lists compact model names under provider groups and disambiguates duplicate names with model IDs.
  Model, reasoning and permission selectors use visible input borders and wrap in narrow chat layouts.
  The workbench model selector shows capability metadata (REQ-UX-bfbeca0c, REQ-UX-161c4053).

- Image inspection activity shows a localized label and the path. The transcript and exports receive the text tool result.

- App owns one confirmed workbench snapshot shared with the workbench pages, the Settings and session memory routes and per-workbench selected IDs in localStorage. A child chat shows only its latest delegated turn outcome from the session list; parent and children are navigated through the sidebar tree, so neither chat links the other. A one-time request selects and focuses the linked Chat transcript even when document tabs are restored. Parent instructions are marked in Chat and children use the ordinary Stop, approval and permission controls. App Settings > Data & privacy owns the confirmed switch for future delegated Full Access launches (`delegated-access-setting.tsx`). Proof: tests/e2e/session-delegation.spec.ts.
- SessionList offers New/select/rename/confirmed delete/status (Ctrl+N creates when writable) and an on-demand search: a magnifier beside New session opens a search field that queries `session.search` (title/message text, workbench-scoped) with localized empty/loading/error results; Escape or the magnifier again closes it and restores the full list. Search results do not offer Move up/down.
- Branching (branch-button.tsx): `branchPoints(state)` in transcript-projection.ts gives every row its button. A user
  message has **Branch from here** when its turn has `history` and it is neither pending, a plan review nor an instruction
  from a parent session. The last reply of a turn, found by the reply's own `turnId`, has **Branch after this reply** when the
  next turn in `turns` has `history`, or, with `null` instead of a turn, at the end of an idle session (REQ-UX-86931bcc,
  REQ-UX-1c8d8e14). App's `createBranch` runs `session.branch` in `operation`, fills the message box of the branch
  (`restoreDraft`, `addImages`), asks `leaveEditor` and opens the session with `openCreated`, which New session uses too.
  A refused question or an error leaves the original open (REQ-UX-68afa2df, REQ-UX-cca6ca2a, REQ-REL-91ac772c).
- `BranchingContext` carries the action and its busy and disabled state past the memoized `MessageRow`: only the buttons
  redraw when a session operation starts or ends (REQ-NFR-8c48b44f). Without a value, as in a delegated session, there are
  no buttons. The second click of a double click (`event.detail`) and an Enter key held in the composer (`event.repeat`) do
  nothing, because the branch opens under the pointer with its message in the box (REQ-REL-38ad8208).
- `compacted` is a transcript row of its own after each item in `compactedAfter`, at every detail level (REQ-UX-1d5e9dc1).
- `branch-origin` is a transcript row of its own after `branchedFrom.afterItemId`, not a message: search, bookmarks, the
  navigator and Copy never see it. The title is a link while the original is in the session list (REQ-UX-8fb2a7bd,
  REQ-UX-93365eb2, REQ-UX-c42fb59e).
- A send refused with `TURN_LIMIT` returns false, so the composer keeps its text and attachments and, once the message box is enabled again, its focus; SessionWorkspace shows the localized limit alert (wait for a turn, or stop one in the sidebar) until `useTurnCapacity` (session.capacity query plus app event) reports `active < limit`, then the status `chat.turnSlotFree`. Nothing is sent automatically. Tests: components/session/turn-limit.test.ts, native background-sessions.spec.ts.
- SessionList offers row-scoped native Markdown/JSON export with localized completion/cancel/errors in read-only or writable workbenches. SessionWorkspace composes transcript/composer/meter and Ctrl+F search with localized match count and per-message match text; closing search restores transcript focus. Plain Escape cancels active dictation first or confirms Stop in a writable active turn. Global actions yield to modal/handled/composing/repeated keys.
- useSessionEvents gets snapshot/seq, then subscribes from seq; cancellation detaches obsolete views. An effective session model change invalidates the projection even at unchanged seq, hides old content and rejects old in-flight answers/frames. The shared provider is keyed by workbench folder/ID and exposes a projection epoch for captured selections. Only composer control metadata survives a hidden projection, preserving its mounted unsent input; no disclosed transcript/plan is retained for rendering. Focused proof: hooks/use-session-events.test.ts and session/plan-review-retry.test.ts.
- App mounts one `SessionViewProvider` (`renderer/hooks/session-view.tsx`) around Shell for the active session of the open workbench, whether or
  not the chat shows; SessionWorkspace and the Changes/Artifacts/Plan tabs read it through `useSessionView`, so a window holds one
  snapshot, subscription and revision poll per session. Without a provider, or for another session id, `useSessionView`
  runs its own `useSessionEvents`.
- Tool arguments/output (transcript ToolDetails via `ToolOutput`) and approval diffs render through `BoundedText` (`session/bounded-text.tsx`): a field with a `truncated` size shows its excerpt and a localized "Show full output (N KB)" button that loads the text once through `session.item.detail`; fields that were not cut show no button. A full diff above 256 KiB renders as plain `<pre>` instead of per-line DiffViewer markup.
- Composer presents push-to-talk or start/stop [dictation](dictation.md). The initiating draft receives editable text at the saved selection end or after intervening edits. Text and attachments are sent only through the ordinary Send action.
- Composer sends Enter, adds Shift+Enter newline, selects configured catalog models and completes
  caret-local @ paths with arrows/Enter/Tab/Escape. Connected subscription status enables a separate ChatGPT catalog query; sign-out removes those choices. Failed sends retain draft.
- Attached entries: App keeps per-session lists in `AttachmentsContext`
  (components/session/attachments.tsx); the Files tree's Attach as context adds to the active
  session (or one created with reuseEmpty) and opens its chat. Typed @ paths trigger a lookup after a 150 ms pause.
  The composer shows attachments above the
  message box as chips (name, path as title, "Remove attachment: <path>") and sends
  `withMentions(text, paths)` (lib/attachments.ts): the text, then `@path` mentions on a new line
  (`@"path"` with whitespace), or the mentions alone; at most 20, no duplicates; an accepted send
  clears the sent chips, a failed one keeps text and chips (REQ-UX-b5edf930, REQ-UX-f8ec3a43,
  REQ-FUNC-47287974). Raster images use a separate per-workbench/session draft. Paste, external drop and Attach image
  import the original through main. The Files menu and drag attach an existing path. The composer displays removable
  Blob thumbnail chips up to the Advanced setting `imagesPerMessage` (default 8, at most 32). Image sends wait for the pending capability lookup so the composer can warn when the effective model receives only paths. Image-only drafts
  are sendable and use the same acknowledgment and retry behavior. See `composer-images.spec.ts`.
- User-message image paths appear as bounded thumbnails when the transcript is visible, including beside a document. Thumbnail buttons open the
  file viewer in Rendered mode and the standard keyboard return restores the opener. A missing or unreadable
  image shows its persisted workbench path. Visible attachments refresh when Chat is
  selected again or the window regains focus. Rows release thumbnail resources when they leave the viewport. See `transcript-images.spec.ts`.
- ApprovalCard renders tool/path/bytes and coloured +/- patch lines inline beside the tool. Approve, Deny and Approve-and-switch invoke the exact stored digest. Focused A/D has no modifiers/repeat/composition; pending, decided and read-only cards lock actions and errors remain visible.
- Program approval cards display canonical outside directory arguments under the localized Outside directories label without hashes; file hashes stay in their own list. `components/session/approval-card.test.ts` covers the metadata list.
- Generic Retry on a review-associated user message stages feedback through session.plan.review.restore and announces that it is ready in Plan; it never ordinary-sends the stored review prose. Same-tick restore, archive/read-only and obsolete completion guards apply. Running reviews lock text/sending while retaining Stop. While the view reloads (a model change invalidates it) the draft stays editable and only sending waits, so keys typed meanwhile are kept. Ordinary Retry and ordinary running steering remain unchanged.
- Composer exposes the confirmed session mode during ordinary active turns. Text, model and reasoning choices stay with the draft’s workbench and session across composer remounts. A draft with changed choices becomes the next turn only on Send: a queued message joins the active turn and keeps its model, so Send during a turn holds the draft in the composer (`data-next-turn-send="held"`, Send disabled, **Cancel sending** offered) and sends it as it then stands, with its choices, through the idle `sendConfigured` path once the session is idle. Stop or any other action that starts meanwhile, an error end, an emptied draft, dropped choices or unmounting the composer (switching sessions) release it unsent; dictation in progress is waited for. Ordinary unchanged-config sends steer the active turn. Question answers use their existing route and keep staged choices for the next turn. Acknowledgements clear only the submitted text: text appended after it while the send was pending stays without the sent text, and a draft changed otherwise stays whole. While Stop or a model or mode change settles, its controls wait and the draft stays editable. Approval events invalidate sidebar summaries, and new sessions inherit workbench defaults.
- ContextTab shows .vera/WORKBENCH.md in a collapsed, word-wrapped, scrollable block, the enabled validated [skills](skills.md) metadata and a Skills settings dialog; ChangesTab lists completed edits with counts and time, grouped by turn with the newest first and paged, refreshes from the live projection and opens the recorded diff of the activated edit in a document tab; ArtifactsTab lists saved sizes/times, opens safe Markdown/plain text and exports/reveals through shared IPC with revision-scoped live/replay queries; PlanTab displays the current ordered todo list through useSessionEvents with localized accessible status icons, empty/loading/retry states and keyed workbench/session isolation; Files lists live index status/search/Open/Reindex/progress through the [Files panel](document-viewer-docs-panel.md). [Plan](plan.md), [Artifacts](artifacts.md) and [Changes](changes.md) route these contracts.
- UsageMeter presents optional localized compaction status and whole request-view token count alongside labeled estimates and budgets; the Usage and Limits dialog adds the recorded input and output tokens (`SessionUsage` in session-inspector.tsx); old usage events remain valid. Complete durable history remains available after historical compaction; the main transcript follows workbench chat.detail. Rate-limit errors show a retry hint when the provider supplied a valid value.
- `?mock=chat` exposes empty/plan-feedback/streaming/tools/invalid/provider-error/context-limit fixtures. Browser-test triggers in mocks/sessions.ts: a message `seed N messages` appends N seeded question/answer pairs; `stream slowly…` streams a 40-line reply over about 6 s.
- CitationChip uses shared refs.ts parsing/compact labels and per-kind page, range,
  heading, line and artifact icons. Full refs remain in tooltip/accessible labels.
  Unverified and malformed refs render inert warning chips; while a reply streams, well-formed refs other than packet refs are inert chips without the warning. Verified document chips open the scoped viewer through session/message-bound host revalidation. Verified packet chips open the localized Wireshark dialog with an optional display filter, native launch diagnostics and a status when VERA adds the cited frame to a hiding filter.

- Assistant replies and code blocks have a Copy action (`session/message-actions.tsx`, `app.clipboard.write`).
  A completed code block labelled `powershell`/`pwsh`/`ps1` or `bash` also has Run in terminal: it
  prefers the selected compatible user terminal at an empty prompt, asks if several others qualify,
  and otherwise creates a new clean terminal (no shell profile). Streaming blocks cannot run.
- A tool row shows a short action, the affected file, page or command and its status; Technical
  details holds the tool name, duration and the raw arguments and result (`session/tool-details.tsx`).
  A result row's snippet shows its first 2,000 characters; a longer one ends in `… (+N)`, N being the
  characters left out.
- A decided approval card states whether the user or the permission mode decided it.
- While the history summary runs, the composer's context indicator turns from a gauge into a spinner
  and its tooltip names the step (`usage-meter.tsx`).
- Queued user rows show a localized pending status until message.delivered clears the marker; the event-backed projection retains pending rows after interruption and restart.

## Session workspace and inspectors

- The transcript and growing composer share a centered content column. The textarea
  resizes on draft/width changes up to a scrolling cap. Model/mode controls are compact.
- The scroll rail, the user-message navigator lane and bookmarks are described in
  [transcript navigation](chat-ui-transcript-navigation.md).
- The context indicator (a gauge icon with a percentage) shows latest request-view/context tokens against the input budget, with unknown capacity and labeled estimates. The Usage and Limits dialog separates model context, recorded input/output across the conversation (with latest-turn statistics separate), and provider limits. The active connection follows session/workbench/app model selection. ChatGPT subscription models link to the fixed usage settings page through the host's external-link handler. A saved international MiniMax M Plan connection loads the provider's general 5-hour and weekly windows, with local reset times, explicit no-limit and unavailable states, and a retryable failure. Opening, retrying or returning to a connection starts a fresh observation. Connection changes and saved credential invalidations discard earlier observations. A failed initial metadata read is retryable. Native OpenAI API connections show the last observed limits for the exact model and saved credential, with available request, token and separate project token groups, receipt time and local reset times. Each expired group is marked stale; counts are not recomputed. Other connections show limits unavailable. The Model context section has Summary (the figures above) and Breakdown tabs (`context-breakdown.tsx`): Breakdown shows the latest request's `usage.breakdown` as one stacked bar and a list of the non-empty categories with tokens and share, labelled as estimates, or says the breakdown appears after the next request (REQ-UX-cc81d242, REQ-UX-e16d9d83). System rules, WORKBENCH.md, Environment, Skills, Programs and Tool definitions open a read-only, copyable viewer of the exact text that `session.context.prompt` returns, cut by the builder's section offsets (Environment includes the session's Machine block, REQ-FUNC-90aa3568; System rules is the text outside the other blocks; Tool definitions lists name, description and JSON schema); the viewer reads the text again for each new request while it stays open, and a null result says the text is available after the next request (REQ-FUNC-66feb27c, REQ-FUNC-97540c87).
- Inspectors use native dialog modality, Escape/Close and opener focus restoration.
  App keys workspaces by workbench/session to isolate drafts and inspector state.
- Workbench session disclosure uses a distinct 2rem button with Lucide right/down
  chevrons, translated state-aware tooltip/accessible label and expanded/controls
  semantics; name selection keeps opening the workbench overview.
- Each sidebar session row shows its title and any activity or delegation indicators on one line.
  Running, approval-waiting and question-waiting sessions keep status icons, screen-reader text
  and action guards (REQ-UX-9a0489f1). Workbench names stay on one line with the full name in a tooltip.
- Each sidebar session row has one ellipsis menu: Markdown/JSON export of that row,
  rename, confirmed delete, archive/restore. Mutations lock for read-only workbenches and active/approval turns.
  Archived sessions remain accessible in a collapsible section and can be restored.
- When the idle session's latest turn ended with `limit: "toolCalls"` or `limit: "output"`, the transcript shows a neutral status (`chatDetail.toolLimit` or `chatDetail.outputLimit`) and a Continue button that sends the localized `chatDetail.continueMessage` through the workspace send path (REQ-UX-a1584354); the output notice says the answer is incomplete and points to the model's maximum output in Providers; a context limit shows none. `provider.emptyReply` (a turn without any answer) shows the error with Retry and Open Providers. Test: transcript-detail.test.ts.
- SessionList builds one tree per section (main list, Archived, or the given search results): a session nests
  under its `delegation.parentSessionId` when shared `visibleParent` finds that parent in the same section,
  else it is top-level; unreachable rows from inconsistent metadata become top-level (REQ-UX-a6ba4f23). A
  parent's chevron button (aria-expanded/controls) shows or hides its `role="group"` children; collapsed
  parent IDs persist in localStorage `vera.sessionTree.<workbenchId>`, parents start expanded
  (REQ-UX-f025500b), and the active child expands its parents (REQ-UX-3ff00682). A collapsed parent shows the
  most urgent child state, question > approval > error > running (REQ-UX-2feba215); child rows show their
  delegated outcome. Move up/down swaps with the nearest sibling in shared `moveSession` and is disabled at the
  sibling-group edge (REQ-FUNC-573f5873). Tests: session-list.test.ts, shared ordering.test.ts.
- REQ-UX-cb7b704e, REQ-UX-bdd845d0 and REQ-FUNC-f7ef5641
  attach to workspace/usage tests and tests/e2e/session-workspace.spec.ts.

## Invariants

- Exact renderer origin, sandbox and shared IPC authority apply. Renderer imports no native modules.
- Backend terminal text replaces transient deltas; complete durable history remains available after context limits.
- Late snapshot/event results cannot replace another session. Main replay starts after snapshot seq.
- Workbench readOnly and pending operations disable sends;
  active Stop uses the real session.stop channel and leaves a usable composer at completion.
- Markdown skips raw HTML, keeps remote images inert and renders verified citations as chips. Completed chat messages offer scoped file actions for file-shaped local text, inline code and Markdown destinations; fenced code stays intact. The action binds the exact workbench and session and routes HTML reports to a native confirmation. Relative workbench paths retain the Files context menu.
- Tool disclosures expose full arguments and preview/update/summary; errors and estimates are labelled.
- `ErrorRow` passes the stored error item's optional `params` to `ErrorMessage`, so `provider.timeout`
  names the limit ("The model did not respond within N s.") in en/ro/de/fr (REQ-FUNC-25254fe8).
- `Disclosure` mounts its content only while open (transcript, groups and reasoning); its empty
  hidden container keeps `aria-controls` resolvable. Collapsed content is not in the DOM, so find-in-page
  and copy-all skip it.
- Transcript rows (`MessageRow`, `ToolRow`, `ErrorRow`, `ToolDetails`) and `Markdown` are `React.memo` with
  shallow props; they rely on `applySessionEvent` keeping untouched items' identity, so a live event re-renders
  only its row. Every value a row shows must arrive as a prop (or a stable callback); search text is lower-cased
  once per item object (`searchMatch`).
- `useSessionEvents` queues live events (`message.delta`, `reasoning.delta`, `tool.update`, `tool.input`) and applies them
  in arrival order once per animation frame; a durable event applies the queue and itself at once. A new
  snapshot, session switch or unmount drops the queue and cancels the frame. The transcript autoscroll
  layout effect runs only for commits that change `state`, `reasoning`, `updates`, `inputs`, `detail` or the first mounted row.
- A streaming assistant message renders as blocks (`streamingBlocks`: split at blank lines outside code
  fences), each through memoized `Markdown`, so only the growing last block is parsed again per frame;
  `message.done` renders the whole text once. Markdown lazily reuses the syntax highlighter's language
  registry across rows. The document tree, file, citation checks and controls belong to each render.
- The transcript mounts the newest Transcript rows first shown (application Advanced, default 40) in its first
  commit and prepends older rows in chunks of Transcript rows per load (default 100), both read when the session
  is shown (REQ-UX-a4cf0527),
  one per `requestIdleCallback` (250 ms timeout) inside `startTransition`, until all are mounted; the window
  start is pinned once rows exist, so later rows never unmount older ones, and resets on session change.
  A search mounts every row (matches are outlined in all of them). Scrolling within one screen of the oldest
  mounted row (wheel, Home, the rail) skips idle waits and schedules one chunk per task (`setTimeout` 0).
  Each chunk has its own transition so input can interrupt it without restarting the whole history.
  Ctrl+Home on a partially loaded transcript sets the scroll position immediately. At scroll position 0
  the view stays at the top until the first message is in. While following, prepended chunks keep the end in view; a reader who scrolled up keeps
  the place through Chromium's native scroll anchoring. Navigator markers appear as their rows mount.
  Rows do not use `content-visibility`: its estimated heights would resize rows as they scroll into view
  and move the navigator anchors and the rail.
- Dialog closure restores connected opener focus with fallback after removed session actions; rename save/cancel restores its action. Named diff/artifact regions support keyboard scrolling; keyboard controls and wrapping rem layout use en/ro/de/fr catalogs.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Navigation/CRUD/read-only | App, session-list | workspace.test.ts |
| Branch buttons, opening a branch, dividing line | branch-button, branch-origin, transcript-projection, transcript, App `createBranch` | session/transcript-branch.test.ts; components/session-branch-app.test.ts; transcript-render.test.ts |
| Stream/resume/Stop | use-session-events, workspace | workspace.test.ts; chat-ui.spec.ts |
| Markdown/citations/tools | markdown, transcript, capture-citation, disclosure; shared refs.ts | markdown.test.ts; workspace.test.ts; tests/e2e/citations.spec.ts; tests/e2e/wireshark-frame.spec.ts |
| Composer/models/paths | composer | workspace.test.ts |
| Sent image previews, viewer activation and missing paths | transcript-images; main/display-documents | transcript-images.spec.ts; display-documents.test.ts |
| Permission picker/approval cards/keys | composer,approval-card,transcript,use-session-events | workspace.test.ts; tests/e2e/approvals.spec.ts; run_program cards (risk badge, command, notes, file hashes, typed word): tests/e2e/program-approvals.spec.ts |
| Plan task list and feedback | plan-tab/plan-feedback/plan-items;mock sessions | plan-tab.test.ts;plan-feedback.test.ts;tests/e2e/{plan,plan-review}.spec.ts |
| Usage/Context | usage-meter, session-inspector, context-breakdown, minimax-quota, context-tab | usage-meter.test.ts; context-breakdown.test.ts; workspace.test.ts; prompt-usage.spec.ts |
| Transcript render cost (lazy disclosures, memoized rows/Markdown) | disclosure, transcript, markdown, transcript-projection | transcript-render.test.ts; `npm run eval:performance` |
| Progressive transcript mount (newest first, idle chunks) | transcript | transcript-progressive.test.ts; `npm run eval:performance` (`firstScreenMs`) |

## Key behaviors

- REQ-UX-9c6aa149, REQ-UX-482d2ced, REQ-UX-16e08c34 govern durable transcript thumbnails, viewer activation and unavailable path labels.

- REQ-UX-52f83eb7 — contextual global shortcuts and accessible search feedback.
- REQ-UX-4bea0001 — keyboard navigation and session mutations.
- REQ-UX-4bea0002 — complete Markdown, tools, reasoning, citations and errors.
- REQ-UX-34535128 — compact per-kind verified/warning citation chips with full-ref accessibility.
- REQ-UX-4bea0003 — keyboard composer, paths and configured models.
- REQ-REL-4bea0004 — runtime/worker Stop and recovery.
- REQ-UX-4bea0005 — usage/estimates/context-limit guidance with complete history.
- REQ-UX-abfff2b5, REQ-UX-618b7c92 — the runtime's budget refusal before dispatch carries its figures in the error's `params` (`neededTokens`, `fixedTokens`, `inputBudgetTokens`, `contextWindow`, `earlierMessages`); a refusal by the model server or by the session gateway's second check carries none. `ErrorRow` shows the figures, formatted in the interface language, with `chat.contextTooSmall` (fixed part at or above the budget) or `chat.contextFirstMessage` (below it, no earlier message); every other case shows `chat.contextAdvice` without figures. Compact now needs an assistant message or tool call in the session. Tests: runtime.test.ts, context-breakdown.test.ts, transcript-detail.test.ts.
- REQ-REL-4bea0006 — snapshot/subscription resume and identical terminal text.
- REQ-UX-4bea0007 — pinned context and available skills state.
- REQ-TEST-4bea0008 — browser fixture and translated keyboard acceptance.

- REQ-UX-8b320385 — running composer steering outside approval waits.
- REQ-UX-3001bd00 — localized pending delivery markers.
- REQ-UX-d1b480e0 — optional compaction status and derived request-view size.
- REQ-UX-7c3fd9a6 — viewport containment including the growing composer.

## Files

Paths relative to05_Software; `renderer/` is src/apps/desktop/src/renderer/.

- renderer/App.tsx — routes and workbench/session selection.
- renderer/hooks/use-session-events.ts — guarded snapshot/subscription.
- renderer/components/session/{workspace,session-list,composer,approval-card,transcript,markdown,disclosure,usage-meter,context-tab,changes-tab,diff-viewer,plan-tab}.tsx — session presentation.
- renderer/components/session/{branch-button,branch-origin}.tsx — branch buttons and the line where a branch begins.
- renderer/components/session/workspace.test.ts — fixtures, keyboard, context, model, Markdown and read-only tests.
- renderer/mocks/{mockApi,sessions,session-fixtures}.ts — bridge lifecycle and fixtures.
- renderer/{styles.css,locales/en.json,locales/ro.json,locales/de.json,locales/fr.json} — responsive styling and catalogs.
- src/apps/desktop/src/main/index.ts; src/libraries/shared/src/ipc.ts — config readOnly metadata and instrumented replay delay composition.
- tests/fixtures/llm-scripts/ui-{slow,grep-bad,grep-good}.jsonl — deterministic native acceptance.
- tests/e2e/{approvals,chat-ui,mock}.spec.ts — real native lifecycle/abort and browser matrix.
- renderer/components/session/markdown.test.ts and tests/e2e/citations.spec.ts — all reference kinds,
  warning presentation, inert controls and native restart citation projection;
  tests/fixtures/llm-scripts/citations-all.jsonl supplies deterministic tool-issued refs.
- tests/tooling/build-mode.test.ts — release omission of replay delay seam.
- src/apps/desktop/package.json; package-lock.json — pinned Markdown/component-test dependencies.

## Workbench chat detail

`chat.detail` (format 1, default `normal`; [workbench](workbench.md) owns the field, the [workbench editor](workbench-editor.md) its selector)
flows from App's confirmed workbench snapshot through SessionWorkspace into Transcript. It affects all
sessions in that workbench without changing stored messages, model requests, exports or permissions.

Verbose shows individual technical disclosures and supplied transient reasoning. Normal
uses expandable localized operation counts for consecutive same-turn routine tools (a program run that exited
nonzero, timed out or did not start is never routine: `programFailed` gives it its own row);
non-tool content and essential cards split groups. Null-turn calls remain separate.
Minimal hides routine tools and shows a working indicator during active running turns.
Normal/Minimal omit empty finalized assistant placeholders without citations, retaining
all actual conversation text and streaming messages. Reasoning shows only at Verbose.
Successful, fully decided `run_program` and `run_command` calls of one turn share an expandable
operations group at Normal and Minimal. Approvals granted by the permission mode (`by: "mode"`) are
otherwise hidden at Minimal and grouped at Normal, except for `plugin_install`, `apply_candidate` and
programs with device-write or irreversible risk. All other approvals, failed tool rows, errors/Retry, successful download cards and the stopped/interrupted
notice (shown once, for the latest turn only) remain outside hidden groups.

Files: `session/transcript-projection.ts` owns pure grouping; `transcript.tsx` owns display
and essential cards; `workbench-config-form.tsx` owns the localized selector.
Change map: level semantics → projection/transcript tests; config route → App/Workspace;
all-level essential interactions → transcript-detail.test.ts; native persistence, Ask/Stop
and restart → tests/e2e/chat-detail.spec.ts.
