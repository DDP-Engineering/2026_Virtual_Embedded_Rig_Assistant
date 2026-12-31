# Electrical network and protection engines

## Routing

Select for the radial LV network engine: `electrical_network`, cable tables
`electrical-automation-tables/<id>.json`, load balance, cable sizing, voltage drop, fault currents and the
`electrical_model` report view (spec .agentic/specs/REQ-DATA-42ce122f.md, 05_Software/plugins/electrical-network/src/network.ts,
network-tool.ts, 05_Software/plugins/electrical-model/src/cable-table.ts, report.ts), and the LV protection engine: `protection_coordination`, breaking
capacity Icu/Ics/Icn, overload, disconnection bands, let-through energy, RCD, selectivity/cascading/starter tables
(spec .agentic/specs/REQ-DATA-a5673202.md, 05_Software/plugins/protection-coordination/src/protection.ts,
protection-tool.ts, 05_Software/plugins/electrical-model/src/result-change.ts).
Start at network.ts and protection.ts. Tests: the `*.test.ts` beside each file. The model, the
result contract and freshness, the industrial catalog and the tool gating belong to [electrical model](electrical-model.md); the engines that
build on these results belong to [drives, PFC and lighting engines](electrical-model-drives-pfc-lighting.md).

## Purpose and boundaries

Two first-party calculation engines over the electrical project model: the radial LV network engine with its
cable tables and the LV protection engine. Each engine is a pure function of the model, its input files and a
request; its write tool prepares one new result file on the shared write flow and never changes the model.

## Public interface

- Network engine (spec REQ-DATA-42ce122f): `cableTableSchema` of the electrical-model plugin (kind `vera-cable-table`, format 1, fixed
  units mm², A, °C, Ω/km), `cableTableDir` (`electrical-automation-tables`); `checkCableTable`/
  `parseCableTable`, `readCableTableFile(root, id)` -> {table, stamp}, `temperatureFactor`/`groupingFactor`/
  `tableRating` (next tabulated point, never interpolated); pure `analyzeNetwork({model, table, request, runId,
  now, ...})` -> ElectricalResult with `networkRequestSchema`, every field optional {cableTable? (the only
  table), source?, voltageTolerance? 6|10 (10), scenarios? 1..8 {id, title, simultaneity?, loads?} (one `normal`),
  voltageDropLimit? (5 %), voltageDropLimitLighting? (3 %), faultDuration?, faultDurations? {circuit: duration}
  (<=500, overrides the global one), assumedReactance? (0.08 Ω/km), feederDropShare? (0.5), motorStartDipLimit? (15 %)}; stable intermediate names (`designCurrent`, `ik3MaxStart`, `ik3MinEnd`, `ik1MinEnd`,
  `crossSection`, `currentCapacity`, `activePower:<s>`, `ik3Max`, ...) and criteria `current-capacity`,
  `voltage-drop`, `short-circuit-withstand`, `cable-section`, `short-circuit`. The result carries a `summary`
  (one row per circuit, 12 columns: Ib, In (or "proposed"), section, PE, Iz, drop at the end, maximum length,
  Ik3max at the start, Ik1min at the end, motor start dip, governing criterion, worst verdict), which the report renders right after
  "Needs attention", so a network of hundreds of circuits stays readable even when the 64 KiB report cuts the
  values table. Result lists hold 2000 entries (`electricalLimits.resultList`), summary rows 500.
- Tool `electrical_network` (write): runs the engine and prepares one new
  `electrical-automation-results/<run-id>/result.json` (run ID `YYYYMMDD-HHMMSS-<4 hex>`, before = absent) through
  `commitChange`; apply returns {path, runId, sha256, bytes, status, criteria counts, report}. `electrical_model`
  view `report` {runId} returns {runId, freshness, changed?, removed?, report} from `renderResultReport`, for any
  plugin's result (64 KiB at most). The report puts first what decides the next step - the verdict counts, a
  "Needs attention" list of the criteria that did not pass (fail, unknown, not-evaluated; 30 rows, notes cut at 160
  characters), messages and assumptions - then the criteria table, assemblies and values, and conditions, sources
  and provenance last, because the agent may see only the beginning of a tool result.
- Protection engine (spec REQ-DATA-a5673202): pure `analyzeProtection({model, network, catalog, catalogStamp, cable
  {k, text}, request, runId, now})` -> ElectricalResult with `protectionRequestSchema` {network? run ID (default: the
  newest usable electrical-network result), catalog? (default: the only catalog), breakingCapacity? Icu|Ics|Icn
  (default: Icn for IEC 60898-1 devices, Icu for IEC 60947-2 ones), assumedInstantaneousTripTime? (s), circuits 1..16
  {circuit (id or ref), protection?, candidates 1..8 (16 in all; item ids or order codes), setting? (A), settings?
  {item: A}, disconnectionTime? (s; default from IEC 60364-4-41 for the earthing system and the circuit), rcd?,
  residualCurrentMax? (mA)}, coordination? <=16 {kind
  selectivity|cascading, upstream, upstreamItem, downstream, downstreamItem}, starters? <=16 {circuit, protection,
  contactor, type 1|2}}; criteria `<name>:<orderCode>` (`device-kind`, `rated-voltage`, `poles`,
  `breaking-capacity`, `rated-current`, `conventional-tripping`, `disconnection-time`, `let-through-energy`,
  `selection`), `rcd-type`, `rcd-sensitivity`, `selectivity|cascading:<up>/<down>`, `starter-type-<n>:<p>/<c>`.
  Catalog values go through `selectItems` on a one-item catalog (coverage, conservative value, unconfirmed rules);
  band points through `findItems`; tables through `coordinationFor`.
- Tool `protection_coordination` (write): reads the model, the named or newest usable network result
  (`readResultFile`; refuses a missing, invalid or foreign one, and a stale one unless it changed only in data the
  network calculation does not read: `rcdTypes`, and of a protection object anything but its rated current,
  `curveCode` and `category`), the catalog and the cable table the network result names (k only when its
  sha256 prefix still matches; a table without k gives the same adiabatic k as the network; parallel cables give
  the stored Iz of all together and n x S) and prepares one new result through `prepareResultChange` (`result-change.ts`, shared
  with `electrical_network`: `newRun()`, checked result, one new file, report). The result copies the network
  result's inputs, so it goes stale with them.

## Invariants

- The network engine evaluates only a radial three-phase AC LV network (50..1000 V) from one transformer or
  supply point; a tie between busbars, another phase count, DC or an unknown voltage blocks the run; another
  source kind and a circuit with no cable or with unequal parallel cables are not evaluated; TT/IT earth faults are `not-evaluated`
  as expected (RCD protection) and do not make the run incomplete. Missing data takes a standard default recorded
  as an assumption (spec table "Absent"): pf 0.9 (heating 1), IE3 motor efficiency, phases from the load power,
  the table's only installation method, the method's reference ambient, one circuit, IEC temperature formula and
  Table B.52.17 grouping, adiabatic k (`adiabaticK`, IEC 60364-5-54 Annex A), reactance 0.08 Ω/km, ukr 4/6 %,
  EN 50588-1 losses, TN earthing, supply Ze = Z1min (the loop 2 Z1 + Z0 = 3 Z1min). Only a length or a source rating that is really absent
  leaves values unknown (REQ-REL-60a7e063). Sizing (REQ-FUNC-bc6a2e50): Iz >= max(Ib, In of the protecting
  device); a given section that fails a check fails `cable-section` and names the smallest passing section; a
  proposed feeder keeps its drop within `feederDropShare` of the strictest downstream limit (else the full limit);
  when no section meets everything, the smallest that carries the current is proposed with a fail and the fault
  currents downstream are still computed. The engine also proposes, per circuit: the breaker rating
  (`proposedRatedCurrent`, smallest standard rating >= Ib, 6..6300 A, when no protection gives In; a proposed cable
  must carry it); the PE (`protectiveConductorSection`, IEC 60364-5-54 Table 54.2 when the cable gives none, S/2
  rounded up to a table section, and used for Ik1); `maximumLengthVoltageDrop` and, in TN,
  `maximumLengthDisconnection` (Ik1min = Ia, Ia 5/10/20 x In by `curveCode`, C assumed; none for a fuse);
  `startDipTerminals`/`startDipBoard` of three-phase motors (Ist `startingCurrentRatio` x In, 7 assumed, cos 0.35,
  source without c or KT, cables at 70 °C; criterion `motor-start-dip` against 15 %, a design rule, not a
  standard clause; motor_drives does not compute dips). Equal cables routing one circuit (section, length,
  method) are n in parallel (`parallelCables`; Iz n x, each cable one circuit of the group, Z/n, withstand n x S);
  unequal ones are not evaluated; 2..4 parallel cables are proposed only when the largest section cannot carry the
  current. A load's `thirdHarmonicShare` (%) applies IEC 60364-5-52 Annex E bands on three-phase circuits
  (`neutralDesignCurrent` IN = 3 h Ib, `harmonicFactor`); the network never reads power_quality results.
- Fault currents follow the equivalent voltage source with cmax 1.05/1.10, cmin 0.95, feeder cQ 1.1/1.0 and KT
  for max and min, as pandapower 3.1.2 does; results state the method, edition and simplifications
  (REQ-FUNC-6a025b48). `electrical_network` writes only a new result file, never the model (REQ-FUNC-f4654788).
- The protection engine reads only the capacity kind the request names or the device standard implies (Icu
  `ultimateBreakingCapacity`, Ics `serviceBreakingCapacity` or ratio x Icu at the same conditions, Icn / fuse
  `ratedBreakingCapacity`) at the circuit voltage, by standard voltage pair (230/400, 400/690, 277/480; a value cited at
  the higher voltage holds at the lower); the generic `breakingCapacity` is never read. Where the catalog is silent the
  standard's own values stand in, each listed as an assumption: I2 ratio 1.45 (IEC 60898-1), 1.30 (IEC 60947-2), 1.6
  (gG); magnetic tolerance +20 %; curve bands 5/10/20 x In; instantaneous operating time 0.1 s / 0.2 s. A candidate
  that passes overload and breaking capacity passes let-through energy by IEC 60364-4-43 §435.1 unless a cited I²t
  decides. Disconnection passes from band points against Ik1min or, with a named RCD (or an RCBO), when Ik1min >=
  5 x IΔn, also in TT. RCD types cover each other (B > F > A > AC). Ib <= In uses the rated current at the reference
  condition; a magnetic multiple uses the top of the setting range unless the item says `magneticTripBasis: setting`.
  RCBO and MCCB categories are breakers; an aM fuse is not judged on overload; a passing cascading table lifts the
  downstream breaking-capacity fail. Selectivity, cascading and starter coordination come only from an applicable
  table for the exact items, no table is not-evaluated, and nothing is derived from curves (REQ-FUNC-b65fb9ee,
  REQ-FUNC-b9c2bc7d, REQ-FUNC-894dce2a, REQ-REL-8f88c502). `protection_coordination` writes only a new result file
  (REQ-REL-62b1aee8, REQ-FUNC-4dcdce2d).

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Network engine, request, result names | 05_Software/plugins/electrical-network/src/network.ts, spec REQ-DATA-42ce122f | network.test.ts beside it |
| Cable table format and lookups | 05_Software/plugins/electrical-model/src/cable-table-schema.ts, cable-table.ts | cable-table.test.ts beside them |
| Network tool, report view | 05_Software/plugins/electrical-network/src/network-tool.ts, 05_Software/plugins/electrical-model/src/report.ts, tools.ts | 05_Software/plugins/electrical-network/src/network-tool.test.ts |
| Protection engine, request, criteria | 05_Software/plugins/protection-coordination/src/protection.ts, spec REQ-DATA-a5673202 | protection.test.ts beside it |
| Protection tool, shared result write | 05_Software/plugins/protection-coordination/src/protection-tool.ts, 05_Software/plugins/electrical-model/src/result-change.ts | protection-tool.test.ts, 05_Software/plugins/electrical-network/src/network-tool.test.ts |

## Key behaviors

- REQ-DATA-42ce122f — accept only a strictly valid format-1 cable table.
- REQ-FUNC-6a60acb5 — balance P, Q and S per scenario with simultaneity and phase loading.
- REQ-FUNC-f1d93773 — design currents and single- and three-phase voltage drop along the path.
- REQ-FUNC-bc6a2e50 — size or check cables with installation method, temperature and grouping.
- REQ-FUNC-6a025b48 — maximum and minimum fault currents with the implemented method shown.
- REQ-REL-60a7e063 — unsupported networks and missing data never pass.
- REQ-FUNC-f4654788 — store network results through an approved prepared change, model unchanged.
- REQ-FUNC-8b895a77 — render a stored result as a report with its freshness.
- REQ-TEST-e3eb9076 — independent references (hand calculations, pandapower 3.1.2) with preset tolerances.
- REQ-DATA-a5673202 — accept only a strictly valid protection request.
- REQ-FUNC-b65fb9ee — breaking capacity of the named or implied kind at the circuit voltage against Ik3max.
- REQ-FUNC-f24b4131 — Ib <= In <= Iz and I2 <= 1.45 Iz with the cited ratio and setting range.
- REQ-FUNC-b9c2bc7d — automatic disconnection from band points or a named RCD against Ik1min.
- REQ-FUNC-884410b3 — let-through energy against k²S².
- REQ-FUNC-894dce2a — selectivity, cascading and starter coordination only from manufacturer tables.
- REQ-FUNC-870b4cdc — RCD type from the equipment, sensitivity from the profile.
- REQ-REL-8f88c502 — extracted, off-condition or other-kind data never passes; the standard fills catalog gaps as assumptions.
- REQ-REL-62b1aee8 — a missing, invalid or foreign network result is refused, a stale one unless only unread data changed.
- REQ-FUNC-4dcdce2d — protection results stored through an approved prepared change, stale with the network inputs.
- REQ-TEST-4ef52f14 — cited protection fixture and hand calculations.

## Files

- `05_Software/plugins/electrical-model/src/cable-table-schema.ts` — cable table format-1 schema, folder and limits.
- `05_Software/plugins/electrical-model/src/cable-table.ts` — table checks, confined reading, factor lookups.
- `05_Software/plugins/electrical-network/src/network.ts` — the radial LV network engine and its request schema.
- `05_Software/plugins/electrical-network/src/network-tool.ts` — the electrical_network write tool.
- `05_Software/plugins/electrical-model/src/report.ts` — Markdown report of a stored result.
- `05_Software/plugins/electrical-network/src/network.test.ts` — hand calculations, pandapower references, sizing, refusals.
- `05_Software/plugins/electrical-network/src/network-tool.test.ts` — prepared result, freshness, report view, plugin.
- `05_Software/plugins/electrical-model/src/cable-table.test.ts` — table format, lookups, the Nexans fixture.
- `05_Software/tests/fixtures/electrical-network/` — fictional network A, fictional test table, cited Nexans NYM-J table.
- `05_Software/tests/support/pandapower_network_check.py` — independent pandapower 3.1.2 fault-current references.
- `05_Software/plugins/protection-coordination/src/protection.ts` — the LV protection engine and its request schema.
- `05_Software/plugins/protection-coordination/src/protection-tool.ts` — the protection_coordination write tool.
- `05_Software/plugins/electrical-model/src/result-change.ts` — run IDs and the prepared write of a new result.
- `05_Software/plugins/protection-coordination/src/protection.test.ts` — criteria with hand calculations, refusals, fixture.
- `05_Software/plugins/protection-coordination/src/protection-tool.test.ts` — prepared result, stale refusal, k check, plugin.
- `05_Software/tests/fixtures/protection-coordination/cat-lv-protection.json` — cited iC60N, C10G, GV2ME14 and LC1D data.
