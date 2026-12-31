# Accessible renderer interactions and catalog coverage

Requirements: REQ-UX-52f83eb7, REQ-UX-b7eabce7; REQ-UX-4a040007 and REQ-TEST-4a040006 keep their own acceptance contracts.

Global keyboard actions yield to open dialogs, handled/repeated/composing/AltGr events and shortcut recording. Exact modifiers are matched against confirmed app-wide bindings; unassigned combinations do not dispatch. The default Ctrl (or existing Meta support) + N uses current writable workbench/session admission; comma opens Settings. In a session, Ctrl+F opens/refocuses transcript search. Match counts and each matching message have localized accessible text; closing search restores transcript focus. Plain Escape confirms Stop only for an active writable turn with no pending mutation. Cancelling/closing the stop modal restores connected prior focus, with the message box and then the transcript as fallback. Native modal cancellation retains its own precedence. Composer path-completion Escape keeps its existing local precedence.

Approval A/D uses the existing focused group, current immutable request digest, pending/decision/readOnly locks and Alt/Ctrl/Meta/repeat/composition guard. Panel tabs expose linked, stable panel IDs, one Tab stop and Left/Right/Home/End activation with focus. Selected buttons expose aria-current/selected/pressed and a font-weight change. The skip-content button focuses main without changing the confined URL.

Repeated Open/Edit/Remove/Test/Enabled controls include item identity in their accessible names and retain visible action wording. Document/text, diff and artifact scrollers accept focus for keyboard scrolling. The PDF view provides the host page text in a native disclosure; canvas navigation/search and exact bytes remain owned by the established viewer contract. Theme tokens style ordinary fields, and field borders use the input token.

Catalogs retain English key structure, placeholder multisets, errors and technical identifiers. Romanian and German keep `workbench` and `skill` as product terms; Romanian uses `execuție`, German uses `Durchlauf` and the formal `Sie`. Names such as .vera/WORKBENCH.md and SKILL.md stay literal. The key checker proves key usage/completeness only; placeholder comparison and semantic inspection are separate evidence.

## Source coverage matrix

The rules above apply to every renderer screen in all 13 themes, all six interface scales and en/ro/de/fr. The table
names the screen-specific behaviour; it records source facts, not screenshot, axe, assistive-technology or human acceptance.

| Screen / source | Keyboard and accessible-name behaviour |
|---|---|
| App, Shell, settings routes | modal-safe global shortcuts, skip-content without URL change, roving arrow/Home/End tabs with stable panel relationships, separator arrows/Home/End, rem layout |
| Workbench navigation, New Workbench, workbench editor | recent workbench names in the expand and menu button labels, disabled open action for a missing folder |
| App Settings pages | `SettingsPageHeader` focus moves to the page title when its buttons disable; input-border token on fields; selected buttons use semantic state and heavier type |
| Providers, ChatGPT sign-in, web access | per-provider Edit/Remove/Test names, labelled password inputs, textual results, provider and result dialogs restore opener focus |
| Updates, banner, release dialog | labelled progress, textual status and notes, confirmation dialog restores opener focus |
| SessionList | rename save/cancel returns focus to its action; delete falls back when the opener is gone; status in screen-reader text |
| SessionWorkspace, transcript, composer, usage meter | Ctrl+F refocus, localized count/per-message search text, close/Escape focus return, modal stop confirmation, Enter/Shift+Enter, local Escape/arrow/Tab completion, textual estimates |
| ApprovalCard, DiffViewer | contextual group name, A/D guard and digest, named keyboard-scrollable diff region, +/- text independent of colour |
| Right-panel tabs (Files, Changes and artifacts, Plan, Bookmarks, Runs, Terminal, Instructions and skills) | item-specific Open/Enabled names, keyboard-scrollable artifact/diff regions, labelled status icons |
| Document viewer | named keyboard scrollers and extracted PDF page text in a native disclosure |
| Markdown, citations, disclosures | named citation buttons, inert warning chips, expanded state, inert links/images/raw HTML |

## Static colour calculation

The method linearizes opaque sRGB at 0.04045, uses luminance weights 0.2126/0.7152/0.0722 and
`(Lmax + 0.05)/(Lmin + 0.05)` over the token values in `renderer/styles/themes.css`.

For **each theme**, text pairs are foreground, muted-foreground, primary and destructive against background/card/popover/secondary/muted/accent (24); primary-foreground/primary, accent-foreground/accent, card-foreground/card, popover-foreground/popover and secondary-foreground/secondary (5). Non-text pairs are ring/input against the same six surfaces (12). Total: 41 pairs per theme, 533 over the 13 themes; text threshold 4.5, control/focus threshold 3. The calculated minima are 5.041683 (text, cobalt-89 `--destructive` on `--accent`) and 2.581507 (non-text, silverline-dark `--input` on `--accent`). All text pairs meet their threshold; `--input` on `--accent` is below 3 in cobalt-89, silverline-light, silverline-dark, glacier and night-orbit, and every other non-text pair meets it. The calculation excludes PDF pixels, selection overlays, OS controls, forced colours and spatial focus visibility.

## Acceptance scenarios

1. In every theme and all six text scales at minimum viewport, traverse each matrix row with Tab/Shift+Tab, use all controls without pointer, check visible/unobscured focus and reading order; repeat representative flows with a screen reader and reduced motion.
2. From a writable session use Ctrl+N/comma/F. Refocus already-open search; type a query matching two messages and one with no matches; observe localized count/match announcements and return to transcript on Close/Escape. The whole transcript remains present.
3. While a turn runs, use Escape, cancel and confirm separately; assert stop call only after confirmation and focus after close. Repeat in readOnly/pending states. In every modal, Ctrl+N/comma/F and Escape preserve modal ownership; composing/repeated/Alt/Shift combinations do not invoke global actions.
4. Traverse right tabs using Left/Right/Home/End and Tab into the selected panel. Every aria-controls/labelledby target exists and inactive panels stay hidden.
5. Focus an approval card; A/D each decide once with matching digest. Modifiers/repeat/composition/locked cards cannot decide. Scroll long diff/document/artifact/PDF/text content by keyboard and read PDF extracted page text.
6. Nested modal cancellation and asynchronous completion restore focus to the connected opener or fallback. Provider/item action names distinguish identical visible labels.

## Catalog review

`renderer/locales/ro.json`, `de.json` and `fr.json` mirror `en.json` key for key;
`npm run check:i18n` proves key usage and completeness only. Native-language review of meaning, grammar and
technical terminology, and real WCAG/assistive-technology acceptance, are not recorded and remain release checks.
Retain source placeholders and literal skill/file IDs.
