# Industrial catalog format 1

A catalog is `electrical-automation-catalogs/<id>.json`. VERA reads it tolerantly: an unknown key is ignored, a
broken entry is set aside and both are listed by `industrial_catalog {"view": "check"}`; only a file that is not
JSON, or not `kind` `vera-industrial-catalog` `format` 1, is listed invalid.

## Minimal catalog

```json
{
  "kind": "vera-industrial-catalog",
  "format": 1,
  "id": "cat-panel-a",
  "version": "2026-11-29.1",
  "title": "Panel A contactors",
  "sources": [
    {
      "id": "src-lc1d09p7",
      "kind": "datasheet",
      "title": "LC1D09P7 product page, Specifications",
      "publisher": "Schneider Electric",
      "revision": "web page as read 2026-11-15",
      "uri": "https://www.se.com/uk/en/product/LC1D09P7/",
      "license": "Public product page; individual values quoted with citation"
    }
  ],
  "families": [
    { "id": "fam-tesys-d", "manufacturer": "Schneider Electric", "name": "TeSys D", "category": "contactor" }
  ],
  "items": [
    {
      "id": "itm-lc1d09p7",
      "family": "fam-tesys-d",
      "orderCode": "LC1D09P7",
      "variant": { "base": "LC1D09", "label": "230 V AC coil" },
      "attributes": { "poles": "3P" },
      "parameters": [
        {
          "name": "ratedCurrent", "value": 9, "unit": "A", "basis": "input",
          "conditions": { "utilisationCategory": { "text": "AC-3" }, "voltageMax": { "value": 440, "unit": "V" } },
          "source": { "id": "src-lc1d09p7", "table": "Main" },
          "status": "confirmed"
        }
      ],
      "distributors": [{ "supplier": "RS Components UK", "sku": "394-9790", "capturedAt": "2026-11-15T10:00:00Z" }]
    }
  ],
  "coordination": [
    {
      "id": "tbl-lc1d-fuse-type2", "title": "Fuse coordination type 2", "kind": "fuse coordination type 2",
      "conditions": { "voltageMax": { "value": 690, "unit": "V" }, "circuit": { "text": "power" } },
      "entries": [{ "items": ["itm-lc1d09p7"], "parameters": [
        { "name": "fuseRating", "value": 20, "unit": "A", "basis": "input",
          "conditions": { "fuseClass": { "text": "gG" } }, "source": { "id": "src-lc1d09p7" }, "status": "confirmed" } ] }]
    }
  ]
}
```

- IDs are lower-case words joined by `-` and unique across the catalog; the catalog `id` equals the file name.
- An accessory is its own item; `accessories` only references it: `[{"item": "itm-ladn11", "role": "front-mounted auxiliary contact block"}]`.
- `status` is `confirmed` (checked against the source) or `extracted` (not yet checked; it never decides).
- `value: null` is unknown, never zero.
- A bound in a condition ends in `Min` or `Max`: `voltageMax: 440 V` means "at up to 440 V"; a range is both. A
  condition may also be a text such as `"50/60 Hz"`, which a requested 50 Hz or 60 Hz matches.
- A range of the value itself is two parameters, `<name>Min` and `<name>Max` (a setting range, a coil voltage
  range); a requirement with op `covers` reads them.
- Units come from VERA's unit table: V kV mV, A kA mA, W kW MW, VA kVA MVA, var kvar Mvar, Hz kHz, Ω mΩ kΩ, F mF µF,
  H mH µH, mm m km, mm², m², ms s min h, °C K, 1 %, rpm, Nm, lm, lx, lm/W, W/m², A²s kA²s, kg·m², 1/h. Other spellings
  (`a`, `kVAr`, `degC`, `volts`) are read with a warning.
- A source needs `license`: the terms under which you hold the values. Do not copy whole vendor catalogs or standard
  tables; type the values a project needs from documents you may use.

## Parameter names per device class

Use these names (with these units) so that the engines find the values. The engine named reads them.

| Category | Parameters | Read by |
|---|---|---|
| contactor | ratedCurrent A {utilisationCategory, voltageMax}, ratedPower kW, controlVoltage V {currentKind, frequency}, ratedVoltage V | motor_drives |
| motor-circuit-breaker | settingCurrentMin/Max A, magneticTripCurrent A, ultimateBreakingCapacity kA {voltage or voltageMin/Max}, serviceBreakingCapacityRatio %, ratedVoltage V | protection_coordination, motor_drives |
| miniature-circuit-breaker | ratedCurrent A, ultimateBreakingCapacity / ratedBreakingCapacity kA {voltage}, magneticTripMultiple 1, magneticTripTolerance %, conventionalTrippingCurrentRatio 1, tripCurrentMax A {tripTime} | protection_coordination |
| fuse-link | ratedCurrent A, ratedVoltage V, ratedBreakingCapacity kA, conventionalTrippingCurrentRatio 1, letThroughEnergy A²s | protection_coordination, power_quality |
| residual-current-device | ratedCurrent A, residualOperatingCurrent mA (attribute rcdType AC/A/F/B) | protection_coordination |
| overload-relay | settingCurrentMin/Max A, tripTimeMin/Max s {currentMultiple} (attribute tripClass) | motor_drives |
| softstarter | ratedCurrent A {ambientTemperatureMax, altitudeMax}, currentLimitMax 1, startsPerHourMax 1/h, supplyVoltageMin/Max V, ambientDeratingPerKelvin %, altitudeDeratingPer100m % | motor_drives |
| variable-speed-drive | ratedCurrent A {dutyClass}, overloadCurrent A {dutyClass, overloadTime}, inputCurrentMax A, supplyVoltageMin/Max V, motorCableLengthMax m | motor_drives |
| capacitor, detuned-reactor, capacitor-contactor | reactivePower kvar, ratedVoltage V, overcurrentRatio 1, tuningFactor %, reactivePowerMax kvar | power_quality |
| surge-protective-device | protectionLevel kV, maxContinuousVoltage V, nominalDischargeCurrent kA, maxDischargeCurrent kA, impulseCurrent kA | industrial_catalog |
| terminal | ratedCurrent A, ratedVoltage V, conductorCrossSectionMin/Max mm² | industrial_catalog |
| enclosure | heatDissipation W {ambientTemperature} (attribute ipRating) | industrial_catalog |
| plc-cpu | programMemory kB, maxModules 1, supplyVoltage V, supplyCurrent A (attribute networks, a comma list such as `Modbus TCP, PROFINET`) | plc-tool |
| plc-io-module | channels 1, supplyCurrent A; DI inputVoltage V and inputDelay ms; DO outputVoltage V and outputCurrent A; AI conversionTime ms (attributes signalType DI/DO/AI/AO, signalRange a comma list such as `4-20 mA, 0-10 V`, isolation) | plc-tool |
| plc-power-supply | outputVoltage V, outputCurrent A | plc-tool |
| battery | nominalVoltage V, ratedCapacity Ah {duration}, ratedEnergy Wh, dischargePower W per block {duration, endVoltagePerCell, temperature}, dischargeCurrent A {same}, capacityFactor 1 {temperature, referenceTemperature}, endVoltagePerCellMin / floatVoltagePerCell V, maxDischargeCurrent / maxChargeCurrent A, dischargeTemperatureMin/Max °C, cellsPerBlock 1 (attribute chemistry) | battery-ups-sizing |

Derating above a rating's ambient or altitude bound: `ambientDeratingPerKelvin` with `ambientTemperatureMin`/`Max`
and `altitudeDeratingPer100m` with `altitudeMin`/`Max`; the tool and motor_drives apply them.

## Table import (industrial_catalog_import)

A CSV (separator `,` `;` or tab), XLSX or ODS table with a header row:

| Column | Meaning |
|---|---|
| Order code (order number, part number, article number, reference, MPN) | required; a row without one is skipped |
| Manufacturer, Family (series, range), Category, Name (description), Variant | item fields; missing ones take the tool's `manufacturer`/`category` or a stated default |
| Source (URL), Page, Table | the cited source of the row's values; without one the table itself is the source |
| Supplier, SKU | one distributor entry, captured at the import time |
| `name [unit] {condition=value, ...}` | a parameter, e.g. `ratedCurrent [A] {utilisationCategory=AC-3, voltage<=440 V}`; `<=` and `>=` give Max and Min bounds |
| any other column | an attribute (text; yes/no become true/false) |

Cells: `9`, `9 A`, `1,5` (decimal comma), `24/48` (two values), `200-240` (a range: `<name>Min` and `<name>Max`);
empty, `-` and `n/a` are skipped. Every imported value is `extracted`; confirm the checked ones with
`industrial_catalog_import {"confirm": "<catalog id>", "source": "<source id>"}`. A new import never replaces a
catalog: the next free name (`cat-x-2`) is taken.
