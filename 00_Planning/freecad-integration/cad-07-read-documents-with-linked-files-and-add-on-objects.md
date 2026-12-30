# CAD-07 Read documents with linked files and add-on objects (#472)

Parent: #464

Depends on: CAD-06 (#471)

## Goal

Real projects can be inspected, exported and checked: assemblies that link parts from other files, and documents with objects of FreeCAD add-ons.

## Context

VERA is a desktop assistant for embedded engineering: an Electron app with a main process and a React renderer, written in TypeScript. A **workbench** is a project folder opened in VERA. **Plugins** add programs, rules and skills. A rule gives each command a risk: `safe` runs at once, `device-write` asks the user in Ask and Auto-edit mode, `blocked` never runs.

The official plugin `freecad` gives the agent the program `freecad-tool`. Its host part (`freecad_support`, standard-library Python) checks the request, copies the model to a staging folder and starts FreeCAD's console program `freecadcmd` in safe mode with the plugin's own **worker** scripts. Each call publishes one **run folder** with `result.json`, `report.md` and, for a new or changed model, a **candidate**. The tool `apply_candidate` writes a passing candidate into the workbench after approval.

Code is named here by function, module, command or file name. Search the source for the name.

## Starting point

- `document.check` refuses a document before FreeCAD opens it when `Document.xml` has a link to another file, a Python object of a module that is not part of FreeCAD, a pickled Python value, or a document type declaration.
- The refusal exists because FreeCAD imports the named module while it loads the document. It is right for running, but it also stops reading.

## Changes

1. **Linked files.** Copy the linked documents into the staging folder too, with links of links, so that the relative paths stay valid. Each one passes the same document rules and is listed as a source with its hash.
   - All files must be in the workbench. A missing file, one outside, or more than 64 files are refused with the names.
   - `inspect`, `validate`, `export`, `compare`, `clearance` and `fea` accept such documents. `modify` and `script` change only the main document.
2. **Add-on objects.** In the staged copy, remove the Python values that the rules refuse today. FreeCAD then loads the saved shapes and no foreign code.
   - `inspect`, `export`, `compare` and `clearance` accept them, without a recompute. Each such object gets a diagnostic with its name and module, which says that its saved shape is used.
   - `validate`, `modify`, `fea` and `script` stay refused, with the reason that a recompute without the add-on would be wrong.
3. A document type declaration stays refused everywhere.
4. **Skill:** what the diagnostic means, and that the user can export such a part from FreeCAD when a recompute is needed.

## Watch out

- The removal happens only in the copy. A candidate must never come from a document without its add-on objects.
- Check the copy again after the removal, with the rules of today.
- The saved shape can be older than the parameters, when the user saved without a recompute. The diagnostic says "saved shape", not "current shape".
- `freshness` must cover the linked files.
- A candidate of `modify` or `script` must hold the same relative links as its source, so that they resolve after it is applied. Test it in the workbench, not only in the run folder.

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

- An assembly with two levels of links, a missing file, a file outside the workbench, a circle of links, and names with spaces and non-ASCII letters.
- The existing test documents with foreign modules and pickled values: they open for reading, and a planted module does not run.
- The refused operations, with their reason.
- The source files are unchanged after each operation.

## Documentation

- Existing requirements to revise: documents that would run foreign code; freshness. The format description of document rules.
- Help pages (limits), plugin README, skill, component description.

## Done when

- [ ] An assembly of three linked parts is inspected and exported to STEP with all parts at their places.
- [ ] A document with an add-on object is exported with its saved shape, and the planted module has not run.
- [ ] No operation that recomputes accepts such a document.
