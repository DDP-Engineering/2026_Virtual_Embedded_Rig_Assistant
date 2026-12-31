# Transcript scrolling, navigator and bookmarks

## Routing

Select for the conversation scroll rail, the user-message navigator lane (markers, groups, preview,
jump, follow suspension), user-message bookmarks and the next/previous bookmark commands. Start under
05_Software/src/apps/desktop/src/renderer/components/session with transcript-scroll.tsx,
transcript-navigation.ts and transcript-navigator.tsx. Focused tests: transcript-navigation.test.ts,
transcript-navigator.test.ts; tests/e2e/session-scroll.spec.ts, session-navigation.spec.ts,
bookmarks.spec.ts and bookmark-navigation.spec.ts. [Chat UI](chat-ui.md) owns transcript rows,
progressive mounting, detail levels and the composer; [sessions](sessions.md) owns the durable
bookmark event and the reply ownership (`replyToMessageIds`) the preview reads.

## Purpose and boundaries

Renderer presentation over the transcript's native scroll viewport: a segmented scroll rail, a lane
with one marker per displayed user message, and bookmark controls on messages and markers. Bookmark
membership comes from the shared snapshot (`bookmarkedMessageIds`); the renderer adds an optimistic
overlay and sends changes through IPC.

## Public interface

- The transcript fills the remaining bounded session area; its native scrolling is controlled by a segmented left rail with a proportional position marker. The rail appears only for overflowing content, supports pointer dragging/track clicks and Arrow/Page/Home/End keys, and has an en/ro/de/fr accessible label. Wheel and touch use the same native viewport.
- User-message navigator: a separate lane beside the rail (role=toolbar, not inside role=scrollbar)
  holds one marker per displayed user message, pending ones included, placed proportionally over
  the whole content (12 + clamp(y/S)·(H-24)); markers whose 24 px targets would overlap merge
  deterministically into count groups with a non-modal fieldset selector. Hover/focus shows a
  plain-text title/reply preview (each at most 140 code points, empty/pending labels, Escape, stays while hovered);
  activation scrolls the message 16 px below the top or to the native limit, outlines it for 1.5 s,
  announces "Moved to message N" and keeps focus in the lane. One roving Tab stop with arrows,
  Home/End; aria-current marks the last message at or above scrollTop + min(80, V/4). A jump
  suspends auto-follow until the reader returns to the end away from the jump target. Anchors are
  re-measured once per frame after resize, DOM/disclosure changes (child lists and `hidden`/`open`, not
  text) or new messages; while a turn is active (`live`) at most every 250 ms, and on the next frame
  when it ends; and after font or image load events (Markdown renders images inert and no
  web fonts are declared); scrolling reuses them. Escape on a preview or selector is consumed so
  the workspace Stop shortcut yields; the wheel over the open selector scrolls only its list. The navigator is keyed by session; Transcript clears highlight
  and suspension on a session change. The left padding reserves rail plus lane.
- App mounts SessionBookmarksProvider inside SessionViewProvider: one useBookmarks per open session (an optimistic overlay on snapshot bookmarkedMessageIds) shared by Transcript (message buttons, rail) and the Bookmarks tab through useSessionBookmarks; without the provider (isolated tests) each caller keeps its own. `remove(ids | "all")` hides the rows at once, sends one `session.bookmarks.remove` and restores every row on failure (REQ-REL-2b8d452f, REQ-UX-dc45c39a).
- Bookmarks tab (bookmarks-tab.tsx, keyed by session): bookmarked user messages in conversation order with previewText of the message and of the bound reply, a case-insensitive filter over both, a count (matches of total while filtering), distinct empty/no-match text, ArrowUp/Down/Home/End between rows, per-row and selected removal with Select all over the filtered rows, and a modal confirmed Clear all; read-only or archived sessions render no removal controls (REQ-UX-8a37ed29, REQ-SEC-8c0cc59a). Activating a row posts a `{ id, seq }` jump through the provider; TranscriptNavigator hands it to useBookmarkNavigation.go(id, quiet), which selects Chat when needed, keeps the right document visible in a split, and reuses the mount-and-retry jump without moving focus from the Bookmarks tab (REQ-UX-53130782). Message and single-marker preview share BookmarkButton and the same projected value/in-flight lock.
- Message buttons reveal on hover and focus-within, render a filled icon when set and have localized Bookmark/Remove bookmark names in en/ro/de/fr.
- Single-marker preview is an accessible group with first prompt line as title, start of the first nonempty assistant reply bound to that user by shared replyToMessageIds below, and only the bookmark action. Tool rows do not break association. Pending rows have no reply; delivery and replay preserve earlier reply ownership, and admitted batches may share a reply. Marker ordinals stay in accessible names. Tab enters the card action and Escape restores its marker. While a bookmark write is pending both bookmark controls are `aria-disabled` and ignore activation but stay focusable (`BookmarkButton` `busy`); native `disabled` is only for read-only workbenches and archived sessions, because Chromium drops focus from a button that becomes disabled. Group selectors retain existing navigation.
- Bookmarked markers use primary fill and a longer visual mark; grouped markers project any-member membership without changing the grouping geometry. use-bookmark-navigation.ts dispatches nextBookmark/previousBookmark through existing shortcut guards and visible Chat ownership. Commands choose strictly next/previous user-message order from the current reading message (or the last successful rail/shortcut target at the same scroll offset), stop at boundaries and reuse scroll/highlight/announcement/lane focus. Unmounted history is mounted and retried only after its anchors are measured; non-overflow conversations focus the transcript and retain the announcement live region.
- REQ-UX-f62a82bc, REQ-UX-5722a63f and REQ-UX-17662553 cover bookmarked rail appearance and configurable directional navigation.

## Invariants

- Content and viewport resize refresh rail metrics. Incoming messages retain an older reading position while the reader is detached. Sending a message or choosing Jump to latest returns to the end and resumes following. A return to the end whose scroll event is dispatched after the next commit still follows (the range settled at the last commit or scroll event decides). Composer and shell stay in place.
- A session opens at its end. Only after branching does it open once at the place where the reader left it: a branch button reads the first visible row and its offset, `readingPlaces` (transcript.tsx) gets them when the branch opens, and the next mount of the original mounts from this row and takes the entry. Nothing is stored at the end of the conversation or when no branch opens (REQ-UX-9e147c1c).
- Successful IPC retains the optimistic value until the event/snapshot confirms it; failure restores the preceding value and shows ErrorMessage. Obsolete session/unmount completions are ignored.
- App supplies selected-summary archive state (locked until known); workspace combines it with readOnly for transcript mutation guards. IPC remains authoritative.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Conversation scroll rail | transcript.tsx, transcript-scroll.tsx, styles.css | tests/e2e/session-scroll.spec.ts |
| User-message navigator (lane, groups, preview, jump, follow suspension) | transcript-navigation.ts (pure geometry), transcript-navigator.tsx, use-bookmark-navigation.ts, transcript.tsx (anchors, navigate, follow), styles.css | transcript-navigation.test.ts; transcript-navigator.test.ts; tests/e2e/session-navigation.spec.ts (VERA_NAV_SCREENSHOT) |
| User-message bookmarks (button, overlay, marker preview) | bookmark-button.tsx, use-bookmarks.ts, transcript.tsx, transcript-navigator.tsx, styles.css | transcript-navigator.test.ts; tests/e2e/bookmarks.spec.ts |
| Next/previous bookmark commands | use-bookmark-navigation.ts | transcript-navigator.test.ts; tests/e2e/bookmark-navigation.spec.ts |
| Reading place after branching | transcript.tsx (`readingPlaces`) | transcript-branch.test.ts |
| Bookmarks tab (list, filter, removal, jump) | bookmarks-tab.tsx, session-bookmarks.tsx, use-bookmarks.ts | bookmarks-tab.test.ts; tests/e2e/bookmarks-tab.spec.ts |

## Key behaviors

- REQ-UX-1676bc64 — independent accessible segmented left conversation scroll rail.
- REQ-UX-b2f6ffa8, REQ-UX-2bbfd052, REQ-UX-a3be2b11, REQ-UX-7b49305a, REQ-UX-958b58c2 — navigator lane, jump/highlight, preview, groups, keyboard and ARIA.
- REQ-FUNC-1219a1e4 — current message at the reading line from memorized positions.
- REQ-REL-47308c01, REQ-REL-c8ac2ecc — follow suspension after a jump; frame-coalesced invalidation, session isolation and cleanup.
- REQ-TEST-ef975c5d, REQ-PLAT-bed960f3 — browser acceptance with screenshots; native Ubuntu run (manual).

## Files

Paths relative to05_Software; `renderer/` is src/apps/desktop/src/renderer/.

- renderer/components/session/transcript-scroll.tsx — local native viewport metrics and accessible pointer/keyboard rail.
- renderer/components/session/transcript-navigation.ts — pure preview text, lane mapping, grouping, current index, scroll target and content offset.
- renderer/components/session/transcript-navigator.tsx — marker lane, preview, group selector, status and measurement; transcript-navigation.test.ts and transcript-navigator.test.ts (jsdom) cover them.
- tests/e2e/session-navigation.spec.ts — browser acceptance: mapping, jumps, keyboard, preview, streaming follow suspension, disclosures/detail levels, session switches, 500 messages, resize and text scale.
- tests/e2e/session-scroll.spec.ts — bounded chat/settings/banner geometry, pointer/keyboard/wheel/touch scrolling and reading/follow behavior in browser and native Electron.
- renderer/components/session/{bookmark-button.tsx,use-bookmarks.ts,use-bookmark-navigation.ts} — bookmark button, optimistic overlay and next/previous bookmark commands.
- renderer/components/session/{session-bookmarks.tsx,bookmarks-tab.tsx} — shared bookmark state and jump requests; the right-panel Bookmarks tab.
- tests/e2e/{bookmarks,bookmark-navigation}.spec.ts — bookmark and bookmark navigation acceptance.
