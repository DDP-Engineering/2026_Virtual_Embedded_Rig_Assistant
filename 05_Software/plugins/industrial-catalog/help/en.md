# Industrial catalog and documented selection

Industrial catalog and documented selection lets the agent choose low-voltage equipment on manufacturer evidence instead of memory or a distributor's product text. It covers contactors, motor circuit breakers, overload relays, fuses, RCDs, surge protection, softstarters, drives, PLC and I/O modules and accessories. Catalogs are files in the workbench that keep the manufacturer order code, the variant and the accessories apart from distributor SKUs, with every parameter cited by source, revision and page or table under its conditions. The agent selects on your firm requirements, explains each elimination and states sources, units, assumptions and limits. It runs offline and touches no hardware.

## What it needs

- No programs and nothing to install: the plugin has none. The agent uses VERA's built-in `industrial_catalog` and `industrial_catalog_import` tools, which are offered only while the plugin is enabled.
- A catalog in `electrical-automation-catalogs/` in the workbench. The agent can import the starter catalog, import a CSV, XLSX or ODS table you exported from a manufacturer's selection tool, or write one by hand; each is an approved file write. A broken entry is set aside with a warning and the rest stays usable.
- Your requirements. Where a value depends on a condition you did not name, the agent takes a stated default (the voltage of the model's source, else 400 V; AC-3 for a contactor) and tells you.
- No required plugins, hardware or configuration.

## How to use it

- "Import the starter catalog and show me what it covers." (skill `industrial-selection`)
- "Import tables/contactors.xlsx as a catalog of Schneider Electric contactors."
- "Which contactors in the catalog suit a 4 kW, 400 V motor at AC-3 with a 230 V coil?"
- "Which motor circuit breakers handle 20 kA at 400 V and can be set to 8.5 A?"
- "Find LC1D09P7, and tell me whether 394-9790 is an order code or a distributor SKU."
- "Which fuses coordinate type 2 with LC1D18P7 at 400 V?"
- "Which other contactors in the catalog meet the ratings of LC1D09P7?"
- "I checked the values of the GV2ME14 page: mark them confirmed."
- "Propose this contactor for the model as manufacturer and order code, with the catalog as its source."

Every outcome is eligible, unknown or eliminated, and each value is quoted with its conditions and source. A lower price, more stock or a similar name never makes two items equivalent. The agent never changes a catalog without your approval.

## Risk and approvals

`industrial_catalog` only reads files: it asks for no approval, looks nothing up live and stores nothing. `industrial_catalog_import` writes a new catalog file, or marks values of a catalog confirmed, and asks for approval like any file write; it never replaces a catalog. A model change that records your choice (`electrical_model_change`) also asks for approval. Nothing is scraped, ordered or replaced in a schematic, and there are no device-read, device-write or irreversible commands.

## Limits

- Windows x64 and Linux x64. Verified on Windows x64 and WSL2; not yet run on native Ubuntu x64.
- Missing or unconfirmed values stay unknown and never pass. An imported or extracted value is not checked against its source and never decides a requirement until you confirm it.
- Coordination tables apply only to the exact products and conditions they name; otherwise the coordination stays unknown. A breaking capacity cited only at a higher voltage is taken to hold at a lower one, and a rating is derated only by cited derating factors.
- Equivalents meet the reference's confirmed ratings in the same catalog; they are candidates, not drop-in replacements, and trip points are not compared.
- The starter catalog is a small sample of values typed from public product pages (read 2026-11-15) with their licence terms; it holds no whole vendor catalog, no IEC tables and no licensed coordination tables. BMEcat and ETIM files are not imported: export the needed columns to CSV or XLSX.
- Live prices and stock come from the parts-search plugin and are commercial information only. A selection is a proposal, not a design approval.
