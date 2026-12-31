# FreeCAD mechanical design

This plugin lets the agent model, change and check mechanical components with FreeCAD. It makes any component from a FreeCAD script that the agent writes for you, with your dimensions as parameters, and changes existing models the same way. It inspects and validates FreeCAD, STEP and BREP models, changes single parameters on a copy, compares two models, checks whether parts fit together, calculates strength and heat, and exports STEP, STL, BREP or an A3 SVG drawing. Every run writes a new folder under `mechanical-results/` with a result file, a report and, for new or changed models, a candidate FCStd, its STEP, a drawing and pictures. The agent looks at the pictures before it reports, if your model can see images.

## What it needs

- **FreeCAD 1.1 or 26.3.** On Windows, **Install dependencies** downloads the pinned official FreeCAD 1.1.4 (about 420 MB) into VERA's program folder; VERA also finds your own installation and passes over other versions. On Ubuntu install one of them yourself (FreeCAD PPA, or the official AppImage extracted with `--appimage-extract` and its `usr/bin` on `PATH`). The **Dependencies** section of the plugin page shows what was found.
- **freecad-tool**, a Python script in the plugin, which VERA installs itself. The agent always works through it.
- No hardware and no configuration.

## How to use it

The agent uses the `mechanical-cad` skill. It asks for the dimensions it needs and never invents them.

- "Make a spacer: 30 mm flange, 4 mm thick, 16 mm shaft, 20 mm long, 8 mm bore." / "The same with a 10 mm bore."
- "Make a cable clamp for a 12 mm cable with two 4.5 mm mounting holes, 40 mm apart."
- "Add two 3.2 mm holes to mech/plate.FCStd, 10 mm from the front edge."
- "What is in mech/pump.step, and how large is it?"
- "Validate mech/gearbox.FCStd and list its parameters."
- "Make the flange 2 mm thicker, then apply it."
- "Compare the new version with the old one." / "Export the clamp to STL."
- "Does the motor fit into the frame with 0.5 mm all around? It sits 30 mm from the left edge." (the agent asks where each part sits, then reports overlaps, the smallest distances and shifted holes)
- "Is the last result still current?"
- "Is this wall thick enough?" / "Which diameter does the selected hole have?" (with VERA Link, below)
- "Will the lever hold 50 N at its tip? It is S235 steel." / "How hot does the plate get at 3 W?" (linear static or steady thermal FEM with CalculiX; the agent asks for the material values and their source and reports balances, convergence and stress singularities)

A click on a CAD model in the chat opens it in FreeCAD, and so does **Open in** in the menu of **Files** (FCStd, STEP, BREP and STL). A FreeCAD that is already open gets the file, and it stays open when you close VERA. Without FreeCAD, the system's default program opens the file.

## VERA Link: work with the open document

VERA Link is a small add-on for your FreeCAD. With it the agent knows which documents are open and what you have selected, sees your current view and can copy the document with changes that you have not saved yet. After your approval, it also makes a change in the open document.

- **Change the open document:** select a hole and write "Make this hole 4.3 mm". The agent tries the change on a copy, checks it and asks for your approval. The change then appears in FreeCAD as one step: **Undo** takes it back, and only you save it. If you have worked on in the meantime, or the result differs from the copy, your document stays as it is.
- **Install:** ask the agent "Install VERA Link", approve **freecad-tool link install** and restart FreeCAD. With several FreeCAD versions, keep the one that you use open while it is installed. The add-on goes into the `Mod/VERALink` folder of your FreeCAD user folder. After a plugin update, the agent offers the new version.
- **Switch off:** click **VERA** in FreeCAD's toolbar. VERA then no longer sees this FreeCAD until you click again.
- **Remove:** ask the agent "Remove VERA Link". Its files are deleted.

The add-on talks to VERA only on your computer and opens no network port. What the agent reads goes to the AI model you chose, like any file it reads.

## Risk and approvals

**freecad-tool script** is rated **Device write** and asks for your approval in **Ask** and **Auto-edit**: here this does not mean a connected device, but that the agent's Python script runs on your computer with your rights. It could read, change or delete any of your files and start programs, so read the script before you approve it. Your model stays as it is; the result goes into the run folder. **freecad-tool link** asks in the same way, because it copies an add-on into your FreeCAD or deletes it, and so does **freecad-tool live apply**, because it changes your open document; if the change is a script, the script then runs inside your FreeCAD with your rights. All other freecad-tool operations are rated **Safe**: FreeCAD runs on a copy of the model on your computer and never changes it, and the other **live** operations only read the open window. Running FreeCAD's console program directly is **Blocked**, because it runs any script it is given. A candidate replaces your model only through **apply_candidate**, which asks for your approval like any file change; with VERA Link it refuses while the document has unsaved changes in FreeCAD, and otherwise FreeCAD loads the new file by itself. Without VERA Link, close the document in FreeCAD first, since FreeCAD does not lock the file.

## Limits

- Windows x64 and Linux x64; FreeCAD 1.1 or 26.3.
- FreeCAD runs in safe mode: your FreeCAD addons, macros and preferences take no part. The code of an add-on object in a document never runs: the agent can look at, measure and export its saved shape, but not change, validate or analyse such a document. Export the part as STEP from your FreeCAD for that.
- A document can link parts from other FCStd files if they are in the workbench. The agent changes only the document you name, not the linked files.
- Drawings are SVG, not PDF. No CAM, G-code or printer control.
- The report says which dimensions were checked and which nobody declared. A passing check compares the model with the numbers the agent took from your request.
- A fit check knows only the shapes in the files: what a model leaves out, such as a cable or a screw, is not checked, and each part stands where you say it does.
- Results describe FreeCAD's model, not a measured part, and are no mechanical certification.
