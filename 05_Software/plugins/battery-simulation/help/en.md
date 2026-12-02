# Battery cell simulation (PyBaMM)

This plugin lets the agent simulate one lithium-ion cell with PyBaMM: how its voltage, state of charge and temperature evolve over a load profile, when a voltage, SOC or temperature limit stops it, how the result changes across a sweep, and how well the model matches a measured discharge. It can simulate the per-cell profile of a battery sized with battery-ups-sizing. Results go to `electrical-automation-results/`, next to the other electrical results, and turn stale when the project, the profile or the measured data change.

## What it needs

- **cell-sim**, a Python script with PyBaMM that VERA installs itself with **Install dependencies**.
- **A simulation project file** (`vera-cell-simulation`): the model, the parameter set and any overrides with their source, the initial SOC, the ambient temperature, the limits and the profile.
- The parameter set describes the cell it was measured on (ORegan2022 = LG M50, 5 Ah) and is valid inside its declared range (about 25-27.5 °C, discharges up to C/2 with DFN or SPMe lumped, up to C/10 otherwise); outside it a run is refused unless you accept a preliminary extrapolation.

## How to use it

The agent uses the `cell-simulation` skill.

- "Simulate the LG M50 cell at C/2 from full and show me the voltage and temperature."
- "Do the cells of the sized UPS battery stay above 3.0 V for the 15 minutes?"
- "Sweep the ambient from 25 to 27 °C."
- "Compare the simulation with my measured C/2 discharge."

## Risk and approvals

- **Safe** (runs without asking): every operation. The plugin reads files of the workbench and writes a new results folder; PyBaMM telemetry is off, nothing is downloaded, and no cell or BMS is commanded.

## Limits

One cell is simulated; a battery is taken as identical, balanced cells. There is no ageing model, so no cycle life or lifetime is predicted. A solver failure is reported with its diagnostic, never as a result.
