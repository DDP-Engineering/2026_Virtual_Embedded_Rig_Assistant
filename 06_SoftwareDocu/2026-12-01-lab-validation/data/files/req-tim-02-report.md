# Pico GP4/GP5 benchmark — average rate and every GP5 rising edge - pass

lab-validate compare, run `20261201T233943Z-aea7bfe7`, 2026-12-01T23:39:39.185Z.
Request [validation/req-tim-02-pico.json](../../validation/req-tim-02-pico.json) (SHA-256 `56040bc90feab71b...`), decision rule `simple`, missing data `incomplete`.
Requirement: REQ-TIM-02.

## Criteria

| Criterion | Value | Requirement | Measured | Uncertainty | Rule | Status | Reasons |
|---|---|---|---|---|---|---|---|
| GP4-average-rate | gp4-average | == 100 Hz +- 1 Hz | 100.005 Hz | - | simple | **pass** | - |
| GP5-01 | d01 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-02 | d02 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-03 | d03 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-04 | d04 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-05 | d05 | <= 10 us | 3.9 us | - | simple | **pass** | - |
| GP5-06 | d06 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-07 | d07 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-08 | d08 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-09 | d09 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-10 | d10 | <= 10 us | 3.9 us | - | simple | **pass** | - |
| GP5-11 | d11 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-12 | d12 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-13 | d13 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-14 | d14 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-15 | d15 | <= 10 us | 4 us | - | simple | **pass** | - |
| GP5-16 | d16 | <= 10 us | 4 us | - | simple | **pass** | - |

## Measurements

| Id | Signal | Metric | Window | Value | Status | Levels | Diagnostics |
|---|---|---|---|---|---|---|---|
| gp4-average | GP4 | frequency | 0 ms .. 159.9999 ms | 100.005 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d01 | GP5 | delay | 0 ms .. 5 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d02 | GP5 | delay | 5 ms .. 15 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d03 | GP5 | delay | 15 ms .. 25 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d04 | GP5 | delay | 25 ms .. 35 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d05 | GP5 | delay | 35 ms .. 45 ms | 3.9 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d06 | GP5 | delay | 45 ms .. 55 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d07 | GP5 | delay | 55 ms .. 65 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d08 | GP5 | delay | 65 ms .. 75 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d09 | GP5 | delay | 75 ms .. 85 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d10 | GP5 | delay | 85 ms .. 95 ms | 3.9 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d11 | GP5 | delay | 95 ms .. 105 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d12 | GP5 | delay | 105 ms .. 115 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d13 | GP5 | delay | 115 ms .. 125 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d14 | GP5 | delay | 125 ms .. 135 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d15 | GP5 | delay | 135 ms .. 145 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d16 | GP5 | delay | 145 ms .. 159.9999 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |

Definitions:

- `delay`: the signal's first `edge` time minus the `reference` signal's first `referenceEdge` time, each at its own 50 % level (signals of one source, one clock)
- `frequency`: (n - 1) / (t_n - t_1) over the n >= 2 rising edges in the window; edges at the 50 % level with hysteresis at 25 % and 75 % of the levels

## Conditions

| Condition | Required | logic |
|---|---|---|
| capture | Free-running ATK-DL16; 1600000 samples at 10 MHz; 1.6 V analyzer threshold; D0=GP4, D2=GP5 | Free-running ATK-DL16; 1600000 samples at 10 MHz; 1.6 V analyzer threshold; D0=GP4, D2=GP5 |
| coverage | Sigrok: 15 complete GP4 cycles; 16 GP5 rises and 16 ordered pairs, no misses | Sigrok: 15 complete GP4 cycles; 16 GP5 rises and 16 ordered pairs, no misses |
| metrology | 0.1 us sample interval; timebase accuracy and inter-channel skew not independently measured | 0.1 us sample interval; timebase accuracy and inter-channel skew not independently measured |

## Signals and preprocessing

| Signal | Source / channel | Mapping | Sign, scale | Points | Rate | Gaps | Clipped | Steps |
|---|---|---|---|---|---|---|---|---|
| GP4 | logic / D0 | column #1, unit V, time 10 MHz sample rate from the file's Samplerate comment, starting at 0 s | sign 1, scale 1 | 1600000 | 10 MHz | 0 | 0 | none |
| GP5 | logic / D2 | column #2, unit V, time 10 MHz sample rate from the file's Samplerate comment, starting at 0 s | sign 1, scale 1 | 1600000 | 10 MHz | 0 | 0 | none |

## Sources

| Source | Importer | Files | SHA-256 | Bandwidth | Time zero |
|---|---|---|---|---|---|
| logic | sigrok-csv | [captures/req-tim-02-pico.csv](../../captures/req-tim-02-pico.csv) | `580f49f262f9be5a...` | unknown | the first row at 0 s |

## Limits

- Not a calibration or metrological certification: the verdict applies the declared criteria, decision rule and supplied uncertainty to the data given.
- Criteria are applied as written and never widened; a verdict the data cannot support is incomplete.
- Instrument clocks are never assumed synchronized; signals of different sources are aligned only by the declared method.
- No sample is interpolated across a gap or invented for clipped data; every number is computed by lab-validate, offline, without a language model.
- Capture and run folders are trusted as found: their hashes come from their own result files and nothing is signed, so a verdict is as trustworthy as those folders.
