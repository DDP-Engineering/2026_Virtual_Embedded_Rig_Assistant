# Photovoltaic yield (pvlib)

This plugin lets the agent estimate how much energy a PV system produces at a site: it checks the weather data, simulates the power of each array and inverter hour by hour with pvlib, shows the energy lost to inverter clipping, checks string voltages and currents against the inverter's datasheet limits and compares the production with the loads of your electrical model. Results go to `electrical-automation-results/`, next to the other electrical results, and turn stale when the loads, the project or the weather file change.

## What it needs

- **pv-design**, a Python script with pvlib that VERA installs itself with **Install dependencies**.
- **A weather file** in the workbench: an EPW file, a PVGIS TMY JSON file or a CSV with `time,ghi,dni,dhi,temp_air[,wind_speed]` whose times carry a UTC offset. The plugin downloads nothing; download one yourself (for example from PVGIS) or let the agent download it with your approval.
- **A PV project file** (`vera-pv-project`): the site, the weather file, the module and inverter values from their datasheets with their source, the arrays, the losses and, for load matching, the loads of the electrical model with a daily profile.

## How to use it

The agent uses the `pv-yield` skill.

- "Check the weather file of pv/roof.json."
- "Simulate the yield of the roof and tell me how much is clipped."
- "Compare 2 strings of 9 modules with 1 string of 18."
- "How much of the office load can the roof cover?"

## Risk and approvals

- **Safe** (runs without asking): every operation. The plugin reads files of the workbench and writes a new results folder; it never changes the project, the weather file or the electrical model, and it commands no inverter.

## Limits

The numbers are preliminary estimates for one weather scenario, not a yield guarantee. Shading enters only as a loss percentage; a missing datasheet value leaves its check "not evaluated". Grid connection approval stays outside the plugin.
