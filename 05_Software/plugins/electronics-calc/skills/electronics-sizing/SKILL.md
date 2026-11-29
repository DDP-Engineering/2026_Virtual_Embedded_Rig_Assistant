---
name: electronics-sizing
description: Size and check circuit parts with reproducible numbers - Ohm's law, dividers, E-series values, RC filters, buck and boost converters, I2C pull-ups, battery life, regulator, MOSFET, diode and passive losses, worst-case and Monte Carlo tolerances. Use whenever a design decision rests on a calculated value.
---

Use `run_program` with program `elec-calc`. Do not compute these values in
your head: run the operation and cite its result, formulas and assumptions.

## 1. Collect the inputs

Take each value from the user, a schematic or a datasheet you have read, with
its unit. For a datasheet value keep where it comes from and what it holds for:

```json
{"value": 50, "unit": "mΩ", "source": "Datasheet rev. C, table 4", "conditions": "VGS = 10 V, Tj = 125 °C"}
```

Never invent a missing datasheet value, read one off a graph by eye, or scale it
to other conditions. Where the program can default an input it does so and names
it in `assumptions` (and a `warning` where the number may be off): a quiescent
current left out is 0 A - give `iq`, or `neglectIq: true` when 0 A is meant. Say
which defaults a result rests on. Schematic spellings work: `4k7`, `2R2`,
`10 kOhms`, `40 C` for a temperature.

## 2. Run one operation

Pass the request as one line with `--json`, or write it to a file in the
workbench and pass `--input` (required above 4096 characters). In
`run_program` the request is a single item of `args`, for example
`["losses", "--json", "{\"model\": ...}"]`:

```text
elec-calc dc --json {"model":"ohm","voltage":"5 V","current":"10 mA","eSeries":"E24"}
elec-calc divider --json {"model":"resistive","vin":"5 V","vout":"3.3 V","rBottom":"10k","eSeries":"E96"}
elec-calc rc --json {"model":"filter","type":"lowpass","resistance":"10 kΩ","capacitance":"100 nF","frequency":"1 kHz","amplitude":"1 V","amplitudeKind":"rms"}
elec-calc losses --json {"model":"linear-regulator","vin":"12 V","vout":"3.3 V","iout":"0.3 A","iq":"5 mA","dropout":"1 V"}
elec-calc losses --json {"model":"mosfet","current":{"shape":"pulse","peak":"4 A","duty":0.25},"rdsOn":{"value":50,"unit":"mΩ","conditions":"VGS = 10 V, Tj = 25 °C"},"rdsOnFactor":1.6,"frequency":"100 kHz","switching":{"method":"energy","eOn":"100 µJ","eOff":"150 µJ"},"gateDrive":{"qg":"50 nC","vDrive":"10 V"}}
elec-calc converter --json {"model":"buck","vin":"12 V","vout":"3.3 V","iout":"2 A","frequency":"500 kHz","inductance":"10 µH","outputCapacitance":"22 µF","esr":"5 mΩ"}
elec-calc i2c --json {"model":"pull-up","vdd":"3.3 V","busCapacitance":"200 pF","eSeries":"E12"}
elec-calc battery --json {"model":"life","capacity":"220 mAh","profile":[{"name":"sleep","current":"5 µA","duration":"59 s"},{"name":"tx","current":"20 mA","duration":"1 s"}],"usable":"85 %"}
```

Models: `dc` ohm, series, parallel, shunt, standard-value; `divider` resistive;
`rc` time-constant, filter, waveform; `losses` linear-regulator, resistor,
mosfet, diode, capacitor, inductor, power-budget; `converter` buck, boost; `i2c`
pull-up; `battery` life. Before you use a model for the first time, run
`elec-calc <operation> --help`: it lists every field of every model of that
operation.

Currents are descriptors. `"2 A"` and `{"dc": "2 A"}` are DC;
`{"dc": "2 A", "ripplePeakToPeak": "0.6 A"}` is an inductor current with its
ripple; `{"rms": "2 A"}` is the RMS over the whole period;
`{"shape": "pulse", "peak": "4 A", "duty": 0.25}` gives RMS 2 A and average
1 A. Never add a duty cycle to an RMS value. A converter result lists each
current as a descriptor in `details.descriptors`: pass it on to `losses`
unchanged. State whether an amplitude is peak, RMS or peak-to-peak
(`amplitudeKind`).

`eSeries` rounds a solved resistor: quote the standard value and the output it
gives (`voutStandard`, `voutStandardError`), not only the exact one.

## 3. Read the whole result

- `results` carry units; quote `text` and keep the unit.
- `checks`: `fail` is a finding to report; `unknown` and `not-evaluated` mean
  the check could not be made (for example `rdsOn` without conditions) - say so.
  A converter's `continuous-conduction: fail` means its currents do not apply.
- `warnings`, `assumptions` and `limits` belong in your answer when they
  qualify the number.
- `status: "error"`: fix the request from `errors[].path` and `message`. Do not
  work around a refusal by dropping the unit or guessing the missing value.
- A warning that the detail tables, the inputs or the formulas, assumptions
  and limits were left out means the document was too long for one answer: run
  the request through `report` and read them in `report.json`.

## 4. Tolerances

Run `tolerance` on the same request for any value that must hold over
component spread:

```json
{"target": {"operation": "divider", "input": {"model": "resistive", "vin": "5 V", "rTop": "10 kΩ", "rBottom": "10 kΩ"}},
 "outputs": ["vout"],
 "parameters": {"rTop": {"tolerance": "1 %"},
                "rBottom": {"tolerance": "1 %"},
                "vin": {"min": "4.9 V", "max": "5.1 V", "distribution": "normal", "sigmas": 3}},
 "monteCarlo": {"samples": 20000, "seed": 12345},
 "limits": {"vout": {"min": "2.4 V", "max": "2.6 V"}}}
```

Report the worst case (`vout.min`, `vout.max`) and the check `limits` first;
`limits` work without `monteCarlo` too. `monteCarlo` is optional: without a
`seed` it uses seed 1, and a parameter without a `distribution` is uniform -
both stated in the assumptions. It never replaces the corners. If the
`monotonic` check fails, say that the true extreme may lie inside the range; a
warning names an extreme that came from the nominal or a one-at-a-time point. If
a warning says draws were rejected, the distribution was truncated to the model's
domain: report the count and suggest a narrower tolerance or more sigmas. A run
takes at most 6 outputs and 12 parameters; 100000 samples of a large model can
take about a minute.

## 5. Save a report

For results the user will keep, run the calculations once more as a report:

```text
elec-calc report --input calc/power-stage.json --run-id power-stage-rev-b
```

with `{"title": "...", "calculations": [{"id": "ldo", "operation": "losses",
"input": {...}}, {"id": "tj", "operation": "thermal", "input": {"power": {"ref":
"ldo.pDissipated"}, ...}}]}`. A `{"ref": "<id>.<result>"}` takes a result of an
earlier calculation, so numbers are never copied by hand. It writes
`electronics-results/<run-id>/report.json` and `report.md` and never overwrites;
the summary names failed checks in `failed`. Link the Markdown file in your
answer.
