# Lighting design

Lighting design gives the agent VERA's built-in `lighting_design` tool for the interior or emergency lighting of a rectangular room. A room and one luminaire with its `.ies` or `.ldt` file are enough: every missing value takes a stated default (reflectances 0.7/0.5/0.2, a work plane at 0.75 m, maintenance factor 0.8, the EN 12464-1 grid) that you can change later. The preliminary level gives the direct component on the grid, the inter-reflected part, the estimated average, minimum and uniformity, UGR at assumed or given observers, wall, ceiling and cylindrical illuminance, the luminaires needed, the installed power, LENI and a check of the lighting loads of the electrical model, with a summary table first. It can propose a layout, rank the luminaires of a catalog and export the positions as CSV. The verification level reads a DIALux evo report, as a record or as text, and gives the engine's verdicts when it matches the project. VERA writes no DIALux file and does not run DIALux.

## What it needs

- No programs: the plugin brings a skill, and the agent uses VERA's built-in tool, which is offered only while the plugin is enabled. There is nothing to install.
- A lighting project, as little as a room and a luminaire. The agent fills in what you know; everything else is a default listed under Assumptions in the result.
- The manufacturer's `.ies` or `.ldt` files, unchanged, in `electrical-automation-photometry/` or wherever they already are in the workbench. A luminaire without a file but with a flux from the catalog or the project is calculated as a Lambertian downlight, with that assumption stated.
- Optional: an industrial catalog with luminaires, your own requirement table with the rows of the standard that applies to you, an electrical model with the lighting loads.
- For verification: DIALux evo on Windows, where you build the same room, calculate and export the report.

## How to use it

- "Calculate this 8 by 6 m office with these panels." (skill `lighting-design`)
- "How many of these luminaires do I need for 500 lx, and where do they go? Export the positions."
- "Which luminaire of the catalog gives this room 500 lx with the least power?"
- "Check the escape route along the corridor for emergency lighting."
- "Does the lighting load in the model still match the luminaires? Update it."
- "Here is the text of the DIALux report: verify the room against it."

Project, photometry, requirement tables and report files go to `electrical-automation-lighting/` and `electrical-automation-photometry/`; each result goes to `electrical-automation-results/<run-id>/` and never overwrites an earlier one. A result becomes stale when the model's lighting loads or one of the files it read change.

## Risk and approvals

The tool is a write tool: it is not offered in Read-only sessions, and VERA asks before it stores a result, a layout file or a project file, as for any file write. It never changes the electrical model itself: when the lighting loads differ from the luminaires, it proposes the change, and the model is changed only through the usual approved model change. It starts no program. There are no device-read, device-write or irreversible commands.

## Limits

- Windows x64 and Linux x64. Verified on Windows x64 and WSL2; not yet run on native Ubuntu x64.
- The preliminary level is an estimate: the inter-reflected part is a room average, so the estimated minimum and uniformity stay close to the direct component's. A verified design needs a photometric engine report.
- UGR by the CIE 117 formula at observer positions; the tabular UGR of CIE 190 is not computed.
- Emergency checks follow EN 1838 on the direct light at floor level; duration, signs and the emergency supply are not checked. Exterior and road lighting are not supported.
- VERA ships no table of a standard: requirements come from you or your requirement table.
