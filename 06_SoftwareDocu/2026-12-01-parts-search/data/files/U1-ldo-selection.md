# U1 regulator selection: 5 V to 3.3 V at up to 300 mA

Date: 2026-12-01 · Scope: datasheet comparison and steady-state thermal screening. No board measurements were made and the project BOM was not changed.

## Decision

**Retain AP2112K-3.3TRG1 as the U1 candidate if 300 mA is a peak load, subject to thermal validation on the actual PCB. Do not approve any of the three for 300 mA continuous at 85 °C ambient on the evidence available.** The AP2112 is already the U1 entry in [the sensor-board BOM](sensor-board-bom.csv), line 7. Its dropout limit is the best-documented fit over temperature, but its no-load IQ limit is specified at 4.3 V rather than 5 V.

## Requirements and datasheet evidence

Interpret 3.3 V as the nominal output (no output tolerance was specified), 5 V as the nominal input, and −40 to +85 °C as an ambient operating requirement. Compare **maximum**, not typical, values for the strict upper limits. No-load quiescent current is not the same as ground current at 300 mA. The Torex part also specifies mode-dependent supply current under light load. Electrical output-current capability does not establish that the package can dissipate the heat at a given input voltage and ambient.

| Requirement | AP2112K-3.3TRG1 — Diodes | MCP1700T-3302E/TT — Microchip | XC6220B331MR-G — Torex |
|---|---|---|---|
| Fixed 3.3 V output | **Yes.** Ordering Information and AP2112-3.3 Electrical Characteristics. | **Yes.** Product Identification System lists `3302` as the 3.3 V option. | **Yes.** Ordering Information decodes `331` as 3.30 V; Voltage Chart 2 includes the 3.30 V setting (pp. 2, 8). |
| Accepts nominal 5 V input | **Yes.** Recommended operating range 2.5–6.0 V. | **Yes.** Operating range 2.3–6.0 V, subject to the headroom condition in §1.0, Note 1. | **Yes.** Operating range 1.6–6.0 V (pp. 1, 5). |
| Up to 300 mA output | **Electrical rating passes.** 600 mA minimum capability at the 3.3 V table's conditions (VIN = 4.3 V). Thermal approval is separate. | **Fails.** 250 mA specified for the 3.3 V option; see §1.0, Maximum Output Current. Short-circuit current is not a usable load-current rating. | **Electrical rating passes.** 1,000 mA minimum capability at VIN = VCE = nominal VOUT + 1 V, at 25 °C (p. 5). Thermal approval is separate. |
| Dropout **<400 mV at 300 mA** | **200 mV max** (125 mV typ.) at 300 mA for the 3.3 V version. AP2112-3.3 Electrical Characteristics and Note 6: production test at 25 °C; over-temperature specifications guaranteed by design. | **Not specified at 300 mA.** §1.0 lists **350 mV max at 250 mA** for the applicable voltage group. Do not extrapolate. | **95 mV max** (60 mV typ.) at 300 mA, CE tied to VIN, from Voltage Chart 2 (p. 8, E-1; test conditions and definition on pp. 5–6). The electrical table is for **25 °C**; this is not a full-temperature limit. |
| Quiescent current **<100 µA** | **80 µA max** (55 µA typ.) at **VIN = 4.3 V, IOUT = 0**. AP2112-3.3 Electrical Characteristics, IQ row. The table does not give a maximum at exactly 5 V. | **4 µA max** (1.6 µA typ.) at **VIN = 4.3 V, IOUT = 0** for the 3.3 V option. §1.0, Input Quiescent Current. This does not resolve its output-current failure. | At **25 °C and VIN = VCE = 4.3 V**: **18 µA max** in power-save mode (0.1 mA load), **108 µA max** in high-speed mode (10 mA load). Electrical Characteristics, p. 5, use the **A/B** rows, not the C/D chart values. The high-speed maximum exceeds the limit if the current budget applies in both modes. |
| SOT-23-5 or SOT-23-3 | **Yes.** SOT25, Diodes’ name for this part's SOT-23-5; see Ordering Information and Package Outline Dimensions. | **Yes.** `/TT` is the 3-pin SOT-23; see Product Identification System. It does not fit the existing five-pad footprint. | **Yes.** `MR-G` is the five-pin SOT-25 (pp. 2–3). Matching package and pin functions do not establish that the existing circuit meets Torex's capacitor and enable requirements. |
| −40 to +85 °C | **Ambient range listed.** Recommended Operating Conditions: −40 to +85 °C. This is not a simultaneous full-load thermal rating. | **Junction range listed.** §1.0: −40 to +125 °C operating junction. This is not an ambient full-load rating. | **Ambient range listed.** −40 to +85 °C (pp. 1, 4). The dropout and supply-current limits above are tabulated at 25 °C. |

### Manufacturer sources

- **Diodes Incorporated:** [AP2112 datasheet, DS39724 Rev. 2-2](https://www.diodes.com/datasheet/download/AP2112.pdf) — Recommended Operating Conditions, Absolute Maximum Ratings, AP2112-3.3 Electrical Characteristics (including Note 6), and Ordering Information.
- **Microchip Technology:** [MCP1700 datasheet, DS20001826F](https://www.microchip.com/content/dam/mchp/documents/APID/ProductDocuments/DataSheets/MCP1700-Data-Sheet-20001826F.pdf) — §1.0 DC Characteristics and Product Identification System.
- **Torex Semiconductor:** [XC6220 datasheet, ETR03041-016b](https://product.torexsemi.com/system/files/series/xc6220.pdf) — ordering and pin information (pp. 2–3), temperature and package ratings (p. 4), electrical conditions and dropout definition (pp. 5–6), and 3.3 V dropout data (Voltage Chart 2, p. 8). The [Torex datasheet copy hosted by DigiKey](https://media.digikey.com/pdf/Data%20Sheets/Torex/XC6220.pdf) includes a tabulated SOT-25 thermal reference-board result (p. 26).

## Thermal screening at 85 °C ambient

- **Power:** `P = (VIN − VOUT) × IOUT + VIN × IGND`. With nominal voltages, 300 mA continuous and ground-current dissipation neglected, `P ≈ (5.0 − 3.3) × 0.300 = 0.510 W`. This is a nominal steady-state screen, not a worst-case loss calculation.
- **AP2112:** Diodes lists `θJA = 184 °C/W` for SOT25 without a heatsink and a `150 °C` absolute maximum junction rating. At 85 °C ambient, `TJ ≈ 85 + 0.510 × 184 = 178.8 °C`. The estimate exceeds even the absolute maximum. It uses the published thermal resistance, not a measurement of this PCB, and does not model shutdown or neighboring heat sources.
- **XC6220:** The SOT-25 reference-board table gives **240 mW at 85 °C** on Torex's 40 × 40 mm board (125 °C junction criterion). That reference result is below the required **510 mW**; it is not a universal package rating or a measurement of this PCB.
- **MCP1700:** Reject on its 250 mA electrical rating without relying on a thermal estimate.

Calculation provenance: `elec-calc` 0.4.0, losses run `20261201T232003Z-5ec90e5e` and junction-to-ambient run `20261201T232012Z-9fafbaf4`. Inputs, formulas, and results are reproduced above so the report is usable without the run logs.

## Before releasing U1

1. Establish whether 300 mA is continuous or a peak. For peaks, document the worst-case duration, repetition rate, and background load; validate regulation and thermal margin on the production PCB in its enclosure at the hottest ambient and worst specified supply condition.
2. If **IQ <100 µA at exactly 5 V across the temperature range** is a hard guaranteed requirement, obtain written confirmation from Diodes for those conditions or choose a part with a matching maximum specification. If the requirement instead applies while sourcing load, specify a ground-current limit and its load conditions separately.
3. If **300 mA continuous at 85 °C** is mandatory, select a buck regulator or relax the package requirement and select an LDO with a lower thermal resistance. Recheck the new design at worst-case input voltage, output tolerance, load, and ambient before release.
