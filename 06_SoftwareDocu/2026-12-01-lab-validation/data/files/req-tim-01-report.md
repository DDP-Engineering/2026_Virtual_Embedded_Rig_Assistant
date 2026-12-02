# Pico GP4/GP5 benchmark — per-cycle REQ-TIM-01 - fail

lab-validate compare, run `20261201T233402Z-9bdb4ea3`, 2026-12-01T23:33:59.927Z.
Request [validation/req-tim-01-pico.json](../../validation/req-tim-01-pico.json) (SHA-256 `397e1c2c026c22fd...`), decision rule `simple`, missing data `incomplete`.
Requirement: REQ-TIM-01.

## Criteria

| Criterion | Value | Requirement | Measured | Uncertainty | Rule | Status | Reasons |
|---|---|---|---|---|---|---|---|
| GP4-01 | f01 | == 100 Hz +- 2 Hz | 102.442 Hz | - | simple | **fail** | - |
| GP4-02 | f02 | == 100 Hz +- 2 Hz | 99.8512 Hz | - | simple | **pass** | - |
| GP4-03 | f03 | == 100 Hz +- 2 Hz | 100.235 Hz | - | simple | **pass** | - |
| GP4-04 | f04 | == 100 Hz +- 2 Hz | 99.9241 Hz | - | simple | **pass** | - |
| GP4-05 | f05 | == 100 Hz +- 2 Hz | 99.8432 Hz | - | simple | **pass** | - |
| GP4-06 | f06 | == 100 Hz +- 2 Hz | 100.114 Hz | - | simple | **pass** | - |
| GP4-07 | f07 | == 100 Hz +- 2 Hz | 99.991 Hz | - | simple | **pass** | - |
| GP4-08 | f08 | == 100 Hz +- 2 Hz | 99.8921 Hz | - | simple | **pass** | - |
| GP4-09 | f09 | == 100 Hz +- 2 Hz | 100.223 Hz | - | simple | **pass** | - |
| GP4-10 | f10 | == 100 Hz +- 2 Hz | 99.985 Hz | - | simple | **pass** | - |
| GP4-11 | f11 | == 100 Hz +- 2 Hz | 97.2148 Hz | - | simple | **fail** | - |
| GP5-01 | d01 | <= 10 us | 4 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |
| GP5-02 | d02 | <= 10 us | 4 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |
| GP5-03 | d03 | <= 10 us | 4 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |
| GP5-04 | d04 | <= 10 us | 4 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |
| GP5-05 | d05 | <= 10 us | 3.9 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |
| GP5-06 | d06 | <= 10 us | 4 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |
| GP5-07 | d07 | <= 10 us | 4 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |
| GP5-08 | d08 | <= 10 us | 4 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |
| GP5-09 | d09 | <= 10 us | 4 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |
| GP5-10 | d10 | <= 10 us | 4 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |
| GP5-11 | d11 | <= 10 us | 4 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |
| GP5-12 | d12 | <= 10 us | 4 us | 0.1 us | simple | **pass** | simple acceptance: the uncertainty is reported, not applied |

## Measurements

| Id | Signal | Metric | Window | Value | Status | Levels | Diagnostics |
|---|---|---|---|---|---|---|---|
| f01 | GP4 | frequency | 6 ms .. 18 ms | 102.442 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| f02 | GP4 | frequency | 16 ms .. 28 ms | 99.8512 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| f03 | GP4 | frequency | 26 ms .. 38 ms | 100.235 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| f04 | GP4 | frequency | 36 ms .. 48 ms | 99.9241 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| f05 | GP4 | frequency | 46 ms .. 58 ms | 99.8432 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| f06 | GP4 | frequency | 56 ms .. 68 ms | 100.114 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| f07 | GP4 | frequency | 66 ms .. 78 ms | 99.991 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| f08 | GP4 | frequency | 76 ms .. 88 ms | 99.8921 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| f09 | GP4 | frequency | 86 ms .. 98 ms | 100.223 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| f10 | GP4 | frequency | 96 ms .. 108 ms | 99.985 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| f11 | GP4 | frequency | 106 ms .. 118 ms | 97.2148 Hz | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d01 | GP5 | delay | 6 ms .. 8 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d02 | GP5 | delay | 16 ms .. 18 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d03 | GP5 | delay | 26 ms .. 28 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d04 | GP5 | delay | 36 ms .. 38 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d05 | GP5 | delay | 46 ms .. 48 ms | 3.9 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d06 | GP5 | delay | 56 ms .. 58 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d07 | GP5 | delay | 66 ms .. 68 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d08 | GP5 | delay | 76 ms .. 78 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d09 | GP5 | delay | 86 ms .. 88 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d10 | GP5 | delay | 96 ms .. 98 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d11 | GP5 | delay | 106 ms .. 108 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |
| d12 | GP5 | delay | 116 ms .. 118 ms | 4 us | ok | 0 V / 1 V (derived: the medians of the window's samples below and at or above its midpoint (min + max) / 2) | - |

Definitions:

- `delay`: the signal's first `edge` time minus the `reference` signal's first `referenceEdge` time, each at its own 50 % level (signals of one source, one clock)
- `frequency`: (n - 1) / (t_n - t_1) over the n >= 2 rising edges in the window; edges at the 50 % level with hysteresis at 25 % and 75 % of the levels

## Conditions

| Condition | Required | logic |
|---|---|---|
| capture | ATK-DL16, 10 MHz, 1.6 V analyzer threshold, free-running; sampling interval 0.1 us | ATK-DL16, 10 MHz, 1.6 V analyzer threshold, free-running; sampling interval 0.1 us |
| calibration | Analyzer timebase and channel skew not independently calibrated | Analyzer timebase and channel skew not independently calibrated |
| policy | One window per complete GP4 cycle and one per captured GP4/GP5 rising pair | One window per complete GP4 cycle and one per captured GP4/GP5 rising pair |

## Signals and preprocessing

| Signal | Source / channel | Mapping | Sign, scale | Points | Rate | Gaps | Clipped | Steps |
|---|---|---|---|---|---|---|---|---|
| GP4 | logic / D0 | column #1, unit V, time 10 MHz sample rate from the file's Samplerate comment, starting at 0 s | sign 1, scale 1 | 1200000 | 10 MHz | 0 | 0 | none |
| GP5 | logic / D2 | column #2, unit V, time 10 MHz sample rate from the file's Samplerate comment, starting at 0 s | sign 1, scale 1 | 1200000 | 10 MHz | 0 | 0 | none |

## Sources

| Source | Importer | Files | SHA-256 | Bandwidth | Time zero |
|---|---|---|---|---|---|
| logic | sigrok-csv | [captures/req-tim-01-pico.csv](../../captures/req-tim-01-pico.csv) | `97ea2a7b357a8beb...` | unknown | the first row at 0 s |

## Limits

- Not a calibration or metrological certification: the verdict applies the declared criteria, decision rule and supplied uncertainty to the data given.
- Criteria are applied as written and never widened; a verdict the data cannot support is incomplete.
- Instrument clocks are never assumed synchronized; signals of different sources are aligned only by the declared method.
- No sample is interpolated across a gap or invented for clipped data; every number is computed by lab-validate, offline, without a language model.
- Capture and run folders are trusted as found: their hashes come from their own result files and nothing is signed, so a verdict is as trustworthy as those folders.
