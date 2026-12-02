# Power quality and reactive compensation

Power quality and reactive compensation gives the agent VERA's built-in `power_quality` tool for power factor correction at one board. It imports P/Q/S and harmonic measurement files in a declared format and, per network scenario and measured interval, gives the active and fundamental reactive power, the displacement factor and the total power factor under distortion, the kvar needed to reach a target, a fixed or automatic bank of equal steps with a proposed control logic, overcompensation at light load, capacitor, detuned reactor, contactor and step protection checks against cited catalog data, and the parallel resonance against the measured harmonic orders. Every result states its sources, units, assumptions and limits. It proposes; it never switches a step or sets a regulator.

## What it needs

- No programs: the plugin brings a skill, and the agent uses VERA's built-in tool, which is offered only while the plugin is enabled. There is nothing to install.
- The board in the electrical project model, with a current network result (skill `network-sizing`), a measurement file, or both. The fault level for the resonance check comes from the fault level you state, else the network result, else the supplying transformer.
- For measurements: the CSV exactly as your power analyser or energy meter exports it (`;` or `,`, decimal comma, local time, date and time in separate columns and kWh/kvarh interval data are fine), described by a small file with the board, interval, nominal voltage and the column names and units. What the export does not state (sign conventions, frequency, whether Q is fundamental) takes a default that the result lists as an assumption.
- The target power factor from your tariff and, when you know them, the regulator's outputs and the power of the non-linear loads. Voltage tolerance (10 %), resonance margin (10 %) and harmonic threshold (0.5 %) have defaults you can change. Cited catalog data (capacitors, reactors, contactors, protection) for the equipment checks.

## How to use it

- "Import this analyser export for the main board and show the displacement and the total power factor." (skill `power-factor-correction`)
- "How many kvar do I need to reach 0.95 at this board, in every scenario?"
- "Propose a fixed or automatic bank and explain why, including overcompensation at the lightest load."
- "Check these capacitors, detuned reactors and contactors against the catalog."
- "Does the bank resonate near a measured harmonic order with a 20 MVA fault level?"
- "The analyser measures fundamental Q: declare it so in the measurement file."

Measurement files go to `electrical-automation-measurements/` and each result to `electrical-automation-results/<run-id>/`; a result never overwrites an earlier one and is marked stale when the model changes.

## Risk and approvals

The tool is a write tool: it is not offered in Read-only sessions, and VERA asks before it stores a result or a measurement file, as for any file write. It changes no model, switches no capacitor step and sets no regulator. There are no device-read, device-write or irreversible commands.

## Limits

- Windows x64 and Linux x64. Verified on Windows x64 and WSL2; not yet run on native Ubuntu x64.
- Preliminary engineering support: no verified design, no conformity statement and no full power-quality report. Capacitors correct the displacement part only.
- Defaults are listed as assumptions in every result. Without harmonic measurements or any fault level the resonance verdict is unknown; harmonic orders that were not measured are noted, not judged. A capacitor and reactor pair's output is accepted only from a cited table.
- No filter design and no switching transients. Resonance is checked at the maximum fault level and, when the network result holds it, at the minimum.
