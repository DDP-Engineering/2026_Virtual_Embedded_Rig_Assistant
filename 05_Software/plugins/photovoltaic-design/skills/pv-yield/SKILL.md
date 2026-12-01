---
name: pv-yield
description: Estimate photovoltaic production with the photovoltaic-design plugin - write the PV project from datasheets, check the weather file, simulate DC/AC power and clipping, check string voltages and inverter input currents, compare layouts and match the production with loads of the electrical model. Use when the user asks how much a PV system yields, whether a string layout fits an inverter, or how much of a load PV covers.
---

Use `run_program` with program `pv-design`. Everything is offline: it reads the project, the weather file and the
electrical model, writes a new folder under `electrical-automation-results/` and never changes its inputs.

## 1. Weather data - never invent it

Ask for a weather file or download one with `web_download` after the user agrees (PVGIS TMY JSON:
`https://re.jrc.ec.europa.eu/api/v5_3/tmy?lat=<lat>&lon=<lon>&outputformat=json` - this sends the coordinates to
the EU JRC); use `label: center` for it - its hourly values are centered on the stamp, which `sun-timing`
confirms. EPW files are also fine. A CSV needs `time,ghi,dni,dhi,temp_air[,wind_speed]` with a UTC offset on every
time stamp (`Z` or `+02:00`). Never derive irradiance from an address or invent a typical year.

## 2. The project file

`{"kind": "vera-pv-project", "format": 1, "id": "pvp-...", "name", "site": {latitude, longitude, altitude,
timeZone (IANA)}, "weather": {path, format epw|pvgis-tmy|csv, label start|center|end (EPW: start), scenario?},
"design": {minimumTemperature °C, albedo}, "method": {transposition perez|haydavies|isotropic, iam ashrae|none},
"losses": {soiling, shading, snow, mismatch, wiring, connections, lid, nameplate, age, availability in %},
"modules": [{id, name, source, pmax W, voc V, isc A, vmp V, imp A, gammaPmax %/K, betaVoc %/K, alphaIsc %/K}],
"inverters": [{id, name, source, acPower W, efficiency %, maxDcVoltage, mpptMin, mpptMax V, maxDcCurrent A per
input, inputs}], "arrays": [{id, name, module, inverter, input, modulesPerString, strings, tilt, azimuth (north 0,
south 180), mounting open_rack_glass_polymer|open_rack_glass_glass|close_mount_glass_glass|insulated_back_glass_polymer}],
"electricalModel"?, "loads"?: [{object: model ID, profile: 24 fractions or {weekday, weekend}}]}`.

IDs are lowercase words joined by `-` (`mod-a450`, `pva-south`). Take module and inverter values from the datasheet
and cite it in `source`; set an unknown value to null - its check then stays not evaluated. Ask for the site's
design minimum temperature; without it the weather file's lowest temperature is used (listed as an assumption).
Write the file with the file tools, then run `validate-site-data` until it passes.

## 3. Operations

- `pv-design validate-site-data --project p.json`: step, gaps, value ranges, irradiance timing against the sun. A
  failed `sun-timing` means a wrong time zone, offset or label: fix the data, do not continue.
- `simulate-yield --project p.json`: energy per array and inverter, clipping, specific yield, performance ratio and
  the limit checks `string-voc-max`, `string-vmp-min`, `string-vmp-max`, `input-isc-max`.
- `compare-configurations --project a.json --project b.json`: same site and weather file only.
- `match-load-profile --project p.json`: reads the loads' power from the electrical model (`electrical_model`
  view objects shows them); load, self-consumed, exported and imported energy.
- `report --run electrical-automation-results/<run-id>`: the Markdown report.

## 4. Reporting

Quote the numbers with their run ID and say they are preliminary estimates for the weather scenario used. Status
`incomplete` means gaps or unknown loads: their energy is not in the totals - say so. Report every failed and
not-evaluated check. A result listed stale by `electrical_model` view results was computed from older loads, project
or weather: run it again. Never claim a yield guarantee, grid approval or an inverter setting; this plugin commands
no device.
