# Motor drives, power factor correction and lighting engines

## Routing

Select for the motor drives engine: `motor_drives`, DOL, reversing, star-delta, softstarter and VFD comparison,
acceleration model, starter and drive sizing, the result's `assemblies` connection and interlock scheme (spec
.agentic/specs/REQ-DATA-79118f9a.md, 05_Software/plugins/motor-drives/src/motor-drives.ts, motor-drives-tool.ts), the power factor
correction engine: `power_quality`, measurement files `electrical-automation-measurements/<id>.json` (+ `.csv`),
displacement versus total power factor, compensation need, fixed or automatic capacitor banks, detuned steps and
resonance (spec .agentic/specs/REQ-DATA-4dc5e2c7.md, 05_Software/plugins/power-quality-pfc/src/measurements.ts,
power-quality.ts, power-quality-tool.ts), and the lighting engine: `lighting_design`, lighting projects and report records
`electrical-automation-lighting/<id>.json`, photometry files `electrical-automation-photometry/` (IES LM-63,
EULUMDAT), lumen method, utilisation and maintenance factor, direct component, flux transfer, UGR, layout,
emergency lighting (EN 1838), LENI, DIALux evo report mapping (spec .agentic/specs/REQ-DATA-affb2e6b.md, 05_Software/plugins/lighting-design/src/photometry.ts,
lighting-files.ts, lighting.ts, lighting-tool.ts and 05_Software/plugins/electrical-model/src/lighting-physics.ts,
lighting-report-text.ts). Start at motor-drives.ts, power-quality.ts and lighting.ts. Tests: the `*.test.ts` beside
each file. The model, the result contract with
its `assemblies` format, the industrial catalog and the tool gating belong to [electrical model](electrical-model.md); the network and protection
results these engines read, and `prepareResultChange`, belong to [network and protection engines](electrical-model-network-protection.md).

## Purpose and boundaries

Three first-party calculation engines over the electrical project model: the motor drives engine, the power
factor correction engine with its measurement files, and the lighting engine with its project, report and
photometry files. Each engine is a pure function of the model, earlier results, its input files and a request;
its write tool prepares one new result file through `prepareResultChange` and writes nothing else.

## Public interface

- Motor drives engine (spec REQ-DATA-79118f9a): pure `analyzeMotorDrives({model, protection, network, catalog,
  catalogStamp, request, runId, now})` -> ElectricalResult with `motorDrivesRequestSchema` {protection? run ID, catalog,
  ambientTemperature? (°C), altitude? (m), motors 1..4 {motor, reversing?, speedControl?, inching?, startingCurrentMax?
  (A), accelerationTimeMax?, stopTimeMax? (s), switchover? (share of rated speed), currentLimit? (x In), protection?,
  contactor?, starContactor?, overloadRelay?, softstarter?, drive? (catalog items)}}; exported `motorTorque`,
  `breakdownSpeed`, `accelerationTime` (midpoint rule) for the hand-calculation tests. Criteria per motor (subject =
  motor) `motor-voltage`, `function|star-delta-eligibility|starting-current|starting-torque|acceleration-time|
  starts-per-hour:<method>`, `switchover-current:star-delta`, `method:<method>`, `proposal`, and for the proposed
  method `protection:<code>`, `contactor-<line|reverse|delta|star|bypass>:<code>`, `mechanical-interlock:<code>`,
  `overload-relay:<code>`, `overload-start:<code>`, `starter-coordination:<p>/<c>`, `softstarter:<code>`,
  `softstarter-limit:<code>`, `drive-current|drive-overload-time|drive-voltage|motor-cable|
  emc|braking|rcd-requirement:<code>`; values `ratedTorque`, `synchronousSpeed`, `totalInertia`,
  `startingCurrent|startingTorque|accelerationTime:<method>`, `motorTorque:<method>@<pct>`, `loadTorque@<pct>`,
  `brakingEnergy`, `brakingPower`, `brakingPowerPeak`, `coastTime`, `switchoverCurrent:star-delta`; conditions `protectionRun`, `networkRun`, `proposal<N>`.
- Tool `motor_drives` (write): reads the model, the protection-coordination result and the network result it names
  when they are given (a protection result that is missing, invalid or foreign is refused and a stale one is used with a warning; a network
  result that cannot be used is skipped with a message; without one the nominal voltage comes from the model's source and the copied verdicts are not evaluated) and the catalog, and prepares one new result through
  `prepareResultChange`; the result copies the protection result's inputs plus the motors, circuits, cables and
  relations it read.
- Measurement files (spec REQ-DATA-4dc5e2c7): `powerMeasurementsSchema` (kind `vera-power-measurements`,
  format 1), `powerMeasurementsDir` (`electrical-automation-measurements`), `powerMeasurementLimits` (64 columns,
  200000 rows, 64 MiB per file); `checkMeasurements`/`parseMeasurements(json, csv?, id)` -> series {file, times,
  values by `columnKey` (`activePower`, `harmonicVoltage@5`, ...) in kW, kvar, kVA, V, A and shares, intervalSeconds,
  gaps}, `readMeasurementFile(root, id)` -> {series, stamp {id, sha256 of JSON + CSV, path, rows, origin}} (PathGuard).
- Power factor correction engine (spec REQ-DATA-4dc5e2c7): pure `analyzePowerQuality({model, network|null,
  measurements|null, catalog|null, catalogStamp|null, request, runId, now})` with `powerQualityRequestSchema` {board,
  network?, measurements?, catalog?, targetPowerFactor 0.8..1, totalPowerFactorMin?, voltageTolerance? (%),
  resonanceMargin?, harmonicThreshold? (%), maxSteps? 1..32, harmonicGeneratorPower? (kVA), shortCircuitPower? {value, unit VA|kVA|MVA},
  steps? 1..4 {capacitor,
  reactor?, units? 1..8}, contactor?, protection?}; exported `compensationNeed`, `displacementFactor`,
  `powerFactorAfter`, `resonanceOrder`, `stepCurrent`, `capacitorCurrentRatio`. Producer `power-quality-pfc` /
  `pfc`. Criteria (subject = board) `fixed-bank`, `fixed-share`, `step-size|step-count|step-combination|
  capacitor-voltage|harmonic-duty|non-linear-share|configuration|resonance|contactor|protection|inrush|step:<step>`,
  `target:<s>`, `total-power-factor:<s>`, `proposal`; values per scenario `<s>` (network IDs, `measured-peak`,
  `measured-light`) `activePower|reactivePower|displacementFactor|totalPowerFactor|compensationNeed|
  displacementFactorAfter|totalPowerFactorAfter:<s>`, per step `stepOutput|stepCurrent|permissibleCurrent|steps|
  capacitorCurrentRatio:<step>`, `resonanceOrder:<step>@<n>`; conditions `bankType`, `step`, `stepOutput`, `steps`,
  `bankOutput`, `controlLogic`, `measurements`, `networkRun`.
- Tool `power_quality` (write): reads the model, the named network result if any (refused when missing, invalid,
  foreign or stale), the measurement file (refused when invalid or of another board) and the catalog, and prepares one new result
  through `prepareResultChange`; the result copies the network result's inputs plus the board, its subtree and its
  source.
- Photometry (spec REQ-DATA-affb2e6b "Photometry"): pure `parsePhotometry(name, latin1Text)` -> {format ies|ldt,
  standard, identity, symmetry rotational|quadrant|bilateral|bilateral-90|full, cAngles, gammas, candela[c][g] absolute cd,
  absolute, lampFlux|null, luminaireFlux (integrated: 1-degree C steps, 0.5-degree gamma zones), lightOutputRatio,
  declaredLightOutputRatio, inputWatts|null, dimensions m, messages}; `intensityAt(p, C, gamma)` (bilinear, 0 outside
  the gamma range), `integrateFlux`, `lambertianPhotometry` (stand-in for a type with a flux but no file). IES type C
  (TILT=NONE, INCLUDE applied at 0 degrees, a tilt file counts as 1; horizontal ranges 0/90/180/360, 90..270 mirrored
  about C90-C270, partial ranges repeat the last plane, a range ending before 360 is closed with 360 = 0); EULUMDAT
  symmetry 0..4 with any number of lamp sets read field by field (or one block per set, recognised), lamp set 1 used,
  CRI and CCT of set 1 read; CR, LF or CRLF line ends. IES types A and B, broken or missing numbers, a missing
  TILT line, invalid angle ranges or counts, a negative intensity, a distribution without light and an invalid EULUMDAT
  symmetry or lamp set throw `Invalid photometry file <name>: <reason>.`.
- Lighting files: `lighting-project-schema.ts` of the lighting-design plugin (`lightingProjectSchema`, `lightingReportSchema`,
  `lightingRequirementTableSchema` kind `vera-lighting-requirements`, `lightingDir`, `photometryDir`, `lightingLimits`);
  `lighting-files.ts` reads tolerantly (`readProjectDocument`, `readReportDocument`,
  `readRequirementTableDocument` -> {value, assumptions, warnings}: unknown keys ignored, aliases and loose IDs read,
  `LIGHTING_DEFAULTS` reflectances 0.7/0.5/0.2, plane 0.75 m, border 0.5 m, MF 0.8, luminaires at the ceiling, one
  scenario with all luminaires, mm when the room is given in the thousands); `parseLightingProject|Report`,
  `parseRequirementTable`, `listLightingDocuments`, confined `readLightingProject`, `readLightingReport`,
  `readRequirementTable`, `readPhotometryFile` (names with spaces, brackets, `+`, any extension case, sub-folders; on a
  case-sensitive file system a name differing only in case is found with a warning), `hashEvidenceFile` streamed
  (<= 64 MiB), `readTextFile`.
- Lighting engine: pure `analyzeLighting`/`analyzeLightingRun` (result plus layout entries) with
  `lightingRequestSchema` {project?, level?, report?, reportText?, reportFile?, catalog?, scenarios?, layout?,
  select? (true or order codes), requirementTable?, export? "layout", ignored?} and `repairLightingCall` (aliases,
  level synonyms, unknown keys listed as ignored); `LIGHTING_SCALARS` holds the published defaults the project can
  override (eye height 1.2 m, SHR 1.5, 500 lx, LENI 2250/250 h and factors 1, EN 1838 1 lx / 0.5 lx / 0.5 lx / 40:1,
  high risk 10 % or 15 lx and 10:1, route width 2 m). Physics in `lighting-physics.ts`: horizontal, vertical and
  cylindrical illuminance, EN 12464-1 grid p = 0.2 x 5^log10(d) (default; coarsened above 10 000 points), exact
  parallel-rectangle view factors and three-surface flux transfer (computed UF, estimated average, minimum, U0,
  walls, ceiling; inter-reflected part spread evenly), CIE 117 UGR with the Guth position index (initial values,
  background = mean exitance / MF / pi, four default observers mid-wall 0.5 m in at 1.2 m), `regularLayout`, LENI
  quick method (standby 5 kWh/m²a only when a control factor is below 1), route sampling for EN 1838.
  `lighting-report-text.ts` `readReportText` takes plane rows, UGR, MF, plane height, wall zone, room size and
  version from DIALux report text (values not found are "not compared"). Producer `lighting-design` / `lighting`,
  engine `vera-lighting` 2.0.0. Criteria `profile`, `project`, `geometry`, `photometry`, `catalog`, `placement`,
  `load-power` (N x W against the lighting load's activePower, pass within 10 %), `colour-rendering`, `leni`, per
  scenario `estimated-average-illuminance`, `estimated-uniformity`, `estimated-walls`, `estimated-ceiling`,
  `estimated-cylindrical`, `estimated-glare-ugr`, `maintained-illuminance`, `uniformity`, `glare-ugr`, `report`,
  `report-match` (dimming compared), `report-consistency`, and the EN 1838 checks for the emergency profile. Summary
  first: one row per scenario, per candidate luminaire with `select`, per check for emergency.
- Tool `lighting_design` (write): every argument optional (the only, else the first, lighting project is taken); reads the model when
  there is one, the project, photometry, catalog, report record or text, requirement table; ranks catalog luminaires
  through `selectItems`/`findItems` by installed power; MF from the CIE 97 factors when given. Prepares one new
  result through `prepareResultChange` (`model: null` without a model) with `files` [{path, sha256}] of what it read
  (the evidence PDF is checked per run, not tracked); a `load-power` mismatch adds `next: {tool:
  "electrical_model_change", args: {operations}}` (update or add the load), never a model write. `export: "layout"`
  writes `<project>-layout.csv` (positions, rotations) through the approved write instead of a result.

## Invariants

- The motor drives engine derives what the nameplate implies and defaults the rest, each listed as an assumption:
  rated current from P, U, efficiency and cos phi, a star-delta switch-over at 80 % of rated speed, the softstarter
  limit as the lowest multiple (2 to the DOL ratio in 0.5 x In steps) that accelerates the load. Star-delta checks the
  star stage and, as `switchover-current:star-delta`, the DOL current at the switch-over speed; reduced-current starts
  are held to the locked-rotor time scaled by (Ist / I_start)² (star-delta 3 t_locked - 2 t_delta); `motor-voltage`
  (+-10 %) applies to every method; a met acceleration limit passes even without a locked-rotor time; a braking
  resistor is added only when the load does not stop the motor within stopTimeMax. Other absent data still leave the
  dependent values unknown.
  The proposal is the first passing method in the order dol, reversing, star-delta, softstarter, vfd and is conditional
  (unknown) when a simpler method or the assembly is not established. Contactors are checked at their position
  current in the method's utilisation category, drives by continuous and transient current per duty class (never by
  power), derating only from cited per-kelvin or per-100 m factors; protective-device and starter verdicts are copied
  from the protection result. The star-delta scheme feeds KM2 from Q1 (KM1 and KM2 both carry In/sqrt 3), includes
  the timer relay KT1 and emits control connections. Motors are found by id, ref or name. Nothing is configured and
  no safety function is claimed (REQ-FUNC-30561076, REQ-FUNC-31a5706e, REQ-FUNC-179328ee, REQ-FUNC-12507326,
  REQ-FUNC-f19b1719, REQ-FUNC-028689c0). `motor_drives` writes only a new result file (REQ-REL-6bf4730e,
  REQ-FUNC-285949c8).
- A measurement file is read as exported: the header line is found, `;`, tab or `,` detected, decimal commas,
  quoted or padded cells, ISO or local times, `---`/`NaN`/empty cells as missing values, undeclared columns, blank
  lines, repeated or unordered timestamps and kWh/kvarh/kVAh interval energy (converted with the interval) are
  accepted, each with a note; origin, licence and conventions default when absent (REQ-DATA-fec8378b). The PFC engine
  converts declared generator or capacitive-positive data to the load convention, uses an undeclared Q as Q1 with a
  warning and an assumption, defaults frequency (50 Hz), voltage tolerance (10 %), resonance margin (0.1) and harmonic
  threshold (0.5 %) as assumptions, takes the fault level from shortCircuitPower, else the network result, else
  Sn/uk of the source transformer, fails a step only when a network scenario or more than 1 % of measured intervals
  miss the target, judges resonance only from measured orders (unmeasured ones are a note), evaluates at most 64 bank
  states for resonance,
  computes the total power factor only from S, a PF column or (stated approximation) THDi, fails a fixed bank that
  exceeds Q1 in any scenario or interval, evaluates a capacitor/reactor pair from a cited `detuned step` entry or the
  reactor's own detuning (unknown when it states none), uses the measured maximum voltage for the harmonic-duty
  current, never passes a resonance without a fault level, designs no filter and
  switches nothing (REQ-FUNC-936473de, REQ-FUNC-7484dcd8, REQ-FUNC-9ef28234, REQ-FUNC-a7193330, REQ-FUNC-6e83340d,
  REQ-FUNC-5f29d1c6). `power_quality` refuses a stale network result or another board's measurements and writes only a
  new result file (REQ-REL-0f24c593, REQ-FUNC-7c320847).
- The lighting engine labels the preliminary level preliminary and takes a utilisation factor from the project's
  cited table when it fits (nearest reflectance row, table end beyond its k range, mean of heights within 10 %, each
  stated), else computes it by flux transfer. Uniformity, wall, ceiling, cylindrical and UGR values are labelled
  estimates; maintained illuminance, uniformity and glare verdicts stay with a matched engine report. A LOR mismatch,
  a missing catalog item, load, report or file, an unknown scenario or a failed placement give a criterion or a
  message, never a refusal; only the exterior profile is blocked. Standard tables are not shipped: requirements come
  from the project or the user's requirement table, and the few scalar defaults are listed as assumptions. Preliminary
  false only for a matched `origin: engine` record whose evidence sha256 VERA verified (REQ-FUNC-ca72aaff,
  REQ-FUNC-b78b7b15, REQ-FUNC-dafae3f1, REQ-FUNC-e087cb4d, REQ-FUNC-addd6a2f, REQ-FUNC-e86a35c5, REQ-FUNC-50fa2fc0,
  REQ-FUNC-21405311). `lighting_design` refuses only when there is no lighting project, the project document cannot be read or is of another
  kind, or the project has neither a room nor luminaires, and writes only a new result file or the layout CSV
  (REQ-REL-840d2785, REQ-FUNC-98dceeb1). A lighting result is stale only when the model project ID, a load's
  category or activePower, or a file it read changes (`lightingView`, `files`; REQ-FUNC-7f4b0a41).

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Motor drives engine, request, criteria, scheme | plugins/motor-drives/src/motor-drives.ts, spec REQ-DATA-79118f9a | motor-drives.test.ts beside it |
| Motor drives tool | plugins/motor-drives/src/motor-drives-tool.ts, plugins/electrical-model/src/result-change.ts | motor-drives-tool.test.ts beside the tool |
| Measurement file format and reading | plugins/power-quality-pfc/src/power-measurements-schema.ts, measurements.ts, spec REQ-DATA-4dc5e2c7 | measurements.test.ts beside them |
| PFC engine, request, criteria | plugins/power-quality-pfc/src/power-quality.ts, spec REQ-DATA-4dc5e2c7 | power-quality.test.ts beside it |
| PFC tool | plugins/power-quality-pfc/src/power-quality-tool.ts, plugins/electrical-model/src/result-change.ts | power-quality-tool.test.ts beside the tool |
| Photometry reading | plugins/lighting-design/src/photometry.ts, spec REQ-DATA-affb2e6b | photometry.test.ts beside it |
| Lighting files, defaults, report text | plugins/lighting-design/src/lighting-project-schema.ts, lighting-files.ts, plugins/electrical-model/src/lighting-report-text.ts | plugins/lighting-design/src/lighting-files.test.ts |
| Lighting engine, physics, criteria | plugins/lighting-design/src/lighting.ts, plugins/electrical-model/src/lighting-physics.ts | lighting.test.ts, lighting-physics.test.ts, each beside its file |
| Lighting tool | plugins/lighting-design/src/lighting-tool.ts, plugins/electrical-model/src/result-change.ts | lighting-tool.test.ts beside the tool |

## Key behaviors

- REQ-DATA-79118f9a — accept only a strictly valid motor drives request.
- REQ-FUNC-30561076 — five methods against the process function and limits.
- REQ-FUNC-270a3c8e — star-delta eligibility from terminals, connection and voltage.
- REQ-FUNC-31a5706e — starting current, torque and acceleration time in the modelled domain.
- REQ-FUNC-179328ee — simplest feasible method proposed, conditional when not established.
- REQ-FUNC-12507326 — contactors per position and utilisation category, relay, interlock, softstarter derating.
- REQ-FUNC-f19b1719 — drive by current, overload and duty class; braking, EMC, cable from data.
- REQ-FUNC-028689c0 — protection and starter verdicts copied from the protection result.
- REQ-REL-6bf4730e — a missing, invalid or foreign protection result is refused; a stale one is used with a warning; a network result that cannot be used is skipped with a message.
- REQ-FUNC-285949c8 — motor results stored through an approved prepared change, stale with the motors read.
- REQ-TEST-c04129a0 — three load fixtures, cited catalog, preset reference tolerances.
- REQ-DATA-4dc5e2c7 — accept only a strictly valid power quality request.
- REQ-DATA-fec8378b — import a measurement file as an analyser or meter exports it, noting every fix.
- REQ-FUNC-936473de — P, Q1, displacement and total power factor with declared conventions.
- REQ-FUNC-7484dcd8 — compensation need per scenario to the stated target.
- REQ-FUNC-9ef28234 — fixed or automatic bank, steps, control logic, overcompensation criteria.
- REQ-FUNC-a7193330 — capacitor, reactor, contactor and protection only from cited data.
- REQ-FUNC-6e83340d — resonance from the fault level and the measured orders; unmeasured orders are a note.
- REQ-FUNC-5f29d1c6 — Gh/Ssc configuration rule; no filter designed.
- REQ-REL-0f24c593 — a stale or foreign network result or another board's measurements is refused.
- REQ-FUNC-7c320847 — PFC results stored through an approved prepared change, switching nothing.
- REQ-TEST-37973c6e — guide references with preset tolerances, labelled fictional measurement set.
- REQ-DATA-affb2e6b — lighting project, report record, requirement table, request and result format 1.
- REQ-FUNC-21405311 — import IES and EULUMDAT photometry tolerantly.
- REQ-FUNC-ca72aaff — average illuminance with a cited or computed utilisation factor.
- REQ-FUNC-b78b7b15 — direct illuminance component on the calculation grid.
- REQ-FUNC-dafae3f1 — diagnose scale, units, orientation and photometry without blocking.
- REQ-FUNC-e087cb4d — uniformity and glare labelled estimates; engine verdicts kept for verification.
- REQ-FUNC-addd6a2f — verify a scenario against a mapped engine report.
- REQ-FUNC-e86a35c5 — EN 1838 emergency checks; exterior lighting not supported.
- REQ-FUNC-50fa2fc0 — luminaire catalog items checked against the photometry.
- REQ-REL-840d2785 — refuse a lighting run only when there is nothing to calculate.
- REQ-FUNC-98dceeb1 — lighting results stored through a prepared change with snapshots and file hashes.
- REQ-TEST-4eb926f2 — analytic and hand-calculated lighting references.

## Files

- `05_Software/plugins/motor-drives/src/motor-drives.ts` — the motor drives engine and its request schema.
- `05_Software/plugins/motor-drives/src/motor-drives-tool.ts` — the motor_drives write tool.
- `05_Software/plugins/motor-drives/src/motor-drives.test.ts` — hand calculations, ABB example, three loads, assembly, drive.
- `05_Software/plugins/motor-drives/src/motor-drives-tool.test.ts` — prepared result, a stale protection result used with a warning, missing and foreign refusals, plugin manifest.
- `05_Software/tests/fixtures/motor-drives/` — fictional plant M and the cited motor-drives catalog.
- `05_Software/plugins/power-quality-pfc/src/power-measurements-schema.ts` — measurement file format-1 schema, folder and limits.
- `05_Software/plugins/power-quality-pfc/src/measurements.ts` — measurement checks, CSV rows, confined reading.
- `05_Software/plugins/power-quality-pfc/src/power-quality.ts` — the PFC engine and its request schema.
- `05_Software/plugins/power-quality-pfc/src/power-quality-tool.ts` — the power_quality write tool.
- `05_Software/plugins/power-quality-pfc/src/measurements.test.ts` — format, CSV/rows, refusals, fixture reading.
- `05_Software/plugins/power-quality-pfc/src/power-quality.test.ts` — guide examples, conventions, bank, equipment, resonance.
- `05_Software/plugins/power-quality-pfc/src/power-quality-tool.test.ts` — prepared result, stale and board refusals, plugin.
- `05_Software/tests/fixtures/power-quality-pfc/` — fictional plant Q, fictional measurement day, HIPE real excerpt (CC BY 4.0), cited PFC catalog.
- `05_Software/plugins/lighting-design/src/lighting-project-schema.ts` — lighting project and report record format-1 schemas.
- `05_Software/plugins/lighting-design/src/photometry.ts` — IES LM-63 and EULUMDAT reading, intensity, flux.
- `05_Software/plugins/lighting-design/src/lighting-files.ts` — reference checks and confined lighting file reads.
- `05_Software/plugins/lighting-design/src/lighting.ts` — the lighting engine and its request schema.
- `05_Software/plugins/electrical-model/src/lighting-physics.ts` — receivers, grid, flux transfer, UGR, layout, LENI.
- `05_Software/plugins/electrical-model/src/lighting-report-text.ts` — values read from DIALux report text.
- `05_Software/plugins/lighting-design/src/lighting-tool.ts` — the lighting_design write tool.
- `05_Software/plugins/lighting-design/src/photometry.test.ts` — analytic flux, symmetries, scaling, refusals.
- `05_Software/plugins/lighting-design/src/lighting-files.test.ts` — formats, references, confined reads.
- `05_Software/plugins/lighting-design/src/lighting.test.ts` — hand calculations, diagnostics, profiles, catalog, report mapping.
- `05_Software/plugins/electrical-model/src/lighting-physics.test.ts` — view factors, conservation, UGR, LENI, grid by hand.
- `05_Software/plugins/lighting-design/src/lighting-tool.test.ts` — prepared result, file staleness, defaults through the registry, export, plugin.
- `05_Software/tests/fixtures/lighting-design/` — fictional office, hand-written IES/LDT (lamp sets, TILT=INCLUDE, 90..270, 355 degrees,
  symmetry 3, CR-only), fictional report record and catalog.
