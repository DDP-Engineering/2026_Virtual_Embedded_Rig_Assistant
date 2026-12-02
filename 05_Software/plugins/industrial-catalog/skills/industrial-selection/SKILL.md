---
name: industrial-selection
description: Select low-voltage equipment on manufacturer evidence - get a catalog (import a CSV/XLSX table or the starter catalog), select from it with industrial_catalog on firm requirements, explain eliminations, unknowns and assumptions, check coordination, partners and equivalents for the exact products, and propose the choice with its sources. Use when asked to choose, compare, replace or check a contactor, motor circuit breaker, fuse, overload relay, RCD, surge protector, softstarter, drive, PLC or I/O module or an accessory, or to build or check an industrial catalog.
---

The host tool `industrial_catalog` reads the catalogs in `electrical-automation-catalogs/`;
`industrial_catalog_import` writes a new one after approval. Neither looks anything up live, orders or changes a
schematic. Live supplier offers come from `parts_search` (parts-search plugin) and are commercial information only.

## 1. Have a catalog

`industrial_catalog {"view": "list"}` lists the catalogs. With none:

- `industrial_catalog_import {"starter": true}` writes the starter catalog: TeSys D contactors, GV2ME breakers,
  LRD relay, Acti9 iC60N, Bussmann C10G fuses, Altistart 22, Altivar 930 and VarPlus PFC parts, values typed from
  public product pages with their source and licence terms. It is a sample, not a range.
- `industrial_catalog_import {"path": "<table>.csv|xlsx|ods", "manufacturer": "...", "category": "..."}` imports a
  table in the header convention of [catalog-format.md](catalog-format.md) (load it with
  `load_skill {"name": "industrial-selection", "file": "catalog-format.md"}`). Imported values are `extracted`: they
  never decide until the user has checked them against the source and you ran
  `industrial_catalog_import {"confirm": "<catalog id>", "source": "<source id>"}`.
- Writing the JSON by hand also works; catalog-format.md has the format and the parameter names per device class.

The starter catalog holds no PLC CPUs, I/O modules or power supplies. When no catalog holds a category the request
needs, say so first. If you then propose parts from manufacturer pages, cite each value's page and offer to record
them as a catalog with `extracted` values (catalog-format.md), which the user confirms against the source; plc-tool
`design` selects only on confirmed values.

`industrial_catalog {"view": "check"}` shows what a catalog read with a warning (an unknown key, a unit of another
dimension, a missing reference: set aside, the rest stays usable) and which parameters each device class lacks for
protection_coordination, motor_drives and power_quality.

## 2. Select

Run the tool first with what the request gives; do not stop to ask. Every argument is optional and read tolerantly
(`"9 A"`, `a`, `kVAr`, `degC`, `>`, an order code for an item ID, "Contactors" for the category). Where a value depends
on a condition the request does not name, the tool takes a stated default and lists it under `assumed`: the voltage
(the model's source rated voltage, else 400 V), AC-3 for a contactor's current or power, the circuit a coordination
table states. Report the assumptions; ask the user only when two readings are equally plausible.

```text
industrial_catalog {"view": "select", "category": "contactor", "conditions": {"voltage": "400 V"},
  "requirements": [{"parameter": "ratedCurrent", "op": ">=", "value": "9 A"},
                   {"parameter": "controlVoltage", "op": "==", "value": "230 V"}]}
industrial_catalog {"view": "select", "category": "motor circuit breaker", "requirements": [
  {"parameter": "ultimateBreakingCapacity", "op": ">=", "value": "20 kA"},
  {"parameter": "settingCurrent", "op": "covers", "value": "8.5 A"}]}
```

`conditions` applies to every requirement; a requirement's own conditions win. `covers` holds when the item's
`<parameter>Min`..`Max` range (a setting range, a coil voltage range) contains the value.

Read `counts` and `summary` first, then the items. An answer is cut to fit the tool result: when it has `next`, call
again with `offset` set to it. Sources are listed once under `sources`; a criterion names its source id with page or
table. Report every item with its outcome:

- **eligible** - every requirement passed on confirmed values; quote each value with its conditions and source.
- **unknown** - name the reason: `absent` (no such value), `conditions` (values exist only under other conditions;
  `available` shows them, `silentOn` the conditions no value names), `unconfirmed` (an extracted value: ask the user
  to confirm it in the source) or `unit` (values in a unit of another dimension). Unknown is never a pass and never
  zero.
- **eliminated** - name the failing requirement with the value and the limit.

A criterion may carry `unevaluated` (a condition the value is silent on, taken as met: say so), `conflicts` (an
extracted value that would decide otherwise: ask for it to be checked) or a `note`: held at a lower voltage from a
breaking capacity cited at a higher one, derated to the panel ambient or altitude, or read from an attribute.

A lower price, more stock or a similar name never makes two items equivalent. An order code is the manufacturer's;
a distributor SKU is the distributor's (`match` says which, and whether case or spacing was ignored). Accessories are
separate items (`usedBy` lists what one mounts on): their ratings never count for the item they mount on.

## 3. Coordination, partners and equivalents

- `{"view": "coordination", "items": ["LC1D09P7", "GV2ME14"], "conditions": {"voltage": "400 V"}}`: entries for
  exactly these products. Use only `applicable`; an entry for another product set, voltage or condition does not
  apply - say so and leave the coordination unknown.
- `{"view": "partners", "items": ["LC1D18P7"]}`: every coordination entry naming the item, with its partner products.
- `{"view": "equivalent", "orderCode": "LC1D09P7"}`: other items meeting the reference's confirmed ratings (at least
  its currents and capacities, at most its losses, the same coil voltage); trip points are not compared. Present the
  result as candidates with their evidence, never as drop-in replacements.

## 4. Propose

Present the choice with the catalog `{id, version}`, the requirements, the assumptions, the eliminations and the
unknowns. When the user accepts, propose the model change (`electrical_model_change`: the device's attributes
`manufacturer` and `orderCode`, a source for the catalog) for approval. Do not edit schematics or drawings and do not
order anything. A plugin result that used the catalog records `catalog: {id, version}`.
