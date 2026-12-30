# CAD-09 Put a proven change into the open document (#474)

Parent: #464

Depends on: CAD-04 (#469), CAD-08 (#473)

## Goal

A change that passed its checks on a copy appears in the user's open FreeCAD document as one Undo step. VERA and FreeCAD no longer overwrite each other's work.

## Context

VERA is a desktop assistant for embedded engineering: an Electron app with a main process and a React renderer, written in TypeScript. A **workbench** is a project folder opened in VERA. **Plugins** add programs, rules and skills. A rule gives each command a risk: `safe` runs at once, `device-write` asks the user in Ask and Auto-edit mode, `blocked` never runs.

The official plugin `freecad` gives the agent the program `freecad-tool`. Its host part (`freecad_support`, standard-library Python) checks the request, copies the model to a staging folder and starts FreeCAD's console program `freecadcmd` in safe mode with the plugin's own **worker** scripts. Each call publishes one **run folder** with `result.json`, `report.md` and, for a new or changed model, a **candidate**. The tool `apply_candidate` writes a passing candidate into the workbench after approval.

Code is named here by function, module, command or file name. Search the source for the name.

## Starting point

- CAD-08 (#473) reads the open document through the add-on and makes snapshots. It changes nothing.
- `modify` and `script` prove a change on a copy, and their run folder holds the exact request or script.
- `apply_candidate` checks the hash of the file before it writes. It cannot see that the file is open in FreeCAD. A later save there overwrites VERA's change without a warning.

## Changes

1. **`freecad-tool live apply --run DIR`** for a passing `modify` or `script` run that was made from a snapshot of the open document:
   - the add-on compares the open document with the snapshot, and refuses when the user changed something since;
   - it repeats the change inside one transaction and recomputes;
   - errors, or a volume and size that differ from the proven result, abort the transaction. The document is then as before;
   - it never saves. The user looks at it and saves.
2. **Approval:** risk `device-write`. The note says that it changes the open document. For a script, it says again that the script runs with the user's rights, this time inside the user's FreeCAD.
3. **`apply_candidate`** asks the add-on, if one answers, whether the target is open:
   - open with unsaved changes: refuse, and name the two ways out (save or close it, or use `live apply`);
   - open without changes: write the file, then ask FreeCAD to reload it;
   - no add-on: as today, and the skill still asks the user to close the document.
4. **Skill:** with an open document, take a snapshot, prove the change on it, show the pictures, then use `live apply`.

## Watch out

- Refuse while the user edits a sketch or feature, or a dialog is open. Never close it for them.
- The comparison of the document's state must notice changed values, added and removed objects, and an Undo. The view and the selection do not count.
- Large models can recompute for minutes. The add-on cannot interrupt this. Use the time from the proven run: above a limit, tell the user first.
- Reloading a document can lose its Undo list and the view. Restore the view; say in the result that Undo starts again.
- The message must identify the run and its hashes, so that nothing changes between approval and use.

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

- Against a stand-in server: refusals, a run that changed after approval, a lost connection during the change.
- With the real FreeCAD window on both systems: parameter change, script change, one Undo, changed since the snapshot, failing recompute, sketch being edited.
- `apply_candidate` with the target open and unchanged, open and changed, and not open.

## Documentation

- New requirement: changing the open document. Existing requirement to extend: applying a candidate.
- The format description of the messages, help pages, skill, component descriptions of the mechanical plugin and the file tools.

## Done when

- [ ] "Make this hole 4.3 mm" on a selected hole changes the open document after one approval, and one Undo restores it.
- [ ] A document that the user changed after the snapshot is refused and stays as it is.
- [ ] A failed change leaves the open document as before, with an unchanged Undo list.
- [ ] `apply_candidate` never writes under a document with unsaved changes when the add-on is active.
