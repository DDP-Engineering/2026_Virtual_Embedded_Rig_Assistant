---
name: mechanical-cad
description: Design, change and check mechanical parts with FreeCAD - any component made or changed by a FreeCAD Python script with parameters and declared dimensions, plus inspect, validate, change parameters, compare models, overlap, distance and aligned holes between parts, strength and heat analysis (FEM) and export to STEP/STL/BREP or an SVG drawing. Use when asked to design, model, change, check, compare or export a mechanical part, a FreeCAD (.FCStd) or a STEP model.
---

Use `run_program` with program `freecad-tool`; never run `freecadcmd` directly (blocked). Every operation works on a
copy, writes a new run folder under `mechanical-results/` and never changes the model.

## 1. Understand the request

Name the dimensions that the component needs and ask for the ones the user did not give; never invent one. If the user leaves
a dimension to you, choose it and name it in your report as your choice. Ask also what it must join, hold or clear when the
request leaves that open.

## 2. Look at an existing model

```text
freecad-tool inspect --model mech/pump.FCStd [--views]
freecad-tool validate --model mech/pump.FCStd
```

`--views` adds the drawing and the pictures. inspect lists objects, result solids, spreadsheet aliases, named sketch
constraints and numeric properties with their expressions - the parameters a change can target. It prints `results`, the finished
parts with box (`[x, y, z from, x, y, z to]`) and volume, and the overall `size`; `report.md` in the run folder has the parameters,
and `result.json` every object with `placement` and `bbox`. validate recomputes a copy and reports recompute errors, invalid shapes
and conflicting, malformed or redundant sketch constraints. Its pass says nothing about the design: a hole that breaks through an edge
is valid geometry. When something "looks wrong", start with `inspect --views` and look.

### What the user has open in FreeCAD

When the user says "this", "here", "the selected face" or "the open model", ask the open FreeCAD window first:

```text
freecad-tool live status
freecad-tool live selection
freecad-tool live picture
freecad-tool live snapshot
```

`status` lists the windows with their documents (path, unsaved changes, the active one) and says whether the user is editing a
sketch or feature. `selection` gives each selected object, face or edge with its size, place and direction: a round face has
its `diameter`, its axis (`axisFrom`, `axisTo`) and `hole`. The object is the one the user sees, such as the drilled plate; to find what
made the face, inspect a snapshot and look for the object at that place with that size. Positions are those of the window, with the containers around the object.
`picture` shows what the user sees. `snapshot` copies the document with its unsaved changes; its `model` works in every
operation above and below. Measure and check only on a snapshot, never from the picture, and take a new one when the user has gone on working.
These commands change nothing in the open document; section 9 tells how a proven change gets into it. With several windows, or for a document that is not the active one, add `--document <path or name>`.

`reason`, or the `code` of a window, says why it does not answer. `not-running`: work with the files. `not-installed`: tell the user that VERA Link, an add-on for
their FreeCAD, lets you see the open document, and run `freecad-tool link install` only when they want it, while the FreeCAD that they use is open; it must then be restarted. `addon-version`: offer
the same command to bring the add-on up to date. `switched-off` is the user's choice: ask them to press **VERA** in FreeCAD's toolbar when they want
you to look. `busy`: FreeCAD is computing or shows a dialog; ask again later. `freecad-tool link remove` deletes the add-on.

## 3. Make or change a component with a script

Any shape is made by a FreeCAD Python script that you write into the workbench, for example `mech/spacer.py`:

```text
freecad-tool script --script mech/spacer.py --new spacer --input mech/spacer.json
freecad-tool script --script mech/drill.py --model mech/plate.FCStd --json "{\"parameters\": {\"hole\": \"3.2 mm\"}}"
```

`--new` starts an empty document, `--model` works on a copy of an FCStd. The script builds in `doc`, reads its numbers from
`parameters` and does not save; VERA recomputes, checks, reopens and draws the result. Before the first script, load the
examples and start from the one that fits: `load_skill {"name":"mechanical-cad","file":"references/scripts.md"}` (sheet with
expressions, cuts, countersinks, sketches with pad, pocket and chamfer, revolved sketch, pattern, sweep, thin walls,
several parts, holes in an existing model).

The script runs with the user's rights and needs approval in Ask and Auto-edit. Keep it to modelling: no files, network
or other programs, unless the user asked for that.

The request has two optional parts:

```json
{"parameters": {"length": "80 mm", "count": 4, "tilt": "15 deg"},
 "expect": {"size": [80, 50, 6], "volume": 22069.9, "solids": 1, "holes": [{"id": "front-left", "diameter": 4.5, "axis": "z", "position": [8, 8, 0]}]}}
```

- `parameters`: every dimension the user gave, lengths and angles with their unit. For another size, run the same script
  with other parameters; edit it only when that run fails or a check shows that the script does not follow a parameter.
- `expect`: what the result must measure, in mm, calculated from the user's numbers and never copied from a result. Each
  becomes a check. `notChecked` lists what you did not declare: say so when you report.

An error names the line of the script. A failed check or an error writes no candidate: correct the script and run it
again. For a changed model, `difference` lists the objects, parameters, expressions and other properties added, removed
and changed: anything you did not mean to touch must not be there.

## 4. Change single parameters

```text
freecad-tool modify --model mech/pump.FCStd --json "{\"changes\": [{\"target\": \"Parameters.flangeThickness\", \"value\": \"8 mm\"}]}"
```

Lengths and angles need a unit in the value. Change the input alias, never a property an expression drives
(`expression-bound` names the expression to change instead). Any error, such as `unmapped-parameter`, `unit-required` or
`no-solid` (the change destroyed a part), means that no candidate was written. The warning `no-effect` names a value that changed nothing
the user sees, so the wish is not met. Move an object through the parameter that drives its place; without one, use `script`. A passing run shows each parameter before
and after, the geometry and topology changes and checks that nothing else changed.

## 5. Look and check before you report

After every new or changed model, open its pictures with `view_image` before you report. They are PNG files in the
run folder, listed under `pictures`: start with `views/iso.png` and `views/iso-back.png`; after a change compare
`views/before-iso.png` with `views/iso.png`. Open `views/top.png` or an `views/object-<name>.png` only when these
leave a question, because every picture costs tokens. Compare with the request: a missing or misplaced feature, a
feature on the wrong side, wrong proportions, parts that float or overlap. Correct the model first, then report.

Name the candidate as a file link with its path in the workbench, such as
`[pump.FCStd](mechanical-results/<run>/candidate/pump.FCStd)`: a click opens it in FreeCAD, where the user can turn and
measure it. It is a result; the user's own model stays as it is until `apply_candidate`.

Never measure in a picture: dimensions come from the checks. If you cannot see images, or the run has the warning
`pictures`, declare size, volume and every hole in `expect`, check that `difference` names nothing else, and say that nobody looked at the shape and ask the user to open the candidate through its link.

Report the verdict, the failed and unknown checks with their numbers, and what nobody checked. To show what a new version
changed, compare the two files:

```text
freecad-tool compare --model mech/pump.FCStd --model mechanical-results/<run>/candidate/pump.FCStd
```

`freecad-tool freshness --run mechanical-results/<run>` tells whether a source of an earlier run changed since.

## 6. Check that parts fit together

`clearance` judges every pair of parts of one model, or of up to 16 FCStd, STEP or BREP models together. Use it whenever parts
must join, move past or clear each other: a shaft in a bore, a lid on a base, a bought part in its place.

```text
freecad-tool clearance --model mech/base.FCStd --model parts/motor.step --input mech/fit.json
```

```json
{"distance": 0.2, "tolerance": 0.05,
 "place": {"motor": {"position": [30, 20, 5], "axis": "z", "angle": 90}},
 "touching": [["motor", "base.Plate"]], "overlapping": [["base.Insert", "base.Plate"]], "leaveOut": ["motor.Cable"],
 "holes": [{"id": "m3", "first": {"part": "base.Plate", "position": [15, 5, 5]}, "second": {"part": "motor", "position": [15, 5, 6]}}]}
```

- Everything is optional and in mm. A model is called by its file name without the ending (`motor-2` when it comes again), a
  part `<model>.<object>`, or just `<object>` when there is one model; the name of its body works, too. The name of a model stands for all its parts, unless a part has the same name.
- `place` moves a model: first turned about its own origin, then moved. Ask the user where each part sits; never guess. A model without a
  place stays where its file puts it, and `notChecked` says so.
- `distance` is the required gap: ask for it, because without it parts that touch pass. It and `tolerance`, the uncertainty of the models, are 0 by default. A gap within `tolerance` of it is unknown, not passed; so is an overlap whose mean
  thickness is below `tolerance`, and declared as `touching` such an overlap passes.
- Declare a contact (`touching`) or an intended overlap (`overlapping`: a press fit, a thread drawn as solid) only when the
  user or the design says so, never to turn a failed check green.
- `holes` compares two round faces by a position inside them (the hole around that point, or else the shaft whose axis is near it) or by `face` name, and gives
  the offset and both diameters. It judges only whether the axes agree; whether a shaft fits into its bore is the result of the pair. Positions are those after `place`.

`clearance.pairs` lists the worst pair first, with the overlap and its place or the distance and the two nearest points. A
pair that FreeCAD could not judge is unknown, and so is a mesh or a loose surface in a model; say so, or leave it out by name when the user does not need it. Look at the pictures too: `assembly/` holds all parts in place as FCStd and STEP.

## 7. Analyse strength or heat (FEM)

```text
freecad-tool fea --model mech/lever.FCStd --json "{\"analysis\": \"static\", \"material\": {\"name\": \"S235\", \"source\": \"EN 10025-2\", \"youngsModulus\": \"210000 MPa\", \"poissonRatio\": 0.3}, \"supports\": [{\"faces\": {\"plane\": \"x\", \"at\": 0}}], \"loads\": [{\"faces\": {\"plane\": \"z\", \"at\": 30}, \"force\": \"50 N\", \"direction\": [0, 0, -1]}], \"mesh\": {\"size\": 3}}"
```

Ask for the material values and where they come from; never assume them. Select faces by plane, by box (`{"box": [x, y, z, x, y, z]}`, from the lowest to
the highest corner: every face that lies completely inside) or by name with
the centre and area that an earlier fea run reported under `faces` in `result.json`. A support holds its faces completely, like a weld; a
part that only rests on an edge bends more, so say which one you calculated. A load acts on whole faces: for a spot in the middle of a
face, divide the face with a script on a copy first. Thermal runs take `thermalConductivity`, `temperatures`,
`heatFlux` and `convection`. Report from `levels`, printed for each mesh, the maximum displacement and stress (or temperatures and heat flows), the
force or energy balance, and say plainly when a check is unknown (`reasons` tells why). `force-balance` is unknown when a loaded face touches a support, because that
part of the load never enters the calculation: below 1 % it hardly matters, else choose other faces. For convergence and stress-convergence: a peak stress at a sharp
corner, support edge or point load is a singularity, not a material stress. Results are a model, never a
certification of the part.

## 8. Export

```text
freecad-tool export --model mech/pump.FCStd --format step|stl|brep|svg [--object Cover]
```

Export each printed part on its own (`--object Frame`, then `--object Cover`): the file is named after the object. An STL
export checks the mesh a slicer needs (closed, manifold, consistently oriented, the solid's volume) and its verdict
says whether it is printable; give the user the file in the run folder and its checks, and do not check, rename or
copy the mesh with a shell command.

## 9. Apply only when asked

**In the open document.** "Make this hole 4.3 mm", said about a document that is open in FreeCAD, asks for the change there:

1. `freecad-tool live selection` names the object, then `freecad-tool live snapshot` gives the `model`.
2. Prove the change on that model with `modify` or `script`, look at its pictures and compare them with what the user asked for.
3. Say what changes, then run the command in `applyInFreecad` as it stands; like `script`, it needs approval: `freecad-tool live apply --run <folder> --state <hash>`.
   When `seconds` is above 30, say first that FreeCAD will not react for about that long, and give `--time-limit` at least three times that.

It repeats the change as one Undo step named `VERA: ...` and does not save: tell the user to look at it, and to undo it or save. Refused with
`changed`: the user has worked on since the snapshot; take a new one and prove the change again. `editing`: ask the user to finish the
sketch, feature or dialog. `failed-change`: read whether the document is as before. `closed` or `no-answer`: nobody knows whether the change
is there; ask the user to look, and take a new snapshot before anything else. A script for the open document must not save, undo
or handle transactions, run FreeCAD's window commands, or change another document.

**In the file.** A candidate stays in the run folder. Only when the user asks to apply it, call `apply_candidate` with the run folder
(and, for a new model, `target`, a new `.FCStd` path). The write needs approval like any other. With VERA Link, it refuses while the
document is open with unsaved changes, and otherwise lets FreeCAD load the new file; `freecad` in the result says what the window
shows. Without VERA Link, ask the user to close the document in FreeCAD first: FreeCAD writes no lock file.

## Limits

Results are FreeCAD's geometry of the model, not a measured part and no mechanical certification.

- A document may link parts from other `.FCStd` files of the workbench; every operation reads them, and `script` and `modify`
  change only the document you name. To change a linked part, name its own file. A missing file is refused with its path.
  `broken-link` names what refers to an object that is gone; after `outdated-shape`, ask the user to recompute and save the document
  in FreeCAD before you trust its shapes.
- The warning `add-on-object` means that the object belongs to a FreeCAD add-on, whose code never runs here: you see the shape
  that was saved, which can be older than its parameters. Tell the user. `validate`, `script`, `modify` and `fea` refuse such a
  document; the user can export the part as STEP from their own FreeCAD, and you work with that file.

Never try to work around a refusal. No CAM, G-code or printer control.
