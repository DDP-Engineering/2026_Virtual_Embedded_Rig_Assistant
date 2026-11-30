# KiCad schematic and PCB analysis

KiCad schematic and PCB analysis lets the agent analyse KiCad projects (files from KiCad 8 on) with KiCad 10, without changing them. It reads the sheet hierarchy, symbol instances, nets, design variants, board layers, stackup, statistics and net classes; runs KiCad's ERC and DRC and reports each violation with its objects and positions, exclusions kept apart; lists review facts (power tree, decoupling, I2C pull-ups, debug nets, parts without MPN); and produces a BOM the parts-search plugin imports, pin maps with a C header for firmware, diffs between revisions, inspection, fabrication (JLCPCB, PCBWay) and 3D exports, each checked, and the project's jobsets. KiCad runs only on a copy of the project. Each run creates a folder under `electronics-results/` in the workbench with `result.json`, `report.md` and KiCad's own files; the agent reads long results page by page.

## What it needs

- **KiCad 10**, which you install yourself from https://www.kicad.org/download/ (on Ubuntu from the KiCad 10 PPA). Then use **Check dependencies** on the plugin page.
- **kicad-tool**: a script in the plugin, installed automatically by **Install dependencies**.
- A KiCad project (a `.kicad_pro`, `.kicad_sch` or `.kicad_pcb` file, or its folder) inside the workbench. Files from KiCad 8 or 9 run with a warning; files older than KiCad 8 or newer than KiCad 10 are refused and must be saved in KiCad 10 first.
- No required plugins and no configuration parameters.

## How to use it

- "Review the schematic in hardware/sensor." (skill `schematic-review`)
- "Run DRC on the board and check parity with the schematic." (skill `pcb-review`)
- "Make a JLCPCB fabrication package of the board."
- "Write the pin map of U1 as a C header for the firmware."
- "What changed in the schematic since the last commit?"
- "Export the BOM with the LCSC column for parts-search."

The agent does not ask for options: missing details get defaults (all copper layers for Gerbers, zones refilled before DRC, DNP parts left out of placement files), which the result lists as assumptions. A missing sheet or an unresolved library is a warning, not a stop. In a review the agent keeps KiCad's findings apart from its own observations and marks each observation as a fact or a hypothesis. It does not call a net or a part adequately sized without the electrical requirements behind it. Zero DRC violations does not validate function, current capacity, impedance or return paths.

## Risk and approvals

- Safe, runs without asking in every permission mode: all `kicad-tool` operations. They work on a temporary copy and only create new run folders; the project is never changed, and a run whose sources changed meanwhile is discarded.
- Blocked: running `kicad-cli` directly, other than version or help, because it rewrites files in the project folder it reads and can save or upgrade a project.

There are no device-read, device-write or irreversible commands.

## Limits

- Windows x64 and Linux x64. Verified with KiCad 10.0.8 on Windows 11; native Ubuntu x64 and a Flatpak KiCad are not verified.
- Fabrication presets use the board houses' public column names and apply no rotation offsets; check the house's assembly preview.
- No schematic or board changes (see the kicad-layout plugin) and no upgrades.
- Reference: https://docs.kicad.org/10.0/en/cli/cli.html
