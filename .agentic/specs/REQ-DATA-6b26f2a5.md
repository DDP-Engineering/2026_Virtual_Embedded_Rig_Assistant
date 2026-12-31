# REQ-DATA-6b26f2a5 — parts-compare 0.5.2: request, evidence rules, plans and outputs

Program of the official plugin `parts-search` (`05_Software/plugins/parts-search/`): `parts-compare`, a
standard-library PEP 723 script (`scripts/parts_compare.py` with the support package `scripts/parts_support/`).
It compares candidate components against a structured request, drafts requests and reads and merges BOM files,
offline: it opens no network connection, places no order and changes no schematic, BOM or source file. Its path,
run-id, output-size and run-folder rules are those of `elec-calc` (spec REQ-DATA-3d15fdfc §1, §4 size rule, §8
results directory), through a byte-identical copy of `workspace.py`, except that an existing run folder is never
overwritten but the run takes the first free `<run-id>-<n>` (with an assumption saying so).

## 1 Command line

```text
parts-compare --version                  prints "parts-compare <version>"
parts-compare --help | -h
parts-compare compare (--json TEXT | --input FILE) [--run-id ID] [--results-dir DIR] [--csv-separator auto|comma|semicolon]
parts-compare scaffold (--json TEXT | --input FILE) [--quantity N] [--title TEXT] [--run-id ID] [--results-dir DIR]
parts-compare bom-import --input FILE [--boards N] [--attrition SHARE] [--run-id ID] [--results-dir DIR]
parts-compare bom-merge --from RUN... [--run-id ID] [--results-dir DIR] [--csv-separator auto|comma|semicolon]
```

Default results directory `electronics-results`. Exit codes: `0` completed (`status: "ok"`, whatever the
candidates' outcome), `2` refused (`status: "error"`): only a command line it cannot parse, text that is not one JSON object (invalid
JSON, a non-finite number, nesting too deep, not UTF-8), an input over 4 MiB, a path the path rules refuse or run
folders `<id>` to `<id>-999` that all exist; `3` an input or output failure
after the input was accepted. Input files are at most 4 MiB.

## 2 Request (compare)

Every field may be missing, misspelled in letter case, `_` or `-`, or out of range: the reader takes a default or a
tolerant reading and records each as an assumption (`assumptions` in the outputs); an unknown field is ignored with
an assumption; a key given twice keeps its last value. A `parts_search` device (REQ-DATA-9fd50acb §3) or offer is
accepted as it is.

```json
{
  "title": "Low-side switch, 24 V / 5 A, 3.3 V gate drive",
  "quantity": 100,
  "perBoard": 2, "boards": 50, "attrition": "5 %",
  "currency": "EUR",
  "rates": {"USD": 0.92},
  "references": "Q1, Q2", "value": "30 V N-MOSFET",
  "constraints": [
    {"id": "vds", "parameter": "VDS", "op": ">=", "value": "30 V"},
    {"id": "rdson", "parameter": "RDS(on)", "op": "<=", "value": "40 mΩ",
     "conditions": {"VGS": {"op": "<=", "value": "3.3 V"}}},
    {"id": "topr", "parameter": "Topr", "op": "covers", "value": "-40..85 °C"}
  ],
  "preferences": [{"parameter": "RDS(on)", "goal": "min"}, {"criterion": "price"}],
  "replaces": {"manufacturer": "...", "mpn": "...", "pinout": "1=G 2=S 3=D", "footprint": "SOT-23"},
  "candidates": [
    {"manufacturer": "...", "mpn": "...", "package": "SOT-23",
     "datasheet": {"url": "https://...", "document": "docs/part.pdf", "revision": "Rev. 3"},
     "lifecycle": "Active", "lifecycleStatus": "active",
     "pinout": {"value": "1=G 2=S 3=D", "page": 1},
     "footprint": {"value": "SOT-23", "page": 9},
     "parameters": [
       {"name": "RDS(on)", "value": "32 mΩ", "basis": "max", "conditions": {"VGS": "2.5 V", "ID": "3 A"},
        "source": {"kind": "datasheet", "page": 2, "table": "Electrical characteristics"}, "status": "confirmed"},
       {"name": "Topr", "value": "-55..150 °C", "basis": "limit", "source": {"kind": "datasheet", "page": 1},
        "status": "confirmed"}
     ],
     "offers": [
       {"supplier": "mouser", "sku": "...", "packaging": "Cut Tape", "stock": 1200, "moq": 1, "multiple": 1,
        "currency": "EUR", "priceBreaks": [{"quantity": 1, "unitPrice": 0.42}, {"quantity": 100, "unitPrice": 0.21}],
        "retrievedAt": "2026-11-13T10:00:00Z", "region": "RO", "url": "https://...", "leadTime": "8 Weeks"}
     ]}
  ]
}
```

- `title` (default "Component comparison"); `quantity` 1..1 000 000 000, else `perBoard` x `boards` x (1 +
  `attrition`) rounded up, else 1; `attrition` a share (`5 %`, `0.05`; a bare number above 1 is a percentage);
  `currency` and `rates` keys 3 letters (any case); `rates` are units of the request currency per unit and need
  `currency`; `references` (text or list) and `value` are copied to bom.csv.
- `constraints` up to 64; `id` lower-case letters, digits and hyphens (default `c<n>`, a repeated id gets `-<n>`);
  `op` `<=`, `>=`, `==`, `in`, `covers`, `within` (also `<`, `≤`, `min`, `max`, `=`, `between`, `contains` and
  similar spellings); `value` a quantity, a range, a text or (for `in`) a list of texts; `==` with a range or a
  tolerance (`3.3 V ± 2 %`) is `within`; a range for `<=`/`>=` uses its upper/lower end; `conditions` up to 8,
  `name: {op, value}` or `name: value` or `name: "<= 3.3 V"`. A constraint whose operator or value cannot be read
  stays in the request and leaves every device `unknown` on it.
- `preferences` up to 16 in priority order: `{"parameter", "goal": min|max}` (default min) or `{"criterion":
  price|stock|lifecycle}` or the bare criterion text.
- `replaces` any of `manufacturer`, `mpn`, `pinout`, `footprint` (`package` is read as `footprint`).
- `candidates` up to 64 (also a whole `parts_search` result: its `devices`): `mpn` (a candidate without one is left
  out), `manufacturer` (missing: not stated), `package`, `datasheet` `{url | document, revision?}` or a URL text or
  `datasheetUrl`, `pinout`/`footprint` `{value, page}` or a text, `lifecycle`, `lifecycleStatus`, `description`,
  `parameters` up to 128, `offers` up to 32.
- A parameter: `name`; `value` a quantity, a range or a text; `basis` `min`, `typ`, `max`, `nominal`, `rating` or
  `limit` (also `typical`, `absolute maximum`, `range`; missing: `limit` for a range, else `typ`); `conditions`
  name -> value; `source` `{"kind": "datasheet", page?, table?, figure?, document?}` or `{"kind": "supplier",
  supplier, sku?}` (a row with a `supplier` field and no source, as `parts_search` gives it, is a supplier value);
  `status` `confirmed` or `proposed` (missing: proposed).
- An offer: `supplier`, `sku`, `retrievedAt` (ISO 8601; without a zone UTC; missing or after the run start: the run
  time), `priceBreaks` up to 32 `{quantity, unitPrice}` (a price text such as `0,42 €` is read; outside 0..1e9 or
  unreadable: unknown; a quantity given twice keeps the first priced entry); optional `packaging`, `stock`, `moq`,
  `multiple` (whole numbers, also "3000" or "1,000"), `currency`, `region`, `url` (or `productUrl`), `leadTime`.
  `pricing` and `priceBreaks[].text` of `parts_search` are accepted and recomputed or ignored.
- Quantities: a number and a unit. The unit is an SI prefix (`p n u µ μ m k K M G`, or `pico` .. `giga`) and a base
  among `V A Ω ohm(s) R W F H Hz s C °C K % dB ppm m mil`, or a ratio of two (`V/µs`, `mV/µs`, `°C/W` = `K/W`,
  `ppm/°C` = `ppm/K`), or any other text, which compares only with the same text. Read as well: `4k7`, `4R7`, `3V3`,
  `2n2` (the letter as the decimal point), `10k` (a prefix without a unit), `1,5 V` (a decimal comma; `4,700` with
  three digits is a thousands comma), `±1 %` (the magnitude). In a comparison a value without a unit takes the
  bound's unit, `K` against `°C` is kelvin and against `Ω` kilo-ohm (`10K`), and `C` against `°C` is a temperature;
  each such reading is a note on the check.
- Ranges: `a..b`, `a to b`, `a ~ b`, `a – b`, `a-b unit`, `a unit - b unit` (one unit may be given at the end),
  and `centre ± tolerance` (`%`, the same unit, or a number in the centre's unit).
- A value is a quantity or range when its text starts with a number, a sign, `±` or a dot; otherwise a text.

## 3 Evidence and evaluation

- Names compare without letter case, spaces, `_`, `-`, dots and brackets: `RDS(on)` = `Rds_on`, `V_GS` = `VGS`.
- A row is evidence only when `status` is `confirmed` and `source.kind` is `datasheet` with a `page` or `table`, and
  every condition of the constraint is stated in the row's conditions and holds. A condition stated as a range
  holds when it reaches the bound (`Tj -40..125 °C` meets `Tj >= 125 °C`). A row of another name is never evidence.
- A `min` or `max` row whose name ends in that word (`Vin max`, `Topr(min)`) is a `limit` (with a note).
- `<=` (`>=`): rows with basis `max` (`min`), `nominal`, `limit` or `rating` (a rating proves `<=` only for a
  negative bound, such as a P-channel VDS); a range row is decided by its upper (lower) end, and is `unknown` with
  a reason when only its other end meets the bound; a `typ` row is never evidence. The worst evidence value decides.
- `==` with a quantity: rows with basis `typ`, `nominal`, `rating` or `limit`; `min`/`max` rows are reasons to give
  a tolerance; a range row holding the value is a reason, one excluding it fails. Every evidence value must match.
- `within a..b`: every guaranteed value (range rows, `min`, `max`, `nominal`, `rating`, `limit` rows) lies inside;
  both sides must be known (a range, a nominal or limit value, or a min and a max row), else `unknown`.
- `covers a..b` (a quantity is a point): the part's range - range rows, `min`/`max` rows and limits named as ends,
  also under the names `<parameter> min` / `<parameter> max` - has its most restrictive lower end at most `a` and
  upper end at least `b`; one end missing is `unknown`, one end beyond is `fail`.
- `in` and `==` with a text: a row matches when both read as quantities that are equal, when both are packages of
  one canonical name (§3a), when they are equal without case, spaces and punctuation, or when the row holds the
  wanted words in order (`AEC-Q100 Grade 1` holds `AEC-Q100`, with a note).
- A `Package`, `Case` or `Footprint` constraint without a row reads the candidate's footprint (with a page) or its
  `package` field (a supplier text, with a note). A `Lifecycle` constraint reads the device's lifecycle - a
  supplier statement that counts as evidence for it - by state (`active`, `nrnd`, `eol`, `obsolete`) or text.
- Constraint outcome: no evidence -> `unknown` with one reason per rejected row; otherwise `pass` or `fail`.
- Candidate outcome: `rejected` if a constraint fails; `eligible` if all pass (and with no constraints, with a
  warning); otherwise `unknown`.
- Order: eligible devices first - those with lifecycle `nrnd`, `eol` or `obsolete` after the others (a warning
  names them) - ranked by the preferences in priority order: a parameter goal uses the worst confirmed datasheet
  value with a page or table and the basis that proves the matching limit (a range by its worse end), read in one
  unit - the first recognised unit an eligible device states, values that cannot be read in it rank as without a
  value, with a warning; `price` the purchase plan (§4): plans that cover the quantity, then plans of unstated
  stock, then short plans, each by total cost; `stock` the largest summed stock; `lifecycle` active, unknown, nrnd,
  eol, obsolete. Ties keep request order. Then `unknown` devices in request order, then `rejected`. The proposed
  device is the first eligible one; with none, nothing is proposed.
- Identity: candidates of one manufacturer and MPN are one device: manufacturers compare without diacritics,
  letter case and company suffixes and through aliases (TI = Texas Instruments, ON Semiconductor = onsemi, ST =
  STMicroelectronics, Würth = Wurth, Maxim = Analog Devices, ...; the table of `parts_search`), MPNs without case
  and spaces. Different package texts do not split a device; packages of different canonical names give a warning.
  The device's package is the canonical package of its footprint or package texts. Its lifecycle is the worst of
  its candidates' (and of `Lifecycle` rows), with every text; different states give a warning.
- Replacement: `drop-in: yes` only when pinout and footprint are stated with a page and equal those of `replaces`
  (footprints compare as packages, §3a); `no` when one differs; otherwise `unknown`.
- Risks per device: lifecycle `nrnd`/`eol`/`obsolete`, summed stock below the quantity or below twice it, one
  supplier only, no offer, and the lead times when no offer's stock covers the order. Warnings: no second source
  (every eligible device from one manufacturer) or only one eligible device.

### 3a Packages

Canonical names and their aliases: SOT-23 (SOT-23-3, TO-236, TO-236AB, SC-59), SOT-23-5 (SOT-25, SOT-753, SC-74A),
SOT-23-6 (SOT-26, SOT-457, SC-74), SOT-223, SOT-89, SOT-323 (SC-70), SOT-353 (SC-70-5, SC-88A), SOT-363 (SC-70-6,
SC-88), SOD-123, SOD-123F, SOD-323, SOD-523, SMA/SMB/SMC (DO-214AC/AA/AB), DPAK (TO-252), D2PAK (TO-263), TO-220,
TO-247, TO-92; chip sizes 01005..2512 by imperial code (`0603` = `0603 (1608 Metric)` = `1608M`, an `R`/`C`/`L`
prefix ignored); families `<n>-SOIC` = `SOIC-<n>` = `SO<n>`, and TSSOP, SSOP, MSOP, QFN, VQFN, WQFN, DFN, UDFN, LQFP,
TQFP, QFP, DIP, WSON, SON, BGA, LGA alike. A text lists packages separated by commas; parentheses are read last.
A KiCad footprint is suggested for SOT, SOD, SMA/SMB/SMC, DPAK, D2PAK, TO-220/247/92 and SOIC-8/14/16 (not for
chip sizes, whose KiCad library depends on the part family).

## 4 Offers and purchase plans

- An offer's order quantity: the request quantity raised to the first priced break, to the MOQ, and to a whole
  multiple (each with a note); then a larger break is ordered when its total costs less and the stated stock
  allows it (`buyUp` {from, to, saves}). Unit price: the priced break with the largest quantity not above the
  order (a break without a price is skipped). Extended price = unit price x order quantity. Stock covers the order
  when it is known and not smaller.
- Every offer is labelled `snapshot` with its `retrievedAt` and `stale: true` when older than 24 hours.
- Comparison currency: the request currency when an eligible priced offer uses it (offers in others are left out
  with a warning, unless `rates` convert them); otherwise the currency of most eligible priced offers (a known
  currency before a stated-none group; ties alphabetical) with a warning naming the counts; offers without a
  currency are grouped by supplier and region and compared only among themselves.
- Purchase plan of a device in the comparison currency: the cheapest offer whose stock covers its order; else the
  order split over offers in stock, cheapest unit price first, each line respecting MOQ and multiple within its
  stock; else the cheapest offer of unstated stock; else a short plan. `{currency, total, covers, short, lines,
  notes}`. An eligible device without a price in the comparison currency gets a plan in its own currency (noted).

## 5 Outputs (compare)

Run folder `<results-dir>/<run-id>/`, created exclusively, holding:

- `comparison.json`: `format: 1`, `kind: "parts-comparison"`, tool, runId, times, `request` (origin, sha256, path),
  `title`, `quantity`, `perBoard`, `boards`, `attrition`, `references`, `value`, `currency`, `rates`, `constraints`,
  `preferences`, `devices[]` (`rank`, `outcome`, `manufacturer`, `mpn`, `package`, `footprint`, `description`,
  `lifecycle` {status, text}, `mergedFrom`, `datasheet`, `dropIn`, `checks[]` {`constraint`, `parameter`,
  `requirement`, `status`, `value`, `evidence[]` {`value`, `unit`, `basis`, `conditions`, `source` (with the
  datasheet URL, document and revision), `notes`?}, `reasons[]`, `notes`?}, `unconfirmedValues[]`, `offers[]` (§4
  fields with `quantityNeeded`, `buyUp`, `stockCovers`, `leadTime`, `notes`), `risks`, `plan`), `proposed` (device
  index or null), `warnings`, `assumptions`, `bom` {separator, decimal, encoding}, `limits`.
- `comparison.md`: summary table (rank, outcome, lifecycle, drop-in, plan, risks), per device its facts, checks
  with evidence, reasons and readings, unconfirmed values, risks, purchase plan and offers; warnings, assumptions
  and limits.
- `bom.csv` (UTF-8 with a byte order mark, CRLF, RFC 4180 quoting): header `Status,Reference,Qty,PerBoard,Value,
  Manufacturer,MPN,Package,Footprint,Datasheet,Lifecycle,DropIn,Supplier,SKU,Packaging,OrderQuantity,UnitPrice,
  ExtendedPrice,Currency,Stock,LeadTime,CapturedAt,Stale`; one `proposed` row per purchase line of the proposed
  device, then up to two `alternate` rows (the next eligible devices, first plan line), or no data row when nothing
  is proposed. Separator: `--csv-separator comma` (`,` with a decimal point), `semicolon` (`;` with a decimal
  comma), `auto` (default): on Windows the user's list separator (`HKCU\Control Panel\International` `sList`, with
  `sDecimal`) when it is `;`, else `,`. A text cell a spreadsheet would run as a formula gets a leading `'`.

Standard output: the header of elec-calc §4 with `kind: "parts-compare-summary"`, `operation`, `artifacts`
[{`kind`, `path`, `bytes`, `sha256`}], and for `compare` `devices` [{`mpn`, `outcome`, `rank`, `lifecycle`}],
`proposed`, `warnings`, `assumptions`, within 11 000 UTF-16 units (lists shortened from the end, counted in
`omitted`). A failure after the folder is created removes everything the run created and exits 3; the input file
is hashed before and after.

## 6 Other operations

- `scaffold`: reads one `parts_search` result, a list of them or `{"results": [...]}`; writes `request.json` with
  `title` ("Comparison: <search texts>"), `quantity` (`--quantity`, else the search's quantity, else 1),
  `constraints: []`, `preferences: [{"criterion": "price"}]`, `candidates` (the devices as they are, then each
  DigiKey alternate as a candidate without offers). Standard output: `artifacts`, `candidates`, `quantity`, `next`,
  `assumptions`.
- `bom-import`: reads a BOM CSV (UTF-8 or Windows-1252; separator `,`, `;` or tab from the header line; a `sep=`
  line skipped) with columns found by name - Reference(s)/Ref/Designator, Value, Footprint/Package, Qty/Quantity,
  DNP, MPN/Manufacturer Part Number, Manufacturer/Mfr, Datasheet. Rows of one value, footprint, MPN, manufacturer
  and fitting are one line; its quantity per board is the sum of Qty (else the references counted); the quantity
  is per board x `--boards` x (1 + `--attrition`) rounded up, 0 for DNP. Each line has `references`, `package` (from
  a KiCad footprint name or a package text, §3a), `search` (`{"mpn"}` or `{"query": "<family> <value>
  <package>"}`, the family from the reference prefix) and a draft `request`. Writes `bom-lines.json` (`format: 1`,
  `kind: "parts-bom-lines"`) and `bom-lines.md`.
- `bom-merge`: reads `bom.csv` of each `--from` (a run id in the results directory, a run folder or a CSV file;
  one that cannot be read is skipped with an assumption), keeps the `proposed` rows, writes them in the header of
  the first file with this run's separator and decimal mark into `bom.csv` (UTF-8 with a byte order mark), and
  `bom.md` with the total extended price per currency.

## Acceptance

E03-C (24 V / 5 A with 3.3 V drive: RDS(on) given only at VGS 10 V and VGS(th) 0.9 V -> `unknown`, never `pass`;
a proposed row stays unknown), E03-D (two SKUs - cut tape and reel - of one MPN -> one device with two offers;
pinout variants with different MPN -> two devices), E03-E (every check names its evidence and source; the run
writes only into its run folder and opens no network connection), E03-F offline part (a labelled snapshot is
evaluated with capture times and stale flags); review 2026-11-29 (R1-R13, R19, N1-N3, N5, N8-N12): ranges and
limits, tolerant units and texts, stock-aware plans, currencies, identity, lifecycle, pasted `parts_search` shapes,
defaults instead of refusals, bom.csv format, scaffold, bom-import and bom-merge, with the hand-derived values of
`tests/fixtures/parts-search/README.md`.
