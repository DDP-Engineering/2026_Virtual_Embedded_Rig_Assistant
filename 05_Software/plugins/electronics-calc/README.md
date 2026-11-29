# Electronics calculations

Enable **Calculations** in the Electronics design pack. The plugin provides one
program, `elec-calc`, and the skills `electronics-sizing` and
`thermal-analysis`. It computes on the host, offline, and touches no hardware.

`elec-calc` is a PEP 723 script on the Python standard library (no package to
download). Every operation reads one JSON request and prints one JSON result
document; nothing in a request is evaluated as an expression.

```text
elec-calc <operation> (--json TEXT | --input FILE) [--run-id ID]
elec-calc report      (--json TEXT | --input FILE) [--run-id ID] [--results-dir DIR]
```

| Operation | Models |
|---|---|
| `dc` | `ohm` (two of voltage, current, resistance, power), `series`, `parallel`, `shunt`, `standard-value` (E series) |
| `divider` | `resistive`: loaded and unloaded output, or `solveFor` `rTop` / `rBottom` |
| `rc` | `time-constant` (step response), `filter` (first-order low/high-pass), `waveform` (peak, RMS, average) |
| `losses` | `linear-regulator`, `resistor` (with derating), `mosfet`, `diode`, `capacitor`, `inductor`, `power-budget` |
| `thermal` | `junction-ambient` (thetaJA), `junction-case-sink` (heatsink path), `foster` (step, pulse, pulse train) |
| `converter` | `buck`, `boost`: duty, inductor ripple, component RMS and average currents, output ripple |
| `i2c` | `pull-up`: resistor range from bus capacitance and rise time |
| `battery` | `life`: battery life from an average current or a profile of states |
| `tolerance` | worst-case corners and seeded Monte Carlo over one of the operations above |
| `report` | a list of calculations written to `report.json` and `report.md` |

`elec-calc <operation> --help` lists every model of the operation with all its
fields, the forms of a quantity and of a current descriptor.

## Requests

Quantities carry their unit: `"3.3 V"`, `"50 mOhm"`, `"100 nF"`, `"40 °C"`, or
`{"value": 50, "unit": "K/W", "source": "Datasheet rev. B, section 6.4",
"conditions": "JEDEC 2s2p board, still air"}`. Prefixes `f p n u m k M G` are
case-sensitive (`m` milli, `M` mega); `Ω`, `Ohm`, `ohm`, `Ohms` and `R` are one
unit, and a resistance also takes the code `4k7`, `2R2`, `1M5` or `4.7k`. A
temperature field takes `°C`, `degC`, `C` and `K` (elsewhere `C` is a coulomb).
Spelled names such as `volts`, `amps` and `henries` work too, and `mAh`, `Wh`,
`min` and `h`. Ratios are a number (`0.25`) or a percentage (`"25 %"`). A
refused unit names the spellings its field accepts. Free text (`source`,
`conditions`, `note`) is one line of at most 500 characters. `--json` takes one
line of at most 4096 characters; use `--input` with a file in the workbench for
more.

```text
elec-calc losses --json {"model":"linear-regulator","vin":"12 V","vout":"3.3 V","iout":"0.3 A","iq":"5 mA"}
elec-calc thermal --json {"model":"junction-ambient","power":"1 W","tAmbient":"40 °C","thetaJA":{"value":50,"unit":"K/W","conditions":"JEDEC 2s2p, still air"},"tJunctionMax":"125 °C"}
elec-calc divider --json {"model":"resistive","vin":"5 V","vout":"3.3 V","rBottom":"10k","eSeries":"E24"}
elec-calc tolerance --input calc/divider-tolerance.json
elec-calc report --input calc/power-stage.json --run-id power-stage-rev-b
```

A current is a descriptor: `"2 A"` (a DC current), `{"dc": "2 A"}`,
`{"dc": "2 A", "ripplePeakToPeak": "0.6 A"}` (DC with a triangular ripple),
`{"rms": "2 A"}` (optionally with `"average"`) or
`{"shape": "pulse", "peak": "4 A", "duty": 0.25}`. A duty cycle belongs to a
peak current only; an RMS value already covers the whole period, and the two
together are refused. A capacitor heats with the part of its current around the
average only: `sqrt(rms² - average²)`, a plain RMS value is taken as the
ripple, and a DC current gives 0 W with a warning.

Where an input can be derived or defaulted, the result says so in its
`assumptions` instead of refusing: a regulator without `iq` uses 0 A (with a
warning; `neglectIq: true` makes it deliberate), a divider with `vout` and one
resistor solves the other one, a filter without a frequency gives its cutoff and
time constant, a MOSFET linear-overlap without `id` switches the pulse peak, a
Monte Carlo run without a seed uses seed 1 and a parameter without a
distribution is uniform.

## New design models

- **E series.** `eSeries` (`E6`, `E12`, `E24`, `E48`, `E96`) on a solved divider
  resistor or a solved `ohm` resistance adds the standard values below and above,
  the nearest one and what it gives (`voutStandard` and its error against the
  target). `dc standard-value` rounds one resistance or capacitance (E24 by
  default).
- **Converter.** `buck` and `boost` in continuous conduction from vin, vout,
  iout, frequency and inductance (`outputCapacitance`, `esr` and `efficiency`
  optional; efficiency 1 by default). The check `continuous-conduction` fails
  with a warning when the ripple reaches zero. `details.descriptors` gives each
  current as a descriptor for `losses`.
- **Thermal limits.** `solveFor: "power"` returns the largest power for
  `tJunctionMax`, `solveFor: "tAmbient"` the highest ambient, for both
  steady-state paths. A Foster network takes `tp` (one pulse) and `period` (a
  train of equal pulses; the settled peak is exact for a Foster network).
- **I2C pull-up.** From `vdd` and `busCapacitance`, with the rise time and sink
  current of the mode (`fast` by default): `resistanceMin`, `resistanceMax`, a
  check of a given `resistance` and, with `eSeries`, the standard values inside.
- **Battery life.** From `capacity` (mAh, Ah or Wh with `voltage`) and an
  average `current` or a `profile` of states, with `usable` (default 1) and
  `selfDischarge` per month: the same names and defaults as the power-profiler
  battery, so a design estimate here compares with a measured one there.

## Results

The result document (`format: 1`, `kind: "elec-calc-result"`) holds the tool
version, run id, start and end times, the SHA-256 of the request, and:

- `inputs`: every quantity read, with its unit, `source` and `conditions`;
- `formulas`, `assumptions` and `limits` of the model;
- `results`: `{value, unit, text}` in SI units (temperatures in °C, 12
  significant digits); tables are in `details`;
- `checks` with status `pass`, `fail`, `unknown` or `not-evaluated`, and
  `warnings`.

A failed check is a result, not an error. A refused request has `status:
"error"` and `errors` with a code (`json`, `schema`, `unit`, `number`,
`domain`, `contradiction`, `insufficient`, `limit`, `path`, `output`), the
request path and a message. Exit codes: 0 result, 2 refused request, 3 input or
output failure. Values beyond floating point (an overflow, a division by an
underflowed zero) are refused with `domain`; a document never holds `Infinity`.

A printed document stays under 11 000 characters (counted as VERA counts them,
in UTF-16 units), because VERA returns the last 12 000 of a run: when it would
be longer, the `details` tables, then
the `inputs` list, then formulas, assumptions and limits (in a report summary
the per-calculation `results`) are left out with a warning, and a long error
list is cut. Text repeated from a request is cut to a bounded length, and a
quantity written as text is at most 100 characters. `report.json` always holds
everything, so run a large request through `report` to get its tables.

`report` creates `electronics-results/<run-id>/` (or `--results-dir`) with
`report.json` and `report.md`. The folder must be new and inside the working
directory, never inside `.vera`; one refused calculation refuses the whole
report, and nothing is written. If the input file changes while the report
runs, or a file cannot be written, the run removes what it created and exits 3.
Inside a report any quantity may be `{"ref": "<id>.<result>"}`: that result of
an earlier calculation, shown in the inputs with its origin as `source`. A
calculation without an `id` is `calculation-<n>`. The summary counts the checks
of each calculation and names the failed (`failed`) and unknown (`unknownIds`)
ones.

Paths are at most 1024 UTF-16 units (a character beyond the Basic
Multilingual Plane, such as most emoji, counts twice) without control
characters and are judged from their text first: network (UNC) and device
paths and another drive are refused before the file system is asked (on
Windows `NUL` is such a device path), and links are followed before a path is
accepted. An absolute path may use the working directory's name as it was
entered or as it resolves, except a `subst` or mapped drive letter, which
counts as another drive even when the working directory was entered through
it: use a relative path there. The resolved `--input` or `--results-dir` path
a document repeats is at most 1024 units as JSON writes it (a quotation mark
or backslash in a Linux file name counts twice). If the results directory is
replaced by a link while a report runs, the report is discarded.

## Limits and run time

- `tolerance`: 1..6 outputs, 1..12 parameters (4096 corners), Monte Carlo
  100..100000 samples. The largest request measured (Foster network with 16
  stages and 64 times, 12 parameters, 100000 samples) took 51 s on Windows 11
  with CPython 3.12; the rule gives `tolerance` 600 s.
- `report`: 1..32 calculations with at most 1 000 000 Monte Carlo samples in
  total; the rule gives it 1800 s.
- Lists: 64 resistances, loads, times and battery states; 16 Foster stages.

## What it does not do

- It does not invent datasheet data: a value it defaults (a quiescent current
  of 0 A, an ideal converter, seed 1) is named in the assumptions; core loss is
  added only when supplied; datasheet values are not read from graphs, and
  R_DS(on) is scaled only by a given `rdsOnFactor`.
- thetaJA is never combined with thetaJC, thetaCS, thetaSA or thetaCA: it
  already describes the whole junction-to-ambient path on its test board
  ([TI SPRA953](https://www.ti.com/lit/an/spra953d/spra953d.pdf)).
- Corner analysis finds the extremes only for outputs that are monotonic in
  each parameter; the `monotonic` check reports where that fails, and the
  reported minimum and maximum also cover the nominal and one-at-a-time points.
  `limits` are checked on that worst case (check `limits`), and with Monte
  Carlo also as the fraction of samples inside. Monte Carlo always comes with
  the corners. The same seed repeats exactly on one Python runtime. A draw
  outside the target's domain (a resistance at or below zero from a wide
  normal distribution) is drawn again; `details.monteCarlo.rejected` counts
  those draws and a warning says the distribution was truncated. A run with
  more rejected draws than samples is refused.
- No thermal certification, CFD/FEM, Cauer networks, pulses of different power
  levels, discontinuous-mode converters, magnetic core-loss estimation or
  insulation sizing.

The script has no dependency and writes nothing into its own folder. Verified
on Windows x64 with the toolchain Python 3.12, a direct `uv run --offline
--script`, and VERA's provisioner with uv 0.11.25 on its managed CPython 3.13.
Not yet run: native Ubuntu x64.
