# REQ-DATA-623a6410 — freecad plugin: fea (linear static and steady thermal FEM)

Extends the freecad plugin (spec REQ-DATA-10208140: run folders, staging, safe mode, exit codes). Observed with FreeCAD
1.1.4 (Gmsh 4.15.0; CalculiX 2.22 on Windows, 2.23 in the Linux AppImage), 2026-12-01.

## 1 Command line and request

`freecad-tool fea --model FILE (--json TEXT | --input FILE) [--run-id] [--results-dir] [--time-limit]`; the model is
an FCStd, STEP or BREP; `object` names one solid, else the model must have exactly one result solid holding one solid
(`object` refusal).

```text
{"analysis": "static" | "thermal", "object"?,
 "material": {"name", "source", "youngsModulus": "210000 MPa", "poissonRatio": 0.3}            (static)
           | {"name", "source", "thermalConductivity": "50 W/m/K"}                              (thermal),
 "supports": [{"faces"}], "loads": [{"faces", "force": "100 N", "direction": [x, y, z]} | {"faces", "pressure": "1 MPa"}],
 "temperatures": [{"faces", "temperature": "100 degC"}], "heatFlux": [{"faces", "flux": "1000 W/m^2"}],
 "convection": [{"faces", "coefficient": "10 W/m^2/K", "ambient": "20 degC"}], "initialTemperature"?: "20 degC",
 "mesh": {"size": 0.05..1000 (mm), "order"?: 1 | 2 (default 2)}, "refinement"?: 1..4 (default 3),
 "convergence"?: 0.02, "stressConvergence"?: 0.1, "probes"?: [{"name", "point": [x, y, z]}],
 "limits"?: {"maxDisplacement" (mm), "maxStress" (MPa), "maxTemperature" (degC)}}
```

Quantities are text with units that FreeCAD converts (a force is never a bare number: FreeCAD's internal force unit is
mN); temperatures are `degC`, `°C` or `K` (FreeCAD has no Celsius unit and reads `C` as coulomb). `faces` selects by
geometry: `{plane: x|y|z, at, tolerance?}` (planar faces whose vertices all lie on that coordinate),
`{box: [xmin, ymin, zmin, xmax, ymax, zmax]}` (faces inside the box), or `{face: "FaceN", center, area}` whose centre
must lie within 0.001 mm and area within 1e-6 relative of the solid's FaceN, as an earlier fea run reports them under
`faces` (`remap` otherwise: the topology moved). `material.name` is letters, digits, spaces and `. _ ( ) + / -`; the deck
always names the material `VeraMaterial` so no request text reaches CalculiX.
Refusals before CalculiX (exit 2): `request`, `material` (a needed value or the source missing, Poisson's ratio
outside 0..0.5), `under-constrained` (static without supports, thermal without a fixed temperature or convection),
`remap`, `faces` (no face matches), `unit`, `object`, `mesh` (Gmsh made no volume elements), `model` (FreeCAD's own
prerequisite check objects).

## 2 Solve

Level n (1..refinement) meshes with Gmsh at `size / 1.5^(n-1)` (second order by default) and solves with CalculiX
through FreeCAD's FEM objects: fixed supports, forces along a helper line in `direction` (FreeCAD takes a force
direction only from a geometric reference), pressures normal into the faces. Thermal runs use CalculiX's coupled
steady step with no thermal expansion and the first temperature (or convection) face fixed so the mechanics are
determinate; only temperatures and heat flows are reported. The helper appends `*NODE PRINT, TOTALS=ONLY, RFL` for
fixed-temperature sets; CalculiX's totals are N (forces) and mW (heat, reported in W). A level that writes no results
stops the study (`solver` error diagnostic; earlier levels stay in the result).

## 3 Result and checks

`result.fea`: `analysis`, `object`, `material` (as given), `faces` [{`for`, `faces` [{`face`, `center`, `area`}]}],
`levels` [{`level`, `size`, `order`, `nodes`, `elements`, `status`, `skipped` (solver files above 64 MiB not kept), static: `maxDisplacement`, `maxVonMises`
{`value`, `unit`, `at`}, `reaction` {`value` [N]}, thermal: `maxTemperature`, `minTemperature`, `heatFlow`
[{`set`, `value` W}], `probes`, `files` (fea/level-N/*.inp|dat|frd)}], `versions` {freecad, calculix, gmsh},
`units`. `sources` holds the model with its sha256; `request` the request hash.

Checks: `force-balance` (static: reactions + applied loads, the node loads of each force are scaled to the requested force, because the mesh of a round face has another area (not when they are more than 20 % off); fail above 0.1 % of the load; unknown when a support set has
no CalculiX total, a pressure acts on a curved face, or a loaded face shares an edge with a support face and the imbalance
is at most 5 % - the share of the load on supported nodes is missing from CalculiX's reaction totals); `energy-balance` (thermal
with only fixed temperatures: the sum of heat flows, fail above 0.1 %, unknown without totals or heat flow);
`convergence` (between the two finest levels: static the relative change of the maximum displacement; thermal the
larger of the relative changes of the temperature range max - min (a kelvin difference) and, when fixed-temperature faces
exist, of their total heat flow; pass within `convergence`, else unknown; unknown with one level, with two equal meshes or with a missing total); `stress-convergence` (static: the maximum von Mises
stress changing more than `stressConvergence` is unknown, a singularity at the reported location);
`limit-<name>` (finest level against the limit: above fails, below passes only when the governing convergence
passed, else unknown). Verdict: fail > unknown > pass. No result is a product certification.
