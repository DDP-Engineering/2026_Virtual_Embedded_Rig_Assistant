# REQ-DATA-d7e27def — Industrial catalog, format 1, and documented selection

## Behavior

An industrial catalog holds manufacturer data for low-voltage equipment (contactors, protection devices,
motors, drives, PLC and I/O modules, accessories) as one JSON file per catalog in the workbench folder
`electrical-automation-catalogs/`, named `<catalog id>.json`. The engineer writes the files, or imports them with
`industrial_catalog_import` (the ordinary approved file write). VERA reads them tolerantly: what it cannot use is set
aside or defaulted and listed as a warning, and the rest of the catalog stays usable. The plugin `industrial-catalog`
(ecosystem `electrical`) brings the selection skill; the tools `industrial_catalog` (read) and
`industrial_catalog_import` (write) are offered only while that plugin is loaded (`electricalPluginTools`,
REQ-SEC-4dfa2a5b); the import tool, like every write tool, not in read-only sessions.

Separations kept by the format:

- Manufacturer order code versus distributor SKU: an item is identified by its family's manufacturer and
  its `orderCode`; distributor SKUs live only in `distributors` with the time they were captured. A
  distributor's own parameter texts are never catalog parameters.
- Item versus variant: items that differ only in a variant attribute (a coil voltage) share
  `variant.base` and stay separate items with separate parameters.
- Item versus accessory: an accessory is its own item; `accessories` only references it. Its
  parameters are never evaluated for the item that lists it.
- Confirmed versus extracted: a parameter typed and checked against its source is `confirmed`; one
  taken from a PDF or table extraction (every imported value) and not yet checked is `extracted` and never decides a
  firm requirement.
- Value versus unknown: `value: null` is unknown, never zero; an absent parameter is unknown.

The catalog quantity shape is the electrical model's quantity (REQ-DATA-06c0bd54): `{value, unit, basis,
conditions?, source, note?}`, units from the one unit table (`core/src/electrical/units.ts`). Texts (conditions,
attributes, categories, kinds, order codes as a fallback) compare by one normaliser (`core/src/electrical/text.ts`):
case, spacing, dash variants, `-`, `_` and `.` are ignored ("AC-3" = "AC3", "3P" = "3 P").

## Data / interface

### Catalog document

```json
{
  "kind": "vera-industrial-catalog",
  "format": 1,
  "id": "cat-schneider-tesys",
  "version": "2026-11-15.1",
  "title": "...",
  "sources": [Source],
  "families": [Family],
  "items": [Item],
  "coordination": [CoordinationTable]
}
```

- `id`: an electrical ID (`cat-...`); the file name wins when it differs (a warning), unless the file name is not an
  ID. `version`: text, the catalog revision that results cite as `catalog: {id, version}`.
- Source: the model's source (`id`, `kind`, `title`, optional `publisher`, `revision`, `date`, `uri`)
  plus `license` (text: the terms under which the values are held, e.g. "public product page;
  values quoted with citation"). A `uri` must be `https:` or `http:`, without user information and
  without a query or fragment parameter whose name contains `key`, `token`, `secret`, `passw`, `auth`, `sig`,
  `credential`, `session`, `sid`, `jwt`, `bearer` or `cookie`, ignoring case (REQ-SEC-07040413).
- Family: `id`, `manufacturer` (text), `name` (text), `category` (text, e.g. `contactor`,
  `motor-circuit-breaker`, `auxiliary-contact-block`), optional `note`.
- Item: `id`, `family` (a family ID), `orderCode` (1..64 characters, no control characters, unique per
  manufacturer), optional `name`, `variant` {`base`: text, `label`: text},
  `attributes` {key: text|boolean} (<=64), `parameters` [Parameter] (<=256), `accessories`
  [{`item`: item ID, `role`: text, `note`?}] (<=32; never the item itself), `distributors`
  [{`supplier`: text, `sku`: text, `capturedAt`: ISO date-time with offset, `uri`?}] (<=16).
- Parameter: a quantity with required `name` (key), required `source` {`id`: source ID, `page`?: text,
  `table`?: text} and `status` (`confirmed`|`extracted`). Datasheet values are typed with basis `input`; the basis
  is not evaluated by the selection. Conditions are the model's conditions ({`value`, `unit`} or {`text`}). A bound
  in a condition is written as a key ending in `Min` or `Max` (`voltageMax: 440 V` = "at <= 440 V"); a range is both.
  A text condition may list values ("50/60 Hz") or a range ("200-240 V"). A range of the value itself is two
  parameters `<name>Min` and `<name>Max` (a setting range, a coil voltage range).
- CoordinationTable: `id`, `title`, `kind` (text, e.g. "fuse coordination type 2"), `conditions`
  (record of conditions, may be empty), `entries` [{`items`: [item ID] (1..4, distinct), `parameters`
  [Parameter] (1..16, each citing its own source), `note`?}] (1..200).
- Limits: 200 sources, 100 families, 5000 items, 100 coordination tables, file 32 MiB, 50 catalog files
  listed (the listing says how many more exist).
- Units: every unit is in the unit table; a known property name (`ratedCurrent`, `breakingCapacity`,
  ...) takes only units of its dimension; a condition key that is a known property, or is one with `Min`/`Max`
  removed (`voltageMax` -> `voltage`), takes only units of that dimension; other condition units need only be in
  the table. Other spellings of a table unit (`amps`, `kVAr`, `degC`, Greek mu, `mm2`) are read as that unit with a
  warning; an m/M prefix is never re-cased.

### Reading

Only a document that is not JSON, not an object, of another `kind` or another `format` is invalid (listed invalid,
never selected from). Everything else is read and each of these is a warning with its JSON path (at most 200 kept,
the number of others counted):

- an unknown key: ignored;
- a missing source `license`: "terms not stated"; an unknown source `kind`: `other`; a missing `status`:
  `extracted`; a value written as a numeric text: that number; a unit written another way: the table's unit;
- a link with credentials or another scheme (source or distributor): the link is not kept, the rest is;
- a parameter with a unit outside the table or of another dimension, a condition unit that cannot be read, or a
  source that does not exist: that parameter is set aside;
- an entity with a repeated ID, an item with a repeated (manufacturer, orderCode), an item of a missing family,
  an otherwise invalid entity: that entity is set aside; an accessory naming a missing item or itself: ignored;
- a coordination entry naming a missing item, or without a readable parameter: set aside; a table without
  entries left: set aside;
- entries beyond a limit: the first ones are read.

Results of the engines that read a catalog (protection_coordination, motor_drives, power_quality,
lighting_design) open their messages with one line naming the number of warnings and the first three.

### Tool `industrial_catalog` (read)

Every argument is optional. Before the argument check, the call is read the way it was plainly meant (registry
`repair`; each reading is listed back under `assumed`): a view word ("search", "replace") or none (inferred from
the other arguments, else `list`); a catalog name with `.json` or a path; a requirement id in another case or
missing (`r1`...), a parameter name in snake or spaced case (camelCase), an operator alias (`>`, `≥`, `=`, `min`,
`max`, `within` -> `covers`), a value as `"9 A"`, as a number with a `unit` field or without a unit (the dimension's
default unit of a known property), a condition as `"400 V"` or a text, a unit spelled another way.

- `catalog`: a catalog id or file name, matched loosely; without it the only valid catalog, or of several the first
  that holds what the request names (assumption). With no catalog the answer says how to get one.
- `{view: "list"}` -> `{path, catalogs: [{file, id?, version?, title?, sha256?, families?, items?, tables?,
  warnings?, valid, problem?}], more?, note?}`.
- `{view: "items", orderCode?, sku?, family?, category?, parameters?, offset?}` -> items with family, manufacturer,
  variant, attributes, accessories (with order codes), `usedBy` (the items that list it as accessory), distributors
  and parameters citing a source id with page or table; `match` says `order-code`, `distributor-sku` or their
  `-normalized` form (no exact match; case, spacing and dashes ignored). Given both `orderCode` and `sku`, both
  matches are listed. An order code found as nothing says to try `sku`, and the reverse.
- `{view: "select", family?, category?, conditions?, requirements?, detail?, offset?}` -> Selection. Without
  requirements it lists the items. `conditions` apply to every requirement; a requirement's own win.
- `{view: "coordination", items (IDs or order codes, 1..4), conditions?}` -> Coordination.
- `{view: "partners", items: [one], conditions?}` -> every coordination entry naming the item, with its partner
  items (order codes), `applies` and the reason when it does not.
- `{view: "equivalent", orderCode | items: [one], conditions?, parameters?, family?, category?}` -> a Selection
  over the other items of the reference's category with requirements derived from the reference's confirmed values
  (each at the given conditions, else under each condition set it is cited for): at least for ratings and
  capacities, at most for losses and lower limits (`powerLossPerPole`, `settingCurrentMin`, ...), equal for
  `controlVoltage`, `frequency`, `tuningFactor`, `magneticTripMultiple`, `poles`; trip points and component values
  (`magneticTripCurrent`, `tripTime*`, `inductance`, `capacitance`) are not compared. At most 32 requirements.
- `{view: "check", offset?}` -> all warnings (paged) and the coverage per category: items, per parameter the items
  with a confirmed, only extracted or only null value, and the vocabulary parameters some items lack with the engine
  that reads them.

A family or category that matches nothing (after the normaliser and a plural `s`) gives an empty answer with a
`note` and the families or categories on offer; a resolved one is listed under `assumed` when it was written
otherwise.

Defaults (tool layer only; `selectItems` and `coordinationFor` stay as specified below):

- Voltage: a numeric requirement on a parameter some value of which names a voltage stem, without a voltage in the
  request, takes the rated voltage of the model's first `source` object, else 400 V (IEC 60038), listed under
  `assumed`.
- Utilisation category: a `ratedCurrent` or `ratedPower` requirement without one, where values are stated for
  AC-3, takes AC-3 (listed).
- Coordination and partners: a table condition the request leaves out takes the default voltage (voltage stems) or
  the table's own text (text conditions), listed.
- Silent values: in the tool, a value that names none of a requested condition stem is taken to meet it and the
  criterion lists that stem under `unevaluated` - except `ambientTemperature` and `altitude`, where such a value stays
  unknown (`silentOn`): a rating silent on them holds at the datasheet's reference conditions.
- Higher cited voltage: a criterion on a breaking capacity, service breaking capacity ratio, enhanced breaking
  capacity or let-through energy that is unknown for its conditions at voltage U is evaluated at the next higher
  voltage that parameter is cited at (`voltagesAbove`, the rule protection_coordination uses), with a note "held at U
  from the value cited at V" and an assumption.
- Derating: a `>=` criterion with an ambient or altitude condition that is unknown for its conditions is evaluated
  on the rating derated by the item's cited `ambientDeratingPerKelvin` / `altitudeDeratingPer100m` above their
  `Min` bounds (`deratedValue`, the rule motor_drives uses), with a note and an assumption.

Output size: every answer is built to fit the session's tool result size (`toolResultChars`, 85 % of it): a
summary first (`counts`, `summary.eligible` order codes up to 40, `summary.unknownReasons`), `assumed`, the
catalog's `warnings` (total and first five), the applied `requirements`, each source once under `sources`, then as
many items as fit, `offset`, `total` and, when more exist, `next` (the offset of the next page) and `more`. An
eliminated item lists only its failing criteria; `detail: "full"` gives the engine's full criteria. The registry
never needs to cut an answer, so `next` reaches every item.

### Selection algorithm (`selectItems`)

For each item of the catalog (after `family`/`category` filters and `exclude`; accessories are items of their own
family and are evaluated only when their family is selected):

1. For each requirement, collect the item's parameters of that name with a value (`null` counts as absent; for
   `covers` also `<name>Min` and `<name>Max`). None -> a number in the attribute of that name ("3P") is read and
   decides with the note "read from the attribute ..., not a cited value"; otherwise `unknown`, reason `absent`. A
   `{text}` requirement reads the item attribute of that name and compares by the normaliser, or as numbers when the
   requirement is a bare number ("3" = "3P"); without such an attribute, a text naming a quantity ("230 V") on a
   cited parameter is evaluated as that number. Its operator is always `==`.
2. A requirement unit outside the table, of another dimension than a known property, or values only in units of
   another dimension -> `unknown`, reason `unit`, with a note; values of another dimension than the requirement are
   ignored when values of its dimension exist. Requirement units written another way are read as the table's.
3. Keep values whose conditions cover the requested conditions: requested conditions are grouped by stem
   (`voltage`, `voltageMin`, `voltageMax` -> one value or range). A requested value or range is met by a parameter
   condition `c` (equal number after unit scaling; one of the numbers of a text such as "50/60 Hz"; a text range
   containing it), by `cMin` (requested lower end >= bound) and/or `cMax` (requested upper end <= bound); a requested
   text is met by an equal text (normaliser); a requested text naming a quantity ("400 V") is a number. A requested
   stem the value does not name fails, unless the request lists it in `unstated` (then it is listed under
   `unevaluated`). A parameter condition the request does not name is reported with the evidence but does not
   exclude the value. None left -> `unknown`, reason `conditions`, with the condition sets available and `silentOn`
   (the requested stems no value names).
4. Of those, only `confirmed` values decide. None -> `unknown`, reason `unconfirmed`, with the most conservative
   extracted value as evidence.
5. With several deciding values the most conservative one counts (the smallest for `>=`, the largest for `<=`; for
   `==` all must be equal). `covers`: an equal `<name>` value passes; otherwise the largest `<name>Min` and the
   smallest `<name>Max` must enclose the value (only one end cited -> `unknown`, reason `absent`); `measured` is
   `{min, max, unit}`. Compare after scaling both to the dimension's base unit.
6. Verdict `pass` or `fail`, with `measured` (the deciding value) and `limit` (the requirement). Extracted values
   under the same conditions that would decide otherwise are listed under `conflicts` with a note; they never
   decide.

Outcome per item: `eliminated` when any requirement fails, else `unknown` when any is unknown, else
`eligible`. Order: eligible, unknown, eliminated; then by `orderCode`, then by item ID. Price, stock and
name similarity are never used and are not equivalence. A repeated requirement id gets a suffix (`-2`).

Selection output of the engine: `{catalog: {id, version, sha256, path}, requirements, counts {eligible, unknown,
eliminated}, items: [{id, orderCode, manufacturer, family, category, name?, variant?, outcome, criteria:
[{requirement, verdict, reason?, measured?, limit, available?, silentOn?, unevaluated?, conflicts?, note?,
evidence?: {value, unit, conditions?, status, source: {id, kind, title, publisher?, revision?, date?, uri?,
license, page?, table?}}}], accessories, usedBy?, distributors}], commercial}`. Identical input gives identical
output (REQ-REL-6546e9a4).

### Coordination lookup

Entries of every table whose `items` set equals the requested set are `applicable` when the requested
conditions satisfy the table's conditions with the rules of step 3, and every table condition stem is
named in the request; otherwise `not-applicable` with reason `conditions` (named) or `missing-condition`.
Entries naming any of the requested items with another set are listed as `not-applicable`, reason
`other-products`; entries naming none of them are not listed. An applicable entry lists under `unevaluated`
the requested condition stems its table does not name: it states nothing about them. Each returned entry carries its
parameters with their sources (page/table) and the catalog id, version and SHA-256.

### Shared rules (`catalog.ts`)

- `voltagesAbove(item, names, u)`: u, then the higher voltages (exact `voltage` or `voltageMin`) the named
  parameters are cited at, ascending. Used by protection_coordination (breaking capacity, let-through energy) and the
  tool.
- `deratedValue(catalog, stamp, item, name, unit, wanted, {ambientTemperature °C, altitude m})`: the most
  conservative rating covering `wanted` and the panel conditions; else the rating at the start of the worst cited
  derating band times `1 - rate x (actual - from)` (per K; per 100 m), each step returned. Used by motor_drives and
  the tool.
- `pickValue`, `partnersFor`, `catalogCoverage`, `equivalentRequirements`, `resolveFamily`, `resolveCategory`,
  `parseQuantityText`.

### Vocabulary

Per category, the parameters an engine reads (`categoryParameters`; units from `knownProperties`): contactor
(`ratedCurrent`, `ratedPower`, `controlVoltage`, `ratedVoltage`: motor_drives), motor-circuit-breaker
(`settingCurrentMin/Max`, `magneticTripCurrent`, `ultimateBreakingCapacity`, `ratedVoltage`), miniature-circuit-
breaker, fuse-link, overload-relay, softstarter, variable-speed-drive, residual-current-device, capacitor,
detuned-reactor, capacitor-contactor, surge-protective-device (`protectionLevel`, `maxContinuousVoltage`,
`nominalDischargeCurrent`, `maxDischargeCurrent`), terminal (`conductorCrossSectionMin/Max`), enclosure
(`heatDissipation`), plc-io-module (`channels`, `inputVoltage`), luminaire, battery (`nominalVoltage`, `ratedCapacity` in Ah,
`dischargePower` per block with conditions `duration`, `endVoltagePerCell` and `temperature`, `maxDischargeCurrent`:
battery-ups-sizing). The skill file `catalog-format.md` lists
them with units.

### Tool `industrial_catalog_import` (write)

Prepares ONE file `electrical-automation-catalogs/<id>.json` through the write flow (approval, before hash, write
queue) and never replaces another catalog: when `<id>.json` exists, the next free `<id>-2.json`... is taken (a note).

- `{path}`: a CSV (separator `,` `;` or tab, quotes, BOM), XLSX or ODS table (`sheet`, else the first sheet with an
  order code header). The header row is the first with an order code column (order code, order number, part number,
  article number, catalog number, reference, MPN); none -> refused with that reason. Columns: manufacturer, family
  (series, range), category, name (description), variant, variant base, source (a URL becomes a datasheet source with
  that link; other text a titled source), page, table, supplier and SKU (one distributor captured at import time),
  status (not read); `name [unit] {cond=value, cond<=value, ...}` a parameter (`<=`/`>=` give `Max`/`Min`); a column
  named like a known property without a unit a parameter in the unit written in the cell, else the dimension's
  default; any other column an attribute (yes/no -> boolean). Cells: a number, a number with a unit, a decimal
  comma, `a/b` (two values), `a-b` (`<name>Min`, `<name>Max`); empty, `-`, `n/a` skipped; a non-number in a parameter
  column becomes an attribute (note). A row without an order code is skipped; a repeated (manufacturer, order code)
  keeps the first row. Defaults (each a note): manufacturer "unknown manufacturer", category "unspecified", family
  "<manufacturer> <category>", licence "Terms not stated in the imported table; check them before sharing the
  catalog.", version "<date>.1", title "<file> (imported)", id `cat-<file name>`. Every value is `extracted`, basis
  `input`; the table itself is a source of kind `other`.
- `{starter: true}` (or no path): the JSON block of the skill file `industrial-selection/starter-catalog.md`, read
  through the skill catalog, written as `cat-vera-starter` (or `catalog`).
- `{confirm: <catalog>, source?}`: every `extracted` parameter of the catalog (of that source only) becomes
  `confirmed`, the file rewritten (2-space JSON); none -> refused "nothing to confirm".

The result: `{path, sha256, bytes, catalog: {id, version}, items, families, notes?, next}`.

### Starter catalog

`plugins/industrial-catalog/skills/industrial-selection/starter-catalog.md` (a Markdown file, so the plugin stays
skills and documentation only and installs without a review), catalog `cat-vera-starter` in its JSON block: the items of the test fixtures
(industrial-catalog, protection-coordination, motor-drives, power-quality-pfc) with only the parameters cited from
public manufacturer product pages (se.com `/product/`, eaton.com `skuPage`), their sources and licence terms;
guide-wiki and FAQ citations and distributor entries are left out, except the class 10A tripping band of LRD21
(Schneider FAQ FA22893, its tripping class table) so the overload relay is checked against the start. Each
LC1D contactor that LAD9V2 lists as compatible names it as its `mechanical-interlock` accessory. It reads without a warning and is under the
256 KiB skill file limit.

## Examples

- Requirement `{id: "ie", parameter: "ratedCurrent", op: ">=", value: {value: 9, unit: "A"}, conditions:
  {utilisationCategory: {text: "AC-3"}, voltage: {value: 400, unit: "V"}}}` passes LC1D09P7 (9 A, at
  AC-3, voltageMax 440 V, ambientTemperatureMax 60 °C); so do `AC3`, `ac 3` and a requested range 380..415 V.
- `{parameter: "ultimateBreakingCapacity", ...}` on a contactor -> unknown, reason absent.
- Through the tool, `ultimateBreakingCapacity >= 20 kA` without a voltage is evaluated at 400 V (all GV2ME
  eligible), at 380 V held from the 400..415 V value.
- `settingCurrent covers 8.5 A` passes GV2ME14 (6..10 A) and eliminates GV2ME10 (4..6.3 A).
- Coordination for [LC1D09P7] at `voltage: 400 V`, `circuit: power` -> type 2 entry `fuseRating` 20 A (gG);
  for [LC1D12P7] the LC1D09P7 entry is not returned; at 1000 V -> not-applicable, reason conditions; without
  `voltage` -> not-applicable, reason missing-condition (`voltageMax`) in the engine, 400 V assumed in the tool.

## Acceptance

The focused tests named by the requirements of TASK-15cb5dad and the 0.2.0 tests (`catalog-rules.test.ts`,
`catalog-tool-flow.test.ts`, `catalog-import.test.ts`) pass on Windows and Linux (WSL2).

## Assumptions and open decisions

- Product web pages without a document revision are cited with the capture date as `revision`
  (OBSERVED: se.com UK pages show no revision).
- Manufacturer coordination tables that are licensed (vendor selection guides) are not in the fixture;
  the fixture uses the per-product fuse coordination values published on each product page.
- BMEcat and ETIM files are not imported: their feature mapping per class is not cheap; a table exported to CSV or
  XLSX is.
- Equivalents are searched within one catalog.
