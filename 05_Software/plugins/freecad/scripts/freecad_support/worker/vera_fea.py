import math
import os
import re
import shutil

import FreeCAD
import ObjectsFem
import Part
from FreeCAD import Vector
from femmesh import gmshtools
from femtools import ccxtools

import vera_facts as facts

PLACEHOLDER_E = "1000 MPa"


class FeaRefusal(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def _r(value, digits=6):
    return round(float(value), digits)


def _q(text, kind, path):
    try:
        q = FreeCAD.Units.Quantity(str(text))
    except Exception as error:  # noqa: BLE001
        raise FeaRefusal("unit", f"{path}: '{text}' is not a quantity FreeCAD reads.") from error
    if kind and q.Unit.Type != kind:
        raise FeaRefusal("unit", f"{path}: '{text}' must be a {kind.lower() or 'number'}, not {q.Unit.Type or 'a number without unit'}.")
    return q


_TEMPERATURE = re.compile(r"\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)\s*(degC|°C|K)\s*")


def _temperature(text, path):
    match = _TEMPERATURE.fullmatch(str(text))
    if not match:
        raise FeaRefusal("unit", f"{path}: '{text}' must be a temperature in degC or K, such as \"85 degC\".")
    value = float(match.group(1)) + (273.15 if match.group(2) != "K" else 0.0)
    if value <= 0:
        raise FeaRefusal("unit", f"{path}: '{text}' is at or below absolute zero.")
    return FreeCAD.Units.Quantity(f"{value!r} K")


def _faces(shape, selector, path):
    faces = shape.Faces
    chosen = []
    if "plane" in selector:
        axis = "xyz".index(selector["plane"])
        tol = selector.get("tolerance", 1e-4)
        for index, face in enumerate(faces):
            if isinstance(face.Surface, Part.Plane) and all(abs(v.Point[axis] - selector["at"]) <= tol for v in face.Vertexes):
                chosen.append(index)
    elif "box" in selector:
        lo, hi = selector["box"][:3], selector["box"][3:]
        for index, face in enumerate(faces):
            b = facts.exact_box(face)
            if all(lo[i] - 1e-6 <= v for i, v in enumerate((b.XMin, b.YMin, b.ZMin))) and all(v <= hi[i] + 1e-6 for i, v in enumerate((b.XMax, b.YMax, b.ZMax))):
                chosen.append(index)
    else:
        match = re.fullmatch(r"Face(\d+)", selector["face"])
        index = int(match.group(1)) - 1 if match else -1
        if not 0 <= index < len(faces):
            raise FeaRefusal("remap", f"{path}: the solid has no {selector['face']}; select the faces again.")
        face = faces[index]
        centre = face.CenterOfMass
        moved = math.dist([centre.x, centre.y, centre.z], selector["center"])
        if moved > 1e-3 or abs(face.Area - selector["area"]) > 1e-6 * selector["area"]:
            raise FeaRefusal("remap", f"{path}: {selector['face']} is now at {[_r(c, 4) for c in (centre.x, centre.y, centre.z)]} with area {_r(face.Area, 4)} mm^2, not where the request expects it ({selector['center']}, {selector['area']} mm^2); the topology changed - select the faces again.")
        chosen = [index]
    if not chosen:
        raise FeaRefusal("faces", f"{path}: no face matches {selector}.")
    info = []
    for index in chosen:
        face = faces[index]
        c = face.CenterOfMass
        info.append({"face": f"Face{index + 1}", "center": [_r(c.x, 4), _r(c.y, 4), _r(c.z, 4)], "area": _r(face.Area, 6)})
    return [f"Face{i + 1}" for i in chosen], info


def _solid(doc, req):
    if req.get("object"):
        obj = doc.getObject(req["object"])
        if obj is None or not facts.has_shape(obj) or not obj.Shape.Solids:
            raise FeaRefusal("object", f"The model has no solid {req['object']}; inspect lists the objects.")
        return obj
    solids = facts.results(doc)
    if len(solids) != 1:
        names = ", ".join(o.Name for o in solids[:10])
        raise FeaRefusal("object", f"The model has {len(solids)} result solids ({names}); name one with object.")
    if len(solids[0].Shape.Solids) != 1:
        raise FeaRefusal("object", f"{solids[0].Name} holds {len(solids[0].Shape.Solids)} solids; analyse one solid at a time.")
    return solids[0]


def _material(doc, req, an):
    m = req["material"]
    mat = ObjectsFem.makeMaterialSolid(doc, "Material")
    values = dict(mat.Material)
    values.update({"Name": "VeraMaterial", "Density": "7850 kg/m^3", "ThermalExpansionCoefficient": "0 um/m/K", "SpecificHeat": "500 J/kg/K"})
    if req["analysis"] == "static":
        values.update({"YoungsModulus": str(_q(m["youngsModulus"], "Pressure", "material.youngsModulus")),
                       "PoissonRatio": str(float(m["poissonRatio"]))})
    else:
        values.update({"YoungsModulus": PLACEHOLDER_E, "PoissonRatio": "0.3",
                       "ThermalConductivity": str(_q(m["thermalConductivity"], "ThermalConductivity", "material.thermalConductivity"))})
    mat.Material = values
    an.addObject(mat)


def _setup(doc, obj, req, size, level, workdir):
    an = ObjectsFem.makeAnalysis(doc, f"Analysis{level}")
    solver = ObjectsFem.makeSolverCalculiXCcxTools(doc, f"Solver{level}")
    if req["analysis"] == "thermal":
        solver.AnalysisType = "thermomech"
        solver.ThermoMechSteadyState = True
    else:
        solver.AnalysisType = "static"
    an.addObject(solver)
    _material(doc, req, an)
    sets = {"supports": [], "temperatures": [], "forces": {}}
    if req["analysis"] == "static":
        for index, support in enumerate(req["supports"]):
            names = req["_faces"][f"supports[{index}]"]
            fix = ObjectsFem.makeConstraintFixed(doc, f"Support{index + 1}_{level}")
            fix.References = [(obj, names)]
            an.addObject(fix)
            sets["supports"].append(fix.Name)
        for index, load in enumerate(req["loads"]):
            names = req["_faces"][f"loads[{index}]"]
            if "force" in load:
                force = ObjectsFem.makeConstraintForce(doc, f"Load{index + 1}_{level}")
                force.Force = _q(load["force"], "Force", f"loads[{index}].force")
                line = doc.addObject("Part::Line", f"Direction{index + 1}_{level}")
                d = Vector(*load["direction"])
                d.normalize()
                line.X1, line.Y1, line.Z1 = 0, 0, 0
                line.X2, line.Y2, line.Z2 = d.x * 10, d.y * 10, d.z * 10
                line.recompute()
                force.Direction = (line, ["Edge1"])
                force.Reversed = False
                force.References = [(obj, names)]
                an.addObject(force)
                sets["forces"][force.Name] = float(force.Force.getValueAs("N"))
            else:
                pressure = ObjectsFem.makeConstraintPressure(doc, f"Load{index + 1}_{level}")
                pressure.Pressure = _q(load["pressure"], "Pressure", f"loads[{index}].pressure")
                pressure.Reversed = False
                pressure.References = [(obj, names)]
                an.addObject(pressure)
    else:
        anchor = req["_faces"]["temperatures[0]"] if req["temperatures"] else req["_faces"]["convection[0]"]
        fix = ObjectsFem.makeConstraintFixed(doc, f"Anchor_{level}")
        fix.References = [(obj, anchor)]
        an.addObject(fix)
        # FreeCAD 26.3 renamed the initial temperature and heat flux properties.
        renamed = tuple(int(part) for part in FreeCAD.Version()[:2]) >= (26, 3)
        init = ObjectsFem.makeConstraintInitialTemperature(doc, f"Initial_{level}")
        name = "InitialTemperature" if renamed else "initialTemperature"
        setattr(init, name, _temperature(req.get("initialTemperature", "20 degC"), "initialTemperature"))
        an.addObject(init)
        for index, item in enumerate(req["temperatures"]):
            t = ObjectsFem.makeConstraintTemperature(doc, f"Temperature{index + 1}_{level}")
            t.Temperature = _temperature(item["temperature"], f"temperatures[{index}].temperature")
            t.References = [(obj, req["_faces"][f"temperatures[{index}]"])]
            an.addObject(t)
            sets["temperatures"].append(t.Name)
        for index, item in enumerate(req["heatFlux"]):
            h = ObjectsFem.makeConstraintHeatflux(doc, f"Flux{index + 1}_{level}")
            h.ConstraintType = "Flux" if renamed else "DFlux"
            setattr(h, "DistributedHeatFlux" if renamed else "DFlux", _q(item["flux"], "HeatFlux", f"heatFlux[{index}].flux"))
            h.References = [(obj, req["_faces"][f"heatFlux[{index}]"])]
            an.addObject(h)
        for index, item in enumerate(req["convection"]):
            h = ObjectsFem.makeConstraintHeatflux(doc, f"Film{index + 1}_{level}")
            h.ConstraintType = "Convection"
            h.FilmCoef = _q(item["coefficient"], "ThermalTransferCoefficient", f"convection[{index}].coefficient")
            h.AmbientTemp = _temperature(item["ambient"], f"convection[{index}].ambient")
            h.References = [(obj, req["_faces"][f"convection[{index}]"])]
            an.addObject(h)
    mesh = ObjectsFem.makeMeshGmsh(doc, f"Mesh{level}")
    mesh.Shape = obj
    mesh.CharacteristicLengthMax = FreeCAD.Units.Quantity(f"{size} mm")
    mesh.ElementOrder = "2nd" if req["mesh"]["order"] == 2 else "1st"
    if req["mesh"]["order"] == 2:
        mesh.HighOrderOptimize = "Optimization"  # else elements at a sharp round edge can be turned inside out, and CalculiX stops
    an.addObject(mesh)
    doc.recompute()
    error = gmshtools.GmshTools(mesh).create_mesh()
    if error or mesh.FemMesh.VolumeCount == 0:
        raise FeaRefusal("mesh", f"Gmsh did not mesh the solid at {size} mm: {str(error)[:300] or 'no volume elements'}.")
    os.makedirs(workdir, exist_ok=True)
    solver.WorkingDir = workdir
    return an, solver, mesh, sets


_TOTALS = re.compile(r"total force \(fx,fy,fz\) for set (\S+).*?\n\s*\n\s*(\S+)\s+(\S+)\s+(\S+)", re.I | re.S)
_HEAT = re.compile(r"total heat generation for set (\S+).*?\n\s*\n\s*(\S+)", re.I | re.S)


def _whole_forces(text, forces):
    """FreeCAD spreads a force over the real area of its faces, but the mesh has the area between its nodes: too little on a round
    face, too much around a hole. The node loads of each force are scaled, so that together they give the force. A mesh that is
    more than 20 % off is left as it is, and the force balance fails."""
    lines = text.split("\n")
    loads, name = {}, None
    for number, line in enumerate(lines):
        if line.startswith("** ") and line[3:].strip() in forces:
            name = line[3:].strip()
        elif line.startswith("***") or (line.startswith("*") and not line.startswith("**") and line.strip() != "*CLOAD"):
            name = None
        elif name and line and not line.startswith("*"):
            node, axis, value = line.split(",")
            loads.setdefault(name, []).append((number, node, int(axis), float(value)))
    for name, items in loads.items():
        total = math.hypot(*(sum(value for _number, _node, axis, value in items if axis == wanted) for wanted in (1, 2, 3)))
        if total > 0 and 0.8 <= abs(forces[name]) / total <= 1.25:
            for number, node, axis, value in items:
                lines[number] = f"{node},{axis},{value * abs(forces[name]) / total:.13G}"
    return "\n".join(lines)


def _complete_input(inp, sets):
    text = _whole_forces(open(inp, encoding="utf-8", errors="replace").read(), sets["forces"])
    extra = "".join(f"*NODE PRINT, NSET={name}, TOTALS=ONLY\nRFL\n" for name in sets["temperatures"])
    if extra:
        text = text.replace("*END STEP", extra + "*END STEP", 1)
    with open(inp, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)


def _totals(dat):
    text = open(dat, encoding="utf-8", errors="replace").read() if os.path.exists(dat) else ""
    forces = {m.group(1).upper(): [float(m.group(i)) for i in (2, 3, 4)] for m in _TOTALS.finditer(text)}
    heat = {m.group(1).upper(): float(m.group(2)) for m in _HEAT.finditer(text)}
    return forces, heat


def _extreme(result, mesh, values, pick):
    if not values:
        return None, None
    index = max(range(len(values)), key=lambda i: values[i]) if pick == "max" else min(range(len(values)), key=lambda i: values[i])
    node = result.NodeNumbers[index]
    point = mesh.FemMesh.Nodes[node]
    return values[index], [_r(point.x, 4), _r(point.y, 4), _r(point.z, 4)]


def _probe(result, mesh, values, point):
    nodes = mesh.FemMesh.Nodes
    best, distance, at = None, math.inf, None
    for i, node in enumerate(result.NodeNumbers):
        p = nodes[node]
        d = math.dist((p.x, p.y, p.z), point)
        if d < distance:
            best, distance, at = i, d, [_r(p.x, 4), _r(p.y, 4), _r(p.z, 4)]
    return (values[best], distance, at) if best is not None else (None, None, None)


def _level(doc, obj, req, size, level, out):
    work = os.path.join(req["work"], f"level-{level}")
    an, solver, mesh, sets = _setup(doc, obj, req, size, level, work)
    fea = ccxtools.FemToolsCcx(an, solver)
    fea.update_objects()
    fea.setup_working_dir(work)
    fea.setup_ccx()
    problem = fea.check_prerequisites()
    if problem:
        raise FeaRefusal("model", f"FreeCAD refuses the analysis: {problem.strip()[:400]}")
    fea.write_inp_file()
    _complete_input(fea.inp_file_name, sets)
    fea.ccx_run()
    base = os.path.splitext(fea.inp_file_name)[0]
    dat, frd, sta = base + ".dat", base + ".frd", base + ".sta"
    item = {"level": level, "size": _r(size, 4), "order": req["mesh"]["order"], "nodes": mesh.FemMesh.NodeCount,
            "elements": mesh.FemMesh.VolumeCount}
    if not os.path.exists(frd) or os.path.getsize(frd) == 0:
        item["status"] = "failed"
        item["message"] = "CalculiX wrote no results (a singular system: is the part free to move?)."
        return item
    fea.load_results()
    results = [o for o in an.Group if o.TypeId.startswith("Fem::FemResultObject")]
    if not results or not (results[0].DisplacementLengths if req["analysis"] == "static" else results[0].Temperature):
        said = re.search(r"\*ERROR.*?(?=\n\s*\n|\Z)", fea.ccx_stdout or "", re.S)
        item["status"] = "failed"
        item["message"] = f"CalculiX gave no result: {' '.join(said.group(0).split())[:300]}. Try another mesh size." if said else "CalculiX gave no result. Try another mesh size."
        return item
    r = results[0]
    forces, heat = _totals(dat)
    item["status"] = "ok"
    if req["analysis"] == "static":
        value, at = _extreme(r, mesh, list(r.DisplacementLengths), "max")
        item["maxDisplacement"] = {"value": _r(value), "unit": "mm", "at": at}
        value, at = _extreme(r, mesh, list(r.vonMises), "max")
        item["maxVonMises"] = {"value": _r(value), "unit": "MPa", "at": at}
        reaction = [0.0, 0.0, 0.0]
        missing = [name for name in sets["supports"] if name.upper() not in forces]
        for name in sets["supports"]:
            for i, v in enumerate(forces.get(name.upper(), [0, 0, 0])):
                reaction[i] += v
        item["reaction"] = {"value": None if missing else [_r(v) for v in reaction], "unit": "N"}
        for probe in req["probes"]:
            v, d, at = _probe(r, mesh, list(r.DisplacementLengths), probe["point"])
            item.setdefault("probes", []).append({"name": probe["name"], "displacement": _r(v), "unit": "mm", "node": at, "nodeDistance": _r(d, 4)})
    else:
        temps = [t - 273.15 for t in r.Temperature]
        value, at = _extreme(r, mesh, temps, "max")
        item["maxTemperature"] = {"value": _r(value), "unit": "degC", "at": at}
        value, at = _extreme(r, mesh, temps, "min")
        item["minTemperature"] = {"value": _r(value), "unit": "degC", "at": at}
        item["heatFlow"] = [{"set": name, "value": None if name.upper() not in heat else _r(heat[name.upper()] / 1000.0), "unit": "W"}
                            for name in sets["temperatures"]]
        for probe in req["probes"]:
            v, d, at = _probe(r, mesh, temps, probe["point"])
            item.setdefault("probes", []).append({"name": probe["name"], "temperature": _r(v), "unit": "degC", "node": at, "nodeDistance": _r(d, 4)})
    keep = os.path.join(out, "fea", f"level-{level}")
    os.makedirs(keep, exist_ok=True)
    for path in (fea.inp_file_name, dat, frd):
        if os.path.exists(path) and os.path.getsize(path) <= 64 * 1024 * 1024:
            shutil.copy2(path, os.path.join(keep, os.path.basename(path)))
        elif os.path.exists(path):
            item.setdefault("skipped", []).append(f"{os.path.basename(path)} ({os.path.getsize(path)} bytes, above 64 MiB)")
    item["files"] = [f"fea/level-{level}/{os.path.basename(p)}" for p in (fea.inp_file_name, dat, frd) if os.path.exists(os.path.join(keep, os.path.basename(p)))]
    return item


def _change(a, b):
    if a is None or b is None:
        return None
    return abs(b - a) / max(abs(b), 1e-12)


def fea(req):
    doc = FreeCAD.openDocument(req["model"]) if req["model"].lower().endswith(".fcstd") else None
    if doc is None:
        doc = FreeCAD.newDocument("Model")
        import Import

        Import.insert(req["model"], doc.Name)
    source, objects = _solid(doc, req), facts.objects(doc, req.get("documents"))
    used = [source, *source.OutListRecursive]
    unsure = [{"code": "broken-link", "severity": "error", "object": other.Name, "message": f"{source.Name} is made with {other.Name}, which refers to {text or 'an object'} that is missing."}
              for other, _prop, text in facts.broken_links(doc) if other in used]
    unsure += [{"code": "outdated-shape", "severity": "warning", "object": other.Name, "message": f"{other.Name} can have an old shape: the document was saved without a recompute, or a linked file changed after it."}
               for other in facts.outdated(doc) if other in used]
    obj = facts.placed_copy(source, doc)
    shape = obj.Shape
    faces = {}
    selected = []
    groups = [("supports", req.get("supports", [])), ("loads", req.get("loads", [])), ("temperatures", req.get("temperatures", [])),
              ("heatFlux", req.get("heatFlux", [])), ("convection", req.get("convection", []))]
    for group, items in groups:
        for index, item in enumerate(items):
            path = f"{group}[{index}]"
            names, info = _faces(shape, item["faces"], path)
            faces[path] = names
            selected.append({"for": path, "faces": info})
    req = {**req, "_faces": faces}
    for key in ("supports", "loads", "temperatures", "heatFlux", "convection", "probes"):
        req.setdefault(key, [])
    sizes = [req["mesh"]["size"] / (1.5 ** i) for i in range(req["refinement"])]
    levels = []
    for level, size in enumerate(sizes, 1):
        item = _level(doc, obj, req, size, level, req["out"])
        levels.append(item)
        if item["status"] != "ok":
            break
    checks, diagnostics = [], unsure
    ok = [l for l in levels if l["status"] == "ok"]
    if len(ok) < len(sizes):
        failed = levels[-1]
        diagnostics.append({"code": "solver", "severity": "error", "message": f"level {failed['level']} ({failed['size']} mm): {failed.get('message')}"})
    finest = ok[-1] if ok else None
    if finest and req["analysis"] == "static":
        applied = [0.0, 0.0, 0.0]
        curved = False
        for index, load in enumerate(req["loads"]):
            if "force" in load:
                magnitude = _q(load["force"], "Force", "force").getValueAs("N")
                d = Vector(*load["direction"])
                d.normalize()
                applied = [applied[i] + float(magnitude) * (d.x, d.y, d.z)[i] for i in range(3)]
            else:
                p = float(_q(load["pressure"], "Pressure", "pressure").getValueAs("MPa"))
                for name in faces[f"loads[{index}]"]:
                    face = shape.Faces[int(name[4:]) - 1]
                    if not isinstance(face.Surface, Part.Plane):
                        curved = True
                        continue
                    n = face.normalAt(0, 0)
                    applied = [applied[i] - p * face.Area * (n.x, n.y, n.z)[i] for i in range(3)]
        reaction = finest["reaction"]["value"]
        if reaction is None or curved:
            why = ("CalculiX printed no reaction total for a support set" if reaction is None
                   else "a pressure acts on a curved face; its resultant is not computed here")
            checks.append({"id": "force-balance", "status": "unknown", "measured": reaction, "detail": f"{why}; the balance is unknown"})
        else:
            imbalance = math.dist([a + r for a, r in zip(applied, reaction)], [0, 0, 0])
            scale = max(math.dist(applied, [0, 0, 0]), 1e-9)
            support_edges = [e for name in (n for k, v in faces.items() if k.startswith("supports") for n in v)
                             for e in shape.Faces[int(name[4:]) - 1].Edges]
            touching = any(e.isSame(s) for k, v in faces.items() if k.startswith("loads") for name in v
                           for e in shape.Faces[int(name[4:]) - 1].Edges for s in support_edges)
            ratio = imbalance / scale
            status = "pass" if ratio <= 1e-3 else ("unknown" if touching and ratio <= 0.05 else "fail")
            detail = "support reactions against the applied loads, N"
            if status == "fail":
                detail += "; a coarse mesh does not follow a round face or edge: if a loaded one is round, try a smaller mesh size"
            if status == "unknown":
                detail += (f"; a loaded face touches a support, so {_r(ratio * 100, 3)} % of the load acts on supported nodes and is"
                           " missing from CalculiX's reaction total - the balance is not proven")
            checks.append({"id": "force-balance", "status": status, "expected": [_r(-a) for a in applied], "measured": reaction,
                           "tolerance": "0.1 % of the applied load", "detail": detail})
    if finest and req["analysis"] == "thermal" and req["temperatures"] and not req["heatFlux"] and not req["convection"]:
        flows = [h["value"] for h in finest["heatFlow"]]
        if any(f is None for f in flows):
            checks.append({"id": "energy-balance", "status": "unknown", "measured": flows,
                           "detail": "CalculiX printed no heat total for a fixed-temperature set; the balance is unknown"})
        else:
            total = sum(flows)
            scale = sum(abs(f) for f in flows) / 2
            balanced = scale > 0 and abs(total) <= 1e-3 * scale
            checks.append({"id": "energy-balance", "status": "pass" if balanced else "unknown" if scale == 0 else "fail",
                           "measured": flows, "tolerance": "0.1 % of the heat flow",
                           "detail": "heat entering and leaving through the fixed-temperature faces, W" + ("" if scale else "; no heat flows")})
    key = "maxDisplacement" if req["analysis"] == "static" else None
    if len(ok) >= 2 and all(ok[-2][count] == ok[-1][count] for count in ("nodes", "elements")):
        checks.append({"id": "convergence", "status": "unknown", "detail": "the two finest meshes are the same, so nothing was refined: request a smaller mesh size"})
    elif len(ok) >= 2:
        if key:
            change = _change(ok[-2][key]["value"], ok[-1][key]["value"])
            what = "maximum displacement"
        else:
            span = [l["maxTemperature"]["value"] - l["minTemperature"]["value"] for l in ok[-2:]]
            changes = [_change(span[0], span[1]) if max(abs(s) for s in span) > 1e-9 else 0.0]
            what = "temperature range (max - min, K)"
            flows = [[h["value"] for h in l["heatFlow"]] for l in ok[-2:]]
            if any(f is None for pair in flows for f in pair):
                changes.append(None)
                what += " and heat flow (a total is missing)"
            elif flows[0]:
                totals = [sum(abs(f) for f in pair) for pair in flows]
                changes.append(_change(totals[0], totals[1]) if max(totals) > 0 else 0.0)
                what += " and heat flow through the fixed-temperature faces"
            change = None if any(c is None for c in changes) else max(changes)
        checks.append({"id": "convergence", "status": "pass" if change is not None and change <= req["convergence"] else "unknown",
                       "measured": None if change is None else _r(change, 6), "expected": req["convergence"],
                       "detail": f"relative change of the {what} between the two finest meshes"})
        if key:
            stress = _change(ok[-2]["maxVonMises"]["value"], ok[-1]["maxVonMises"]["value"])
            singular = stress is not None and stress > req["stressConvergence"]
            checks.append({"id": "stress-convergence", "status": "unknown" if singular else "pass", "measured": _r(stress, 6),
                           "expected": req["stressConvergence"],
                           "detail": (f"the maximum von Mises stress at {ok[-1]['maxVonMises']['at']} still changes by {_r(stress * 100, 2)} % between the two finest meshes: "
                                      "a stress singularity (sharp corner, point load or support edge) - the peak value is not a result") if singular
                           else "the maximum von Mises stress converged"})
    elif ok:
        checks.append({"id": "convergence", "status": "unknown", "detail": "one mesh only: no refinement study"})
    for limit, (field, unit) in {"maxDisplacement": ("maxDisplacement", "mm"), "maxStress": ("maxVonMises", "MPa"),
                                 "maxTemperature": ("maxTemperature", "degC")}.items():
        if limit not in req.get("limits", {}) or not finest or field not in finest:
            continue
        bound = req["limits"][limit]
        value = finest[field]["value"]
        converged = all(c["status"] == "pass" for c in checks if c["id"] in ("convergence", "stress-convergence" if field == "maxVonMises" else "convergence"))
        status = ("pass" if value <= bound else "fail") if converged or value > bound * 1.0 else "unknown"
        checks.append({"id": f"limit-{limit}", "status": status, "expected": bound, "measured": value, "tolerance": unit,
                       "detail": f"{field} of the finest mesh against the limit" + ("" if converged else "; not converged, a value below the limit is not a pass")})
    versions = {"freecad": facts.version(), "calculix": req.get("ccxVersion"), "gmsh": req.get("gmshVersion")}
    return {"freecad": facts.version(), "objects": objects, "checks": checks, "diagnostics": diagnostics,
            "fea": {"analysis": req["analysis"], "object": source.Name, "material": req["material"], "faces": selected,
                    "levels": levels, "versions": versions,
                    "units": {"length": "mm", "force": "N", "stress": "MPa", "temperature": "degC", "heatFlow": "W"}},
            "files": [(f, "fea-file") for l in levels for f in l.get("files", [])]}
