import os
import time

import FreeCAD
import Import
import Part

import vera_drawing
import vera_facts as facts
import vera_script


STARTED = time.monotonic()
ScriptError = vera_script.ScriptError


class Refusal(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def diag(code, severity, message, obj=None):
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
            out.append(diag("recompute-error", "error", f"{obj.Name} ({obj.TypeId}) failed to recompute: {status}", obj.Name))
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
                out.append(diag(code, severity, f"{text} {found} (FreeCAD's 1-based constraint numbers).", obj.Name))
        dof = getattr(obj, "DoF", 0)
        if dof:
            out.append(diag("sketch-underconstrained", "info", f"{dof} degrees of freedom remain.", obj.Name))
    return out


def _base(req, doc):
    return {"freecad": facts.version(), "objects": facts.objects(doc), "parameters": facts.parameters(doc),
            "results": [o.Name for o in facts.results(doc)]}


def outputs(req, doc, stem, diagnostics, before=None):
    out = req["out"]
    os.makedirs(os.path.join(out, "candidate"), exist_ok=True)
    fcstd = os.path.join(out, "candidate", f"{stem}.FCStd")
    step = os.path.join(out, "candidate", f"{stem}.step")
    doc.saveAs(fcstd)
    results = facts.results(doc)
    write_step(results, step)
    drawn, scale = vera_drawing.write(doc, results, out, {"name": stem, "run": req["runId"], "freecad": facts.version(),
                                                           "tool": req["tool"], "bbox": summary(results)["bbox"]})
    files = [(f"candidate/{stem}.FCStd", "candidate-fcstd"), (f"candidate/{stem}.step", "candidate-step"), *drawn]
    return {"files": files, "visible": facts.visible(doc), "reopen": summary(results), "scale": scale, "diagnostics": diagnostics,
            "pictures": draw_pictures(req, results, diagnostics, before)}


def draw_pictures(req, results, diagnostics, before=None):
    """Pictures let the agent look at the model; a failure is a warning and never changes the verdict."""
    pictures = []
    try:
        if req.get("testPictures"):
            raise RuntimeError("forced by a test")
        import vera_pictures

        remaining = req["timeLimit"] - (time.monotonic() - STARTED)
        vera_pictures.write([(o.Name, facts.global_shape(o)) for o in results], req["out"], pictures, min(60, remaining / 2), before)
    except Exception as error:  # noqa: BLE001
        diagnostics.append(diag("pictures", "warning", f"Not every picture could be drawn ({type(error).__name__}: {error}); do not claim that the shape was looked at."))
    return pictures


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
            diagnostics.append(diag("invalid-shape", "error", f"{obj.Name} holds an invalid shape.", obj.Name))
    result["diagnostics"] = diagnostics
    if req.get("views") and facts.results(doc):
        drawn, scale = vera_drawing.write(doc, facts.results(doc), req["out"], {"name": req["name"], "run": req["runId"], "freecad": facts.version(),
                                                                               "tool": req["tool"], "bbox": summary(facts.results(doc))["bbox"]})
        result.update(files=drawn, scale=scale, pictures=draw_pictures(req, facts.results(doc), diagnostics))
    return result


def validate(req):
    doc = open_model(req["model"])
    if req["model"].lower().endswith(".fcstd"):
        doc.recompute()
    diagnostics = recompute_errors(doc) + sketch_diagnostics(doc)
    checks = []
    for obj in facts.results(doc):
        check = facts.validity(obj)
        checks.append(check)
        if check["status"] == "fail":
            diagnostics.append(diag("invalid-shape", "error", f"{obj.Name}: {check['detail']}", obj.Name))
    return {**_base(req, doc), "diagnostics": diagnostics, "checks": checks}


def judge(results, defects):
    """The validity checks after a change. What the change did not cause is a warning, unless FreeCAD calls the shape itself invalid."""
    checks, warnings = [], []
    for obj in results:
        check = facts.validity(obj)
        if check["status"] == "fail" and obj.Name in defects and obj.Shape.isValid():
            warnings.append(diag("defect-before", "warning", f"{obj.Name} had a defect before the change and was not judged: {check['detail']}", obj.Name))
        else:
            checks.append(check)
    return checks, warnings


def emptied(doc, results, already):
    return [diag("no-solid", "error", f"{name} holds no solid: nothing of the part is left.", name) for name in facts.emptied(doc, results) if name not in already]


def _script_state(doc):
    return {"objects": {o["name"]: o for o in facts.objects(doc)}, "ids": {o.Name: o.ID for o in doc.Objects}, "parameters": facts.parameters(doc),
            "stored": facts.state(doc), "outlines": {o.Name: facts.outline(o) for o in doc.Objects}}


def _with_body(doc, names):
    bodies = [facts.body_of(doc.getObject(name)) for name in names]
    return [*names, *(body.Name for body in bodies if body)]


def script(req):
    doc = open_model(req["model"]) if req.get("model") else FreeCAD.newDocument(req["name"])
    before, already, defects = _script_state(doc), facts.emptied(doc), facts.defects(doc)
    results = facts.results(doc)
    old_results, old_shapes = [o.Name for o in results], [(o.Name, facts.global_shape(o)) for o in results]
    parameters = vera_script.Parameters(req["parameters"])
    printed = vera_script.run(req["script"], req["scriptName"], doc, parameters)
    doc.recompute()
    diagnostics = [diag("parameter-unused", "warning", f"The script never read the parameter '{name}'.") for name in req["parameters"] if name not in parameters.read]
    diagnostics += recompute_errors(doc) + sketch_diagnostics(doc) + vera_script.own_classes(doc)
    diagnostics += [diag("link-left-out", "warning", f"{o.Name} is a link: its shape is not in the checks, pictures and STEP of this run.", o.Name)
                    for o in doc.Objects if o.isDerivedFrom("App::Link") and not facts.users(o)]
    diagnostics += emptied(doc, old_results, already)
    results = facts.results(doc)
    names = [o.Name for o in results]
    if not results and not any(d["code"] == "no-solid" for d in diagnostics):
        diagnostics.append(diag("no-solid", "error", "The document holds no solid after the script."))
    checks, warnings = judge(results, defects)
    diagnostics += warnings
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
    result.update(outputs(req, doc, req["name"], diagnostics, old_shapes))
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
    diagnostics = [diag("invalid-shape", "error", f"{o.Name} holds an invalid shape; the export carries it as it is.", o.Name)
                   for o in objs if not o.Shape.isValid()]
    fmt, out = req["format"], req["out"]
    os.makedirs(os.path.join(out, "export"), exist_ok=True)
    compound = Part.makeCompound([facts.global_shape(o) for o in objs])
    info = {"format": fmt, "objects": [o.Name for o in objs], "volume": round(sum(o.Shape.Volume for o in objs), 6)}
    files = []
    if fmt == "svg":
        drawn, scale = vera_drawing.write(doc, objs, out, {"name": req["name"], "run": req["runId"], "freecad": facts.version(),
                                                           "tool": req["tool"], "bbox": summary(objs)["bbox"]})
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


def modify(req):
    import vera_modify

    return vera_modify.modify(req)


def clearance(req):
    import vera_clearance

    return vera_clearance.clearance(req)


def fea(req):
    import vera_fea

    try:
        return vera_fea.fea(req)
    except vera_fea.FeaRefusal as refusal:
        raise Refusal(refusal.code, str(refusal)) from refusal


def dispatch(req):
    return {"reopen": reopen, "inspect": inspect, "validate": validate, "modify": modify, "script": script,
            "export": export, "compare": compare, "clearance": clearance, "fea": fea}[req["operation"]](req)
