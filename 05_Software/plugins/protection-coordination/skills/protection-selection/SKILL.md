---
name: protection-selection
description: Select and check fuses and circuit breakers for circuits of the electrical model - run protection_coordination on the named circuits and candidates, then explain every pass, fail, unknown and not-evaluated criterion and every assumption, including selectivity, cascading and starter coordination from manufacturer tables. Use when asked to choose or verify protective devices, breaking capacity, overload protection, disconnection times, let-through energy, RCDs, selectivity, cascading or type 1/2 coordination.
---

The host tool `protection_coordination` evaluates and stores a result; it never changes the model and never
configures a device. It needs an `electrical_network` result and an industrial catalog.

## 1. Put equipment data in the model first

When a drive or another load states the RCD types it allows (its manual), add them as attribute `rcdTypes` on the
load or motor (`electrical_model_change`, approved by the user). Do this before running `electrical_network` if
you need to run it anyway; an `rcdTypes` change after the network run does not make the run refuse the network
result.

## 2. Run with what you know

Only `circuits` with `candidates` are required. Circuits take their ID or reference (`C2`), candidates their item ID
or order code (`A9F74216`); find candidates with `industrial_catalog` (`items` by category: miniature circuit
breakers, RCBOs, circuit breakers, moulded-case and motor circuit breakers, fuse links; 1..8 per circuit, 16 in
all). Everything else has a default that the result lists as an assumption:

- `network`: the newest network result whose values still hold. If the run says it is stale, run
  `electrical_network` again (skill `network-sizing`).
- `catalog`: the only catalog of the workbench.
- `breakingCapacity`: Icn for IEC 60898-1 devices and RCBOs, Icu for IEC 60947-2 devices. Name it when the
  project's profile says otherwise (for example Ics for a main switchboard).
- `disconnectionTime`: IEC 60364-4-41 for the network's earthing system - 0.4 s (TN) or 0.2 s (TT) for final
  circuits up to 32 A, 5 s or 1 s otherwise.
- `settings` per adjustable candidate, or `setting` per circuit: else Ib moved into the device's setting range.
- `assumedInstantaneousTripTime`: else the device standard's value (0.1 s or 0.2 s).

Ask the user only when two choices are equally plausible, for example two catalogs or a profile that names a
different capacity kind. Name `rcd` and `residualCurrentMax` when the circuit has an RCD, and selectivity or
cascading pairs and starters (protection + contactor, type 1 or 2) when the user asks for them.

## 3. Explain

Per circuit:

- each candidate's `selection` verdict and the failing criteria (breaking capacity, rated current, I2 <= 1.45 Iz,
  disconnection, let-through energy), with the cited values and the limits;
- the assumptions the run used (defaults and standard values) and which of them the user should confirm;
- every unknown with its reason (value outside the requested conditions, extracted only, no band point) and what
  data would close it;
- a disconnection passed by an RCD, and when the network gives no earth-fault current, the earth resistance or loop
  impedance it needs and that it must be measured;
- coordination: a pair without a manufacturer table is not evaluated; a table that does not state the prospective
  current leaves the starter unknown. Never state selectivity from overlapping curves.

Results are preliminary engineering support, not a verified design or a conformity statement.
