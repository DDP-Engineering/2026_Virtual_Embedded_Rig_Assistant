# UI theme, product-wide rules and keyboard conventions

## Routing

Select for theme colours, CSS tokens, `data-theme`, text sizes, the green primary button, the
Cancel/Save page header, the shared pager, focus ring, skip link, contrast, reduced motion and the
keyboard shortcut registry. Start with `05_Software/src/apps/desktop/src/renderer/styles/themes.css`,
`renderer/styles.css`, `renderer/components/appearance-settings.tsx` and
`05_Software/src/libraries/shared/src/keyboard-shortcuts.ts`. Focused tests: `tests/e2e/mock.spec.ts`
(theme, scale, width and contrast matrix) and `tests/e2e/keyboard-shortcuts.spec.ts`.
[Renderer foundation](renderer-foundation.md) owns the shell, settings pages, preference
application and catalogs; [desktop shell](desktop-shell.md) owns native theme, title-bar overlay
and window background; [help](help.md) owns the generated `shortcuts.md`.

## Purpose and boundaries

The rules every renderer screen shares: the built-in theme token blocks, the three text-size
settings, the primary-action and draft-header conventions, the shared pager and the keyboard and
accessibility conventions. Screens use these tokens and classes; a theme is a token block in
`themes.css` (a few named themes add chrome rules at the end of `styles.css`), and components are hand-written CSS in `styles.css` (token names follow the
shadcn/ui set configured in `components.json`).

## Public interface

### Themes

- Appearance uses one native selector for Light, Dark, System (default), Soft CRT, Ivory Terminal, Sage Terminal, DOS Classic, Cobalt 89, Program Desk 92, Field Console, Silverline Light, Silverline Dark, Glacier and Night Orbit. System resolves to `light` or `dark`
  live; named themes set the corresponding root `data-theme`. Soft CRT uses a muted green palette
  with a dark color scheme. Ivory Terminal and Sage Terminal use light palettes. DOS Classic uses yellow monospace text on saturated blue; Cobalt 89 uses warm-white chat on deep blue; Program Desk 92 uses a light palette, navy chrome and beveled controls. Field Console frames a dark green display with olive chrome and uses a green phosphor terminal. Silverline uses neutral grayscale tokens and an ANSI grayscale palette without filtering content. Glacier pairs cool whites with teal; Night Orbit pairs ink navy with soft violet and a mint terminal. Custom themes have matching terminal palettes and native colors after Save.
- Token values in `styles/themes.css` (`:root` and `[data-theme="light"]`, `[data-theme="dark"]`):

  | Token | Light | Dark | Use |
  |---|---|---|---|
  | `--background` | `#f5f5f3` | `#101316` | window and page background |
  | `--foreground` | `#242829` | `#e5e9e8` | text |
  | `--card`, `--popover` | `#ffffff` | `#181d20` | surfaces, dialogs, panels |
  | `--primary` | `#076e68` | `#51d0c3` | primary buttons, selection, added diff lines, bookmarked markers |
  | `--primary-foreground` | `#ffffff` | `#102422` | text on primary |
  | `--secondary`, `--muted` | `#eeeeeb` | `#22292d` | neutral fills |
  | `--muted-foreground` | `#565e63` | `#b5bfbe` | secondary text |
  | `--accent` | `#e0f1ef` | `#1b3b38` | hover and selected rows |
  | `--accent-foreground` | `#075f59` | `#75e0d4` | text on accent |
  | `--destructive` | `#b42318` | `#ffa398` | errors, removed lines, irreversible risk |
  | `--border` | `#d8dcda` | `#394440` | borders |
  | `--input` | `#828b88` | `#82968e` | input borders |
  | `--ring` | `#076e68` | `#51d0c3` | focus ring |
  | `--radius` | `0.8rem` | (inherited) | corners |

### Text sizes

- Settings > Appearance and language has three selects, each with a live sample line, and
  Restore default text sizes. The page is a draft previewed on screen and written by Save.
- Interface text size: Extra small, Small, Normal (default), Large, Extra large, Largest =
  scale 0.75, 0.875, 1, 1.125, 1.25, 1.5 of the 14 px root font; layout sizes are in `rem`.
- Conversation text size and Code and output text size: 10, 12, 14 (default), 16, 20 or 24 px
  (`typographyDefaults` in shared `settings.ts`), applied as `--chat-font-size` and
  `--code-font-size` on the root element; the interface scale does not multiply them.

### Product-wide UI rules

- The primary action (Save, Create) is a green button: `button.primary` and
  `[data-action="create-workbench"]` use `--primary` when enabled; other buttons are neutral.
- A page that keeps a draft has Cancel and Save (or Create) at the top right (`SettingsPageHeader`);
  both are disabled while saving or while nothing changed, and Save also while the draft is invalid.
- A disabled `button` or `select` is drawn at half opacity, in every theme, so that a disabled
  Save or Cancel never looks usable.
- Tables and long lists use the shared `Pager` (`components/pager.tsx`): rows-per-page 10, 20 or 50
  (application Advanced `pageSize`), hidden for lists of ten rows or fewer. The Plugins list pages
  by 6, 12 or 24 ([plugins UI](plugins-ui.md)).
- Actions and filters sit on the left and outputs and lists on the right, as in the Plugins page
  filters and list.
- Controls carry no helper or explanatory text below them; screens show state, errors and
  empty-state messages, and explanations live in the help pages.
- Editors (workbench editor, App Settings) use a left section list with the content beside it.
- Settings and editor pages sit on a `.surface` card: `--card` background, `--border` outline and
  `--radius` corners (styles.css).

### Accessibility and keyboard

- Every control is keyboard-reachable with a visible focus ring in `--ring`. A Skip to main
  content button focuses `#main-content`. Tab lists (right panel, settings pages, window menus)
  use arrow keys with one Tab stop; resizers take arrows and Home/End; dialogs return focus to
  their opener.
- Navigation focuses the page title (`h2.page-title`, `tabIndex=-1`). When the focused right-panel
  tab or the panel disappears, focus moves to the remaining selected tab, else the Right panel tabs
  link, else the panel toggle, else `#main-content`.
- Icon buttons carry accessible names; selected state is exposed semantically and by heavier type,
  not by colour alone. Token text pairs meet WCAG 2.1 AA in the built-in themes.
- `prefers-reduced-motion: reduce` turns animations and transitions off.
- `tests/e2e/mock.spec.ts` checks AA text contrast and the absence of horizontal overflow at
  1280, 1279 and 1024 px width for each theme and text size.

### Shortcut registry

- `shared/src/keyboard-shortcuts.ts` lists the configurable commands and defaults (`Mod` = Ctrl):
  newSession Mod+N, Mod+Shift+O; newWorkbench none; openWorkbench Mod+O; settings Mod+,;
  shortcuts Mod+/; toggleSidebar Mod+B, Mod+Shift+S; toggleRightPanel Mod+Shift+B; openTerminal
  Mod+Shift+T; find Mod+F; focusComposer none; dictate none; focusModel Mod+Shift+M;
  nextBookmark Mod+Alt+N; previousBookmark Mod+Alt+P.
- A binding matches `Mod+[Alt+][Shift+]<A-Z | 0-9 | , | />`; a command takes at most four, and an
  empty list disables it. Conflicts and reserved native combinations (Mod+A/C/V/X/Z/Y/Q/W/R,
  Mod+Shift+Z/W/Q/R/I/J) are refused. Settings > Keyboard shortcuts edits them
  ([renderer foundation](renderer-foundation.md)).
- Fixed keys outside the registry: F1 (screen help), F10 (window menus), Esc, Enter and
  Shift+Enter in the composer, A/D on a focused approval card, Alt+Shift+Up/Down on sidebar rows.

## Invariants

- Component colors come from the tokens; a theme is a token block, and a few named themes add chrome
  rules with their own colors at the end of `styles.css`.
- Layout geometry uses `rem`, so the interface scale resizes it; conversation and code text use
  their own pixel variables.
- Reserved native combinations can never be assigned to an app command.

## Key behaviors

- `REQ-UX-4a040003` — saved or system theme. `REQ-UX-4a040004` — six interface scales and rem geometry.
- `REQ-UX-4a040007` — keyboard, focus, contrast, reduced motion and minimum size.
- `REQ-UX-052f5851`, `REQ-UX-441b5a9d` — shared pager sizes. `REQ-UX-032aab57` — draft header Save/Cancel.
- `REQ-UX-86acd705` — native window background equals `--background`.

## Files

Paths relative to `05_Software/src/apps/desktop/src/renderer/` unless qualified.

- `styles/themes.css` — Built-in theme token blocks.
- `styles.css` — component CSS, `button.primary`, focus ring and reduced-motion rules.
- `components/appearance-settings.tsx`, `hooks/use-preferences.ts` — text-size and theme settings and their application.
- `components/settings-page-header.tsx`, `components/pager.tsx` — draft header and shared pager.
- `components/shell.tsx` — skip link, panel focus fallback; `App.tsx` — page-title focus.
- `05_Software/src/libraries/shared/src/keyboard-shortcuts.ts` — command registry, defaults, binding grammar, reserved set.
- `05_Software/tests/e2e/mock.spec.ts`, `keyboard-shortcuts.spec.ts` — appearance/contrast matrix and shortcut acceptance.
