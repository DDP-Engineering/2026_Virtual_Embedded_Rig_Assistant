# FreeCAD mechanical design

This plugin lets the agent design and check mechanical parts with FreeCAD. It makes any part from a FreeCAD script that the agent writes for you, with your dimensions as parameters, and changes existing models the same way. It also generates a parametric enclosure for a board (floor, walls, standoffs at the mounting holes, connector cutouts, lid) or an L bracket, checks every dimension against values computed from your numbers, inspects and validates FreeCAD and STEP models, changes parameters on a copy, exports STEP, STL, BREP or an A3 SVG drawing and compares two models. Every run writes a new folder under `mechanical-results/` with a result file, a report and, for new or changed models, a candidate FCStd, its STEP, a drawing and pictures. The agent looks at the pictures before it reports, if your model can see images.

## What it needs

- **FreeCAD 1.1 or 26.3.** On Windows, **Install dependencies** downloads the pinned official FreeCAD 1.1.4 (about 420 MB) into VERA's program folder; VERA also finds your own installation and passes over other versions. On Ubuntu install one of them yourself (FreeCAD PPA, or the official AppImage extracted with `--appimage-extract` and its `usr/bin` on `PATH`). The **Dependencies** section of the plugin page shows what was found.
- **freecad-tool**, a Python script in the plugin, which VERA installs itself. The agent always works through it.
- No hardware and no configuration.

## How to use it

The agent uses the `mechanical-cad` skill. It asks for the dimensions it needs and never invents them.

- "Make an enclosure for my 60 x 40 mm board: four M3 holes 3.5 mm from the corners, a USB-C on the front, components up to 12 mm."
- "Generate an L bracket 40 x 30 x 20 mm in 3 mm sheet with two 4.3 mm holes on each leg."
- "Make a spacer: 30 mm flange, 4 mm thick, 16 mm shaft, 20 mm long, 8 mm bore." / "The same with a 10 mm bore."
- "Add two 3.2 mm holes to mech/plate.FCStd, 10 mm from the front edge."
- "Inspect mech/case.FCStd and list its parameters."
- "Validate mech/case.FCStd."
- "Make the enclosure 2 mm taller, then apply it."
- "Export the lid to STL." / "Compare the two cases."
- "Check that my KiCad board fits in the enclosure and that the USB-C is reachable." (the agent first runs kicad-tool inspect and a STEP export, then checks collisions, clearances, mounting holes and connector access; components without a 3D model are reported as unknown)
- "Is the fit report still current?"
- "Will the bracket hold 50 N at its tip? It is S235 steel." / "How hot does the heatsink plate get at 3 W?" (linear static or steady thermal FEM with CalculiX; the agent asks for the material values and their source and reports balances, convergence and stress singularities)

A click on a CAD model in the chat opens it in FreeCAD, and so does **Open in** in the menu of **Files** (FCStd, STEP, BREP and STL). A FreeCAD that is already open gets the file, and it stays open when you close VERA. Without FreeCAD, the system's default program opens the file.

## Risk and approvals

**freecad-tool script** is rated **Device write** and asks for your approval in **Ask** and **Auto-edit**: here this does not mean a connected device, but that the agent's Python script runs on your computer with your rights. It could read, change or delete any of your files and start programs, so read the script before you approve it. Your model stays as it is; the result goes into the run folder. All other freecad-tool operations are rated **Safe**: FreeCAD runs on a copy of the model on your computer and never changes it. Running FreeCAD's console program directly is **Blocked**, because it runs any script it is given. A candidate replaces your model only through **apply_candidate**, which asks for your approval like any file change; close the document in FreeCAD first, since FreeCAD does not lock the file.

## Limits

- Windows x64 and Linux x64; FreeCAD 1.1 or 26.3.
- FreeCAD runs in safe mode: your FreeCAD addons, macros and preferences take no part. Documents holding Python objects from outside FreeCAD, pickled Python values or links to other files are refused.
- Two templates (enclosure and L bracket); drawings are SVG, not PDF. No CAM, G-code or printer control.
- The report says which dimensions were checked and which nobody declared. A passing check compares the model with the numbers the agent took from your request.
- Results describe FreeCAD's model, not a measured part, and are no mechanical certification.
