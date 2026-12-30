# CAD-08 See the open FreeCAD document (#473)

Parent: #464

Depends on: CAD-02 (#467)

## Goal

The agent knows what the user has open and selected in FreeCAD. "Is this wall thick enough?" works on the selected face, also before the document is saved.

## Context

VERA is a desktop assistant for embedded engineering: an Electron app with a main process and a React renderer, written in TypeScript. A **workbench** is a project folder opened in VERA. **Plugins** add programs, rules and skills. A rule gives each command a risk: `safe` runs at once, `device-write` asks the user in Ask and Auto-edit mode, `blocked` never runs.

The official plugin `freecad` gives the agent the program `freecad-tool`. Its host part (`freecad_support`, standard-library Python) checks the request, copies the model to a staging folder and starts FreeCAD's console program `freecadcmd` in safe mode with the plugin's own **worker** scripts. Each call publishes one **run folder** with `result.json`, `report.md` and, for a new or changed model, a **candidate**. The tool `apply_candidate` writes a passing candidate into the workbench after approval.

Code is named here by function, module, command or file name. Search the source for the name.

## Starting point

- `freecad-tool` only reads files. It does not know whether FreeCAD runs.
- VERA already uses local pipes for its terminal sessions: a named pipe on Windows and a socket file on Linux.

## Changes

1. **Add-on `VERA Link`**, part of the plugin: a server on a local pipe that only the same user can open. It runs in FreeCAD's main thread, starts with FreeCAD, and shows its state with a switch in the toolbar.
2. **Install and remove** by `freecad-tool link install` and `link remove`. Both ask for approval, name the folder, and touch only the add-on's own folder. The agent installs it only when the user asks.
3. **Commands**, risk `safe`:
   - `live status`: FreeCAD version, open documents with path and unsaved state, the active one, and whether the user is editing a feature;
   - `live selection`: object, face or edge, with its type, size, position and direction;
   - `live picture`: the user's current view as PNG in a run folder;
   - `live snapshot`: a copy of the open document with unsaved changes, in a run folder. All existing operations accept it as a model.
4. **Messages** are JSON lines with a version, a length limit and a time limit. The add-on answers only these requests. It runs no code that it receives.
5. **No connection** is an ordinary answer with a reason: FreeCAD is not running, the add-on is missing, switched off, or of another version.
6. **Skill:** when the user says "this", "here" or "the open model", ask `live status` and `live selection` first. For anything to be measured, take a snapshot.

## Watch out

- The add-on must not slow FreeCAD down. It works only when a request arrives. During a long recompute, a request ends with "busy".
- Two running FreeCAD windows need two pipe names. `live status` lists both; the other commands then need the document's path.
- A snapshot must leave the open document's name, path, unsaved mark and Undo list as they were.
- The document can be outside the workbench or never saved. The snapshot still works; applying is the subject of CAD-09 (#474).
- A plugin update brings a new add-on. An old one answers with its version, and the agent offers to install the new one.
- The user's add-on folder differs between FreeCAD versions. Use the folder of the running version.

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

- The protocol against a stand-in server: wrong version, too long, no answer, closed connection, two servers.
- Install and remove in a temporary FreeCAD user folder; foreign files stay.
- With the real FreeCAD window, by hand or scripted, on both systems: every command, unsaved changes, sketch being edited, two windows.

## Documentation

- New requirements: add-on and its installation, reading the open document. The format description of the messages.
- The project's network and process description: the local pipe.
- Help pages with installation and removal, skill, plugin README, component description.

## Done when

- [ ] For a selected hole, the agent names its object, diameter and position.
- [ ] A snapshot with an unsaved change gives the changed value in `inspect`, and the open document is untouched.
- [ ] Without FreeCAD or without the add-on, the agent gets the reason and continues with files.
- [ ] After `link remove`, FreeCAD starts without a trace of the add-on.
