# Official plugins: electrical power and distribution

## Routing

Select for `industrial-catalog`; `electrical-network`; `protection-coordination`; `motor-drives`; `power-quality-pfc`;
`lighting-design`; and `photovoltaic-design`.

For industrial-catalog, start at plugins/industrial-catalog/plugin.yaml (no program, ecosystem `electrical`) and
skills/industrial-selection; the catalog format, the `industrial_catalog` tool and their tests belong to
[electrical model](electrical-model.md).

For electrical-network, start at plugins/electrical-network/plugin.yaml (no program, ecosystem `electrical`) and
skills/network-sizing; the engine, the cable-table format, the `electrical_network` tool and their tests belong to
[electrical model](electrical-model.md). For protection-coordination, start at
plugins/protection-coordination/plugin.yaml (no program, ecosystem `electrical`) and skills/protection-selection; the
engine, the `protection_coordination` tool and their tests belong to [electrical model](electrical-model.md). For
motor-drives, start at plugins/motor-drives/plugin.yaml (no program, ecosystem `electrical`) and skills/motor-starting;
the engine, the `motor_drives` tool and their tests belong to [electrical model](electrical-model.md). For
power-quality-pfc, start at plugins/power-quality-pfc/plugin.yaml (no program, ecosystem `electrical`) and
skills/power-factor-correction; the engine, the measurement format, the `power_quality` tool and their tests belong
to [electrical model](electrical-model.md). For lighting-design, start at plugins/lighting-design/plugin.yaml (no
program, ecosystem `electrical`) and skills/lighting-design; the photometry readers, the lighting formats, the engine,
the `lighting_design` tool and their tests belong to [electrical model](electrical-model.md).

For photovoltaic-design, start at plugins/photovoltaic-design/plugin.yaml (program `pv-design`, a PEP 723 script on
pvlib 0.16.1, pandas 3.1.2, numpy 2.5.5; ecosystem `electrical`), `scripts/photovoltaic_design/` and skills/pv-yield;
spec `.agentic/specs/REQ-DATA-0bd14a9e.md`; tests `05_Software/tests/plugins/photovoltaic-design.test.ts` with
`VERA_PV_PYTHON` and `tests/support/make-pv-weather.py` (numpy-only weather years and the overcast closed form).

The conventions shared by all official plugins (package format, catalog source, packs, versions and evidence
levels) and the page of every other plugin are in [Official plugins](official-plugins.md). The platform that
installs, classifies, approves and runs these programs is [Plugins](plugins.md); plugin skill discovery is
[Skills](skills.md).

## Public interface

- `industrial-catalog` 0.2.0, ecosystem `electrical` (pack Electrical power and distribution, group Industrial
  catalog and selection, default on; activity `design`), Windows x64/Linux x64, no program. Skill
  `industrial-selection`: firm requirements with conditions, selection through VERA's `industrial_catalog` tool,
  eliminations and unknowns explained, coordination only for the exact products and voltage, and a proposal
  applied only through `electrical_model_change`; defaults (voltage, AC-3) taken and listed, not asked. The skill
  folder also holds `catalog-format.md` (format reference, device-class vocabulary) and `starter-catalog.md` (21
  items cited from se.com and eaton.com product pages only), Markdown so the plugin stays skills-and-docs only.
  Loading it enables `electrical_model`, `electrical_model_change` and its own `industrial_catalog` and
  `industrial_catalog_import`; each other electrical plugin tool needs its own plugin. Live supplier offers stay with parts-search; this plugin holds no
  credentials. Format and tool: [electrical model](electrical-model.md), spec REQ-DATA-d7e27def.
- `electrical-network` 0.3.0, ecosystem `electrical` (pack Electrical power and distribution, group Network, cable
  sizing and short circuit, default on; activity `design`), Windows x64/Linux x64, no program. Skill
  `network-sizing`: the tool run first with what the model has (every argument optional, defaults listed as
  assumptions; the user is asked only for a missing length, a source rating or a choice between several tables),
  the summary table read first, the governing criterion, unknowns and limits explained, a proposed section applied only through
  `electrical_model_change`. Engine, table format and tool: [electrical model](electrical-model.md), spec
  REQ-DATA-42ce122f.
- `protection-coordination` 0.2.0, ecosystem `electrical` (pack Electrical power and distribution, group Protection
  and coordination, default on; activity `design`), Windows x64/Linux x64, no program. Requires electrical-network and
  industrial-catalog. Skill `protection-selection`: rcdTypes written first, catalog candidates picked, VERA's
  `protection_coordination` tool run with only the circuits named (network, catalog, breaking-capacity kind,
  disconnection times and settings default as listed assumptions; the user is asked only when two choices are equally
  plausible) and every unknown or not-evaluated criterion explained. Engine and tool: [electrical model](electrical-model.md), spec
  REQ-DATA-a5673202.
- `motor-drives` 0.2.0, ecosystem `electrical` (pack Electrical power and distribution, group Motor starting and
  drives, default on; activity `design`), Windows x64/Linux x64, no program. Requires industrial-catalog. Skill
  `motor-starting`: a protection result used when there is one, the process function and limits agreed with the user, motor and load data
  completed through `electrical_model_change`, cited contactors, relays, softstarters or drives picked, VERA's
  `motor_drives` tool run and the comparison, proposal, assembly and scheme explained; no device configured, no
  safety function claimed. Engine and tool: [electrical model](electrical-model.md), spec REQ-DATA-79118f9a.
- `power-quality-pfc` 0.2.0, ecosystem `electrical` (pack Electrical power and distribution, group Power quality and
  reactive compensation, default on; activity `design`), Windows x64/Linux x64, no program. Requires
  industrial-catalog. Skill `power-factor-correction`: measurements imported as exported, the target asked (and the
  step limit and non-linear load when known), the fault level from shortCircuitPower, a network result or the
  transformer, cited capacitors, reactors, contactors and protection picked, VERA's
  `power_quality` tool run and displacement versus total power factor, the bank, overcompensation, equipment and
  resonance explained; no step switched, no regulator set, no filter designed. Engine and tool:
  [electrical model](electrical-model.md), spec REQ-DATA-4dc5e2c7.
- `lighting-design` 0.2.0, ecosystem `electrical` (pack Electrical power and distribution, group Lighting design,
  default on; activity `design`), Windows x64/Linux x64, no program. Skill `lighting-design`: the lighting project
  written from what the user has, defaults taken and listed (not asked), IES/LDT files collected, VERA's
  `lighting_design` tool run with its summary, estimates, layout proposal, catalog ranking, emergency (EN 1838) and
  LENI checks and the load-power follow-up explained, then the assisted DIALux evo flow (report text read through
  read_doc) (same room and photometry built in DIALux by the engineer, report exported, record mapped and verified); no
  DIALux automation, no proprietary file written. Engine and tool: [electrical model](electrical-model.md), spec
  REQ-DATA-affb2e6b.
- `photovoltaic-design` 0.1.0, ecosystem `electrical` (pack Electrical power and distribution, group Photovoltaic
  yield, default off; activity `design`), Windows x64/Linux x64, program `pv-design`, every operation safe and
  offline. `validate-site-data` (time step, gaps, value ranges, irradiance timing against the sun; writes nothing),
  `simulate-yield` (pvlib solar position, Perez/Hay-Davies/isotropic transposition, ASHRAE IAM, SAPM cell temperature,
  PVWatts DC and inverter with clipping; string-voc-max, string-vmp-min, string-vmp-max, input-isc-max from datasheet
  values, not-evaluated when a value is null), `compare-configurations` (same site and weather file), `match-load-profile`
  (loads read from the electrical model with daily profiles; model entities copied as inputs) and `report`. Weather
  comes only from workbench files (EPW, PVGIS TMY JSON, CSV with UTC offsets); gaps stay unknown and make the run
  incomplete. Runs write `electrical-automation-results/<run-id>/` (format 1 electrical result, series.csv,
  report.md) that VERA lists and marks stale through `electrical_model`. Skill `pv-yield`. Proven: WSL Ubuntu suite,
  PVGIS PVcalc comparison (AC +2.8 %, POA -0.4 %), a live VERA session. Pending: native Ubuntu run.
