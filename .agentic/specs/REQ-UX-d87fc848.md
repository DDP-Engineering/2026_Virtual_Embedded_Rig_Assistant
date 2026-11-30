# Compact desktop chrome and navigation

## Behavior

One draggable title/menu row replaces separate native title/menu and renderer branding rows.
Main exposes native Windows/Linux window controls through the native overlay, reserving
its safe area. Menus are File/Edit/View; native fixed role templates own commands.
Header additionally holds sidebar and right-panel toggles and a Help (?) button that opens the Help view. Native close semantics persist.

Expanded navigation has VERA branding, New Workbench, Open Workbench and Plugins, the workbench/session
list (or Back to workbenches and the settings sections in Settings), and bottom Settings beside the maker logo.
Collapse retains an icon rail with those actions, a Workbenches button and Settings. The Workbenches
button expands navigation and returns to the workbench page. Stored
collapse and widths retain existing layout version1 semantics; no migrations or fallbacks.
Settings About contains the application metadata.

## Data / interface

window.menu request (the title bar sends file/edit/view): strict { menu: file|edit|view|help, x: integer0..32767,
y: integer0..32767 }; response strict {}. Coordinates are window-local popup anchor positions.
Main clamps coordinates to content bounds and accepts only the existing authorized main
renderer frame. A missing/destroyed window returns NOT_FOUND. Unknown keys/roles fail INVALID.
Browser mock acknowledges this native-only operation; ordinary browser previews retain
navigation and layout behavior. Native popup labels/keyboard commands follow host roles.

## Acceptance

Native launch shows one compact row and native controls. Header controls fit outside native
control area; body starts below it. Menu requests reject untrusted frames/roles/templates.
Mouse/keyboard toggles preserve rail actions and independent right panel. Restart retains
collapsed state. en/ro/de, light/dark and six supported scales fit1024x640 with scrollable
main content and reachable Settings. Geometry and close persistence/security remain intact.
About renders available metadata.

## Assumptions and open decisions

The composition is a unified title/menu row with expanded sidebar and a compact icon rail. Existing brand,
fonts/colors, project lifecycle, credentials and update semantics are retained.
