---
name: mechanical-cad
description: Design, change and check mechanical parts with FreeCAD - any component made or changed by a FreeCAD Python script with parameters and declared dimensions, plus inspect, validate, change parameters, compare models, strength and heat analysis (FEM) and export to STEP/STL/BREP or an SVG drawing. Use when asked to design, model, change, check, compare or export a mechanical part, a FreeCAD (.FCStd) or a STEP model.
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
constraints and numeric properties with their expressions - the parameters a change can target. validate recomputes a
copy and reports recompute errors, invalid shapes and conflicting, malformed or redundant sketch constraints.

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
  with other parameters; do not edit it.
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
`no-solid` (the change destroyed a part), means that no candidate was written. A passing run shows each parameter before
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
`pictures`, say that nobody looked at the shape and ask the user to open the candidate through its link.

Report the verdict, the failed and unknown checks with their numbers, and what nobody checked. To show what a new version
changed, compare the two files:

```text
freecad-tool compare --model mech/pump.FCStd --model mechanical-results/<run>/candidate/pump.FCStd
```

`freecad-tool freshness --run mechanical-results/<run>` tells whether a source of an earlier run changed since.

## 6. Analyse strength or heat (FEM)

```text
freecad-tool fea --model mech/lever.FCStd --json "{\"analysis\": \"static\", \"material\": {\"name\": \"S235\", \"source\": \"EN 10025-2\", \"youngsModulus\": \"210000 MPa\", \"poissonRatio\": 0.3}, \"supports\": [{\"faces\": {\"plane\": \"x\", \"at\": 0}}], \"loads\": [{\"faces\": {\"plane\": \"z\", \"at\": 30}, \"force\": \"50 N\", \"direction\": [0, 0, -1]}], \"mesh\": {\"size\": 3}}"
```

Ask for the material values and where they come from; never assume them. Select faces by plane or box (or by name with
the centre and area that an earlier fea run reported under `faces`). Thermal runs take `thermalConductivity`, `temperatures`,
`heatFlux` and `convection`. Report per level the maximum displacement and stress (or temperatures and heat flows), the
force or energy balance, and say plainly when convergence or stress-convergence is unknown: a peak stress at a sharp
corner, support edge or point load is a singularity, not a material stress. Results are a model, never a
certification of the part.

## 7. Export

```text
freecad-tool export --model mech/pump.FCStd --format step|stl|brep|svg [--object Cover]
```

Export each printed part on its own (`--object Frame`, then `--object Cover`): the file is named after the object. An STL
export checks the mesh a slicer needs (closed, manifold, consistently oriented, the solid's volume) and its verdict
says whether it is printable; give the user the file in the run folder and its checks, and do not check, rename or
copy the mesh with a shell command.

## 8. Apply only when asked

A candidate stays in the run folder. Only when the user asks to apply it, call `apply_candidate` with the run folder
(and, for a new model, `target`, a new `.FCStd` path). Ask the user to close the document in FreeCAD first:
FreeCAD writes no lock file. The write needs approval like any other.

## Limits

Results are FreeCAD's geometry of the model, not a measured part and no mechanical certification. Documents with
Python objects from modules outside FreeCAD, pickled values or links to other files are refused; never try to work
around a refusal. No CAM, G-code or printer control.
