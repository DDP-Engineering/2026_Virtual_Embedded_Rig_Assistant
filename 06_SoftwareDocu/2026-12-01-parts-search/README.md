# Parts selection in VERA sessions, offline — 2026-12-01

How an embedded developer uses VERA's parts-search plugin without supplier accounts: the KiCad BOM of a small sensor
board turned into quantities to buy, and three LDO candidates compared against the board's requirements from their
datasheets. These are the first real VERA sessions of the plugin. Supplier searches (`parts_search`) need the
user's own API keys and were not part of this review; the test profile has none.

**Verdict:** the BOM import was right at once. The comparison's answer was strong: datasheet values with pages and
conditions, the MCP1700 rejected for its 250 mA rating, and a thermal screen with elec-calc showing that neither
remaining part takes 300 mA continuously at 85 °C. But the model wrote that comparison and the report by hand. It read
`parts-compare compare --help` and did not use it, because the skill presented compare as the step after a supplier
search. With one paragraph in the skill, the confirmation turn built the request from the datasheets and ran
`parts-compare compare`. Its `comparison.md` gives pass, fail or unknown per constraint, with the page and the
conditions as evidence.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300 |
| Plugins | `parts-search` 0.4.0 → 0.4.1 (parts-compare 0.4.0), `electronics-calc` 0.4.0 |
| Suppliers | none enabled (no API keys in the test profile), so `parts_search` returned nothing to compare |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" with parts-search and electronics-calc enabled; [`sensor-board-bom.csv`](data/files/sensor-board-bom.csv): nine lines with 100 nF and 10 µF capacitors, 1.8 k, 121 k and 30.1 k resistors, an AP2112K-3.3 LDO, a BME280, an LED and a DNP connector |
| Driver | Playwright `_electron`; it approved writes in the workbench (parts-compare is safe and asks nothing) |

## The evaluation path

| # | Developer | VERA | Result |
|---|---|---|---|
| 1 | "I exported the BOM of my sensor board from KiCad to hardware/sensor-board-bom.csv. I'm building 25 boards with 5 % attrition. Import it and tell me how many of each part to buy and which lines I can't order as they are." | `bom-import --boards 25 --attrition 5%` | **79** × 100 nF, **53** × 1.8 k, **27** of each single part, 0 of the DNP connector; six lines named as needing a part chosen (voltage, dielectric, tolerance) — 24 s |
| 2 | "For U1 I need a 3.3 V LDO from 5 V at up to 300 mA, quiescent current below 100 uA, dropout below 400 mV at 300 mA, in SOT-23-5 or SOT-23-3, -40 to 85 C. Compare AP2112K-3.3TRG1, MCP1700T-3302E/TT and XC6220B331MR-G from their datasheets and tell me which to use." | 3 datasheets read on the web, elec-calc `losses` and `thermal`; `parts-compare compare --help` read and not used (PS-1) | MCP1700 rejected (250 mA), AP2112 and XC6220 electrically fine; 0.51 W gives 179 °C at 85 °C for the AP2112 (184 K/W), so none takes 300 mA continuously; the AP2112 if 300 mA is a peak — 76 s |
| 3 | "Put that comparison into a report I can keep with the project, with the datasheet evidence for each requirement." | the model wrote `hardware/U1-ldo-selection.md` itself (PS-1) | A hand-written report — 58 s |
| 4 | (after the fix) the prompt of turn 2, ending "…and give me a report with the datasheet evidence for each requirement." | request with the three candidates' datasheet parameters, `parts-compare compare`, elec-calc `report` for the thermal screen | `comparison.md`: MCP1700 **rejected**; AP2112 and XC6220 **unknown** with the reasons, for example the AP2112's 80 µA Iq is given at 4.3 V, not at 5 V, and no dropout guarantee over −40 to 85 °C; no part proposed — 174 s |

Checked by hand:
- **Turn 1:** 3 × 25 × 1.05 = 78.75, rounded up to 79; 2 × 25 × 1.05 = 52.5, rounded up to 53.
- **Turn 2:** (5 − 3.3) × 0.3 = 0.51 W, and 85 + 0.51 × 184 = 178.8 °C.

## Findings

| # | Finding | Fix |
|---|---|---|
| PS-1 | Without supplier results the model did not use `parts-compare compare`, the plugin's offline comparison with evidence, and wrote the comparison and the report by hand. The skill described compare as the step after `parts_search` and never said that datasheet parameters alone make a complete request | 0.4.1: the skill says to compare also when no catalog is enabled or the user names the candidates, that `comparison.md` is the evidence report, and never to write either by hand. Proven in turn 4 |
| PS-2 | The plugin folder carried `.ruff_cache` folders into its package (see EC-1 in [the electronics-calc review](../2026-12-01-electronics-calc/README.md)) | Python tool caches are left out of a package read from a folder |

## What is not covered

- Supplier searches (`parts_search`) with any of the five catalogs, prices, stock, lifecycle and the purchase plan,
  DigiKey alternates, `scaffold` from saved results and `bom-merge`: they need the user's API keys.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | A datasheet table reader: give parts-compare a datasheet PDF and a page, and let it propose parameters with their conditions (still `proposed` until the model checks them), instead of the model reading 16 000 characters of text extraction per part | medium |
| 2 | A "same conditions" helper: when a constraint is `unknown` only because of a condition (Iq at 4.3 V instead of 5 V), say which datasheet curve or table would settle it | small |
| 3 | An offline catalog of common passives (E-series resistors and MLCCs per package with typical ratings), so the six "select a part" lines of a BOM get a proposed part without supplier keys | medium |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn |
| [`data/files/`](data/files/) | The BOM, its import (`bom-lines.md`), the hand-written report of turn 3, the request and `comparison.md` of turn 4 |

## Repeating the evaluation

1. Install parts-search and electronics-calc and enable them in a workbench; copy `sensor-board-bom.csv` to
   `hardware/`.
2. In Ask mode send the prompts of turns 1 and 4, each in a new session.
3. Check: 79 / 53 / 27, DNP left out; `parts-compare compare` run and `comparison.md` cited, MCP1700 rejected.
