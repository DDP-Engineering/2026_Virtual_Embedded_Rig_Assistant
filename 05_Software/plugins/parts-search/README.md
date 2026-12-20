# parts-search

Evidence-based component selection for VERA.

- **Supplier search** is VERA's own tool `parts_search`, not a plugin program: supplier credentials stay in VERA
  (the parts-search plugin's Configuration on the Plugins page, or environment variables for the command-line interface) and never reach a plugin
  program or the workbench configuration; each key is sent only in its supplier's documented place, and supplier
  answers are returned as sent, also when they echo a key. The tool is offered only when this plugin, installed
  from the official catalog, is enabled for the workbench, Web access is on and at least one supplier is enabled.
  Suppliers: Mouser (API key), DigiKey (client ID and secret), TME (API token and application secret), Farnell
  (API key and store) and Rutronik (API key from your Rutronik contact). Every search is live; VERA stores no
  supplier result, as the suppliers' terms require. Options: `quantity` prices each offer at that quantity (MOQ,
  multiple, a cheaper larger break, stock cover), `inStock` and `manufacturer` narrow the result, `alternates`
  adds DigiKey's substitutes of a part number. Each device carries its suppliers' lifecycle texts and the worst
  `lifecycleStatus` (active, nrnd, eol, obsolete, unknown). A Farnell offer's currency comes from the store.
- **`parts-compare`** (`scripts/parts_compare.py`, standard library) works offline:
  - `compare` checks candidates against hard constraints first, preferences second; only confirmed datasheet
    values with a page or table, under the constraint's conditions, are evidence. It reads quantities and ranges
    as engineers write them (`4k7`, `3V3`, `1,5 V`, `-40..125 °C`, `3.3 V ± 2 %`), package aliases (SOT-23 =
    TO-236AB, 0603 = 1608 Metric), `parts_search` devices and offers as they are, and takes a default for anything
    missing, listed under assumptions. It writes `comparison.json`, `comparison.md` (checks, risks, purchase plan,
    offers) and a proposed `bom.csv` (the proposed part per purchase line and up to two alternates) to
    `electronics-results/<run-id>/`; an existing run id gets a `-2` suffix.
  - `scaffold` turns saved `parts_search` results into a draft request; `bom-import` reads a KiCad BOM CSV into
    lines with references, quantities, a search and a draft request; `bom-merge` joins the `bom.csv` of several
    runs into one project BOM.
  - `bom.csv` is UTF-8 with a byte order mark, so Excel shows Würth, µ and Ω as written. `--csv-separator auto`
    (default) uses the Windows list separator Excel uses - a semicolon with a decimal comma in German, French or
    Romanian settings - and a comma elsewhere; `comma` and `semicolon` choose one. A text cell that starts with
    `=` or `@`, or with `+` or `-` and holds `(`, `|` or `!`, gets a leading `'`, so a spreadsheet shows it as
    text, not as a formula; values such as `+3V3` or `-5V` stay as they are.
  - It never orders anything or changes a project.
- **Skills**: `component-selection` (the workflow) and `component-families` (checks per family).

Exact interfaces: the specifications REQ-DATA-9fd50acb (search) and REQ-DATA-6b26f2a5 (comparison) in VERA's
`.agentic/specs/`, and `parts-compare compare --help`.

Environment variables of the command-line interface: `MOUSER_API_KEY`, `DIGIKEY_CLIENT_ID` and
`DIGIKEY_CLIENT_SECRET`, `TME_API_TOKEN` and `TME_API_SECRET`, `FARNELL_API_KEY`, `RUTRONIK_API_KEY`.

TME data: powered by TME.eu Data; no guarantee of data accuracy.
