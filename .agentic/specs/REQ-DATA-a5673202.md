# REQ-DATA-a5673202 — Protection request, catalog conventions and the protection coordination result, format 1

## Behavior

The plugin `protection-coordination` (ecosystem `electrical`) brings the skill, the engine and the
write tool `protection_coordination`. One run reads the electrical model (REQ-DATA-06c0bd54), ONE stored
`electrical-network` result (REQ-DATA-42ce122f) whose values still hold for the model, ONE industrial catalog
(REQ-DATA-d7e27def) and the cable table the network result names, evaluates candidate fuses and breakers per circuit
and the requested coordination pairs, and prepares one new result file
`electrical-automation-results/<run-id>/result.json` (format 1 of the PWR-00 result contract). The model, the
catalog and every device are only read; nothing is configured.

The engine is "VERA LV protection 1" (`vera-lv-protection-1`). It is preliminary engineering support, not a
verified design and no conformity statement. Where the request or the catalog is silent the engine uses the default
or the standard's own value named below and lists it in `assumptions`; it refuses only a request it cannot read.

## Request (`protection_coordination` arguments)

```json
{"network": "20261115-101500-ab12", "catalog": "cat-lv-protection", "breakingCapacity": "Icu",
 "assumedInstantaneousTripTime": 0.1,
 "circuits": [{"circuit": "cir-l1", "protection": "prt-f2", "candidates": ["itm-a9f74216", "C10G20"],
               "setting": 9, "settings": {"GV2ME14": 8}, "disconnectionTime": 0.4, "rcd": "itm-...",
               "residualCurrentMax": 30}],
 "coordination": [{"kind": "selectivity", "upstream": "cir-f1", "upstreamItem": "itm-a9f74340",
                   "downstream": "cir-l1", "downstreamItem": "itm-a9f74216"}],
 "starters": [{"circuit": "cir-m1", "protection": "itm-c10g20", "contactor": "itm-lc1d09p7", "type": 2}]}
```

The request is a tool schema in every session that loads the plugin's tool module, so it is compact: numbers carry fixed units and bounds are
checked as refinements. Only `circuits` is required.

- `network` (optional): a run ID (`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`). Without it the newest
  `electrical-network` result whose values still hold is used (assumption `Network result <id>: the newest current
  electrical-network result ...`); without any: `The workbench has no electrical-network result: run
  electrical_network first.` A named result must exist, be valid and come from `producer.plugin`
  `electrical-network` / operation `network`. A result whose changed inputs differ only in data the network
  calculation does not read - attribute `rcdTypes`, and of a protection object everything but `ratedCurrent`, attributes `curveCode` and `category` - is
  used: those inputs carry the current entity in the protection result and a message names them. Otherwise:
  `The result <id> does not exist.` / `... is invalid: ...`, `The result <id> was not produced by
  electrical-network.`, `The network result <id> is stale (changed: ...; removed: ...): run electrical_network
  again.`
- `catalog` (optional): a catalog ID, read tolerantly (`readCatalogFile`; its read warnings are one message). Without it the only valid catalog of the
  workbench (assumption); with none or several: `The workbench has no valid industrial catalog in ...` / `Name the
  catalog: the workbench has ...`.
- `breakingCapacity` (optional): `Icu` | `Ics` | `Icn`. Without it each breaker is checked by the kind of its
  standard: Icn for an IEC 60898-1 or IEC 61009-1 device (category miniature circuit breaker or RCBO) unless it
  cites only Icu, Icu for an IEC 60947-2 device unless it cites only Icn (assumption; condition
  `breakingCapacityBasis` `by device standard: ...`). When a defaulted Icn does not pass and the device also cites
  Icu, the note says to name `Icu` where IEC 60947-2 applies.
- `assumedInstantaneousTripTime` (optional, s, 0 < t <= 1): stands in for a missing `magneticTripTimeMax` instead
  of the standard's value; recorded as an assumption and a condition.
- `circuits` 1..16, unique; `circuit` is a circuit object of the model by ID or `ref`, `protection` (optional) a
  protection object by ID or `ref` that `protects` that circuit, `candidates` 1..8 unique catalog items by ID or
  exact order code, at most 16 candidates over all circuits. `settings` (A per candidate ID or order code) and
  `setting` (A, the circuit's default for adjustable candidates without their own) are the overload setting Ir.
  `disconnectionTime` (s, 0 < t <= 60) is the required automatic disconnection time. `rcd` names a catalog item of
  category `residual-current-device` or an RCBO; `residualCurrentMax` (mA, 0 < x <= 1e4) the maximum rated residual
  operating current from the profile.
- `coordination` <= 16: `kind` `selectivity` | `cascading`; `upstream`/`upstreamItem` and
  `downstream`/`downstreamItem` name requested circuits and one of their candidates each (IDs, refs or order codes);
  the upstream circuit must feed the downstream one (directly or through boards).
- `starters` <= 16: `circuit` a requested circuit, `protection` one of its candidates, `contactor` a catalog item,
  `type` 1 | 2.
- Strict: an unknown key, a circuit, protection object or item that the model or the catalog does not have under
  that ID, ref or order code (or has several times), a protection object that does not protect the circuit, a
  coordination or starter item that is not a candidate of its circuit, or an upstream circuit that does not feed the
  downstream one throw before anything is prepared. A `settings` key that is not a candidate is ignored with a
  message.

## Catalog conventions read by the engine

Product kind from the family `category` (case, spacing and dash variants folded by the shared text normaliser,
`05_Software/plugins/electrical-model/src/text.ts`): any category ending in `circuit-breaker`
(`circuit-breaker`, `miniature-circuit-breaker`, `motor-circuit-breaker`, `moulded-case-circuit-breaker`, ...),
`mcb`, `mccb`, and an RCBO (`rcbo`, `residual-current-...-overcurrent...`) are breakers; `fuse-link` or `fuse` is a
fuse; `residual-current-device` is an RCD (only for `rcd`). Miniature circuit breakers and RCBOs follow IEC
60898-1 / IEC 61009-1, other breakers IEC 60947-2, fuses IEC 60269-1. Any other category: criterion `device-kind`
not-evaluated and no further criterion for that candidate.

| Parameter / attribute | Unit | Meaning |
|---|---|---|
| `ratedVoltage` (condition `currentKind` AC) | V | Ue; must reach the circuit voltage |
| attribute `poles` | text | `3P`, `2P`, `1P+N`, ...: protected poles = leading number (breakers) |
| `ultimateBreakingCapacity` | A | Icu (IEC 60947-2), conditions `voltage`/`voltageMin`/`voltageMax` |
| `serviceBreakingCapacity`, `serviceBreakingCapacityRatio` | A, ratio | Ics directly, or ratio x Icu at the same voltage |
| `ratedBreakingCapacity` | A | Icn of an IEC 60898-1 breaker, or the rated breaking capacity of a fuse link |
| `ratedCurrent` | A | In of a fixed device; the value without an `ambientTemperature...` condition, else the one at 30 °C, is the reference |
| `settingCurrentMin`, `settingCurrentMax` | A | setting range of an adjustable device |
| `conventionalTrippingCurrentRatio` | ratio | I2 / In (or I2 / Ir); the largest cited value counts |
| `magneticTripCurrent` or `magneticTripMultiple` | A or ratio x In | nominal instantaneous trip current Im |
| attribute `magneticTripBasis` | text | `setting`: a `magneticTripMultiple` of an adjustable device refers to the setting |
| attribute `curveCode` | text | `B`, `C`, `D` of an IEC 60898-1 breaker |
| `magneticTripTolerance` | % | tolerance of Im; the band's upper edge is Im x (1 + tolerance) |
| `magneticTripTimeMax` | s | maximum operating time of the instantaneous release |
| `tripCurrentMax` (condition `tripTime` only) | A | band point: at or above this current the device operates within `tripTime`; a point with any other condition is not used |
| `letThroughEnergy` (conditions `prospectiveCurrentMax`, `voltage...`) | A²s | let-through I²t |
| attribute `rcdType`, `residualOperatingCurrent` | text, A | RCD type (AC, A, F, B) and IΔn of an RCD or RCBO |
| attribute `fuseClass` | text | `gG`, `aM`, ... for starter tables |

The generic `breakingCapacity` names no capacity kind and is never read. Values follow the catalog selection rules
(REQ-FUNC-742db7ea): only confirmed values whose conditions cover the requested ones count; the most conservative one
decides; absent, extracted or off-condition values are unknown with their reason (a value cited without conditions
is reported as `cited for no stated conditions`). A breaking capacity or I²t cited only at a voltage above the
circuit voltage (`voltage` or `voltageMin`) is taken to hold at the circuit voltage; the note says `cited at <U> V,
which also holds at <u> V`.

Coordination tables read by `kind` (compared by the shared text normaliser; attributes `fuseClass`, `curveCode`,
`magneticTripBasis` likewise):

| kind | entry items | parameter | requested conditions |
|---|---|---|---|
| `selectivity` | [upstream, downstream] in this order | `selectivityLimit` (A) | `voltage` |
| `cascading` | [upstream, downstream] in this order | `enhancedBreakingCapacity` (A) | `voltage` |
| `fuse coordination type 1` / `type 2` | contactor | `fuseRating` (A, condition `fuseClass`) | `voltage`, `circuit` power, `prospectiveCurrent` |
| `breaker coordination type 1` / `type 2` | breaker, contactor | (entry = tested combination) | `voltage`, `circuit` power, `prospectiveCurrent` |

Model inputs: circuit `phases` (else 3 when it feeds a board, a busbar or a three-phase load, 1 when every fed load
is single-phase), the cable that `routes` the circuit (equal cables in parallel: Iz of all together and n x S from
the network result's `parallelCables`), loads and motors the circuit feeds with attribute `rcdTypes`
(comma list of allowed RCD types stated by the equipment). A circuit that feeds no board or busbar is a final
circuit.

## Method (implemented)

Circuit voltage U: Un from the network result (`nominalVoltage`) for three-phase circuits; for single-phase circuits
the phase voltage of the standard pair 230/400, 400/690 or 277/480 V, else Un/sqrt(3). From the network result:
`designCurrent` Ib, `ik3MaxStart`, `ik1MinEnd` of the circuit; `currentCapacity` Iz and `crossSection` S of its
cable; `earthing`; k of the cable table the result names, else, like the network, the adiabatic k of IEC 60364-5-54 Annex A from the
cable's operating and short-circuit temperatures (its sha256 prefix must still match, else k is unknown).

Per candidate (criterion id `<name>:<orderCode>`, subject the circuit):

- `rated-voltage`: Ue >= U.
- `poles` (breakers): protected poles >= 3 for a three-phase circuit, >= 1 for a single-phase one (neutral switching
  is the profile's matter and not evaluated).
- `breaking-capacity`: breakers by the requested or defaulted basis, fuses by `ratedBreakingCapacity`, covering
  `voltage` U (or cited at a higher voltage: `voltagesAbove` of the industrial catalog, the rule industrial_catalog
  also applies), >= Ik3max at the circuit origin. A capacity of another kind never
  substitutes. A passing cascading pair whose downstream item is this candidate turns a fail or unknown into a pass
  with the table's enhanced breaking capacity (`Lifted by cascading: ...`).
- `rated-current`: Ib <= In <= Iz. In is the reference rated current of a fixed device (smallest and largest cited
  reference value for Ib and Iz), or for an adjustable device the candidate's `settings` value (outside the cited
  range: fail), else the circuit's `setting` when it lies in the range, else Ib moved into the range (assumption).
  aM fuse links (`fuseClass` aM): only Ib <= In; In <= Iz and I2 are not applicable, overload protection comes from
  another device.
- `conventional-tripping`: I2 = ratio x In <= 1.45 Iz. Without a cited ratio the standard's: 1.45 (IEC 60898-1,
  IEC 61009-1), 1.30 (IEC 60947-2), gG fuses 1.6 from 16 A, 1.9 above 4 A, 2.1 up to 4 A (IEC 60269-1), each an
  assumption naming the standard.
- `disconnection-time`: the required time t is `disconnectionTime`, else IEC 60364-4-41: in TN (and an earthing the
  network result does not state, treated as TN) 0.4 s for final circuits up to 32 A (0.2 s above U0 250 V) and 5 s
  otherwise; in TT 0.2 s (0.07 s) and 1 s (assumption; the note says which case). Points = confirmed
  `tripCurrentMax` with `tripTime` <= t, plus for breakers the instantaneous upper edge: Im x (1 + tolerance), Im
  from `magneticTripCurrent` or `magneticTripMultiple` x In - for an adjustable device x the setting only with
  `magneticTripBasis` `setting`, else x the top of the setting range (the higher current, said in the note) - and
  without a cited tolerance + 20 % (IEC 60947-2); without any magnetic value the curve band 5 / 10 / 20 x In of
  curve B / C / D (IEC 60898-1). Its operating time is `magneticTripTimeMax`, else `assumedInstantaneousTripTime`,
  else 0.1 s (IEC 60898-1, IEC 61009-1) or 0.2 s (IEC 60947-2), and counts when <= t. Pass when Ik1min >= the
  lowest point; fail when a point is given at exactly t and Ik1min is below it; unknown otherwise. When the
  overcurrent device does not pass and an RCD is named for the circuit (or the candidate is an RCBO) with a cited
  IΔn and t >= 0.15 s: pass when Ik1min >= 5 x IΔn (an RCD operates within 0.15 s there, IEC 61008-1 / IEC
  61009-1); without an Ik1min (TT, data) pass with the condition the network cannot confirm - RA <= 50 V / IΔn in TT,
  Zs <= U0 / (5 x IΔn) otherwise - stated in the note, an assumption and a message.
- `let-through-energy`: cited I²t covering `prospectiveCurrent` Ik3max and `voltage` U (or cited at a higher
  voltage, `voltagesAbove`) <= k²S². When no such comparison is possible (no cited I²t, k or S unknown) and both overload criteria
  and the breaking capacity pass: pass by IEC 60364-4-43 §435.1 with the reason in the note; otherwise unknown.
- `selection`: pass when every criterion of the candidate passes, fail when one fails, unknown otherwise.

Per circuit: `rcd-type` when an RCD is named: pass when the RCD's `rcdType` is one the fed equipment allows
(`rcdTypes`) or covers it - B covers F, A and AC; F covers A and AC; A covers AC - fail otherwise, unknown without
`rcdType`, not-evaluated when the equipment states none. Allowed types without a named RCD give a message, not a
criterion. `rcd-sensitivity` (with `residualCurrentMax`): IΔn <= maximum; fail without an RCD.

Per pair: `selectivity:<up>/<down>` and `cascading:<up>/<down>` (subject the downstream circuit) from the
applicable table entry listing exactly [upstream, downstream] in that order (an entry for the reverse direction says
nothing), looked up at U and, for a single-phase circuit, also at Un: limit >= Ik3max at the downstream origin
passes, below fails; no applicable table not-evaluated; an extracted value or an unevaluated requested condition
unknown. Per starter: `starter-type-<n>:<protection>/<contactor>` (subject the circuit): fuse - the fuse's
`fuseClass` equals the rating's `fuseClass` condition (a rating without one is unknown) and In <= `fuseRating`;
breaker - an applicable entry; the requested `prospectiveCurrent` Ik3max must be named by the table, else unknown.
Coordination is never derived from curves.

## Result written

`producer {plugin: "protection-coordination", operation: "protection", engine {name: "vera-lv-protection",
version: "1.0.0"}}`, `method {id: "vera-lv-protection-1", title, reference: "IEC 60364-4-41/-4-43 checks as
implemented; catalog <id> <version>; network run <id>"}`, `preliminary: true`, `catalog {id, version}`. `inputs`:
every input of the network result plus the protection objects, loads, motors and relations this run read.
`conditions`: `networkRun`, `catalog` (id, version, sha256 prefix), `breakingCapacityBasis`, `cableTable`,
`assumedInstantaneousTripTime`, `disconnectionTime<N>` (text: circuit and time, when the request gives one).
`assumptions`: the fixed method statements plus every default and standard value this run used. Intermediate
values: per circuit
`voltage` V and `thermalWithstand` A²s; per candidate `breakingCapacity:<code>` kA, `ratedCurrent:<code>` A,
`conventionalTrippingCurrent:<code>` A, `disconnectionCurrent:<code>` A, `letThroughEnergy:<code>` A²s.
Status: `completed` when every criterion is pass or fail, `incomplete` otherwise; lists over 2000 entries and inputs
over 1000 are cut with the status `incomplete` and a message; a result over 4 MiB is refused.
