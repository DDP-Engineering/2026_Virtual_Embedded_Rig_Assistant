# protection-coordination

Fuse and circuit-breaker checks for circuits of VERA's electrical project model, built on a stored network result
and an industrial catalog.

- **The tool `protection_coordination`** is VERA's own write tool, offered while a plugin of the electrical or
  automation ecosystem is loaded (never in read-only sessions). It reads `electrical-automation-model.json`, one
  `electrical_network` result, one catalog in `electrical-automation-catalogs/` and the cable table the network
  result names, evaluates the candidates you name per circuit and stores a new
  `electrical-automation-results/<run-id>/result.json` after approval, like a file write. Only circuits and
  candidates are required: circuits by ID or reference, candidates by item ID or order code. Without a named run it
  takes the newest network result whose values still hold, without a catalog the only one. A model change the
  network calculation does not read (RCD types, protection-object data other than the rated current) keeps the
  network result usable; any other change refuses it. The result copies the network result's inputs, so a later
  model change marks both stale. It never changes the model and never configures a device or a relay setting.
- **Per candidate**: rated voltage; protected poles (breakers); breaking capacity of the kind the request names, or
  the device standard's kind (Icn for IEC 60898-1 and RCBOs, Icu for IEC 60947-2; fuse links by their rated
  breaking capacity), at the circuit voltage against the maximum fault current at the circuit origin, lifted by a
  passing cascading table; Ib <= In <= Iz with the rated current at the reference condition or the setting (per
  candidate, else the circuit's, else Ib moved into the range); I2 = conventional ratio x In <= 1.45 Iz; automatic
  disconnection within the required time (from the request, else IEC 60364-4-41 for the earthing system) from
  cited band points and the instantaneous band, or by a named RCD at 5 x IΔn; let-through energy against k²S², or
  a pass by IEC 60364-4-43 §435.1 when the device protects against overload and breaks the fault current; and a
  selection verdict. aM fuse links are checked only for carrying Ib.
- **Per circuit and pair**: RCD type against the types the fed equipment allows (attribute `rcdTypes`; B covers F, A
  and AC, F covers A and AC, A covers AC) and sensitivity against the profile's maximum; selectivity, cascading and
  type 1 / type 2 starter coordination only from the catalog's manufacturer tables for exactly those products and
  conditions. Without such a table the pair is not evaluated; curve overlap is never used.
- **Data rules**: confirmed catalog values whose conditions cover the circuit count; a value cited at a higher
  voltage holds at a lower one. Where the catalog is silent the standard's own value is used (conventional ratio,
  instantaneous tolerance + 20 %, curve band, operating time) and every such value and every default appears in the
  result's assumptions. An extracted or off-condition value stays unknown; Icu, Ics and Icn are never substituted
  for one another.
- **Skill**: `protection-selection`, the workflow from the network result to a reviewed protection result.

Results are preliminary engineering support: no verified design, no conformity statement and no safety
certification. The exact formats are the specifications REQ-DATA-a5673202, REQ-DATA-42ce122f, REQ-DATA-d7e27def
and REQ-DATA-06c0bd54 in VERA's `.agentic/specs/`.
