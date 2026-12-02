# electrical-network

Load balance, cable sizing, voltage drop and fault currents for radial low-voltage networks in VERA's electrical
project model.

- **The tool `electrical_network`** is VERA's own write tool, offered while a plugin of the electrical or
  automation ecosystem is loaded (never in read-only sessions). It reads `electrical-automation-model.json` and
  one cable table, calculates the network fed by one source and stores a new
  `electrical-automation-results/<run-id>/result.json` after approval, like a file write. It never changes the
  model, a schematic or an approved selection. `electrical_model` view `report` shows a stored result again with
  its freshness: a result whose inputs changed in the model is stale.
- **Scope**: one transformer (Dyn for earth faults) or LV supply point, three-phase AC up to 1000 V, radial feeds
  (board, busbar, circuit, load, motor), one cable or equal parallel cables per circuit. Meshed networks, ties
  between busbars, unequal parallel cables, generators, UPS, PV and DC are reported as not evaluated or block the
  run.
- **Method** (shown in each result): load balance per scenario with demand, load and simultaneity factors; phase
  and neutral currents; design currents; cable cross-sections checked or proposed from the table with its
  temperature and grouping factors (next tabulated point, never interpolated; IEC 60364-5-52's formula or Table
  B.52.17 where the table has none), a proposed feeder kept within `feederDropShare` (default 0.5) of the drop
  limit of the circuits it feeds; voltage drop sqrt(3)·I·L·(R cos φ +
  X sin φ) or 2·I·L·(…) from the source's LV terminals; fault currents by the impedance method with the c factors
  and the transformer correction KT of IEC 60909-0:2016: Ik3 max and peak at boards and circuit origins, Ik3 min
  and, in TN systems, Ik1 min at circuit ends; with a fault duration (global or per circuit), the adiabatic
  withstand S ≥ I·√t/k; in TN systems a final circuit up to 32 A also keeps Ik1min at its end at or above the
  instantaneous trip of its device (curve C when none is given), for the 0.4 s disconnection of IEC 60364-4-41.
- **Proposals and checks per circuit**: the device rating from the standard series with Ib ≤ In ≤ Iz when no
  protection gives In; the protective conductor of IEC 60364-5-54 Table 54.2 when none is given; up to 4 equal
  cables in parallel when the largest section cannot carry the current; sizing on the neutral current with third
  harmonics (`thirdHarmonicShare` of a load, IEC 60364-5-52 Annex E); the maximum length for the voltage drop and,
  in TN systems, for disconnection (Ik1 min ≥ 5/10/20 x In for curve B/C/D); and the voltage dip at a three-phase
  motor's start at its terminals and board, against `motorStartDipLimit` (default 15 %).
- **Defaults**: every request field is optional (the only cable table, tolerance 10 %, one scenario, drop limits 5 %
  and 3 % of IEC 60364-5-52 Annex G). Missing model data takes a standard value or a stated default - power
  factor 0.9, IE3 motor efficiency, the table's only installation method, its reference ambient, one circuit,
  0.08 Ω/km, k of IEC 60364-5-54 Annex A, Dyn11, EN 50588-1 load losses, an infinite upstream network, PE of
  Table 54.2, curve C for the disconnection length, a starting current of 7 x In - and each is listed as an
  assumption. The report opens with a summary row per circuit.
- **Cable tables** are workbench files `electrical-automation-tables/<id>.json` (kind `vera-cable-table`, format
  1): the cable's material, insulation and temperatures, conductor resistance and reactance per cross-section,
  ratings per installation method and loaded conductors, and the temperature and grouping factors, all from one
  cited source with its licence terms. VERA ships no IEC 60364-5-52 table: type the values your project may use
  from a manufacturer datasheet or a standard you hold, with the page or table.
- **Skill**: `network-sizing`, the workflow from model data to a reviewed result.

Results are preliminary engineering support: no verified design, no conformity statement and no safety
certification. Protective device selection, disconnection times and selectivity belong to protection
coordination. The exact formats are the specifications REQ-DATA-42ce122f and REQ-DATA-06c0bd54 in VERA's
`.agentic/specs/`.
