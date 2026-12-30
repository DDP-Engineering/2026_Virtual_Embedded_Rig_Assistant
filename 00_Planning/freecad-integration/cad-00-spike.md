# CAD-00 Spike: prove pictures, scripts, the link and FreeCAD 26.3 (#465)

Parent: #464

Depends on: nothing. This is the first ticket.

## Goal

Every technical assumption of the epic has a measured answer, before any product code is written. The code of this ticket is thrown away.

## Context

VERA is a desktop assistant for embedded engineering: an Electron app with a main process and a React renderer, written in TypeScript. A **workbench** is a project folder opened in VERA. **Plugins** add programs, rules and skills. A rule gives each command a risk: `safe` runs at once, `device-write` asks the user in Ask and Auto-edit mode, `blocked` never runs.

The official plugin `freecad` gives the agent the program `freecad-tool`. Its host part (`freecad_support`, standard-library Python) checks the request, copies the model to a staging folder and starts FreeCAD's console program `freecadcmd` in safe mode with the plugin's own **worker** scripts. Each call publishes one **run folder** with `result.json`, `report.md` and, for a new or changed model, a **candidate**. The tool `apply_candidate` writes a passing candidate into the workbench after approval.

Code is named here by function, module, command or file name. Search the source for the name.

## Questions

Use FreeCAD 1.1.4 on Windows 11 and on Ubuntu 24.04, and the models of the plugin's test fixtures. Download FreeCAD only from its official release, after asking the user, and check the hash.

1. **Pictures without a window.** In a script run by `freecadcmd --safe-mode`: call `FreeCADGui.setupWithoutGUI()`, get a scene per object with `FreeCADGui.subgraphFromObject`, add an orthographic camera and a light, and write a PNG with `FreeCADGui.SoQtOffscreenRenderer`.
   - Does it work on Windows, on Ubuntu with a desktop, and on Ubuntu without a display?
   - Are edges visible? Which colours does it use? How long does one picture of 1024 x 768 take?
   - Fallback: turn the existing SVG view into a PNG with the Qt modules that FreeCAD ships.
2. **Scripts.** Run a foreign Python script inside the worker, with the open document as a variable. Use components of different kinds: a turned part, a plate with holes, a part with a pattern.
   - Can the worker return the error text and the line number? What happens when the script ends the process or opens another document?
   - Does a candidate keep the colours of existing objects when the script added new ones?
3. **Add-on objects.** Remove the Python values from `Document.xml` in a copy, then open it. Do the saved shapes stay complete? Does anything recompute by itself?
4. **Linked files.** Copy a document and the files it links into one folder with the same relative paths. Do the links resolve there?
5. **Local pipe.** In a FreeCAD window, start a `QLocalServer` from an add-on and connect from standard-library Python on Windows and Linux.
   - Is the Qt network module part of FreeCAD's build? Does the window stay responsive?
   - Can the add-on read the selection with geometry, save a picture of the view, save a copy without changing the document's name or modified mark, and reload a document?
   - Are several changes between `openTransaction` and `commitTransaction` one Undo step? Does `abortTransaction` restore everything?
   - How can it tell that the user is editing a sketch or that a dialog is open?
   - In which folder does each FreeCAD version look for the user's add-ons?
6. **Opening FreeCAD.** Start the window program beside `freecadcmd` with a document path. Does a running FreeCAD take the document, or does a second one start?
7. **FreeCAD 26.3.** Run the plugin's test file with it. Record what `freecadcmd --version` prints and every difference.

## Watch out

- Use a temporary user folder for FreeCAD. The user's own settings and add-ons stay untouched.
- Look at the pictures. A file that exists can still be black or empty.

## Done when

- [ ] Each question has its answer as a comment here, with the version, the system and the measured numbers.
- [ ] For each "no", the comment says what the affected ticket does instead, and that ticket is updated.
- [ ] No product code changed. The scripts that proved something are attached as a comment, for reuse.
