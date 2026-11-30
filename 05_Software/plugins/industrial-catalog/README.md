# industrial-catalog

Documented selection of low-voltage equipment for VERA's electrical and automation work.

- **Catalogs** are workbench files `electrical-automation-catalogs/<id>.json` (kind `vera-industrial-catalog`,
  format 1). An item is the manufacturer's order code in a family, with an optional variant (for example the
  coil voltage), its accessories (other items, referenced) and the distributor SKUs with the time they were
  captured. Every parameter is a value with a unit from VERA's electrical unit table, its conditions
  (`utilisationCategory: AC-3`, `voltageMax: 440 V`), its source (title, publisher, revision, link, licence
  terms) with page or table, and a status: `confirmed` (checked against the source) or `extracted` (not yet
  checked; it never decides a requirement). VERA reads a catalog tolerantly: unknown keys are ignored, unit spellings
  such as `amps` or `kVAr` are read, and a broken entry is set aside with a warning while the rest stays usable.
- **The tool `industrial_catalog`** is VERA's own read tool, offered while this plugin is enabled: `list`, `items`
  (by order code or distributor SKU, and the match says which), `select` (firm requirements: eligible, unknown or
  eliminated, each value cited; operators `>=`, `<=`, `==` and `covers` for ranges), `coordination` (entries for
  exactly the given products), `partners` (the coordination combinations of one product), `equivalent` (items
  meeting a reference's confirmed ratings) and `check` (warnings and coverage per device class). Every argument is
  optional; a missing voltage, utilisation category or table condition takes a stated default listed under
  `assumed`. Answers fit the tool result size: a summary first, then pages reached with `next`.
- **The tool `industrial_catalog_import`** writes a new catalog after approval: from a CSV, XLSX or ODS table in the
  header convention of `skills/industrial-selection/catalog-format.md`, or the starter catalog. Imported values are
  extracted until confirmed (`confirm`). It never replaces a catalog.
- **The starter catalog** (`skills/industrial-selection/starter-catalog.md`, catalog `cat-vera-starter`): Schneider Electric TeSys D, GV2ME,
  LRD, Acti9 iC60N, Altistart 22, Altivar 930 and VarPlus parts and Eaton Bussmann C10G fuse links, with only the
  values typed from public manufacturer product pages (read 2026-11-15), each with its source and licence terms. It
  is a sample for trying the workflow, not a product range; check values against the current page before relying on
  them.
- **Live supplier data** stays with the parts-search plugin (`parts_search`, keys in VERA's credential
  store). This plugin stores no supplier keys and no supplier results.
- **Skill**: `industrial-selection`, the selection workflow, with `catalog-format.md` (format, parameter names per
  device class, table import convention).

Results of electrical plugins cite the catalog as `catalog: {id, version}` and list the catalog's reading warnings in
their messages. A selection is a proposal: a change to the project goes through `electrical_model_change` and the
engineer's approval; nothing is replaced in a schematic. The exact format is the specification REQ-DATA-d7e27def in
VERA's `.agentic/specs/`.

Do not copy whole vendor catalogs or standard tables into a catalog: type the values a project needs from
documents you may use, and record the terms in each source's `license`. BMEcat/ETIM files are not imported; export
the needed columns to CSV or XLSX instead.
