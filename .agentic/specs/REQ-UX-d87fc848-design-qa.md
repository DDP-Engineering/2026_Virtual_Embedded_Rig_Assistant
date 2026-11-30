# Compact shell design QA

Applies to REQ-UX-d87fc848.

## Target and evidence

Composition: a unified title/menu row and expanded sidebar, combined with a compact icon rail. Visual checks
use native Playwright captures of the expanded sidebar and the rail with a fresh isolated profile, light theme,
English, default scale and the empty main area. Native OS caption controls are outside the page capture and are
inspected through the Windows accessibility tree and a window screenshot.

## Inspection

Typography keeps the system UI font and scale settings; menu labels and semantic headings stay readable. Layout
has one 40px title/menu row, a safe native-control area, a full-width main area, expanded navigation or compact
rail, and Settings anchored at the bottom. The teal/neutral light and dark tokens and Lucide icons are reused;
icons are named for assistive technology. Workbench forms are unframed and aligned with a teal enabled primary
action. About information is in Settings.

## Interaction and acceptance

On Windows the native File popup opens and dismisses with Escape; the sidebar collapses to the rail; native
maximize changes to Restore, with minimize/close present. Automated native tests (`tests/e2e/compact-shell.spec.ts`,
`shell.spec.ts`) cover restart persistence, metadata placement, geometry restoration and security; the browser
matrix (`mock.spec.ts`) checks en/ro/de, light/dark and all six text scales at 1024x640, including rail
visibility and keyboard expansion. Ubuntu native tests run under an isolated JWM/Xvfb window manager, including
maximize/restore and geometry restart. Acceptance allows no page errors or non-loopback requests.
