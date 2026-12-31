# Electrical project model

## Routing

Select for the electrical project model, `electrical-automation-model.json`, `electrical-automation-results/`,
`electrical_model`, `electrical_model_change`, quantities with units and basis, entity IDs versus visible
references (M1, QF1), relation rules, result freshness/stale results, explicit-mapping imports and the
industrial catalog: `electrical-automation-catalogs/<id>.json`, the
`industrial_catalog` tool, order codes versus distributor SKUs, firm-requirement selection and coordination
lookups (spec .agentic/specs/REQ-DATA-d7e27def.md, 05_Software/plugins/industrial-catalog/src/catalog.ts and catalog-tool.ts), and the
gating of the tools by their plugins' tool modules (`tools` and `requires` in plugin.yaml, `loadPluginTools`). Start at
05_Software/plugins/electrical-model/src/ (model.ts, tools.ts, electrical-model-schema.ts), with spec
.agentic/specs/REQ-DATA-06c0bd54.md. Tests: `*.test.ts` in the same folder (sessions and gating in
electrical-model.test.ts) and in 05_Software/plugins/industrial-catalog/src/,
05_Software/src/libraries/core/src/plugins/tool-modules.test.ts. The radial LV network engine and the
LV protection engine belong to [network and protection engines](electrical-model-network-protection.md); the motor drives, power factor correction and lighting engines belong to
[drives, PFC and lighting engines](electrical-model-drives-pfc-lighting.md). The write flow itself
(commitChange, WriteQueue) belongs to [file tools](file-tools.md); plugin packages and their helpers belong to
[plugins](plugins.md) and [official plugins](official-plugins-electrical.md).

## Purpose and boundaries

First-party foundation of the electrical and automation plugins (PWR, CAD, PLC, IND): one project model per
workbench, its units, its relation graph, provenance and the result contract, and the industrial catalog files and
their selection. The
workbench owns the model file; VERA reads it strictly and writes it only through `electrical_model_change`, a
prepared change on the shared write flow. Plugin helpers read the model and write results into their own run
folders; VERA derives result freshness from the results' input snapshots and stores no second copy. A network result
is compared only on what the network calculation reads (`networkView`: no `rcdTypes`, of a protection object only its
rated current, curve and category; `lightingView`: of the model project its ID, of a load its category and
activePower); a tool that builds on it copies the model's entities (`withCurrentInputs`), so its own result is
current. A result may record `files` [{path, sha256}] it read; a changed or missing file makes it stale. A result
that read no model has `model: null` and no inputs (lighting only). The
calculation engines that read the model and store results have their own pages (see Routing).

## Public interface

Agent input entrypoints capture toolPathGuard(ctx) and retain it across catalog/cable/measurement/lighting/photometry/evidence and import reads; model/result storage keeps its confined guard. Identifier selectors remain identifiers, and canonical aliases outside the workbench require Bypass. They refuse application data even when nested inside the workbench, before parsing bytes. Result listings resolve each child through the guard. Internal host callers retain default exclusions of none; stored result/model locations stay workbench-owned. Focused boundary proof is 05_Software/plugins/electrical-model/src/app-data-inputs.test.ts and the valid protected cable-table case in 05_Software/plugins/electrical-network/src/network-tool.test.ts.

- Schemas (`electrical-model-schema.ts` of the plugin): zod schemas `electricalModelSchema` (kind `vera-electrical-model`, format 1) and
  `electricalResultSchema` (kind `vera-electrical-result`, format 1), the fixed paths `electricalModelPath`,
  `electricalResultsDir`, `electricalResultFile`, the object/relation/basis/status/verdict lists,
  `electricalIdPrefixes` and `electricalLimits`.
- Pure services of the electrical-model plugin: `checkModel`/`parseModel` (problems `{path, message}`, at most 20, thrown as
  `Invalid <label>:` lines), `serializeModel` (canonical bytes), `canonicalJson`/`entityHash`, `modelEntities`,
  `modelIssues` (`unfed`, `unprotected`), `relationRules`; `unitDimensions`, `knownProperties`, `unitProblem`;
  `applyOperations` with `electricalOperationSchema`; `checkResult`, `resultFreshness`.
- Access port: `readModelFile(root)` and `listResults(root, model)`, both confined to the workbench with
  PathGuard (8 MiB model, 4 MiB result, 100 newest run folders).
- Tool `electrical_model` (read) {view summary|objects|relations|results|report, type?, ids? <=100, offset?, runId?}: summary
  {exists, path, sha256, project, sources, objects, counts, relations, issues <=100}; objects <=100 per page with
  each object's `sha256`; relations <=200 per page touching `ids`; results with freshness current/stale (changed,
  removed) or invalid (problem); report {runId} renders one stored result (see
  [network and protection engines](electrical-model-network-protection.md)). A missing model gives `{exists: false}`.
- Tool `electrical_model_change` (write) {operations 1..200: set-project, add-source, remove-source, add-object,
  update-object, remove-object, add-relation, remove-relation, import {path, mapping}}: the whole new model is
  validated, serialized canonically and prepared as a FileChangeRequest (tool `electrical_model_change`, path,
  before/after SHA-256, diff cut to 2000 lines); applying is `commitChange`. Result {path, sha256, bytes, ids}.
- Industrial catalog (spec REQ-DATA-d7e27def): `industrialCatalogSchema` of the industrial-catalog plugin (kind `vera-industrial-catalog`,
  format 1), `industrialCatalogDir` (`electrical-automation-catalogs`), `industrialCatalogLimits`,
  `catalogRequirementSchema` (ops >=, <=, ==, covers over `xMin`/`xMax` pairs). Its pure services
  `checkCatalog`/`parseCatalog` (tolerant: unknown keys ignored, unit spellings read, a broken item or
  parameter set aside with a warning, a link that is not http(s) dropped with a warning; the file name wins over the
  catalog id), shared text normaliser `text.ts` of the electrical-model plugin (AC3 = AC-3, "3 P" = 3P; used by catalog, protection,
  motor and power quality), `voltagesAbove` (a value cited at a higher voltage of the pair holds below) and `deratedValue` (ambient and
  altitude derating; both shared by the catalog tool, protection and motor drives), `findItems`
  (match `order-code` or `distributor-sku`), `selectItems` (eligible/unknown/eliminated, reasons absent,
  conditions, unconfirmed; cited evidence; stamp {id, version, sha256, path}), `coordinationFor`
  (applicable with `unevaluated` request conditions; notApplicable with other-products, conditions,
  missing-condition); `toBaseUnit` in units.ts; a unit of another dimension is the unknown reason `unit` (every
  consumer's `why()` knows it). Limits 5000 items, 32 MiB per file.
  Access: `readCatalogFile(root, id)`, `listCatalogs(root)` (<=50 files listed and the count beyond, PathGuard).
  The `check` view's vocabulary (`categoryParameters`) also names `plc-cpu`, `plc-io-module` and `plc-power-supply`,
  read by the plc-engineering plugin's `plc-tool`; the unit table has a memory dimension (B, kB, MB) for
  `programMemory`.
- Tool `industrial_catalog` (read) {view list|items|select|coordination|check|partners|equivalent, every argument
  optional}: a registry `repair` hook reads sloppy calls (view inferred, camelCase names, operator aliases, "9 A",
  unit aliases, order codes for items, the only catalog) and lists each reading under `assumed`. Defaults live in
  the tool layer, never in `selectItems` (consumers want the most conservative value): voltage from the model
  source's rated voltage, else 400 V; AC-3 for a contactor current or power; a coordination table's conditions.
  Answers are paged by size (85 % of the session result limit) with the summary first, each source listed once,
  eliminated items with their failing criteria only (`detail: "full"` for every criterion), and a `next` that
  reaches every item. `check` gives warnings and coverage per category; `partners` the coordination entries and
  accessories (`usedBy`) of an item; `equivalent` the items of the same catalog that meet a reference's confirmed
  values. Files only: no network, no credential store.
- Tool `industrial_catalog_import` (write, approval, gated to industrial-catalog, not in read-only sessions;
  05_Software/plugins/industrial-catalog/src/catalog-import.ts): a CSV, XLSX or ODS table in the header convention `name [unit] {conditions}`
  (`knowledge/office.ts` `spreadsheetRows`, no new dependency), or the starter catalog that the industrial-selection
  skill ships as `starter-catalog.md` (a JSON block, read through the skill loader), into a new catalog file (`cat-x-2` instead of replacing one); imported values are
  `extracted`; `confirm` marks a catalog's extracted values (or one source's) confirmed. BMEcat/ETIM not built.
- Result format 1 has an optional strict `assemblies` list (<= 16; per assembly motor, circuit, method, conditional,
  devices <= 16 {tag, role, item|null, orderCode|null, setting?}, connections <= 32 {from, to, kind power|control},
  interlocks <= 8 {kind mechanical|electrical|sequence, devices, note}); `renderResultReport` lists them.
- Tool gating: a tool is offered while the tool module of the plugin whose plugin.yaml lists it in `tools.names` is
  loaded, together with every plugin that this plugin `requires` (`electrical_model`, `electrical_model_change` ->
  electrical-model; `industrial_catalog`, `industrial_catalog_import` -> industrial-catalog; `electrical_network` ->
  electrical-network; `protection_coordination` -> protection-coordination; `motor_drives` -> motor-drives;
  `power_quality` -> power-quality-pfc; `lighting_design` -> lighting-design). `loadPluginTools` loads the modules and
  `SessionHost.pluginTools` carries the tools, in the desktop and in the headless CLI.

## Invariants

- Strict format 1 with no defaults, repairs or migrations: an unknown key, another kind or format, a missing
  `value` key, an unknown unit or a unit of another dimension on a known property makes the document invalid and
  nothing is read or written (REQ-DATA-06c0bd54, REQ-DATA-9d50631c).
- `value: null` is unknown and stays null; it is never read as zero (REQ-DATA-006f36b5).
- One ID namespace (project, sources, objects, relations); a visible `ref` is unique and never equals an ID;
  relations name object IDs only (REQ-DATA-183b71d2, REQ-DATA-05117b78).
- Relation endpoint types and cardinalities follow `relationRules`; no self-relation, no repeated relation, no
  feeds cycle (REQ-DATA-b75d05b0). Missing feeds or protection are issues, never refusals.
- A valid canonical file round-trips byte for byte (REQ-FUNC-11cf80d0).
- A result is stale exactly when an input snapshot's canonical hash differs from the current entity or the entity
  is gone; an invalid result is never listed as current (REQ-FUNC-7f4b0a41, REQ-DATA-8b66f751).
- The model is written only inside the write queue with the before-hash recheck: a file changed after preparation
  is a conflict and stays as it is; read-only sessions never get the change tool (REQ-REL-cc710d50,
  REQ-SEC-4dfa2a5b).
- An industrial catalog is read tolerantly: what cannot be used is set aside with a warning, a file that is not a
  catalog at all is listed invalid, the others stay usable, and every engine that reads a catalog adds one line
  about its warnings to its result (REQ-DATA-d7e27def, REQ-REL-003c3adc). A link that is not http(s) is
  dropped with a warning; an http(s) link is kept as written, with any user information, query or fragment
  (REQ-SEC-07040413).
- A selection decides only on confirmed values whose conditions cover the requested conditions (`xMin`/`xMax`
  bounds, unit-scaled); the most conservative value counts; absent, off-condition or extracted values are unknown,
  never pass or zero; order is eligible, unknown, eliminated, then order code - never price or name
  (REQ-FUNC-742db7ea, REQ-DATA-fd465e9f, REQ-REL-6546e9a4). Accessories are separate items, never evaluated for the
  item that lists them; a distributor SKU never matches an order code (REQ-DATA-b3d86b99).
- A coordination entry applies only to exactly its item set and only when the request names and satisfies every
  table condition (REQ-FUNC-ca8c6870).
- An import merges only through a mapping naming every imported ID as new or an existing entity of the same kind
  and type; anything else refuses the whole change (REQ-FUNC-784f108f).

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Model fields, limits, result fields | 05_Software/plugins/electrical-model/src/electrical-model-schema.ts, spec | model.test.ts, results.test.ts beside it |
| Units or known properties | 05_Software/plugins/electrical-model/src/units.ts | model.test.ts beside it (units) |
| Relation types or cardinalities | `relationRules` in 05_Software/plugins/electrical-model/src/model.ts | model.test.ts beside it (relation rules) |
| Operations or import mapping | 05_Software/plugins/electrical-model/src/edit.ts | tools.test.ts beside it |
| Views, freshness listing, write preparation | 05_Software/plugins/electrical-model/src/tools.ts, results.ts | tools.test.ts beside them |
| Catalog format, selection, coordination | 05_Software/plugins/industrial-catalog/src/industrial-catalog-schema.ts, catalog.ts, spec REQ-DATA-d7e27def | catalog.test.ts beside them |
| Catalog files and the industrial_catalog tool | 05_Software/plugins/industrial-catalog/src/catalog-tool.ts | catalog-tool.test.ts, catalog-tool-flow.test.ts beside it |
| Catalog import from tables or the starter catalog | 05_Software/plugins/industrial-catalog/src/catalog-import.ts | catalog-import.test.ts beside it |
| Text normalising, voltage and derating rules | 05_Software/plugins/electrical-model/src/text.ts, 05_Software/plugins/industrial-catalog/src/catalog.ts | 05_Software/plugins/electrical-model/src/catalog-rules.test.ts |
| Result assemblies | 05_Software/plugins/electrical-model/src/electrical-model-schema.ts, results.ts, report.ts | 05_Software/plugins/motor-drives/src/motor-drives.test.ts |
| Offering the tools | `tools` and `requires` in the plugin's plugin.yaml, core plugins/tool-modules.ts, sessions/service.ts (`pluginTools`), desktop main/sessions.ts, cli session-host.ts | 05_Software/plugins/electrical-model/src/electrical-model.test.ts, core plugins/tool-modules.test.ts |

## Key behaviors

- REQ-DATA-06c0bd54 — accept only a strictly valid format-1 electrical model.
- REQ-DATA-183b71d2 — refuse duplicate IDs and references that repeat or equal an ID.
- REQ-DATA-05117b78 — refuse relations and citations to missing entities.
- REQ-DATA-b75d05b0 — refuse relations that break endpoint types, cardinalities or a radial feed.
- REQ-DATA-006f36b5 — keep an unknown quantity unknown and never zero.
- REQ-DATA-9d50631c — refuse unknown units and units of another dimension.
- REQ-DATA-a0153105 — charge in Ah or mAh (battery capacities) and the `battery` catalog vocabulary that
  battery-ups-sizing reads (catalog-rules.test.ts).
- REQ-FUNC-11cf80d0 — write the model in one canonical form that round-trips.
- REQ-DATA-8b66f751 — accept only strictly valid format-1 results.
- REQ-FUNC-7f4b0a41 — mark exactly the results whose input entities or files changed as stale.
- REQ-FUNC-4437aa41 — read the model through finite views.
- REQ-FUNC-46374a53 — change the model through an approved prepared change.
- REQ-REL-cc710d50 — refuse a change when the file changed after preparation.
- REQ-SEC-4dfa2a5b — offer each tool only while its plugin's tool module and required plugins are loaded; never a write tool in read-only.
- REQ-FUNC-784f108f — import an exchange file only through an explicit mapping.
- REQ-TEST-033d495e — two-pump panel fixture.
- REQ-DATA-d7e27def — read an industrial catalog tolerantly and set aside only what cannot be used.
- REQ-DATA-b3d86b99 — keep order code, variant, accessories and distributor SKUs apart.
- REQ-FUNC-742db7ea — eliminate catalog items that fail a firm requirement with the reason.
- REQ-DATA-fd465e9f — mark an absent, unconfirmed or off-condition catalog value unknown.
- REQ-FUNC-b2ae3ed9 — carry the catalog revision and value sources in each selection.
- REQ-FUNC-ca8c6870 — apply a coordination table only to its exact products and conditions.
- REQ-SEC-07040413 — keep only http(s) catalog source links, as written; files only.
- REQ-REL-003c3adc — list unreadable catalogs and read warnings without stopping the others.
- REQ-REL-6546e9a4 — return the same selection for the same catalog and request.
- REQ-TEST-647c2266 — two real Schneider Electric families typed from cited public pages.
- REQ-UX-d32cc9db — electrical tool descriptions in the workbench Plugins section (en/ro/de/fr).
- REQ-DATA-e3d5c15f — strict assemblies in the result and the report.

## Files

- `05_Software/plugins/electrical-model/src/electrical-model-schema.ts` — format-1 schemas, names and limits.
- `05_Software/plugins/electrical-model/src/units.ts` — the unit table and known properties.
- `05_Software/plugins/electrical-model/src/model.ts` — validation, issues, canonical form, hashes.
- `05_Software/plugins/electrical-model/src/edit.ts` — operations and the explicit-mapping import.
- `05_Software/plugins/electrical-model/src/results.ts` — result checks and derived freshness.
- `05_Software/plugins/electrical-model/src/tools.ts` — access port and both tools.
- `05_Software/tests/fixtures/electrical-model/two-pump-panel.json` — fictional two-pump panel model.
- `05_Software/plugins/industrial-catalog/src/industrial-catalog-schema.ts` — catalog format-1 schema, folder, limits, requirement schema.
- `05_Software/plugins/industrial-catalog/src/catalog.ts` — catalog checks, lookup, selection, coordination.
- `05_Software/plugins/industrial-catalog/src/catalog-tool.ts` — catalog files and the industrial_catalog tool.
- `05_Software/plugins/industrial-catalog/src/catalog-import.ts` — the industrial_catalog_import tool.
- `05_Software/plugins/electrical-model/src/text.ts` — the shared text normaliser of the electrical engines.
- `05_Software/tests/fixtures/industrial-catalog/cat-schneider-tesys.json` — two Schneider families from cited se.com pages.
- `05_Software/plugins/industrial-catalog/src/catalog.test.ts` — format, links, SKU/variant/accessory, selection, coordination.
- `05_Software/plugins/industrial-catalog/src/catalog-tool.test.ts` — listing, broken files, tool views, plugin ecosystem.
- `05_Software/plugins/electrical-model/src/model.test.ts` — format, IDs, relations, units, unknowns, round trip, fixture.
- `05_Software/plugins/electrical-model/src/results.test.ts` — result format and freshness.
- `05_Software/plugins/electrical-model/src/tools.test.ts` — views, prepared change, conflicts, import.
- `05_Software/plugins/electrical-model/src/electrical-model.test.ts` — approval, auto-edit, read-only, gating.
