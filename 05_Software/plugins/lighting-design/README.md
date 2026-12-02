# lighting-design

Interior and emergency lighting for a room of VERA's electrical project: a preliminary estimate from photometry files,
and the verification of a photometric engine's report (target DIALux evo) for the same room.

- **The tool `lighting_design`** is VERA's own write tool, offered only while this plugin is loaded (never in read-only
  sessions). Every argument is optional: without `project` it takes the only (or first) lighting project, without a
  level it verifies when a report or report text is given. It reads the electrical model when there is one, the
  project in `electrical-automation-lighting/`, the photometry files in `electrical-automation-photometry/`, a catalog
  in `electrical-automation-catalogs/` (named, or the only one with luminaires when a type has an order code or
  candidates are asked for), a requirement table, and for verification a report record or report text. It stores a
  new `electrical-automation-results/<run-id>/result.json` after approval, like a file write, with copies of the model
  project and of the lighting loads its types name and the sha256 of every file it read; the result becomes stale when
  those loads (category, power) or files change. With `export: "layout"` it writes
  `electrical-automation-lighting/<project>-layout.csv` instead (id, type, photometry, x, y, z in m, rotation, tilt).
  It never changes the electrical model and starts no engine.
- **Lighting project** `<id>.json` (kind `vera-lighting-project`, format 1). Read tolerantly: a room and one luminaire
  with its photometry file are enough. Unknown keys are ignored with a warning, aliases and loose IDs are read, and
  each missing value takes a default listed as an assumption: lengths in m (mm when the room is in the thousands),
  reflectances 0.7/0.5/0.2, work plane 0.75 m with a 0.5 m border, the EN 12464-1 grid, maintenance factor 0.8 (or
  the product of the CIE 97 factors LLMF, LSF, LMF, RSMF given), luminaires at the ceiling, rotation and tilt 0, one
  scenario with every luminaire. Optional parts: requirements (Em, Em,u, U0, UGR, Ra, cylindrical, walls, ceiling,
  or a `ref` to a row of the requirement table), cited utilisation factors, UGR observers, calculation points
  (horizontal, vertical, cylindrical), energy inputs for LENI, and emergency routes and areas.
- **Requirement table** `<id>.json` (kind `vera-lighting-requirements`): your own rows from the standard and edition
  that apply, each with a reference; VERA ships no table of a standard.
- **Photometry**: files in `electrical-automation-photometry/`, or any workbench file named by its relative path
  (read where it is, with a message). IES LM-63 (no header, 1991, 1995, 2002, 2019; type C; TILT=NONE, INCLUDE or a tilt file) and
  EULUMDAT (symmetry 0 to 4, any number of lamp sets, set 1 used). File names as shipped (spaces, brackets,
  sub-folders, any case). Horizontal ranges that stop short of 360 or start at 90, and CR, LF or CRLF line ends are
  read with a message. A type without a file but with a flux (project or catalog) is a Lambertian stand-in.
- **Preliminary level**: summary table per scenario first; the direct component on the grid; the inter-reflected part
  by three-surface flux transfer; the estimate by the lumen method with a cited UF (nearest reflectances, table ends,
  mean height, all stated) or else direct plus inter-reflected; estimated minimum and uniformity; wall, ceiling and
  cylindrical illuminance; UGR (CIE 117, Guth position index) at given observers or the middle of each wall; Ra;
  luminaires needed; installed power, power density and LENI (EN 15193-1 quick method with stated default hours and
  factors). `layout: true` (or a project without luminaires) proposes a regular layout; `select` ranks the catalog's
  luminaires by installed power for the room. Diagnostics stay criteria and messages: room scale, misplaced
  luminaires, light output ratio and LORL warnings, units, orientation, catalog flux and power, the lighting loads of
  the model against N x W (with the `electrical_model_change` operations to apply after approval).
- **Emergency profile** (EN 1838 on the direct light at floor level): escape route centre line and central band, open
  area, high-risk task areas, with the published limits (1 lx, 0.5 lx, 0.5 lx, 40:1, 10 % or 15 lx, 10:1) as
  overridable defaults.
- **Verification level**: a report record or the text of the exported report (`reportText` from read_doc, or a text
  `reportFile`); values the record does not hold are not compared and are named. VERA checks room, plane, maintenance
  factor, photometry files, luminaire count, dimming and the evidence sha256, and only then gives the
  maintained-illuminance, uniformity and glare verdicts; it compares the engine average with its own direct component.
- **DIALux evo** (assisted flow, Windows): VERA does not start DIALux and writes no DIALux or STF project. The layout
  CSV gives the positions to place; the exported report comes back as text or a record.
- **Skill**: `lighting-design`, the workflow from the data to a reviewed result.

Results at the preliminary level are engineering support, not a photometric verification and not a conformity
statement. Exterior and road lighting are not supported. The exact formats are the specifications REQ-DATA-affb2e6b,
REQ-DATA-d7e27def and REQ-DATA-06c0bd54 in VERA's `.agentic/specs/`.
