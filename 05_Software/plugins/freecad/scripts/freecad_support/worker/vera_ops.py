import os
import shutil
import time

import FreeCAD
import Import
import Part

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
        return {"solids": 0, "faces": 0, "volume": 0.0, "area": 0.0, "bbox": None}
    compound = Part.makeCompound(shapes)
    return {"solids": sum(len(s.Solids) for s in shapes), "faces": sum(len(s.Faces) for s in shapes), "volume": round(sum(s.Volume for s in shapes), 6),
            "area": round(sum(s.Area for s in shapes), 6), "bbox": facts.bbox(compound)}


def write_step(objs, path):
    """FreeCAD's STEP export loses the placement of a single object and of every container, so it gets moved copies."""
    copies = FreeCAD.newDocument("Step")
    Import.export([facts.placed_copy(obj, copies) for obj in objs], path)
    FreeCAD.closeDocument(copies.Name)


def recompute_errors(doc, broken=()):
    """broken: the references to a missing object from before the change; broken_links tells of them."""
    out = []
    for obj in doc.Objects:
        state = [str(s) for s in obj.State]
        if "Invalid" in state or "Error" in state:
            status = obj.getStatusString() if hasattr(obj, "getStatusString") else "recompute failed"
            if (doc.Name, obj.Name, "LinkedObject") in broken and status.startswith("Link broken"):
                continue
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


def _drawing():
    import vera_drawing  # it loads TechDraw, which a change in the open window does not need

    return vera_drawing


def _base(req, doc):
    return {"freecad": facts.version(), "objects": facts.objects(doc, req.get("documents")), "parameters": facts.parameters(doc),
            "results": [o.Name for o in facts.results(doc)]}


def outputs(req, doc, stem, diagnostics, before=None):
    out = req["out"]
    os.makedirs(os.path.join(out, "candidate"), exist_ok=True)
    fcstd = os.path.join(out, "candidate", f"{stem}.FCStd")
    step = os.path.join(out, "candidate", f"{stem}.step")
    if req.get("beside"):
        # FreeCAD writes links relative to the file, so the candidate is saved where the model is.
        beside = os.path.join(os.path.dirname(req["model"]), "vera-candidate.FCStd")
        doc.saveAs(beside)
        doc.Label = stem
        doc.save()
        shutil.move(beside, fcstd)
    else:
        doc.saveAs(fcstd)
    results = facts.results(doc)
    write_step(results, step)
    drawn, scale = _drawing().write(results, out, {"name": stem, "run": req["runId"], "freecad": facts.version(),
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


def _same_geometry(got, expected, step):
    """STEP writes the curve in which two round faces meet as an approximation. More is allowed only with every face there: a missing one is no approximation."""
    volume, area = expected["volume"], expected["area"]
    approximated = step and got["faces"] == expected["faces"]
    return (got["solids"] == expected["solids"] and got["bbox"] is not None and all(abs(a - b) <= 1e-3 for a, b in zip(got["bbox"], expected["bbox"]))
            and abs(got["volume"] - volume) <= max(1e-6 * max(volume, 1.0), 1e-3 * area if approximated else 0)
            and abs(got["area"] - area) <= (1e-3 if approximated else 1e-6) * max(area, 1.0))


def reopen(req):
    expected = req["expected"]
    checks = []
    for cid, path, limits in (("reopen-fcstd", req["fcstd"], "volume and area (1e-6 relative)"),
                              ("reopen-step", req["step"], "volume (0.001 mm times the area) and area (0.1 %) with the same number of faces, else both 1e-6 relative")):
        try:
            doc = open_model(path)
            got = summary(facts.results(doc))
        except Exception as error:  # noqa: BLE001
            checks.append({"id": cid, "status": "fail", "detail": f"{os.path.basename(path)} did not open: {error}"[:400]})
            continue
        checks.append({"id": cid, "status": "pass" if _same_geometry(got, expected, cid == "reopen-step") else "fail", "expected": expected, "measured": got,
                       "detail": f"{os.path.basename(path)} reopened in a new FreeCAD process: solids, bounding box (0.001 mm), {limits}"})
    return {"freecad": facts.version(), "checks": checks}


def inspect(req):
    doc = open_model(req["model"])
    result = _base(req, doc)
    diagnostics = []
    for obj in facts.results(doc):
        if not obj.Shape.isValid():
            diagnostics.append(diag("invalid-shape", "error", f"{obj.Name} holds an invalid shape.", obj.Name))
    diagnostics += broken_links(doc) + outdated(doc)
    result["diagnostics"] = diagnostics
    if req.get("views") and facts.results(doc):
        drawn, scale = _drawing().write(facts.results(doc), req["out"], {"name": req["name"], "run": req["runId"], "freecad": facts.version(),
                                                                               "tool": req["tool"], "bbox": summary(facts.results(doc))["bbox"]})
        result.update(files=drawn, scale=scale, pictures=draw_pictures(req, facts.results(doc), diagnostics))
    return result


def validate(req):
    doc = open_model(req["model"])
    linked, old = facts.linked_documents(doc), outdated(doc)
    facts.renew(doc)
    if req["model"].lower().endswith(".fcstd"):
        for each in (*linked, doc):
            each.recompute()
    diagnostics = [found for each in (doc, *linked) for found in recompute_errors(each) + sketch_diagnostics(each)] + broken_links(doc) + old
    checks = []
    for obj in facts.results(doc):
        check = facts.validity(obj)
        checks.append(check)
        if check["status"] == "fail":
            diagnostics.append(diag("invalid-shape", "error", f"{obj.Name}: {check['detail']}", obj.Name))
    return {**_base(req, doc), "diagnostics": diagnostics, "checks": checks}


def broken_links(doc, before=None):
    """A missing linked object is an error, or a warning when it was missing before the change."""
    out = []
    for obj, prop, text in facts.broken_links(doc):
        old = before is not None and (obj.Document.Name, obj.Name, prop) in before
        # FreeCAD drops an expression with a missing object on opening, so nobody can see whether the change has replaced it.
        verb = "referred, when the document was opened, to" if old and prop in facts.EXPRESSIONS else "refers to"
        out.append(diag("broken-link", "warning" if old else "error",
                        f"{obj.Name} ({obj.Label}) {verb} {text or 'an object'}, which is missing: a link to it shows nothing, and what was made from it can be out of date.", obj.Name))
    return out


def _named(objs, doc):
    return ", ".join(obj.Name if obj.Document == doc else f"{obj.Name} in {os.path.basename(obj.Document.FileName)}" for obj in objs[:20])


def outdated(doc):
    old = facts.outdated(doc)
    return [diag("outdated-shape", "warning", f"{_named(old, doc)} can have an old shape: the document was saved without a recompute, or a linked file changed after it. "
                 "Recompute and save that document in FreeCAD.")] if old else []


def need_current(doc):
    """A recompute after a change also renews the linked documents, and what that alters is not part of the change. Tells what it renews in doc."""
    found, documents = facts.outdated(doc), facts.linked_documents(doc)
    facts.renew(doc)
    for each in documents:
        before = _content(each)
        each.recompute()
        if _content(each) != before:
            old = [obj for obj in found if obj.Document == each]
            raise Refusal("outdated-shape", f"{os.path.basename(each.FileName)} has old shapes{f' ({_named(old, each)})' if old else ''}: it was saved without a recompute, or a file that it links changed after it. "
                          "Any change would let FreeCAD renew them. Open that document in FreeCAD, recompute and save it first.")
    own = [obj for obj in found if obj.Document == doc]
    return [diag("outdated-shape", "warning", f"{_named(own, doc)} waited for a recompute, so this change can also have renewed the shape.")] if own else []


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


def _content(doc):
    return facts.state(doc), {o.Name: facts.outline(o) for o in doc.Objects}


def _script_state(doc):
    return {"objects": {o["name"]: o for o in facts.objects(doc)}, "ids": {o.Name: o.ID for o in doc.Objects}, "parameters": facts.parameters(doc),
            "stored": facts.state(doc), "outlines": {o.Name: facts.outline(o) for o in doc.Objects}}


def _with_body(doc, names):
    bodies = [facts.body_of(doc.getObject(name)) for name in names]
    return [*names, *(body.Name for body in bodies if body)]


def failed(result):
    return any(d["severity"] == "error" for d in result["diagnostics"]) or any(c["status"] == "fail" for c in result["checks"])


def script_change(doc, req):
    """Runs the script on doc and recomputes it. Returns the result without files, and the result shapes from before."""
    renewed = need_current(doc)
    before, already, defects = _script_state(doc), facts.emptied(doc), facts.defects(doc)
    broken = facts.broken_keys(doc)
    results = facts.results(doc)
    old_results, old_shapes = [o.Name for o in results], [(o.Name, facts.global_shape(o)) for o in results]
    linked = {other.Name: (other.Label, _content(other)) for other in facts.linked_documents(doc)}
    parameters = vera_script.Parameters(req["parameters"])
    printed = vera_script.run(req["script"], req["scriptName"], doc, parameters)
    doc.recompute()
    diagnostics = [diag("parameter-unused", "warning", f"The script never read the parameter '{name}'.") for name in req["parameters"] if name not in parameters.read]
    diagnostics += recompute_errors(doc, broken) + sketch_diagnostics(doc) + vera_script.own_classes(doc)
    diagnostics += [diag("linked-changed", "error", f"The script changed or closed the linked document {label}; only the model itself can be changed. Run it with that document as --model.")
                    for name, (label, state) in linked.items() if name not in FreeCAD.listDocuments() or _content(FreeCAD.getDocument(name)) != state]
    diagnostics += broken_links(doc, broken) + renewed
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
    return result, old_shapes


def script(req):
    doc = open_model(req["model"]) if req.get("model") else FreeCAD.newDocument(req["name"])
    started = time.monotonic()
    result, old_shapes = script_change(doc, req)
    result["changeSeconds"] = round(time.monotonic() - started, 1)
    if not failed(result):
        result.update(outputs(req, doc, req["name"], result["diagnostics"], old_shapes))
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
                   for o in objs if not o.Shape.isValid()] + broken_links(doc) + outdated(doc)
    fmt, out = req["format"], req["out"]
    os.makedirs(os.path.join(out, "export"), exist_ok=True)
    compound = Part.makeCompound([facts.global_shape(o) for o in objs])
    info = {"format": fmt, "objects": [o.Name for o in objs], "volume": round(sum(o.Shape.Volume for o in objs), 6)}
    files = []
    if fmt == "svg":
        drawn, scale = _drawing().write(objs, out, {"name": req["name"], "run": req["runId"], "freecad": facts.version(),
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
    return {"freecad": facts.version(), "objects": facts.objects(first, req["documents"]) + facts.objects(second, req["documents"]),
            "comparison": {"objects": objects, "parameters": parameters, "boolean": boolean, "identical": identical},
            "diagnostics": [found for doc in (first, second) for found in broken_links(doc) + outdated(doc)]}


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
    facts.found_in_files(req.get("missing", []), req.get("old", []))
    return {"reopen": reopen, "inspect": inspect, "validate": validate, "modify": modify, "script": script,
            "export": export, "compare": compare, "clearance": clearance, "fea": fea}[req["operation"]](req)
