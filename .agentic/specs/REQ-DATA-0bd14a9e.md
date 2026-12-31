<!--
SPDX-FileCopyrightText: 2026 DDP Engineering
SPDX-License-Identifier: LicenseRef-PolyForm-Noncommercial-1.0.0
-->

# REQ-DATA-0bd14a9e — PV project format 1, weather data and the photovoltaic result

## Behavior

The plugin `photovoltaic-design` (ecosystem `electrical`) ships the program `pv-design`, a PEP 723 script on pvlib
0.16.1, pandas 3.1.2 and numpy 2.5.5. It reads one PV project file and the weather file the project names, and for
`match-load-profile` the electrical model (REQ-DATA-06c0bd54). It writes only a new run folder
`<results-dir>/<run-id>/` (default results directory `electrical-automation-results`) holding `result.json` (a format
1 `vera-electrical-result`), `series.csv` and `report.md`. It never writes the project, the weather file or the
model, and it uses no network. The numbers are preliminary engineering estimates, not a yield guarantee.

Operations and exit codes (0 completed, validate-site-data: pass; 1 validate-site-data fail; 2 refused, nothing
written; 3 incomplete, validate-site-data: unknown when no day holds daylight data; 4 error):

| Operation | Options | Writes |
|---|---|---|
| `validate-site-data` | `--project <file>` | nothing; prints the checks |
| `simulate-yield` | `--project <file>` | run folder |
| `compare-configurations` | `--project <file>` 2..10 times | run folder |
| `match-load-profile` | `--project <file>` | run folder |
| `report` | `--run <run folder>` | nothing; prints Markdown |

Writing operations also take `--results-dir <dir>` and `--run-id <id>`; an existing run folder is refused. The run
folder is created only after the calculation finished and the result serialised, so a stopped run leaves nothing;
its files are created exclusively. compare-configurations reads and checks a weather file once for all projects.

## PV project file

```json
{
  "kind": "vera-pv-project", "format": 1, "id": "pvp-roof-a", "name": "Roof A",
  "site": {"latitude": 44.43, "longitude": 26.1, "altitude": 80, "timeZone": "Europe/Bucharest"},
  "weather": {"path": "weather/bucharest.epw", "format": "epw", "label": "start", "scenario": "TMY 2005-2023"},
  "design": {"minimumTemperature": -15, "albedo": 0.2},
  "method": {"transposition": "perez", "iam": "ashrae"},
  "losses": {"soiling": 2, "shading": 0, "snow": 0, "mismatch": 2, "wiring": 2, "connections": 0.5,
             "lid": 1.5, "nameplate": 1, "age": 0, "availability": 0},
  "modules": [{"id": "mod-a450", "name": "...", "source": "Datasheet ... rev 3, page 2",
               "pmax": 450, "voc": 49.5, "isc": 11.6, "vmp": 41.5, "imp": 10.85,
               "gammaPmax": -0.34, "betaVoc": -0.27, "alphaIsc": 0.048}],
  "inverters": [{"id": "inv-main", "name": "...", "source": "...", "acPower": 5000, "efficiency": 96.5,
                 "maxDcVoltage": 600, "mpptMin": 120, "mpptMax": 500, "maxDcCurrent": 13, "inputs": 2}],
  "arrays": [{"id": "pva-south", "name": "...", "module": "mod-a450", "inverter": "inv-main", "input": 1,
              "modulesPerString": 11, "strings": 1, "tilt": 30, "azimuth": 180,
              "mounting": "open_rack_glass_polymer"}],
  "electricalModel": "electrical-automation-model.json",
  "loads": [{"object": "lod-office", "profile": [0, 0, ..., 24 values]},
            {"object": "mot-p1", "profile": {"weekday": [24 values], "weekend": [24 values]}}]
}
```

- Strict: an unknown key or a wrong type is a problem; at most 20 problems are reported as `{path, message}` with
  a JSON path. The file is at most 1 MiB, UTF-8 JSON (a byte-order mark is accepted).
- IDs (`id`, module, inverter and array IDs, load `object`) follow the electrical model ID rule
  `^[a-z][a-z0-9]*(-[a-z0-9]+)+$`, at most 64 characters, unique across the project. Texts 1..200 characters
  without control characters.
- `site`: latitude -90..90, longitude -180..180 (degrees, east positive), altitude -500..9000 m, `timeZone` an
  IANA zone name.
- `weather.format`: `epw`, `pvgis-tmy` (PVGIS TMY JSON) or `csv`. `label` says where a time stamp sits in its
  interval: `start`, `center` or `end`; EPW is always `start` as pvlib stamps each EPW hour at its beginning (the label
  may be omitted, another value is a problem);
  `pvgis-tmy` and `csv` require it. `scenario` (optional) names the weather scenario for the report.
- `design.minimumTemperature` (°C, -60..40, optional): the design minimum ambient for the string voltage check;
  absent, the lowest ambient temperature of the weather file is used and listed as an assumption. `albedo` 0..1,
  absent 0.2 (assumption).
- `method.transposition` `perez` (default), `haydavies` or `isotropic`; `method.iam` `ashrae` (default, b0 0.05)
  or `none`.
- `losses`: the PVWatts loss components in %, each 0..50; an absent component is 0 % and the report lists it.
- Module (1..20): `pmax` W > 0, `voc`, `vmp` V > 0, `isc`, `imp` A > 0 (vmp < voc, imp <= isc), `gammaPmax`
  %/K (-2..0), `betaVoc` %/K (-2..0) or null, `alphaIsc` %/K (0..1) or null; `source` required.
- Inverter (1..20): `acPower` W > 0, `efficiency` nominal % (50..100), `maxDcVoltage`, `mpptMin`, `mpptMax` V,
  `maxDcCurrent` A per input, each > 0 or null (unknown); `inputs` 1..12 (default 1); `source` required.
- Array (1..50): `module` and `inverter` name existing entries, `input` 1..inputs (default 1),
  `modulesPerString` 1..100, `strings` 1..500, `tilt` 0..90, `azimuth` 0..360 (degrees, north 0, east 90),
  `mounting` one of `open_rack_glass_glass`, `close_mount_glass_glass`, `open_rack_glass_polymer`,
  `insulated_back_glass_polymer` (pvlib SAPM cell temperature parameters).
- `electricalModel`: workbench path of the model (default `electrical-automation-model.json`); `loads` 0..200,
  each naming a model object of type `load` or `motor` once, with a daily profile of 24 fractions 0..1 per local
  hour of the site's time zone, either one list or `{weekday, weekend}`.

## Weather data

- EPW: read with `pvlib.iotools.read_epw`; header latitude/longitude must lie within 0.5 degrees of the site and its
  time zone hours must equal one of the site zone's offsets (with or without daylight saving, in January or July of
  2001 or of the current year); years are coerced to 2001 (a typical year).
- PVGIS TMY JSON: `pvlib.iotools.read_pvgis_tmy`; time stamps are UTC; header location within 0.5 degrees;
  years coerced to 2001 (29 February of a leap year is dropped).
- CSV: header `time,ghi,dni,dhi,temp_air[,wind_speed]`; `time` ISO 8601 with a UTC offset (`Z` or `+hh:mm`) on
  every row; irradiance W/m², temperature °C, wind m/s; an empty cell is a missing value.
- Refused (exit 2): a time stamp without offset, a repeated or decreasing instant, a step not constant (1..60
  minutes, the step is the most frequent difference and every difference must be a multiple of it), a header
  location or zone that contradicts the site, fewer than 24 intervals, more than 600 000 intervals, a file above
  64 MiB, a missing column.
- Gaps: intervals missing between the first and last stamp, and intervals with a missing or out-of-range value
  (GHI, DHI below -10 or above 1500 W/m², DNI below -10 or above 1400, DHI above 1.1 GHI + 10, temperature outside
  -60..65 °C, wind outside 0..60 m/s). Their energy is left out of every total; nothing is interpolated. Values
  between -10 and 0 W/m² count as 0. Missing wind takes 1 m/s for the whole file (an assumption).
- Timing checks (on intervals with data): the sun position is computed at the interval center (stamp shifted by
  half a step for `start` and `end`). `sun-timing`: the median over days of the irradiance-weighted time minus the
  cosine-zenith-weighted time is within ±0.75 h; `night-irradiance`: at most 2 % of the GHI energy falls in
  intervals whose sun elevation is below -2 degrees. `value-ranges`: at most 1 % of intervals are gaps from
  out-of-range values. validate-site-data's verdict is fail when any check fails; simulate-yield,
  compare-configurations and match-load-profile refuse weather that fails `sun-timing` or `night-irradiance`.

## Engine

Per interval: solar position (`pvlib.solarposition.get_solarposition`, NREL SPA numpy), extraterrestrial DNI and
relative airmass for Perez, `pvlib.irradiance.get_total_irradiance` with the albedo, IAM on the beam component
(`pvlib.iam.ashrae` or none), cell temperature `pvlib.temperature.sapm_cell` on the POA global, DC power
`pvlib.pvsystem.pvwatts_dc` with `pdc0 = pmax * modules` and `gamma_pdc = gammaPmax / 100`, times
`1 - pvwatts_losses(...) / 100`. The DC power of the arrays on one inverter is added; AC power is
`pvlib.inverter.pvwatts` with `pdc0 = acPower / (efficiency / 100)`; clipped power is the PVWatts efficiency curve
output without the AC limit minus the AC power. Energy = power × step. The performance ratio is AC energy divided by
(POA insolation × kWp / 1 kW/m²) over the intervals with data; specific yield (kWh/kWp) is given in hours.

Limit criteria per array (verdict pass or fail; not-evaluated with the missing datum named):

| Criterion | Measured | Limit |
|---|---|---|
| `string-voc-max` | modulesPerString × voc × (1 + betaVoc/100 × (Tmin − 25)) | inverter maxDcVoltage |
| `string-vmp-min` | modulesPerString × vmp × (1 + (gammaPmax − alphaIsc)/100 × (Tcell,max − 25)) | inverter mpptMin |
| `string-vmp-max` | modulesPerString × vmp × (1 + (gammaPmax − alphaIsc)/100 × (Tmin − 25)) | inverter mpptMax |
| `input-isc-max` | Σ over the arrays on the input: strings × isc × (1 + alphaIsc/100 × (Tcell,max − 25)) | inverter maxDcCurrent |

Tmin is `design.minimumTemperature` (or the weather minimum); Tcell,max the highest simulated cell temperature with
POA above 200 W/m², per array. Each array lists the input current of its input. The Vmp criteria use gammaPmax − alphaIsc (alphaIsc 0 when null) as the Vmp coefficient, the usual estimate when a datasheet gives none: Vmp falls faster with temperature than Voc, so betaVoc would pass a string too short for the MPPT range when hot (an assumption the report lists).

## Result mapping

`producer` {plugin `photovoltaic-design`, operation, engine {name `pvlib`, version}}, `method` {id `pvwatts-1`,
title, reference}, `preliminary: true`, `model` null and `inputs` empty except for match-load-profile (model
`{path, sha256}`, one input per load object with its whole entity as snapshot), `files` the project file(s) and the
weather file with SHA-256, `sources` the module and inverter sources and the weather scenario, `conditions` the site
(text), step (min), albedo (1), `intermediate` per array (POA insolation kWh/m², max cell temperature °C, DC
energy kWh) and per inverter (DC, AC and clipped energy kWh, peak AC kW, DC/AC ratio 1) and per project (AC
energy kWh, specific yield h, performance ratio %, and per calendar month of the site's local time with data the AC energy and the arrays' DC energy kWh; simulate-yield also prints them with their means per day of data as `totals.months`), `criteria` the timing and range checks plus the limit criteria,
`summary` one row per inverter (per project for a comparison, per load for a match), `messages` the gaps with
start, end and interval count (at most 100 listed) and a line for any list cut at 2000 entries. Status `incomplete` when gaps exist or a load is not evaluated.

`series.csv`: `time_utc` and, per inverter, `<id>_dc_kw,<id>_ac_kw,<id>_clipped_kw`; per array
`<id>_poa_wm2,<id>_tcell_c`; `ac_kw`; for a match also `load_kw,self_kw,export_kw,import_kw`. A comparison's
series holds `time_utc` and one `<project id>_ac_kw` per project. Gap rows have empty
cells.

## Examples

- Overcast interval, DNI 0, GHI = DHI = 300 W/m², tilt 30°, albedo 0.2, isotropic: POA = 300 × (1 + cos 30°)/2 +
  300 × 0.2 × (1 − cos 30°)/2 = 283.9 W/m².
- 11 × 49.5 V × (1 + 0.0027 × 40) = 603.3 V at −15 °C (betaVoc −0.27 %/K): fails 600 V; 10 modules give 548.5 V (pass).
- A CSV row `2026-06-01T12:00:00` (no offset) is refused naming row 2.

## Acceptance

tests/plugins/photovoltaic-design.test.ts passes with VERA_PV_PYTHON on Windows and on Linux (WSL); the overcast
reference matches the closed form within 0.5 %; the result passes the core result check.
