---
name: component-selection
description: Select an electronic component on evidence - write the hard constraints and preferences, search suppliers with parts_search (prices at your quantity, stock, lifecycle, DigiKey alternates), confirm critical values in the manufacturer's datasheet with page and conditions, and compare with parts-compare into a purchase plan and a proposed BOM. Use when asked to choose, compare, replace, cross-reference or source a MOSFET, regulator, op-amp, resistor, capacitor, diode, inductor or similar part, or to source the lines of a KiCad BOM.
---

The host tool `parts_search` searches the supplier catalogs the user enabled in the parts-search plugin's Configuration on the Plugins page; the
program `parts-compare` (through `run_program`) compares candidates offline. Neither orders anything, and neither
changes a schematic or BOM. Load the skill `component-families` for the checks of each part family.

## 1. Write the request first

Before searching, write down with the user:

- **Hard constraints** - limits a part must meet, each with its conditions: for a MOSFET switching 5 A from 24 V
  with a 3.3 V gate drive, `VDS >= 30 V`, `RDS(on) <= 40 mΩ at VGS <= 3.3 V`, `ID >= 5 A at Tc 25 °C`, package.
  An operating range is one constraint with `covers`: `Topr covers -40..85 °C`, `VIN covers 9 V to 24 V`. A value
  with a tolerance is `==` with `±`: `Vout == 3.3 V ± 2 %`.
- **Preferences** - what ranks the parts that pass, in priority order (lower RDS(on), price, stock, lifecycle).
- **Quantity** - pieces, or per board, boards and attrition (`perBoard`, `boards`, `attrition`) - and the currency
  prices are compared in. A replacement also names the part it replaces with its pinout and footprint.

Ask when a hard constraint or its condition is missing; do not invent a margin or a drive voltage. Anything else
missing takes a default that parts-compare lists under assumptions - report those to the user.

## 2. Search

```text
parts_search {"query": "N-channel MOSFET 30 V SOT-23", "limit": 10, "quantity": 100, "inStock": true}
parts_search {"mpn": "BSS806NE", "quantity": 100}
parts_search {"mpn": "LM317DCYR", "alternates": true}
```

Only the query or part number, the manufacturer and the in-stock wish leave VERA. `quantity` prices each offer at
that quantity (`pricing`: order quantity after MOQ, multiple and a cheaper larger break, unit and extended price,
whether stock covers it). `manufacturer` keeps one maker; `alternates` (with `mpn`) adds DigiKey's substitutes - a
cross-reference to check, never a drop-in claim. Each supplier reports a status: `key-required`, `auth`,
`rate-limited`, `timeout`, `unavailable` or `failed` mean no offers from it - never fill the gap yourself; a
`partial` message says what was left out. Offers are a snapshot at `retrievedAt` without taxes or shipping;
supplier parameters are unconfirmed. `lifecycleStatus` (active, nrnd, eol, obsolete, unknown) is the worst the
suppliers state. Show a supplier's `notice` with its data (TME: "powered by TME.eu Data; no guarantee of data
accuracy"). If the tool is not offered, the user must enable Web access, this plugin for the workbench and a
supplier in the parts-search plugin's Configuration on the Plugins page.

## 3. Confirm critical values in the datasheet

For each candidate, first look for its datasheet among the documents VERA has indexed (`search_docs`, `read_doc`),
then on the web (web_read, web_download). Record each critical value with its page or table, its basis (`min`,
`typ`, `max`, `nominal`, `rating`, or `limit` for the end of an operating range) and its test conditions (VGS, ID,
temperature, frequency); a range can be one value (`-40..125 °C`). For an indexed document give
`datasheet.document` (its path) instead of a URL. A value is `confirmed` only after you checked it on that page; a
value taken from text extraction or a supplier page stays `proposed`. Never read a value off a curve or a scanned
page - ask the user to read it and confirm it. A different parameter is never evidence: VGS(th) says nothing about
RDS(on) at your drive voltage.

## 4. Compare

Write the request as JSON (`parts-compare compare --help` lists every field) and run:

```text
parts-compare compare --input <request>.json
```

A `parts_search` device or offer goes into `candidates` as it is; `parts-compare scaffold --input <saved
result>.json` turns saved search results into a draft request (`request.json`) to complete. It decides each
candidate from the hard constraints alone: `eligible` (all pass), `unknown` (a value is not proven under the right
conditions - the reasons say which), `rejected` (one fails). Only eligible parts are ranked by the preferences,
and an nrnd, eol or obsolete part ranks after the active ones, so a cheaper part that fails or is unproven is
never proposed. Compare also when no supplier catalog is enabled, `parts_search` is not offered or the user names the
candidates: the candidates with their datasheet parameters and no `offers` are a complete request, and
`comparison.md` is the evidence report - pass or fail per constraint with page and conditions. Never write the
comparison or its report by hand. Offers of one manufacturer and MPN are one device, whatever the suppliers call the maker or the
package. The purchase plan buys from an offer whose stock covers the order, else splits it over offers in stock;
prices compare in one currency (give `rates` to include others). Offers older than 24 hours are marked stale.

For a whole board: `parts-compare bom-import --input <KiCad BOM>.csv --boards N --attrition 5%` gives one line per
value and footprint with its references, quantity, a search and a draft request; compare each line, then
`parts-compare bom-merge --from <run> <run> ...` writes one project `bom.csv`.

## 5. Report

Give the proposed part (or say none is proven), the checks with their datasheet pages and conditions, the
unknowns and what would settle them, the risks (lifecycle, stock, single source, lead time), the purchase plan
and the alternates, the offers with their capture time, and the assumptions parts-compare made. `bom.csv`
(UTF-8 with a byte order mark; comma or, where Windows uses it, semicolon) is a proposal for the user:
never present it as ordered or as an update of the project BOM. Call a part a drop-in replacement only when
parts-compare says `dropIn: yes` (pinout and footprint confirmed on datasheet pages).
