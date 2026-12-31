# REQ-DATA-affb2e6b — Lighting project file, report record, requirement table, photometry files, request and lighting result

## Behavior

The plugin `lighting-design` (ecosystem `electrical`, version 0.2.2) brings the skill, the engine and the
write tool `lighting_design`, offered only while the plugin `lighting-design` is loaded (never read-only). One run
reads the electrical model when there is one (REQ-DATA-06c0bd54), ONE lighting project file, the photometry files its
luminaire types name, optionally ONE industrial catalog (REQ-DATA-d7e27def), a requirement table and, at level
verification, ONE report record or the text of an engine report. It prepares one new result file
`electrical-automation-results/<run-id>/result.json`, or with `export: "layout"` one CSV file
`electrical-automation-lighting/<project>-layout.csv`. Nothing else is written; the electrical model is never changed
by this tool; DIALux or another engine is never started by VERA.

The flow stays continuous: missing or oddly spelled data takes a stated default or a tolerant reading, recorded as an
assumption or a warning; data that contradicts itself becomes a criterion or a message. A run is refused only for a
workbench without any lighting project, a project document that cannot be read or is of another kind, or a project
without a room and without luminaires to infer one from.

Levels:

- `preliminary`: VERA's own estimates (direct component point by point, inter-reflections by three-surface flux
  transfer, lumen method, uniformity, UGR, cylindrical, wall and ceiling illuminance, LENI). Result `preliminary: true`.
  Its criteria are named `estimated-*`; the engine-verdict criteria `maintained-illuminance`, `uniformity` and
  `glare-ugr` appear only at verification.
- `verification`: the same estimates plus the mapping of a photometric engine report (target DIALux evo) for the same
  room. The level follows the request: a report, `reportText` or `reportFile` makes it verification; `level:
  verification` without one takes the report record of the project in the workbench, else stays preliminary with a
  message. `preliminary: false` only for a matched record of origin `engine` whose evidence file VERA hashed.

Profiles: `interior`; `emergency` (EN 1838 checks, below); `exterior` gives a blocked result with a `profile`
criterion not-evaluated (exterior work places and road lighting are not supported).

## Files

Lighting projects, report records and requirement tables live in `electrical-automation-lighting/<id>.json` (at most
1 MiB, ordinary file inside the workbench). A loosely written id ("Office A") finds `lgt-office-a.json`. Photometry
files live in `electrical-automation-photometry/<name>`, names as manufacturers ship them: any characters but control
characters and `<>:"|?*`, at most 200, extension `.ies` or `.ldt` in any case, sub-folders allowed, no `..` and no
absolute path; at most 1 MiB, read as Latin-1. A name that differs only in case from a file of the folder reads that
file with a warning (Linux is case-sensitive). A name found in neither way but naming a workbench file by its relative
path (`photometry/panel.ies`, where the user keeps the manufacturer's files) reads that file where it is, with a
warning; nothing is copied. Files are read through the workbench path guard. VERA never writes the
project, record, table or photometry files.

### Tolerant reading

The reader (`05_Software/plugins/lighting-design/src/lighting-files.ts`) accepts a JSON object and returns the canonical document of the schema
(`lighting-project-schema.ts` beside it) with `assumptions` (defaults taken) and `warnings` (what it ignored or read
another way):

- unknown keys are ignored with a warning (`notes`, `description`, `comment`, `$schema` silently); `kind` may be
  absent; another `kind` refuses; `format` other than 1 is read as 1 (with a warning for a
  lighting project);
- aliases: `room` as an object (`length|l|x`, `width|w|y|depth`, `height|h`, and `reflectances` or `mountingHeight`
  written inside it) or `[L, W, H]`; `reflectances` as an object (`ceiling|c`, `walls|wall`, `floor`) or a list; `plane` as an object or a number (height); `maintenanceFactor`
  as `mf`, a number or `{value, source, llmf, lsf, lmf, rsmf}`; `types[].photometry` as `file`; a luminaire may name
  its `photometry` directly; requirements `em`, `u0`, `ugr`, `ra`, `ez`; numbers as text ("8,5"); shares above 1 read
  as percentages with a warning;
- IDs: a valid electrical ID is kept, any other text becomes a slug with the prefix (`lgt`, `typ`, `lum`, `req`,
  `scn`, `obs`, `pnt`, `rte`, `har`, `rqt`); a repeated ID gets a suffix with a warning; references resolve by ID,
  original text or slug; an unknown reference is dropped with a warning (a scenario's requirement then takes the
  first requirement);
- defaults (each an assumption): lengths in m (mm when no unit is given and the room is longer than 100 in both
  directions; a room declared in m with every side in the hundreds or more is read as mm with a warning, and the
  reverse); a room inferred from luminaire positions with equal margins; room height the highest luminaire or 3 m;
  reflectances 0.7/0.5/0.2; work plane 0.75 m; border 0.5 m; grid spacing absent (EN 12464-1 grid in the engine);
  maintenance factor 0.8, or the product of the CIE 97 factors given (a factor not given counts 1); luminaires at the
  ceiling, rotation 0, tilt 0 (a tilt outside 0..180 read as its absolute value, at most 180); one type when none is
  given; one scenario `scn-all` with every luminaire and the first requirement; profile `emergency` when the project
  has emergency inputs and no requirement.

### Lighting project (kind `vera-lighting-project`, format 1, canonical)

```json
{"kind": "vera-lighting-project", "format": 1, "id": "lgt-office-a", "title": "Office A (fictional)",
 "origin": "fictional", "profile": "interior", "lengthUnit": "m",
 "room": {"length": 8, "width": 6, "height": 3},
 "reflectances": {"ceiling": 0.7, "walls": 0.5, "floor": 0.2},
 "plane": {"height": 0.75, "border": 0.5, "spacing": 0.25},
 "maintenanceFactor": {"value": 0.8, "source": "user: LED, clean office (fictional)",
   "components": {"llmf": 0.9, "lsf": 1, "lmf": 0.9, "rsmf": 0.95}},
 "types": [{"id": "typ-panel", "photometry": "fict-panel.ldt", "orderCode": "FICT-P40", "load": "lod-l1"}],
 "luminaires": [{"id": "lum-1", "type": "typ-panel", "x": 1, "y": 1, "z": 2.8, "rotation": 0, "tilt": 0}],
 "requirements": [{"id": "req-office", "title": "Writing", "maintainedIlluminance": 500, "uniformityMin": 0.6,
   "ugrMax": 19, "raMin": 80, "source": "user-entered from the applicable standard (fictional)"}],
 "scenarios": [{"id": "scn-work", "title": "Work", "requirement": "req-office", "dimming": 1}],
 "utilisationFactors": [{"type": "typ-panel", "roomIndex": 1.5, "ceiling": 0.7, "walls": 0.5, "floor": 0.2,
   "value": 0.7, "basis": "luminaire", "source": "fictional UF table, row k = 1.5"}],
 "observers": [{"id": "obs-desk", "x": 4, "y": 0.5, "z": 1.2, "azimuth": 90}],
 "points": [{"id": "pnt-board", "kind": "vertical", "x": 0.1, "y": 3, "z": 1.2, "azimuth": 0}],
 "energy": {"dayHours": 2250, "nightHours": 250, "occupancyFactor": 0.9, "leniMax": 20},
 "requirementTable": "rqt-office"}
```

- `types` 1..20 `{id, photometry?, orderCode?, load?, flux? (lm), watts? (W), ra?, emergencyFactor? (0 < f <= 1),
  mountingHeight? (length unit)}`. `mountingHeight` (also read at project level for every type) is the z of the type's
  luminaires without a z and of a proposed layout; luminaires without either are at the ceiling.
- `emergency.routes[].points` is also read as `path`, `line` or `polyline`, each point `[x, y]` or `{x, y}`; a route
  without two points is a warning, and when no route of a given list can be read, `openArea` is false (no open-area
  check stands in for the routes asked for).
- `luminaires` 0..500; none: VERA proposes a layout and calculates with it.
- `requirements` 0..16 `{id, title, maintainedIlluminance?, modifiedIlluminance?, useModified?, uniformityMin?,
  ugrMax? (5..40), raMin?, cylindricalMin?, wallsMin?, ceilingMin?, ref?, source}`: values the engineer enters from
  the applicable standard and edition; `ref` takes the missing values from that row of the requirement table. VERA
  ships no standard table.
- `scenarios` 1..8 `{id, title, requirement?, luminaires?, dimming?}`.
- `observers` 0..20 `{id, x, y, z (eye height), azimuth (line of sight, degrees from +x toward +y)}`; `points` 0..50
  `{id, kind horizontal|vertical|cylindrical, x, y, z, azimuth? (vertical: the receiver's normal)}`.
- `energy` (LENI inputs, all optional): `dayHours`, `nightHours`, `occupancyFactor`, `daylightFactor`,
  `constantIlluminanceFactor`, `emergencyEnergy`, `standbyEnergy` (kWh/m² a), `leniMax` (kWh/m² a).
- `emergency` (profile emergency): `routes` 0..20 `{id, points [[x, y], ...] (2..50), width?}`, `areas` 0..20
  `{id, x0, y0, x1, y1, maintainedIlluminance}` (high-risk task areas), `openArea?`, and the overridable limits
  `routeMin`, `bandMin`, `openAreaMin`, `ratioMax`, `highRiskShare`, `highRiskMinimum`, `highRiskRatioMax`.

### Requirement table (kind `vera-lighting-requirements`, format 1)

`{kind, format: 1, id, title, source, rows: [{ref, title, maintainedIlluminance?, modifiedIlluminance?,
uniformityMin?, ugrMax?, raMin?, cylindricalMin?, wallsMin?, ceilingMin?, source?}] (1..500)}`: rows the engineer
typed. Read tolerantly (aliases `em`, `emu`, `u0`, `ugr`, `ra`, `ez`; a row without `ref` is numbered). A project
names it with `requirementTable`, the request with `requirementTable`, or it is the only table of the folder when a
requirement has a `ref`.

### Report record (kind `vera-lighting-report`, format 1)

```json
{"kind": "vera-lighting-report", "format": 1, "id": "rep-office-a", "project": "lgt-office-a", "origin": "engine",
 "engine": {"name": "DIALux evo", "version": "13.1"},
 "evidence": {"path": "electrical-automation-lighting/office-a-report.pdf", "sha256": "<64 hex>"},
 "mapping": "Report page 'Results overview', table 'Calculation objects'; values copied as printed.",
 "room": {"length": 8, "width": 6, "height": 3}, "lengthUnit": "m", "maintenanceFactor": 0.8,
 "photometry": [{"type": "typ-panel", "file": "fict-panel.ldt"}],
 "surfaces": [{"scenario": "scn-work", "name": "Working plane", "height": 0.75, "border": 0.5, "luminaires": 12,
   "dimming": 1, "average": 540, "minimum": 360, "maximum": 610, "uniformity": 0.67, "ugr": 18.2}]}
```

Read tolerantly: `room`, `maintenanceFactor`, `photometry`, and per surface `height`, `border`, `luminaires`,
`minimum`, `maximum`, `uniformity`, `dimming` are optional; a value the record does not hold is not compared and is
named in report-match. `origin` absent: engine (stated); `engine` absent: DIALux evo, version not stated. A surface
without an average is ignored with a warning; a second surface for one scenario is ignored with a warning; a minimum
above the average is a warning. A record without any usable surface refuses.

### Report text (N11)

`reportText` (the text the agent extracted from the exported PDF with read_doc, or pasted) or `reportFile` (a
workbench file: `.txt`, `.md`, `.csv` or `.text` is read as text and hashed as evidence; any other file, such as the
PDF, is hashed as evidence only). VERA reads the illuminance rows (at least two `<number> lx` values on a line,
working-plane rows first: average, minimum, maximum, then the first ratio 0.xx as uniformity), else the labelled
values (Ē/Em/Eavg, Emin, Emax, g1/U0), UGR values ("UGR 18.4", "UGR (4H 8H) 18.4"), the maintenance factor, the plane
height and wall zone, the room size `L m x W m x H m` and the DIALux evo version. Rows map to the request's scenarios
(else the project's) in order. Not read: luminaire count, photometry files, and anything not found (named as not
compared). PDF parsing by VERA itself, multi-room reports and mapping surfaces by name are left out.

## Photometry

- IES LM-63: a leading UTF-8 byte order mark is ignored; optional first line `IESNA:LM-63-1995`, `IESNA:LM-63-2002`,
  `IES:LM-63-2019` (or `IESNA91`, or none = 1986); keyword lines `[KEY] value` (`[MANUFAC]`, `[LUMINAIRE]`, `[LUMCAT]`
  kept); `TILT=NONE`; `TILT=INCLUDE` (lamp-to-luminaire geometry, count, angles, factors: the factor at the first angle
  >= 0, the lamp as measured, is applied; message); `TILT=<file>` (factor 1, message). Then lamps, lumens per lamp (-1 =
  absolute), multiplier, vertical and horizontal counts, photometric type (1 = C; types A and B are refused), units (1
  feet, 2 metres, another value read as metres with a message), width, length, height (negative width = round),
  ballast factor, ballast-lamp factor (no header, 1991, 1995) or future use (2002/2019), input watts, angles, candela.
  Candela x multiplier x ballast factor x ballast-lamp factor x tilt factor. Vertical angles 0..90, 0..180 or 90..180.
  Horizontal angles: start 0 and end 0, 90, 180 or 360; start 90 and end 270 (`bilateral-90`); an end above 180 other
  than 360 is closed with 360 = 0; an end between 0 and 180 repeats the last plane up to 90 or 180; another start uses
  the first plane before it; each with a message.
- EULUMDAT: the fixed line layout; Isym 0, 1, 2, 3 (C90..C270, `bilateral-90`) and 4. Lamp sets: each lamp-set field
  holds one line per set, field by field (n lamp counts, n types, n fluxes, n colour temperatures, n colour
  rendering values, n wattages); a file written one six-line block per set (line 28 is a lamp type text) is read so,
  with a message. Lamp set 1 is used (message when there are more). Candela = value x conversion factor x set-1 flux /
  1000; a negative lamp count means absolute photometry. The luminous area (lines 16-17, else the luminaire), the CCT
  and the Ra of set 1 (a CIE group 1A/1B/2A/2B/3/4 as 90/80/70/60/40/20) are read. A measuring tilt other than 0 is a
  message.
- Line ends CR, LF or CRLF. Symmetries expand to the full C range: rotational; quadrant; bilateral I(360 - C) = I(C);
  bilateral-90 I(180 - C) = I(C); full (360 = 0). Intensity between stored angles: bilinear; outside the gamma range: 0.
- Luminaire flux: integral of I dOmega, 1-degree C steps, 0.5-degree gamma zones. Light output ratio = luminaire flux /
  lamp flux for relative photometry.
- A type without a readable file but with a flux (project `flux`, else the catalog item's `luminousFlux`) uses a
  Lambertian downlight I(g) = (flux / pi) cos g as a stand-in (assumption); without a flux its luminaires are left out
  with a message.

## Request (`lighting_design` arguments)

Every argument is optional:

```json
{"project": "lgt-office-a", "level": "verification", "report": "rep-office-a", "reportText": "...",
 "reportFile": "electrical-automation-lighting/office-a-report.pdf", "catalog": "cat-lighting",
 "scenarios": ["scn-work"], "layout": true, "select": true, "requirementTable": "rqt-office", "export": "layout"}
```

- `project` absent: the only, else the first, lighting project of the folder (assumption).
- `catalog` absent: when a type has an order code or `select` is given, the only (else first) catalog with luminaire
  items (assumption). A named catalog that cannot be read is a message.
- `select`: `true` ranks every luminaire item of the catalog (`selectItems` with category luminaire), a list ranks the
  items of those order codes (`findItems`); each candidate's photometry attribute file is read when it exists.
- `export: "layout"`: prepares the CSV `id,type,photometry,x_m,y_m,z_m,rotation_deg,tilt_deg` of the calculated
  luminaires (the proposed layout when the project has none) instead of a result.
- The repair step reads aliases (`projectId`, `file`, `record`, `text`, `pdf`, `candidates`, `table`, `scenario`),
  `.json` suffixes, level synonyms (`prelim`, `estimate`, `verify`, `check`), one scenario as text and `export` text
  naming a layout; unknown keys go to `ignored` and are listed back in a message.

## Catalog convention (industrial catalog)

A luminaire item: family category `luminaire`; attribute `photometry` (file name, compared without case and path);
parameters `luminousFlux` (lm), `activePower` (W) and optionally `colourRenderingIndex`, each cited. Lookup by
`findItems` (exact, then normalised order code); the first item is checked when a code names several (message).

## Method

1. Profile `exterior`: criterion `profile` not-evaluated, status `blocked`, nothing else.
2. Geometry, criterion `geometry` (subject project): room length and width in 0.5..500 m, height in 1..100 m; outside
   fails and blocks the run. A plane at or above the ceiling is set to min(0.75, H/2) m and a border leaving no area to
   0, each with a message.
3. Grid: the calculation area is the plane inside the border; spacing as given, else EN 12464-1 p = 0.2 x 5^log10(d)
   (d the longer side, at most 10 m; assumption); points at cell centres, n = ceil(side / spacing); above 10000 points
   the spacing grows until the grid fits (assumption).
4. Photometry per type, criterion `photometry`: pass; `unknown` with a warning for a relative photometry with light
   output ratio above 1.05 or an EULUMDAT flux more than 5 % from lamp flux x LORL (the candela table is used, nothing
   is blocked); `unknown` for a stand-in or a type without flux. Messages for luminaire dimensions above 5 m and missing
   input power (taken from the project or the catalog when they give it).
5. Catalog per type with order code, criterion `catalog`: not-evaluated without a catalog; unknown when the code is
   not in it or a value is absent or extracted; fail for another category, another photometry file or flux or power
   more than 10 % from the photometry; pass otherwise.
6. Requirements: a `ref` fills the missing values from the requirement table row (assumption); a row not found is a
   message. The target illuminance is Em,u when `useModified` and Em,u are given, else Em.
7. Layout (N3), when the project has no luminaires or `layout: true`: for the first type with photometry or flux, a
   regular grid (columns x rows holding N with the squarest cells, each spare place weighing its share of N like a
   stretch of the cells, half a spacing from the walls) at the highest given
   luminaire, else the type's `mountingHeight`, else the ceiling, sized for the first scenario's target (500 lx stated when none) by N = ceil(Em A / (Phi UF MF))
   with the UF from flux transfer of the layout itself, iterated until the count settles. A spacing above 1.5 x the
   mounting height above the plane is a message. Without luminaires the calculation uses the proposed layout.
8. Placement, criterion `placement` (fail only): x or y outside the room, z above the ceiling, z at or below the plane;
   beyond 20 summarised in one project criterion. The calculation goes on with the positions as given.
9. Lighting loads (R11/N6), with a model: a type naming a missing object, a non-load or a load without `category:
   lighting` gives `load-power` fail (subject the type). Per lighting load: N x W of the luminaires of its types against
   its `activePower` — pass within 10 %, fail beyond, unknown when either is unknown — with `luminairePower` (W). For a
   failed or unknown load, and for a type without a load, the result's apply answer carries `next: {tool:
   electrical_model_change, args: {operations}}` (update-object activePower in kW, or add-object of a lighting load) and
   a message; the model changes only through that approved change.
10. Emergency profile (N4): luminaires at the project MF x `emergencyFactor` (default 1); direct component at floor
    level only. Per route: centre line sampled every 0.25 m, `emergency-route` pass when the minimum >= routeMin
    (1 lx), the band lines at +-width/4 (width default 2 m) >= bandMin (0.5 lx) and max/min <= ratioMax (40). Open area
    (when `openArea` or no route and no area): the floor without a 0.5 m band on the EN 12464-1 grid,
    `emergency-open-area` min >= 0.5 lx and max/min <= 40. Per high-risk area: `emergency-high-risk` min >=
    max(highRiskShare x Em, highRiskMinimum) (10 %, 15 lx) and max/min <= highRiskRatioMax (10). Defaults are stated
    assumptions. Summary rows per check. Nothing else is evaluated.
11. Per scenario (selected scenarios; unknown IDs are a message): luminaires of usable types (others a message); none
    gives `estimated-average-illuminance` unknown. Direct component E = sum MF d I(C, g) cos(theta) / r^2 on the grid
    (min, average, max) and the "almost no direct light" message (below 1 % of the mean per luminaire). Flux transfer:
    direct flux to the whole plane (coarse grid of the room), upward flux to the ceiling, the rest to the walls; the
    three-surface system E_i = D_i / A_i + sum_j F_ij rho_j E_j with the exact parallel-rectangle view factor (plane
    with the floor reflectance, cavity H minus plane height); computed UF = E_plane A / sum Phi MF d. Lumen method:
    hm the mean height above the plane; when the heights spread more than 0.1 hm + 0.01 m, or a type has no cited UF
    entry, the estimate is direct average + inter-reflected plane average; otherwise k = L W / (hm (L + W)), the cited
    UF (rows with the nearest reflectances, exact k to 0.005, linear between neighbours, the nearest table end beyond
    it; each choice stated) and E = sum N Phi UF MF d / A. Estimated minimum = direct minimum + inter-reflected average;
    U0 = that / (direct average + inter-reflected). Luminaires needed for a single-type scenario. Criteria (with a
    requirement value): `estimated-average-illuminance` (not-evaluated without a target), `estimated-uniformity`,
    `estimated-walls`, `estimated-ceiling`, `estimated-cylindrical` (mean direct cylindrical illuminance on the grid at
    1.2 m plus the mean exitance), `colour-rendering` (lowest Ra of the scenario's types; unknown when one is missing).
    Points: direct value plus the plane's inter-reflected average (horizontal) or the mean exitance (vertical,
    cylindrical). UGR (when the requirement gives ugrMax or observers are given): CIE 117 UGR = 8 log10(0.25 / Lb sum
    L^2 omega / p^2) per observer, luminaires above the eye and in front, initial values (dimming, no MF), L = I toward
    the eye / projected luminous area (seen from below only), omega = projected area / r^2, Guth p from alpha and beta,
    Lb = mean exitance / MF / pi; default observers at the middle of each wall 0.5 m in, eye 1.2 m, looking across
    (assumption); views outside 0.0003..0.1 sr are a message; `estimated-glare-ugr` the highest. Power and power
    density (undimmed).
12. Verification per scenario: the record's surface for the scenario (the only surface when one scenario is run);
    match = record project = project, room within 1 %, MF within 0.005, the same photometry file per type (without
    case), plane height and border within 0.01 m, the luminaire count, the dimming (surface `dimming`, default 1)
    within 0.005, the evidence sha256 when given; a value the record does not hold is not compared and named.
    `maintained-illuminance` (with a target), `uniformity` (stated or minimum / average), `glare-ugr` (not-evaluated
    when the report gives no UGR) from the engine values when matched, unknown otherwise; `report-consistency`: engine
    average >= 0.95 x VERA's direct average.
13. LENI (N7) for the project's luminaires when their power is known: W_L = P Fc (tD Fo Fd + tN Fo) / 1000, W_P =
    (emergency + standby) x A, LENI = (W_L + W_P) / A; defaults tD 2250 h, tN 250 h, Fo = Fd = Fc = 1, emergency
    charging 1 kWh/m² a, standby 5 kWh/m² a only when a control factor is below 1 (else 0), stated; criterion `leni`
    with `energy.leniMax`.
14. Candidates (N8): per item with a flux (photometry file, else catalog luminousFlux as a Lambertian stand-in) the
    layout of step 7 for the first scenario's target; the summary ranks them by installed power (unknown last).

## Result (`producer` `lighting-design` / `lighting`, method `vera-lighting-2`, engine `vera-lighting` 2.0.0)

- `method.title`: "Lighting - preliminary estimate (direct component, flux transfer, lumen method)", "Lighting -
  verification against a photometric engine report" or "Lighting - emergency lighting check (direct component, EN 1838
  limits)".
- `model`: the model path and sha256, or null without a model; `inputs`: the model project and every lighting load a
  type names (empty without a model); `files`: the lighting project, photometry files, report record or report text
  file, requirement table and catalog read, with their sha256.
- `conditions`: `level`, `profile`, `lengthUnit`, `maintenanceFactor` (1), `planeHeight` (m), `gridSpacing` (m),
  `engine` and `reportOrigin` (verification).
- `sources`: the files with their sha256; MF, UF and requirement source texts.
- Intermediate: project `roomArea`, `proposedLuminaires`, `proposedSpacing`, `lightingEnergy` (kWh),
  `parasiticEnergy` (kWh), `leni` (kWh/m²); type `luminaireFlux`, `lampFlux`, `inputPower`, `efficacy`,
  `lightOutputRatio`; load `luminairePower`; scenario `luminaireCount`, `gridPoints`, `directIlluminanceMin`/
  `Average`/`Max`, `indirectIlluminance`, `computedUtilisationFactor`, `wallIlluminance`, `ceilingIlluminance`,
  `mountingHeight`, `roomIndex`, `utilisationFactor`, `estimatedAverageIlluminance`, `estimatedMinimumIlluminance`,
  `estimatedUniformity`, `luminairesNeeded`, `estimatedCylindricalIlluminance`, `backgroundLuminance` (cd/m²),
  `installedPower`, `powerDensity`; observer `ugr <scenario>`; point `<kind>Illuminance <scenario>`; emergency check
  `emergencyMinimum`; candidate `candidateLuminaires`, `candidatePower`; verification `reportAverage`,
  `reportMinimum`, `reportUniformity`, `reportUgr`.
- `summary`: interior, one row per scenario (Em required, Em estimated, U0, UGR, luminaires, needed, UF, direct
  average, power, W/m²); with `select`, one row per candidate (order code, flux, power, lm/W, luminaires, installed W,
  W/m², Em estimated, photometry); emergency, one row per check.
- `status`: `blocked` for the exterior profile, failed geometry or no scenario with luminaires (emergency: no
  luminaire); `completed` when every criterion is pass or fail; otherwise `incomplete`.
- The applied change's answer carries `next` with the `electrical_model_change` operations when the loads differ.
- Texts are cut to the result format's limits; lists hold at most 600 entries.
- `limits`: the preliminary statement, the room-average inter-reflection, no daylight or obstructions, UGR by CIE 117
  without the tabular method, exterior not supported; emergency: direct light only, duration, signs and supply not
  checked.
