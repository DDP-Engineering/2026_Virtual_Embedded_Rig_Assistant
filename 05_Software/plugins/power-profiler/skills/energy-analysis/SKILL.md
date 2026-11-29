---
name: energy-analysis
description: Analyse power captures offline - mean, RMS, min and max current, charge in C and mAh, energy in J and mWh, time and mean current in sleep/active states, energy per wake-up or per event, A/B firmware comparison that keeps setup differences apart from firmware changes (criteria judged by lab-validate), a battery-life estimate with its range and assumptions, and a report. Use after a power capture, or to import a CSV from another instrument (Nordic PPK2, an oscilloscope, an INA219/INA226 logger, a multimeter log) for analysis.
---

Use `run_program` with `power-analyze` (offline, safe). Every number is computed by the helper: quote the values
it prints (current mean and RMS in A, charge in C and `mAh`, energy in J and `mWh`, life in s, h, days, years)
and convert nothing yourself. Never fill a gap or an overflow with a guess. Read the result's `notes`: each default
the helper took (a declared voltage, a clamped window, the decimation, a battery assumption) is there - say the
ones that matter when you report. `power-analyze <operation> --help` prints that operation's options.

## 1. Import, inspect and measure

- `power-analyze import --csv data/export.csv --time-column <c> --current-column <c>` turns another instrument's
  export into a capture folder. Columns are named as the header writes them. The helper detects the delimiter, a
  decimal comma, lines before the header, a units row, units inside cells (`12.5 mA`), date-time stamps and
  repeated stamps; give `--time-unit`/`--current-unit` only when the file's numbers carry no unit. No time column:
  `--rate <Hz>`. No voltage column: `--voltage 3.3` for a constant rail, or nothing (charge only, energy null).
  A PPK2 digital column: `--marker 0=D0-D7:<position>`. Longer than 1 000 000 rows: decimated automatically
  (`--decimate <rows>` to choose). With a time column the steps are kept as written (`--uniform false`); pass
  `--uniform true` only for a meter that drops samples. The meter identity is declared, not measured.
- `power-analyze inspect --capture <run>`: rows, channels, gaps, overflow, markers, firmware.
- `power-analyze measure-energy --capture <run> [--from 2 --to 12]`: current mean, RMS, min, max; charge (C, mAh);
  energy (J, mWh). A window past the capture's ends is clamped with a note. Over a gap or an overflow energy and
  charge are **withheld** (null) with the covered values - report them as such, never as the total.
- Sign and offset: `--sign -1` when the meter was wired reversed; `--current-offset <A>` with
  `--offset-source` (for example a capture with the DUT disconnected). Reverse current is reported, not hidden.

## 2. Events and states

`power-analyze segment --capture <run>` with one event source - `--markers 0 --event high` (or `low`, `cycle`),
`--threshold 0.001` for bursts in the current itself (excursions shorter than `--min-duration`, by default two
samples, are counted in a note, not as events), or `--timestamps <file>` - and/or
`--states sleep:0.0001,active` for time, charge, energy and mean current per state (alone it covers the whole
window). A transition between two samples is split where the current crosses a state limit. Timestamps are a JSON
`{events: [{from, to}]}` or text lines `from,to`, in s on the capture's time axis; a timestamp file on another
clock (a UART line's arrival time on the PC) is used and marked `external` - say its edges are uncertain by the
offset between the clocks. Quote the `sync` method with every per-event number.

## 3. Firmware A/B

Capture A and B with the same setup and `--firmware` each, segment both the same way, then
`power-analyze compare --a <seg A> --b <seg B> [--energy-limit 0.0005]`. Read `classification`:
`firmware-change` (only then attribute the difference to the firmware), `setup-difference` (list what
differs; recapture), `same-firmware` (repeatability), `unidentified` (a capture has no firmware). For a
verdict, run `lab-validate compare --request <compare run>/lab-validation-request.json`; lab-validate makes
criteria incomplete when the source conditions (setup) differ.

## 4. Battery life

`power-analyze battery --profile <run> --capacity 225 [--voltage 3.0] [--usable 0.85]`, or `--battery battery.json`
for ranges, a regulator (`direct`, `linear`, or `switching` with its efficiency range), quiescent current and
self-discharge (`battery --help` shows the file). The profile is a segment run (its periods) or any capture,
import or measure-energy run (its mean current as a steady load). The result gives the central estimate first and
the range beside it, with every assumption; tell the user the assumptions that drive it (usable fraction 100 %
when none was given, no self-discharge). It refuses only a switching converter without its efficiency or a
conversion that needs the battery voltage - ask the user for that value.

## 5. Report

`power-analyze report --run <capture> --run <segment> ...` writes report.md/report.html with current plots;
point the user at it.
