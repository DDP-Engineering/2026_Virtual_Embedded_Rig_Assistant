# U1 — fixed 3.3 V LDO datasheet comparison (electrical and package screening)

Run `u1-ldo-datasheet-review`, 2026-12-01T23:25:11.336Z. Quantity 1, no comparable currency.

References: U1; value: -.

**Proposed:** none - no candidate meets every hard constraint with confirmed evidence.

## Summary

| Rank | Outcome | Manufacturer | MPN | Package | Lifecycle | Drop-in | Plan | Risks |
|---|---|---|---|---|---|---|---|---|
| - | unknown | Diodes Incorporated | AP2112K-3.3TRG1 | SOT-23-5 | unknown | - | - | no supplier offer |
| - | unknown | Torex Semiconductor | XC6220B331MR-G | SOT-23-5 | unknown | - | - | no supplier offer |
| - | rejected | Microchip Technology | MCP1700T-3302E/TT | SOT-23 | unknown | - | - | no supplier offer |

## Diodes Incorporated AP2112K-3.3TRG1 - unknown

Datasheet: https://www.diodes.com/datasheet/download/AP2112.pdf DS39724 Rev. 2-2 - Lifecycle: unknown - KiCad footprint (suggested): Package_TO_SOT_SMD:SOT-23-5

| Constraint | Requirement | Status | Value | Evidence and conditions | Why unknown | Readings |
|---|---|---|---|---|---|---|
| output | Nominal output voltage == 3.3 V | pass | 3.3 V | 3.3 V (nominal) - datasheet page 12, Ordering Information, DS39724 Rev. 2-2, https://www.diodes.com/datasheet/download/AP2112.pdf | - | - |
| input | Operating input range covers 5..5 V | pass | 2.5 .. 6.0 V | 2.5..6.0 V (limit) - datasheet page 3, Recommended Operating Conditions, DS39724 Rev. 2-2, https://www.diodes.com/datasheet/download/AP2112.pdf | - | - |
| load | Output current capability >= 300 mA | pass | 600 mA | 600 mA (min, VIN 4.3 V, CIN 1 uF, COUT 1 uF) - datasheet AP2112-3.3 Electrical Characteristics, Note 6, DS39724 Rev. 2-2, https://www.diodes.com/datasheet/download/AP2112.pdf | - | - |
| iq | Enabled no-load quiescent current <= 100 uA at VIN == 5 V; Guaranteed ambient span within -40..85 °C; IOUT == 0 mA | unknown | - | - | Enabled no-load quiescent current 80 uA: VIN 4.3 V does not meet VIN == 5 V | - |
| dropout | Dropout voltage <= 400 mV at IOUT == 300 mA; Guaranteed ambient span within -40..85 °C | unknown | - | - | Dropout voltage 200 mV: condition Guaranteed ambient span not stated | - |
| package | Package in SOT-23-5, SOT-23-3 | pass | SOT-23-5 | SOT-23-5 (nominal) - datasheet Description and Ordering Information (Diodes calls it SOT25), DS39724 Rev. 2-2, https://www.diodes.com/datasheet/download/AP2112.pdf | - | - |
| temperature | Operating ambient range covers -40..85 °C | pass | -40 .. 85 °C | -40..85 °C (limit) - datasheet page 3, Recommended Operating Conditions, DS39724 Rev. 2-2, https://www.diodes.com/datasheet/download/AP2112.pdf | - | - |

Risks: no supplier offer.

## Torex Semiconductor XC6220B331MR-G - unknown

Datasheet: https://product.torexsemi.com/system/files/series/xc6220.pdf ETR03041-016b - Lifecycle: unknown - KiCad footprint (suggested): Package_TO_SOT_SMD:SOT-23-5

| Constraint | Requirement | Status | Value | Evidence and conditions | Why unknown | Readings |
|---|---|---|---|---|---|---|
| output | Nominal output voltage == 3.3 V | pass | 3.3 V | 3.3 V (nominal) - datasheet Ordering Information and Voltage Chart 2, ETR03041-016b, https://product.torexsemi.com/system/files/series/xc6220.pdf | - | - |
| input | Operating input range covers 5..5 V | pass | 1.6 .. 6.0 V | 1.6..6.0 V (limit) - datasheet Features and Electrical Characteristics, ETR03041-016b, https://product.torexsemi.com/system/files/series/xc6220.pdf | - | - |
| load | Output current capability >= 300 mA | pass | 1000 mA | 1000 mA (min, VIN 4.3 V, TA 25 °C, VCE 4.3 V) - datasheet page 5, Electrical Characteristics, ETR03041-016b, https://product.torexsemi.com/system/files/series/xc6220.pdf | - | - |
| iq | Enabled no-load quiescent current <= 100 uA at VIN == 5 V; Guaranteed ambient span within -40..85 °C; IOUT == 0 mA | unknown | - | - | no value of Enabled no-load quiescent current is given | - |
| dropout | Dropout voltage <= 400 mV at IOUT == 300 mA; Guaranteed ambient span within -40..85 °C | unknown | - | - | Dropout voltage 95 mV: proposed, not confirmed in the datasheet | - |
| package | Package in SOT-23-5, SOT-23-3 | pass | SOT-23-5 | SOT-23-5 (nominal) - datasheet Ordering Information (MR-G = SOT-25) and Pin Configuration (five leads), ETR03041-016b, https://product.torexsemi.com/system/files/series/xc6220.pdf | - | - |
| temperature | Operating ambient range covers -40..85 °C | pass | -40 .. 85 °C | -40..85 °C (limit) - datasheet page 4, Operating Ambient Temperature, ETR03041-016b, https://product.torexsemi.com/system/files/series/xc6220.pdf | - | - |

Unconfirmed values (not evidence):

- Dropout voltage 95 mV (proposed, datasheet Electrical Characteristics Vdif1, Note 3, Voltage Chart 2 (E-1))

Risks: no supplier offer.

## Microchip Technology MCP1700T-3302E/TT - rejected

Datasheet: https://www.microchip.com/content/dam/mchp/documents/APID/ProductDocuments/DataSheets/MCP1700-Data-Sheet-20001826F.pdf DS20001826F - Lifecycle: unknown - KiCad footprint (suggested): Package_TO_SOT_SMD:SOT-23

| Constraint | Requirement | Status | Value | Evidence and conditions | Why unknown | Readings |
|---|---|---|---|---|---|---|
| output | Nominal output voltage == 3.3 V | pass | 3.3 V | 3.3 V (nominal) - datasheet Product Identification System, DS20001826F, https://www.microchip.com/content/dam/mchp/documents/APID/ProductDocuments/DataSheets/MCP1700-Data-Sheet-20001826F.pdf | - | - |
| input | Operating input range covers 5..5 V | pass | 2.3 .. 6.0 V | 2.3..6.0 V (limit) - datasheet Section 1.0, DC Characteristics, Note 1: the input must also satisfy the headroom requirement, DS20001826F, https://www.microchip.com/content/dam/mchp/documents/APID/ProductDocuments/DataSheets/MCP1700-Data-Sheet-20001826F.pdf | - | - |
| load | Output current capability >= 300 mA | fail | 250 mA | 250 mA (rating, VIN 4.3 V, VR 3.3 V) - datasheet page 1, Features and Section 1.0 DC Characteristics, DS20001826F, https://www.microchip.com/content/dam/mchp/documents/APID/ProductDocuments/DataSheets/MCP1700-Data-Sheet-20001826F.pdf | - | - |
| iq | Enabled no-load quiescent current <= 100 uA at VIN == 5 V; Guaranteed ambient span within -40..85 °C; IOUT == 0 mA | unknown | - | - | Enabled no-load quiescent current 4 uA: VIN 4.3 V does not meet VIN == 5 V | - |
| dropout | Dropout voltage <= 400 mV at IOUT == 300 mA; Guaranteed ambient span within -40..85 °C | unknown | - | - | Dropout voltage 350 mV: IOUT 250 mA does not meet IOUT == 300 mA | - |
| package | Package in SOT-23-5, SOT-23-3 | pass | SOT-23-3 | SOT-23-3 (nominal) - datasheet page 1, Package Types and Product Identification System (/TT), DS20001826F, https://www.microchip.com/content/dam/mchp/documents/APID/ProductDocuments/DataSheets/MCP1700-Data-Sheet-20001826F.pdf | - | - |
| temperature | Operating ambient range covers -40..85 °C | pass | -40 .. 125 °C | -40..125 °C (limit) - datasheet Section 1.0, Temperature Specifications (specified TA; operating TJ also -40..125 °C), DS20001826F, https://www.microchip.com/content/dam/mchp/documents/APID/ProductDocuments/DataSheets/MCP1700-Data-Sheet-20001826F.pdf | - | - |

Risks: no supplier offer.

## Assumptions

How the request was read where it was missing, misspelled or out of range:

- candidates.0.parameters.5.source.page: '1, 12' is not a whole number and was ignored
- candidates.2.parameters.0.source.page: '2, 8' is not a whole number and was ignored
- candidates.2.parameters.1.source.page: '1, 5' is not a whole number and was ignored
- candidates.2.parameters.5.source.page: '5, 6, 8' is not a whole number and was ignored
- candidates.2.parameters.6.source.page: '2–3' is not a whole number and was ignored

## Limits

- Offers are snapshots of each supplier's declared values at retrievedAt, not live stock; taxes, shipping, duties and future availability are not included.
- Only confirmed datasheet values with a page or table, stated under the constraint's conditions, count as evidence; typical, proposed and supplier values never pass a hard constraint (a lifecycle constraint reads the suppliers' lifecycle).
- Curves, graphs and scanned pages are not read: a value taken from a figure must be entered and confirmed by a person.
- Nothing is ordered, and no schematic, BOM or source file is changed; bom.csv is a proposal.
