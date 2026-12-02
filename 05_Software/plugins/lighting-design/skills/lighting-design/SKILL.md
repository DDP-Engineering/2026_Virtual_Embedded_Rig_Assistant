---
name: lighting-design
description: Design and check interior or emergency lighting - write a lighting project from as little as a room and a luminaire, run lighting_design for the estimate (direct component, inter-reflections, lumen method, uniformity, UGR, LENI), propose a layout, rank catalog luminaires, check the model's lighting loads, check escape routes per EN 1838, and verify with a DIALux evo report as a record or text. Use when asked about illuminance, lux levels, luminaire layout or count, lumen method, utilisation or maintenance factor, IES/LDT files, uniformity, UGR, LENI, emergency lighting or DIALux.
---

The host tool `lighting_design` evaluates and stores a result (or, with `export: "layout"`, a CSV of positions); it
never changes the electrical model and never starts DIALux or another engine. Keep the user's flow moving: take what
they give, run, and show the summary; every value you did not get takes a default that the result lists under
Assumptions, and the user can correct it afterwards.

## 1. Write the lighting project

Write `electrical-automation-lighting/<id>.json` (approved write). A room and one luminaire with its photometry file
are enough: `{"room": {"length": 8, "width": 6, "height": 3}, "luminaires": [{"x": 4, "y": 3, "photometry":
"panel.ldt"}]}`. Add what the user knows, in their words; VERA reads aliases and loose IDs:

- lengths in m or mm (`lengthUnit`; a room in the thousands is read as mm), reflectances (default 0.7/0.5/0.2), the
  work plane (default 0.75 m, border 0.5 m, EN 12464-1 grid), the maintenance factor (default 0.8, or the CIE 97
  factors `llmf`, `lsf`, `lmf`, `rsmf` and VERA multiplies them);
- luminaire `types` (photometry file, `orderCode`, model `load`, `flux`/`watts`/`ra` when there is no file,
  `mountingHeight` for suspended luminaires) and `luminaires` (x, y, z at the photometric centre, default the type's
  `mountingHeight`, else the ceiling; `rotation` turns C0 from +x toward +y;
  `tilt` 0 points down). No luminaires: VERA proposes a layout;
- `requirements` with the values the user gives from the standard that applies (Em, Em,u with `useModified`, U0, UGR,
  Ra, cylindrical, walls, ceiling) and their source, or a `ref` to a row of their requirement table
  (`vera-lighting-requirements`, rows they typed). Never copy a standard's table; without a requirement VERA still
  estimates and gives no verdict;
- optional: `scenarios` (luminaires, dimming), `utilisationFactors` from the manufacturer's table, UGR `observers`,
  calculation `points`, `energy` for LENI (defaults tD 2250 h, tN 250 h, factors 1), and for emergency lighting
  `profile: emergency` with `emergency.routes` (polyline, width), `areas` (high-risk) and the limits to override.

## 2. Collect the photometry

The manufacturer's `.ies` or `.ldt` files, unchanged and with their own names, belong in
`electrical-automation-photometry/`; a file the user already has elsewhere in the workbench is named by its relative
path (`"photometry": "photometry/panel.ies"`) and read where it is - do not copy it. Ask where they come from; never
download one without the user's go-ahead. A
luminaire without a file but with a catalog or project flux is calculated as a Lambertian downlight, stated.

## 3. Run and explain

`lighting_design {}` takes the only project; name `project`, `catalog`, `scenarios`, `layout: true`, `select: true`
(or order codes) as needed. Let `layout: true` size the grid and compare variants by running the tool again, not with
your own scripts. Read the result's messages: an "unknown key ignored" means a value you wrote was not used - fix the
project and run again. Lead with the summary table, then:

- the estimated average against Em, the luminaires needed, the estimated uniformity and UGR, walls, ceiling and
  cylindrical values, power, W/m² and LENI; say they are estimates (the inter-reflected part is a room average);
- the assumptions the user may want to replace (MF, reflectances, plane, observers, hours);
- failed or unknown criteria and the warnings (length unit, misplaced luminaires, light output ratio, case of a file
  name, catalog flux and power) and what to fix;
- `load-power`: when the model's lighting load differs from N x W the answer carries `next` with the
  `electrical_model_change` operations; propose them and apply only after the user approves.

For a proposed layout, `export: "layout"` writes the CSV of positions for DIALux or a drawing.

## 4. Verify with DIALux evo (assisted flow)

VERA has no interface to DIALux. The engineer builds the same room in DIALux evo on Windows (dimensions,
reflectances, calculation surface with the same height and border, the same IES/LDT files at the CSV positions, the
same maintenance factor and dimming), calculates and exports the report. Then either read the PDF with read_doc and
pass its text as `reportText` (with `reportFile` to hash the PDF as evidence), or write a `vera-lighting-report`
record. Explain `report-match` (what was compared and what the record does not hold) and `report-consistency` before
the verdicts. A mismatch means the engine calculated another room: fix the model in DIALux, never the values.

Preliminary results are engineering support, not a verified design and no conformity statement. Exterior and road
lighting are not supported; say so.
