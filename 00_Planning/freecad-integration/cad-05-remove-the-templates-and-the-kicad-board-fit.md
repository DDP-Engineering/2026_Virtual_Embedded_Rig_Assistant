# CAD-05 Remove the templates and the KiCad board fit (#470)

Parent: #464

Depends on: CAD-04 (#469)

## Goal

The plugin is generic and independent. It holds no code, check or text for a kind of product or for another plugin.

## Context

VERA is a desktop assistant for embedded engineering: an Electron app with a main process and a React renderer, written in TypeScript. A **workbench** is a project folder opened in VERA. **Plugins** add programs, rules and skills. A rule gives each command a risk: `safe` runs at once, `device-write` asks the user in Ask and Auto-edit mode, `blocked` never runs.

The official plugin `freecad` gives the agent the program `freecad-tool`. Its host part (`freecad_support`, standard-library Python) checks the request, copies the model to a staging folder and starts FreeCAD's console program `freecadcmd` in safe mode with the plugin's own **worker** scripts. Each call publishes one **run folder** with `result.json`, `report.md` and, for a new or changed model, a **candidate**. The tool `apply_candidate` writes a passing candidate into the workbench after approval.

Code is named here by function, module, command or file name. Search the source for the name.

## Starting point

- `generate` and its templates `enclosure` and `bracket` are in `templates.py`, `vera_build` and `vera_measure`. `modify` reads a template mark in the document and applies the template's rules and checks.
- `fit` is in `fit.py` and `vera_fit`. It reads result folders of the program `kicad-tool`. The operation `freshness` is in the same host file, but is generic.
- The plugin's `candidate.ts` imports shared functions from `candidate-run.ts`, which lies in the folder of the plugin `kicad-layout`. The tests of `apply_candidate` for both plugins are there too.
- The skill, the four help pages, the plugin's summary and description, its search words and the plugin pack speak mostly about enclosures and brackets.
- The script operation of CAD-04 (#469) makes any component, so no ability is lost except the ready-made templates and the board check. Both are dropped on purpose.

## Changes

1. **Remove `generate`** with both templates, their rules, geometry, measurements and expected values, and the template branch in `modify`, `inspect` and the drawing's title block.
2. **Remove `fit`** with its request, checks, assembly output and every mention of KiCad.
3. **Keep what is generic**, in modules with fitting names: `freshness`, the shape validity check, and the search for cylindrical faces that the declared dimensions use.
4. **`apply_candidate`:** the operations are `script` and `modify`. A new file comes from a `script` run without a source.
5. **Shared candidate code:** move `candidate-run.ts` to a place that belongs to neither plugin, without a change in behavior for `kicad-layout`. The FreeCAD tests of `apply_candidate` move to the FreeCAD plugin.
6. **Rules** in `plugin.yaml`: `generate` and `fit` are gone from the list of safe operations.
7. **Texts.** Rewrite the summary, description, search words, help pages and README around the generic work: model a component, change it, check, compare, analyse, export. Prompt examples show components of different kinds.
8. **Skill** in this order: understand the request and ask for missing dimensions; look at an existing model; script or parameter change; pictures and checks; export; apply when asked.
9. **Tests and fixtures:** remove the template requests, the board and the script that made it. Tests that used a template as a convenient model, among them `modify`, `compare`, `export` and the strength analysis, use small generic models instead.

## Watch out

- Do not lose test coverage of generic operations together with the templates. List the removed tests, and for each one say what covers the behavior now, or that the behavior is gone.
- A document that a template made earlier is an ordinary FreeCAD document. Its leftover mark is ignored; add no code for it.
- The KiCad plugins and their STEP export stay as they are. The FreeCAD plugin opens a STEP file from any program and does not ask where it comes from.
- Other plugins contain a byte-identical copy of the path module `workspace.py`. Keep it identical.
- Keep the plugin's identifier, and the name of its skill unless it no longer fits.

## Rules

- The user's model is never changed without approval. Existing operations keep working on copies.
- Checks that could not run are reported as unknown, never as passed. A picture is not proof of a dimension.
- Stored formats stay at version 1 and change in place. No migration and no fallback for earlier runs.
- Automated tests reach no real model and no host outside loopback. Tests that need FreeCAD run when `VERA_TEST_FREECAD` names `freecadcmd`; a skipped test is not a pass.
- Add no security or privacy feature beyond what this ticket states.
- User-facing text exists in English, Romanian, German and French. Code, comments and commit messages are in English.
- A changed plugin raises its version. A notable change adds a changelog line, and a visible one a release note.
- One ticket is one local commit on `master`, without a push. Run the focused tests named here plus typecheck and lint, and get one independent review of the behavior and one of the code. The complete suites run only in CAD-10 (#475).
- If the code contradicts this ticket, trust the code: write the difference as a comment here, then continue.

## Tests

- The plugin's complete test file with every supported FreeCAD version, on both systems.
- `generate` and `fit` are refused as unknown operations, and no longer match a safe rule.
- `apply_candidate` with its remaining operations, and the unchanged tests of `kicad-layout`.
- A search over the plugin's folder and tests for the names of the templates, the board check and KiCad finds nothing.

## Documentation

- Requirements to retire: both templates, the template rules, and every requirement of the board fit. Requirements to revise: the plugin's contract, parameter change, applying candidates, freshness.
- Component description of the mechanical plugin; every other page that mentions its templates or the board fit; the test inventory.
- Changelog and release note: the removed operations, and what to use instead.

## Done when

- [ ] The plugin makes, changes, checks and exports a component without any template code.
- [ ] No text that the user or the agent reads presents the plugin as an enclosure tool or names another plugin.
- [ ] The list of removed tests is in the journal, with the replacement or the reason.
