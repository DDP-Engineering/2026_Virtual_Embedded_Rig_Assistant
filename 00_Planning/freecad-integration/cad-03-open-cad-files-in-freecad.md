# CAD-03 Open CAD files in FreeCAD (#468)

Parent: #464

Depends on: CAD-00 (#465)

## Goal

The user opens a model in FreeCAD with one click, also when FreeCAD was installed by VERA and Windows does not know the file type.

## Context

VERA is a desktop assistant for embedded engineering: an Electron app with a main process and a React renderer, written in TypeScript. A **workbench** is a project folder opened in VERA. **Plugins** add programs, rules and skills. A rule gives each command a risk: `safe` runs at once, `device-write` asks the user in Ask and Auto-edit mode, `blocked` never runs.

The official plugin `freecad` gives the agent the program `freecad-tool`. Its host part (`freecad_support`, standard-library Python) checks the request, copies the model to a staging folder and starts FreeCAD's console program `freecadcmd` in safe mode with the plugin's own **worker** scripts. Each call publishes one **run folder** with `result.json`, `report.md` and, for a new or changed model, a **candidate**. The tool `apply_candidate` writes a passing candidate into the workbench after approval.

Code is named here by function, module, command or file name. Search the source for the name.

## Starting point

- **Files** and file links in the chat offer to open documents in their default program. The list is `externalDocumentExtensions`; it has no CAD format. The main process checks the same list again.
- The FreeCAD that VERA installs is an unpacked archive. It registers no file types, so the system's default program does not exist for `.FCStd`.
- There is a precedent: a network capture opens in Wireshark, with the Wireshark that the plugin found.
- The agent tells the user to open the model in FreeCAD, but gives no way to do it.

## Changes

1. **Open in FreeCAD** for `.FCStd`, `.step`, `.stp`, `.brep`, `.brp` and `.stl`, in the file menu of **Files** and on file links in the chat, while the plugin is enabled and its FreeCAD was found. It starts the window program that belongs to the found `freecadcmd`.
2. Without the plugin or without FreeCAD, these files open in the system's default program. If there is none, the message says so.
3. Files in a run folder can be opened too. They are results; the user's own model stays the one in the workbench.
4. **Skill:** after a result, name the candidate as a file link, so that the user can open it there.

## Watch out

- FreeCAD must outlive VERA. Do not start it through the runner of plugin programs, which stops its programs when the session or VERA ends.
- Start it with an argument list, never through a shell. File names can contain spaces, quotes and non-ASCII letters.
- `--single-instance` gives the document to a FreeCAD that is already running.
- The Linux AppImage that was unpacked has its window program at another place than a distribution package.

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

- The action is offered for the right files and states, in the interface tests and the browser mock.
- The main process refuses other file types and paths outside the workbench, and starts the right program with the right arguments (with a stand-in program).
- By hand on both systems: a found installation, VERA's own installation, FreeCAD already running.

## Documentation

- New requirement: opening CAD files. Existing requirement to extend: opening documents in another program.
- Plugin help pages, component descriptions of the file view and of the mechanical plugin.

## Done when

- [ ] A model opens in FreeCAD from Files and from a chat link on Windows and Ubuntu, with VERA's own FreeCAD too.
- [ ] Closing VERA leaves FreeCAD open.
- [ ] Without FreeCAD, the user gets a clear reason.
