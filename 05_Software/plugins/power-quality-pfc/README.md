# power-quality-pfc

Reactive power compensation (power factor correction) at one board of VERA's electrical project model, from stored
network results, imported measurements and an industrial catalog.

- **The tool `power_quality`** is VERA's own write tool, offered only while this plugin is loaded (never in read-only
  sessions). It reads `electrical-automation-model.json`, optionally one CURRENT `electrical_network` result (stale ones
  are refused), a measurement file in `electrical-automation-measurements/` and one catalog in
  `electrical-automation-catalogs/`. It stores a new `electrical-automation-results/<run-id>/result.json` after
  approval, like a file write, with copies of the board, what it feeds and its source, so a later model change marks it
  stale. It never changes the model, switches no capacitor step and sets no regulator.
- **Measurements**: `<id>.json` (kind `vera-power-measurements`, format 1) names the board, the averaging interval,
  the nominal voltage and typed columns (P, Q, S, U, I, PF, DPF, THD, harmonic orders; P, Q, S also as kWh, kvarh,
  kVAh per interval); origin, licence, frequency and the sign and reactive-power conventions are optional with stated
  defaults. The rows are inline or in `<id>.csv` as the analyser or meter exports it: the header line is found by the
  column names, `;`, tab or `,` is detected, decimal commas, quoted or padded cells, ISO or local times (also date and time in two
  columns) and missing-value cells are read, undeclared columns and repeated timestamps are skipped, each with a message. Up to 200000 rows.
- **Per scenario and interval**: P, fundamental Q, displacement factor (lagging or leading) and total power factor
  P/S; the kvar need to the stated displacement target; the values after compensation with the distortion kept. A Q
  not declared fundamental is read as Q1 with a warning.
- **The bank**: a fixed bank only when it never exceeds Q1 (no capacitive operation at light load) and stays within the
  commonly applied 15 % of the transformer rating; otherwise an automatic bank of equal steps that reaches the target in
  every network scenario and in all but at most 1 % of the measured intervals (the share of intervals and of reactive
  energy left is reported), within the regulator's outputs, with a control-logic proposal (connect/disconnect rule,
  discharge delay) that is never applied.
- **Equipment** from cited catalog data: capacitor output at the network voltage and its rated voltage with tolerance
  and detuning, capacitor current with the measured harmonic voltages at the highest measured voltage, non-linear
  share, capacitor-duty contactor kvar, step protection for the permissible current and the inrush; a capacitor/reactor
  output only from a cited `detuned step` table.
- **Resonance**: the parallel resonance order of each bank state from the board's fault level (stated
  `shortCircuitPower`, else the network result, else the transformer's Sn / uk) against the measured harmonic orders;
  orders nobody measured are noted, not judged. The guide's Gh/Ssc rule classifies the installation; when it needs
  harmonic filtering, no filter is designed.
- **Defaults**: voltage tolerance 10 %, resonance margin 0.1 of the order, harmonic threshold 0.5 % of the fundamental,
  50 Hz; each default used is listed in the result's assumptions.
- **Skill**: `power-factor-correction`, the workflow from the data to a reviewed result.

Results are preliminary engineering support: no verified design, no conformity statement and no full power-quality
report. The exact formats are the specifications REQ-DATA-4dc5e2c7, REQ-DATA-42ce122f, REQ-DATA-d7e27def and
REQ-DATA-06c0bd54 in VERA's `.agentic/specs/`.
