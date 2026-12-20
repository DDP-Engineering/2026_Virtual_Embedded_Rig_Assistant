# Parts search and component selection

This plugin helps the agent choose electronic components on evidence. The agent searches the supplier catalogs you enable (Mouser, DigiKey, TME, Farnell, Rutronik), with prices at your quantity, stock, lifecycle and DigiKey alternates, confirms critical values in the manufacturer's datasheet with page and test conditions, and compares the candidates against hard constraints first and preferences second. It writes a comparison, a purchase plan and a proposed BOM with alternates to a new folder under `electronics-results/`. Nothing is ordered, and no schematic or project BOM is changed.

## What it needs

- **parts-compare**, a Python script in the plugin, which VERA installs itself with **Install dependencies**. It compares offline.
- **Supplier credentials** (`supplier-keys`): the API credential of each supplier you want to search, with the region the searches use. Set them in the plugin page's **Configuration** section: Mouser (API key), DigiKey (client ID and client secret), TME (API token and application secret), Farnell (API key and store) and Rutronik (API key from your Rutronik contact). Credentials stay in VERA's credential store on your computer and are sent only to their supplier; supplier answers reach the agent as sent.
- **Web access** turned on in **Settings**, and the plugin enabled for the workbench. The search is offered only when both are on and at least one supplier is enabled.
- No hardware and no other plugins.

## How to use it

The agent uses the `component-selection` skill for the workflow and `component-families` for the checks of each part family (MOSFETs, regulators, op-amps, resistors, capacitors, diodes, inductors). It agrees the hard constraints and preferences with you before it searches. Missing details take a default that the comparison lists under **Assumptions**, so the work does not stop.

- "Find an N-channel MOSFET in SOT-23 that switches 5 A from 24 V with a 3.3 V gate drive, in stock for 500 pieces."
- "Look up BSS806NE at the enabled suppliers and show the offers at 1000 pieces."
- "Compare these three LDOs for 3.3 V at 300 mA from 5 V, cheapest first, for 500 pieces in EUR."
- "Is this MLCC still 10 µF at 12 V DC bias? Check the datasheet."
- "Propose a drop-in replacement for the regulator on the board, and list DigiKey's alternates."
- "Read my KiCad BOM for 20 boards with 5 % attrition and source every line."

The comparison ranks parts that are not recommended for new designs, at end of life or obsolete after active ones and names the risks: lifecycle, stock below the quantity, a single supplier, lead time. The purchase plan orders a larger price break when it costs less, and splits an order over suppliers when no single one has the stock. `bom.csv` is UTF-8 and uses the list separator your Windows region settings give Excel (a semicolon with a decimal comma in many European settings).

## Risk and approvals

Comparing candidates, drafting a request and reading or merging BOM files are rated **Safe**: they run offline on your computer, open no network connection, never overwrite and run without asking. A supplier search sends only the search text or part number, the manufacturer and the in-stock wish to the suppliers you enabled.

## Limits

- Windows x64 and Linux x64.
- Every search is live and VERA stores no supplier result. Offers are a snapshot without taxes or shipping.
- Supplier parameters are unconfirmed until checked in the datasheet. Values on curves or scanned pages must be confirmed by you.
- DigiKey's alternates and in-stock filter and the Farnell store currencies follow the suppliers' published documentation and have not been checked against the live services.
- TME data: powered by TME.eu Data; no guarantee of data accuracy.
