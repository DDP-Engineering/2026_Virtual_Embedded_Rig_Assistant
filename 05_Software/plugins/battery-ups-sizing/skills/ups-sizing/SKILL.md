---
name: ups-sizing
description: Size a UPS battery with the battery-ups-sizing plugin - write the sizing project from the battery and UPS datasheets, resolve the load profile from the electrical model, estimate autonomy from discharge tables, check voltage, power, current, charger and temperature limits, size and rank candidate batteries from the project or an industrial catalog and compare systems. Use when the user asks how long a UPS or battery bank lasts, how many battery strings a load needs, or which battery fits a UPS.
---

Use `run_program` with program `ups-sizing`. Everything is offline: it reads the project, the electrical model and
a catalog, writes a new folder under `electrical-automation-results/` and never changes its inputs. It charges,
discharges or commands nothing.

## 1. Manufacturer data - never invent it

Autonomy comes from the battery manufacturer's discharge table: watts (or amperes) per block or per cell that the
battery delivers for a duration down to an end voltage per cell, at a temperature (often "constant power discharge
characteristics, W/cell at 25 °C"). Copy the table rows the datasheet prints, with its source. Take the UPS rated
power, DC nominal voltage, end-of-discharge (cut-off) voltage, maximum DC voltage, battery-mode efficiency and
charger current from the UPS datasheet. Without a table the run falls back to a preliminary Wh estimate whose pass
is only "unknown" - say so and ask for the table. A Peukert exponent is only for lead-acid or nickel-cadmium data
that state one.

## 2. The project file

`{"kind": "vera-ups-project", "format": 1, "id": "ups-...", "title"?, "electricalModel"?, "sources": [{id "src-...",
kind datasheet|standard|drawing|measurement|user|calculation|other, title, revision?, uri?}], "profile": {"steps":
[{duration, loads?: [model load or motor IDs], power?, apparentPower?, label?}], "supply"?: model source ID,
"shed"?: [IDs]}, "requiredAutonomy", "conditions": {ambientTemperature, stateOfHealth, designMargin,
depthOfDischarge?}, "batteries": [{id "bat-...", chemistry lead-acid|lithium-ion|nickel-cadmium|other,
cellsPerBlock, nominalVoltage, ratedCapacity?, ratedHours?, ratedEnergy?, discharge?: [{basis power|current, per
block|cell, endVoltagePerCell, temperature, durationUnit, valueUnit, source, points: [[duration, value], ...]}],
temperatureFactors?: {source, referenceTemperature, points: [[°C, factor]]}, endVoltagePerCellMin?,
floatVoltagePerCell?, maxDischargeCurrent? (per string), maxChargeCurrent?, dischargeTemperatureMin/Max?,
peukertExponent?}], "ups": [{id "ups-...", ratedPower, ratedApparentPower?, dcNominalVoltage?, dcVoltageMin?,
dcVoltageMax?, efficiency?: {source, points: [[load %, efficiency %]]}, chargerCurrentMax?, maxStrings?,
operatingTemperatureMin/Max?, runtimes?}], "systems": [{id "sys-...", ups, battery, blocksPerString, strings}],
"candidates"?: {ups, batteries?, catalog?, maxStrings}}`.

Every quantity is `{"value": n, "unit": "W"}` with a unit of VERA's electrical unit table (capacity in `Ah`); battery
and UPS quantities and tables need `"source": {"id": "src-..."}`. Ask for the ambient temperature, the state of
health at end of life (for example 80 %) and the design margin (for example 1.1 or 1.25) - do not choose them. The
last profile step holds until the battery is exhausted. Name the UPS output as `supply` so loads fed from it but
missing from the profile are found; list loads switched off on purpose under `shed`.

## 3. Operations

- `ups-sizing validate-profile --project p.json`: the power, apparent power and energy per step; exit 3 names loads
  whose power the model does not state.
- `estimate-autonomy --project p.json [--system sys-a]`: autonomy, load and battery energy, losses, peak power and
  capability, and all checks per system.
- `check-constraints --project p.json`: `series-voltage`, `end-voltage-min`, `float-voltage-max`, `peak-power`,
  `peak-apparent-power`, `peak-discharge-current`, `charger-current`, `battery-temperature`, `ups-temperature`,
  `strings-max`.
- `size-candidates --project p.json [--catalog cat-...]`: blocks per string from the DC bus, the strings the
  requirement needs, eligible / conditional / eliminated with the reason, ranked by blocks. Catalog items count only
  in the category `battery` (a capacitor bank never does).
- `compare --project p.json --system a --system b`: 2 to 10 systems side by side.
- `report --run electrical-automation-results/<run-id>`: the Markdown report.

## 4. Reporting

Quote autonomy and strings with the run ID and the table basis. Status `incomplete` means an unknown load power or a
profile that does not match the loads fed from the supply: say which. An `unknown` autonomy verdict means the
estimate rests on an optimistic assumption (listed under assumptions) or the requirement lies beyond the table: never
present it as a pass. Report failed and not-evaluated checks. A result listed stale by `electrical_model` view
results was computed from older loads, project or catalog: run it again. Never claim a guaranteed autonomy or design
the BMS, battery protection or charging.
