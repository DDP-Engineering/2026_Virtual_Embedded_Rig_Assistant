import os
import re
import time

import FreeCAD
import Import
import Part

import vera_build
import vera_drawing
import vera_facts as facts
import vera_measure
import vera_script
import vera_templates as templates


STARTED = time.monotonic()
ScriptError = vera_script.ScriptError
_BARE = re.compile(r"\s*[-+]?[0-9.]+(?:[eE][-+]?[0-9]+)?\s*")


class Refusal(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def _diag(code, severity, message, obj=None):
    item = {"code": code, "severity": severity, "message": message[:600]}
    if obj:
        item["object"] = obj
    return item


def open_model(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == ".fcstd":
        return FreeCAD.openDocument(path)
    doc = FreeCAD.newDocument("Imported")
    if ext in (".step", ".stp"):
        Import.insert(path, doc.Name)
    else:
        shape = Part.Shape()
        shape.read(path)
        doc.addObject("Part::Feature", "Shape").Shape = shape
    return doc


def summary(objs):
    shapes = [facts.global_shape(o) for o in objs]
    if not shapes:
        return {"solids": 0, "volume": 0.0, "bbox": None}
    compound = Part.makeCompound(shapes)
    return {"solids": sum(len(s.Solids) for s in shapes), "volume": round(sum(s.Volume for s in shapes), 6),
            "bbox": facts.bbox(compound)}


def write_step(objs, path):
    """FreeCAD's STEP export loses the placement of a single object and of every container, so it gets moved copies."""
    copies = FreeCAD.newDocument("Step")
    Import.export([facts.placed_copy(obj, copies) for obj in objs], path)
    FreeCAD.closeDocument(copies.Name)


def recompute_errors(doc):
    out = []
    for obj in doc.Objects:
        state = [str(s) for s in obj.State]
        if "Invalid" in state or "Error" in state:
            status = obj.getStatusString() if hasattr(obj, "getStatusString") else "recompute failed"
            out.append(_diag("recompute-error", "error", f"{obj.Name} ({obj.TypeId}) failed to recompute: {status}", obj.Name))
    return out


def sketch_diagnostics(doc):
    out = []
    for obj in doc.Objects:
        if obj.TypeId != "Sketcher::SketchObject":
            continue
        for attr, code, severity, text in (("ConflictingConstraints", "sketch-conflicting", "error", "Conflicting constraints"),
                                           ("MalformedConstraints", "sketch-malformed", "error", "Malformed constraints"),
                                           ("RedundantConstraints", "sketch-redundant", "error", "Redundant constraints"),
                                           ("PartiallyRedundantConstraints", "sketch-partially-redundant", "warning", "Partially redundant constraints")):
            found = list(getattr(obj, attr, []) or [])
            if found:
                out.append(_diag(code, severity, f"{text} {found} (FreeCAD's 1-based constraint numbers).", obj.Name))
        dof = getattr(obj, "DoF", 0)
        if dof:
            out.append(_diag("sketch-underconstrained", "info", f"{dof} degrees of freedom remain.", obj.Name))
    return out


def _base(req, doc):
    return {"freecad": facts.version(), "objects": facts.objects(doc), "parameters": facts.parameters(doc),
            "results": [o.Name for o in facts.results(doc)], "template": facts.template_meta(doc)}


def _outputs(req, doc, stem, diagnostics, before=None):
    out = req["out"]
    os.makedirs(os.path.join(out, "candidate"), exist_ok=True)
    fcstd = os.path.join(out, "candidate", f"{stem}.FCStd")
    step = os.path.join(out, "candidate", f"{stem}.step")
    doc.saveAs(fcstd)
    results = facts.results(doc)
    write_step(results, step)
    meta = facts.template_meta(doc)
    drawn, scale = vera_drawing.write(doc, results, out, {"name": stem, "run": req["runId"], "freecad": facts.version(),
                                                           "tool": req["tool"], "template": meta["template"] if meta else "",
                                                           "bbox": summary(results)["bbox"]})
    files = [(f"candidate/{stem}.FCStd", "candidate-fcstd"), (f"candidate/{stem}.step", "candidate-step"), *drawn]
    return {"files": files, "visible": facts.visible(doc), "reopen": summary(results), "scale": scale, "diagnostics": diagnostics,
            "pictures": _pictures(req, results, diagnostics, before)}


def _pictures(req, results, diagnostics, before=None):
    """Pictures let the agent look at the model; a failure is a warning and never changes the verdict."""
    pictures = []
    try:
        if req.get("testPictures"):
            raise RuntimeError("forced by a test")
        import vera_pictures

        remaining = req["timeLimit"] - (time.monotonic() - STARTED)
        vera_pictures.write([(o.Name, facts.global_shape(o)) for o in results], req["out"], pictures, min(60, remaining / 2), before)
    except Exception as error:  # noqa: BLE001
        diagnostics.append(_diag("pictures", "warning", f"Not every picture could be drawn ({type(error).__name__}: {error}); do not claim that the shape was looked at."))
    return pictures


def generate(req):
    template, params = req["template"], req["params"]
    doc = FreeCAD.newDocument("Candidate")
    shape = vera_build.build(doc, template, params)
    vera_script.show_results(doc, set(), [], [o.Name for o in facts.results(doc)])
    diagnostics = recompute_errors(doc)
    expected = templates.expected(template, params)
    checks = [] if diagnostics else (vera_measure.enclosure(doc, expected) if template == "enclosure" else vera_measure.bracket(doc, expected))
    result = {**_base(req, doc), "diagnostics": diagnostics, "checks": checks, "structure": shape}
    if template == "enclosure":
        result["boardPlacement"] = {"origin": [round(v, 9) for v in expected["board"]["origin"]],
                                    "axes": "x along board length, y along width, z up"}
    if diagnostics:
        return result
    result.update(_outputs(req, doc, req["name"], diagnostics))
    return result


def reopen(req):
    expected = req["expected"]
    checks = []
    for cid, path in (("reopen-fcstd", req["fcstd"]), ("reopen-step", req["step"])):
        try:
            doc = open_model(path)
            got = summary(facts.results(doc))
        except Exception as error:  # noqa: BLE001
            checks.append({"id": cid, "status": "fail", "detail": f"{os.path.basename(path)} did not open: {error}"[:400]})
            continue
        ok = (got["solids"] == expected["solids"] and abs(got["volume"] - expected["volume"]) <= 1e-6 * max(expected["volume"], 1.0)
              and got["bbox"] is not None and all(abs(a - b) <= 1e-3 for a, b in zip(got["bbox"], expected["bbox"])))
        checks.append({"id": cid, "status": "pass" if ok else "fail", "expected": expected, "measured": got,
                       "detail": f"{os.path.basename(path)} reopened in a new FreeCAD process: solids, volume (1e-6 relative), bounding box (0.001 mm)"})
    return {"freecad": facts.version(), "checks": checks}


def inspect(req):
    doc = open_model(req["model"])
    result = _base(req, doc)
    diagnostics = []
    for obj in facts.results(doc):
        if not obj.Shape.isValid():
            diagnostics.append(_diag("invalid-shape", "error", f"{obj.Name} holds an invalid shape.", obj.Name))
    result["diagnostics"] = diagnostics
    if req.get("views") and facts.results(doc):
        drawn, scale = vera_drawing.write(doc, facts.results(doc), req["out"], {"name": req["name"], "run": req["runId"], "freecad": facts.version(),
                                                                               "tool": req["tool"], "template": "", "bbox": summary(facts.results(doc))["bbox"]})
        result.update(files=drawn, scale=scale, pictures=_pictures(req, facts.results(doc), diagnostics))
    return result


def validate(req):
    doc = open_model(req["model"])
    if req["model"].lower().endswith(".fcstd"):
        doc.recompute()
    diagnostics = recompute_errors(doc) + sketch_diagnostics(doc)
    checks = []
    for obj in facts.results(doc):
        check = vera_measure.validity(obj, single=False)
        checks.append(check)
        if check["status"] == "fail":
            diagnostics.append(_diag("invalid-shape", "error", f"{obj.Name}: {check['detail']}", obj.Name))
    return {**_base(req, doc), "diagnostics": diagnostics, "checks": checks}


def _resolve(doc, target):
    name, rest = target.split(".", 1)
    obj = doc.getObject(name)
    if obj is None:
        labelled = doc.getObjectsByLabel(name)
        obj = labelled[0] if len(labelled) == 1 else None
    if obj is None:
        return _diag("unmapped-parameter", "error", f"{target}: the document has no object {name}.", name)
    bound = facts.expressions(obj)
    if rest.startswith("Constraints."):
        constraint = rest.split(".", 1)[1]
        if obj.TypeId != "Sketcher::SketchObject" or constraint not in [c.Name for c in obj.Constraints if c.Name]:
            return _diag("unmapped-parameter", "error", f"{target}: {obj.Name} has no named constraint {constraint}.", obj.Name)
        if f"Constraints.{constraint}" in bound:
            return _diag("expression-bound", "error", f"{target} is driven by the expression {bound[f'Constraints.{constraint}']}; change what it refers to.", obj.Name)
        number, unit = facts.quantity(obj.getDatum(constraint))
        return obj, "constraint", constraint, number, unit, None
    if obj.TypeId == "Spreadsheet::Sheet":
        cell = obj.getCellFromAlias(rest)
        if not cell:
            return _diag("unmapped-parameter", "error", f"{target}: the spreadsheet {obj.Name} has no alias {rest}.", obj.Name)
        contents = obj.getContents(cell)
        if facts.is_formula(contents):
            return _diag("expression-bound", "error", f"{target} is computed by the formula {contents}; change the aliases it uses.", obj.Name)
        number, unit = facts.quantity(obj.get(cell))
        return obj, "alias", cell, number, unit, None
    if rest not in obj.PropertiesList:
        return _diag("unmapped-parameter", "error", f"{target}: {obj.Name} has no property {rest}.", obj.Name)
    if rest in bound:
        return _diag("expression-bound", "error", f"{target} is driven by the expression {bound[rest]}; change what it refers to.", obj.Name)
    kind = obj.getTypeIdOfProperty(rest)
    if kind not in facts.LENGTH_TYPES and kind != "App::PropertyBool":
        return _diag("unsupported-property", "error", f"{target} is a {kind}; modify changes numbers, lengths, angles and booleans.", obj.Name)
    number, unit = facts.quantity(getattr(obj, rest))
    return obj, "property", rest, number, unit, None


def _value(change, unit):
    value = change["value"]
    if unit in ("mm", "deg"):
        bare = isinstance(value, str) and _BARE.fullmatch(value) is not None
        if not isinstance(value, str) or bare:
            return _diag("unit-required", "error", f"{change['target']} is a {'length' if unit == 'mm' else 'angle'}: give the value with its unit, such as \"{value} {unit}\".")
        try:
            q = FreeCAD.Units.Quantity(value)
        except Exception:  # noqa: BLE001
            return _diag("unit-required", "error", f"{change['target']}: '{value}' is not a quantity FreeCAD reads.")
        wanted = "Length" if unit == "mm" else "Angle"
        if q.Unit.Type != wanted:
            return _diag("unit-mismatch", "error", f"{change['target']} needs a {wanted.lower()}; '{value}' is {q.Unit.Type or 'a number without unit'}.")
        number = q.getValueAs(unit)
        return q, float(number)
    current = change.get("current")
    if isinstance(current, bool) or isinstance(value, bool):
        if not (isinstance(current, bool) and isinstance(value, bool)):
            wanted = "true or false" if isinstance(current, bool) else "a number"
            return _diag("unit-mismatch", "error", f"{change['target']} takes {wanted}.")
        return value, value
    if isinstance(value, str):
        try:
            value = float(value)
        except ValueError:
            return _diag("unit-mismatch", "error", f"{change['target']} takes a number.")
    return value, value


def modify(req):
    doc = open_model(req["model"])
    before_objects = {o["name"]: o for o in facts.objects(doc)}
    before_snapshot, already = facts.snapshot(doc), facts.emptied(doc)
    before_shapes = [(o.Name, facts.global_shape(o)) for o in facts.results(doc)]
    before_parameters = {p["target"]: facts.text(p["value"], p["unit"]) for p in facts.parameters(doc)}
    diagnostics, resolved = [], []
    for change in req["changes"]:
        found = _resolve(doc, change["target"])
        if isinstance(found, dict):
            diagnostics.append(found)
            continue
        obj, kind, key, number, unit, _ = found
        value = _value({**change, "current": number}, unit)
        if isinstance(value, dict):
            diagnostics.append({**value, "object": obj.Name})
            continue
        resolved.append((change, obj, kind, key, number, unit, value))
    meta = facts.template_meta(doc)
    if meta and not diagnostics:
        sheet = doc.getObject("Parameters")
        values = {a: n for a, (_, contents, n, _u) in facts.sheet_cells(sheet).items() if not facts.is_formula(contents)} if sheet else {}
        for change, obj, kind, key, number, unit, value in resolved:
            if kind == "alias" and obj.Name == "Parameters":
                values[change["target"].split(".", 1)[1]] = value[1]
        params = templates.from_aliases(meta["template"], meta["structure"], values)
        for _code, path, message in templates.rules(meta["template"], params):
            diagnostics.append(_diag("template", "error", f"{templates.alias_path(meta['template'], meta['structure'], path)}: {message}", "Parameters"))
    result = {"freecad": facts.version(), "template": meta, "parameters": facts.parameters(doc)}
    if diagnostics:
        return {**result, "objects": list(before_objects.values()), "diagnostics": diagnostics, "checks": []}
    changed_keys = set()
    changes = []
    for change, obj, kind, key, number, unit, value in resolved:
        q, plain = value
        if kind == "alias":
            text = f"{plain:.12g} {unit}".strip()
            obj.set(key, text if plain >= 0 or not unit else f"={text}")
            changed_keys.add((obj.Name, "cell " + key))
        elif kind == "constraint":
            obj.setDatum(key, q)
            index = [c.Name for c in obj.Constraints].index(key)
            changed_keys.add((obj.Name, f"constraint {index}"))
        else:
            setattr(obj, key, q)
            changed_keys.add((obj.Name, key))
        changes.append({"target": change["target"], "kind": kind, "before": facts.text(number, unit), "after": facts.text(plain, unit)})
    doc.recompute()
    diagnostics = recompute_errors(doc)
    after_objects = {o["name"]: o for o in facts.objects(doc)}
    after_snapshot = facts.snapshot(doc)
    drift = sorted(f"{o}.{p}: {before_snapshot.get((o, p))} -> {after_snapshot.get((o, p))}"
                   for (o, p) in set(before_snapshot) | set(after_snapshot)
                   if (o, p) not in changed_keys and before_snapshot.get((o, p)) != after_snapshot.get((o, p)))
    checks = [{"id": "unchanged-properties", "status": "fail" if drift else "pass",
               "detail": "; ".join(drift[:10]) if drift else "every property the change did not name and no expression drives kept its value",
               "measured": len(drift)}]
    identity = [n for n in set(before_objects) ^ set(after_objects)] + [
        n for n in before_objects if n in after_objects and (before_objects[n]["type"], before_objects[n]["label"]) != (after_objects[n]["type"], after_objects[n]["label"])]
    checks.append({"id": "object-identity", "status": "fail" if identity else "pass",
                   "detail": f"objects added, removed or renamed: {sorted(identity)[:20]}" if identity else "every object kept its name, type and label"})
    geometry, topology = [], []
    for name, after in after_objects.items():
        before = before_objects.get(name)
        if not before or "volume" not in after or "volume" not in before:
            continue
        if before.get("bbox") != after.get("bbox") or before.get("volume") != after.get("volume"):
            geometry.append({"name": name, "bboxBefore": before.get("bbox"), "bboxAfter": after.get("bbox"),
                             "volumeBefore": before.get("volume"), "volumeAfter": after.get("volume")})
        counts = ("faces", "edges", "vertices", "solids")
        if any(before.get(k) != after.get(k) for k in counts):
            topology.append({"name": name, "before": {k: before.get(k) for k in counts}, "after": {k: after.get(k) for k in counts}})
    for item in topology:
        if item["name"] in [o.Name for o in facts.results(doc)]:
            diagnostics.append(_diag("topology-changed", "info", f"{item['name']}'s faces, edges or vertices changed: references to its sub-elements by number may point elsewhere.", item["name"]))
    if meta and not any(d["severity"] == "error" for d in diagnostics):
        sheet = doc.getObject("Parameters")
        values = {a: n for a, (_, contents, n, _u) in facts.sheet_cells(sheet).items() if not facts.is_formula(contents)}
        params = templates.from_aliases(meta["template"], meta["structure"], values)
        expected = templates.expected(meta["template"], params)
        checks += vera_measure.enclosure(doc, expected) if meta["template"] == "enclosure" else vera_measure.bracket(doc, expected)
    for obj in facts.results(doc):
        if not obj.Shape.isValid():
            diagnostics.append(_diag("invalid-shape", "error", f"{obj.Name} holds an invalid shape after the change.", obj.Name))
    diagnostics += emptied(doc, [name for name, _shape in before_shapes], already)
    after_parameters = {p["target"]: facts.text(p["value"], p["unit"]) for p in facts.parameters(doc)}
    result.update(objects=list(after_objects.values()), parameters=facts.parameters(doc), changes=changes, geometry=geometry,
                  topology=topology, results=[o.Name for o in facts.results(doc)], diagnostics=diagnostics, checks=checks,
                  parameterChanges=[{"target": t, "before": before_parameters.get(t), "after": v}
                                    for t, v in after_parameters.items() if before_parameters.get(t) != v])
    if any(d["severity"] == "error" for d in diagnostics) or any(c["status"] == "fail" for c in checks):
        return result
    result.update(_outputs(req, doc, req["name"], diagnostics, before_shapes))
    return result


def emptied(doc, results, already):
    return [_diag("no-solid", "error", f"{name} holds no solid: nothing of the part is left.", name) for name in facts.emptied(doc, results) if name not in already]


def _script_state(doc):
    return {"objects": {o["name"]: o for o in facts.objects(doc)}, "ids": {o.Name: o.ID for o in doc.Objects}, "parameters": facts.parameters(doc),
            "stored": facts.state(doc), "outlines": {o.Name: facts.outline(o) for o in doc.Objects}}


def _with_body(doc, names):
    bodies = [facts.body_of(doc.getObject(name)) for name in names]
    return [*names, *(body.Name for body in bodies if body)]


def script(req):
    doc = open_model(req["model"]) if req.get("model") else FreeCAD.newDocument(req["name"])
    before, already = _script_state(doc), facts.emptied(doc)
    results = facts.results(doc)
    old_results, old_shapes = [o.Name for o in results], [(o.Name, facts.global_shape(o)) for o in results]
    parameters = vera_script.Parameters(req["parameters"])
    printed = vera_script.run(req["script"], req["scriptName"], doc, parameters)
    doc.recompute()
    diagnostics = [_diag("parameter-unused", "warning", f"The script never read the parameter '{name}'.") for name in req["parameters"] if name not in parameters.read]
    diagnostics += recompute_errors(doc) + sketch_diagnostics(doc) + vera_script.own_classes(doc)
    diagnostics += [_diag("link-left-out", "warning", f"{o.Name} is a link: its shape is not in the checks, pictures and STEP of this run.", o.Name)
                    for o in doc.Objects if o.isDerivedFrom("App::Link") and not facts.users(o)]
    diagnostics += emptied(doc, old_results, already)
    results = facts.results(doc)
    names = [o.Name for o in results]
    if not results and not any(d["code"] == "no-solid" for d in diagnostics):
        diagnostics.append(_diag("no-solid", "error", "The document holds no solid after the script."))
    checks = [vera_measure.validity(obj, single=False) for obj in results]
    declared, missing = vera_script.declared(req["expect"], [facts.global_shape(o) for o in results]) if results else ([], [])
    kept = {o.Name for o in doc.Objects if before["ids"].get(o.Name) == o.ID}
    vera_script.show_results(doc, kept, old_results, names)
    result = {**_base(req, doc), "diagnostics": diagnostics, "checks": checks + declared, "notChecked": missing, "printed": printed or None}
    if req.get("model"):
        used = [{"name": n, "by": [o.Name for o in facts.users(doc.getObject(n))]} for n in old_results if n in kept and n not in names]
        result["difference"] = {**vera_script.difference(before, _script_state(doc), kept), "used": [u for u in used if u["by"]]}
        result["views"] = {"hide": _with_body(doc, [n for n in old_results if n in kept and n not in names]),
                           "show": _with_body(doc, [n for n in names if n not in old_results]),
                           "drop": [n for n in before["ids"] if n not in kept]}
    if any(d["severity"] == "error" for d in diagnostics) or any(c["status"] == "fail" for c in result["checks"]):
        return result
    result.update(_outputs(req, doc, req["name"], diagnostics, old_shapes))
    return result


def export(req):
    doc = open_model(req["model"])
    if req.get("objects"):
        objs = []
        for name in req["objects"]:
            obj = doc.getObject(name)
            if obj is None or not facts.has_shape(obj) or obj.Shape.isNull():
                raise Refusal("object", f"The model has no object {name} with a shape; inspect lists the objects.")
            objs.append(obj)
    else:
        objs = facts.results(doc)
    if not objs:
        raise Refusal("object", "The model holds no solid to export.")
    diagnostics = [_diag("invalid-shape", "error", f"{o.Name} holds an invalid shape; the export carries it as it is.", o.Name)
                   for o in objs if not o.Shape.isValid()]
    fmt, out = req["format"], req["out"]
    os.makedirs(os.path.join(out, "export"), exist_ok=True)
    compound = Part.makeCompound([facts.global_shape(o) for o in objs])
    info = {"format": fmt, "objects": [o.Name for o in objs], "volume": round(sum(o.Shape.Volume for o in objs), 6)}
    files = []
    if fmt == "svg":
        drawn, scale = vera_drawing.write(doc, objs, out, {"name": req["name"], "run": req["runId"], "freecad": facts.version(),
                                                           "tool": req["tool"], "template": "", "bbox": summary(objs)["bbox"]})
        return {**_base(req, doc), "export": {**info, "scale": scale}, "files": drawn, "diagnostics": diagnostics}
    stem = "-".join([req["name"], *req["objects"]]) if req.get("objects") else req["name"]
    path = os.path.join(out, "export", f"{stem}.{fmt}")
    checks = []
    if fmt == "step":
        write_step(objs, path)
    elif fmt == "brep":
        compound.exportBrep(path)
    else:
        import MeshPart

        mesh = MeshPart.meshFromShape(Shape=compound, LinearDeflection=0.05, AngularDeflection=0.3, Relative=False)
        mesh.write(path)
        info.update(triangles=mesh.CountFacets, linearDeflection=0.05, angularDeflection=0.3)
        import Mesh

        printed = Mesh.Mesh(path)
        solid_volume = sum(o.Shape.Volume for o in objs)
        closed, manifold, oriented = printed.isSolid(), not printed.hasNonManifolds(), not printed.hasNonUniformOrientedFacets()
        volume_error = abs(printed.Volume - solid_volume) / solid_volume if solid_volume > 0 else None
        checks += [
            {"id": "stl-closed", "status": "pass" if closed else "fail", "detail": "every edge of the mesh is shared by two facets" if closed else "the mesh has open edges: a slicer may not print it"},
            {"id": "stl-manifold", "status": "pass" if manifold else "fail", "detail": "no edge is shared by more than two facets" if manifold else "the mesh has non-manifold edges"},
            {"id": "stl-oriented", "status": "pass" if oriented else "fail", "detail": "all facets face outward consistently" if oriented else "facet orientation is not uniform"},
            {"id": "stl-volume", "status": "unknown" if volume_error is None else "pass" if volume_error <= 0.01 else "fail",
             "expected": round(solid_volume, 3), "measured": round(printed.Volume, 3),
             "detail": "the mesh encloses the solid's volume within 1 %" if volume_error is not None and volume_error <= 0.01 else "the mesh volume differs from the solid's"},
        ]
    if fmt in ("step", "brep"):
        reread = Part.Shape()
        reread.read(path)
        info["rereadVolume"] = round(reread.Volume, 6)
        info["rereadSolids"] = len(reread.Solids)
    files.append((f"export/{stem}.{fmt}", f"export-{fmt}"))
    return {**_base(req, doc), "export": info, "files": files, "diagnostics": diagnostics, **({"checks": checks} if checks else {})}


def compare(req):
    first_path, second_path = req["models"]
    first, second = open_model(first_path), open_model(second_path)

    def keyed(doc, path):
        by_label = not path.lower().endswith(".fcstd")
        return {(o.Label if by_label else o.Name): o for o in facts.results(doc)}

    a, b = keyed(first, first_path), keyed(second, second_path)
    objects = []
    for name in sorted(set(a) | set(b)):
        if name not in a or name not in b:
            objects.append({"name": name, "only": "first" if name in a else "second"})
            continue
        fa, fb = facts.shape_facts(facts.global_shape(a[name])), facts.shape_facts(facts.global_shape(b[name]))
        objects.append({"name": name, "volumeDelta": round(fb["volume"] - fa["volume"], 6), "areaDelta": round(fb["area"] - fa["area"], 6),
                        "bboxDelta": [round(y - x, 6) for x, y in zip(fa["bbox"], fb["bbox"])],
                        "topology": {k: [fa[k], fb[k]] for k in ("solids", "faces", "edges", "vertices") if fa[k] != fb[k]}})
    pa = {p["target"]: facts.text(p["value"], p["unit"]) for p in facts.parameters(first)}
    pb = {p["target"]: facts.text(p["value"], p["unit"]) for p in facts.parameters(second)}
    parameters = [{"target": t, "first": pa.get(t), "second": pb.get(t)} for t in sorted(set(pa) | set(pb)) if pa.get(t) != pb.get(t)]
    sa = Part.makeCompound([facts.global_shape(o) for o in a.values()]) if a else None
    sb = Part.makeCompound([facts.global_shape(o) for o in b.values()]) if b else None
    boolean = None
    if sa is not None and sb is not None:
        boolean = {"onlyFirst": round(sa.cut(sb).Volume, 6), "onlySecond": round(sb.cut(sa).Volume, 6), "common": round(sa.common(sb).Volume, 6)}
    scale = max([abs(o.Shape.Volume) for o in [*a.values(), *b.values()]] + [1.0])
    identical = (not parameters and all("only" not in o and abs(o["volumeDelta"]) <= 1e-6 * scale and not o["topology"]
                                        and all(abs(d) <= 1e-6 for d in o["bboxDelta"]) for o in objects)
                 and boolean is not None and boolean["onlyFirst"] <= 1e-6 * scale and boolean["onlySecond"] <= 1e-6 * scale)
    return {"freecad": facts.version(), "objects": facts.objects(first) + facts.objects(second),
            "comparison": {"objects": objects, "parameters": parameters, "boolean": boolean, "identical": identical},
            "diagnostics": []}


def fit(req):
    import vera_fit

    try:
        return vera_fit.fit(req)
    except vera_fit.FitRefusal as refusal:
        raise Refusal(refusal.code, str(refusal)) from refusal


def fea(req):
    import vera_fea

    try:
        return vera_fea.fea(req)
    except vera_fea.FeaRefusal as refusal:
        raise Refusal(refusal.code, str(refusal)) from refusal


def dispatch(req):
    return {"generate": generate, "reopen": reopen, "inspect": inspect, "validate": validate, "modify": modify, "script": script,
            "export": export, "compare": compare, "fit": fit, "fea": fea}[req["operation"]](req)
