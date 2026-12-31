import re
import time

import FreeCAD

import vera_facts as facts
import vera_ops as ops

_BARE = re.compile(r"\s*[-+]?[0-9.]+(?:[eE][-+]?[0-9]+)?\s*")


def _resolve(doc, target):
    name, rest = target.split(".", 1)
    obj = doc.getObject(name)
    if obj is None:
        labelled = doc.getObjectsByLabel(name)
        obj = labelled[0] if len(labelled) == 1 else None
    if obj is None:
        return ops.diag("unmapped-parameter", "error", f"{target}: the document has no object {name}.", name)
    bound = facts.expressions(obj)
    if rest.startswith("Constraints."):
        constraint = rest.split(".", 1)[1]
        if obj.TypeId != "Sketcher::SketchObject" or constraint not in [c.Name for c in obj.Constraints if c.Name]:
            return ops.diag("unmapped-parameter", "error", f"{target}: {obj.Name} has no named constraint {constraint}.", obj.Name)
        if f"Constraints.{constraint}" in bound:
            return ops.diag("expression-bound", "error", f"{target} is driven by the expression {bound[f'Constraints.{constraint}']}; change what it refers to.", obj.Name)
        number, unit = facts.quantity(obj.getDatum(constraint))
        return obj, "constraint", constraint, number, unit, None
    if obj.TypeId == "Spreadsheet::Sheet":
        cell = obj.getCellFromAlias(rest)
        if not cell:
            return ops.diag("unmapped-parameter", "error", f"{target}: the spreadsheet {obj.Name} has no alias {rest}.", obj.Name)
        contents = obj.getContents(cell)
        if facts.is_formula(contents):
            return ops.diag("expression-bound", "error", f"{target} is computed by the formula {contents}; change the aliases it uses.", obj.Name)
        number, unit = facts.quantity(obj.get(cell))
        return obj, "alias", cell, number, unit, None
    if rest not in obj.PropertiesList:
        return ops.diag("unmapped-parameter", "error", f"{target}: {obj.Name} has no property {rest}.", obj.Name)
    if rest in bound:
        return ops.diag("expression-bound", "error", f"{target} is driven by the expression {bound[rest]}; change what it refers to.", obj.Name)
    kind = obj.getTypeIdOfProperty(rest)
    if kind not in facts.LENGTH_TYPES and kind != "App::PropertyBool":
        return ops.diag("unsupported-property", "error", f"{target} is a {kind}; modify changes numbers, lengths, angles and booleans.", obj.Name)
    number, unit = facts.quantity(getattr(obj, rest))
    return obj, "property", rest, number, unit, None


def _value(change, unit):
    value = change["value"]
    if unit in ("mm", "deg"):
        bare = isinstance(value, str) and _BARE.fullmatch(value) is not None
        if not isinstance(value, str) or bare:
            return ops.diag("unit-required", "error", f"{change['target']} is a {'length' if unit == 'mm' else 'angle'}: give the value with its unit, such as \"{value} {unit}\".")
        try:
            q = FreeCAD.Units.Quantity(value)
        except Exception:  # noqa: BLE001
            return ops.diag("unit-required", "error", f"{change['target']}: '{value}' is not a quantity FreeCAD reads.")
        wanted = "Length" if unit == "mm" else "Angle"
        if q.Unit.Type != wanted:
            return ops.diag("unit-mismatch", "error", f"{change['target']} needs a {wanted.lower()}; '{value}' is {q.Unit.Type or 'a number without unit'}.")
        number = q.getValueAs(unit)
        return q, float(number)
    current = change.get("current")
    if isinstance(current, bool) or isinstance(value, bool):
        if not (isinstance(current, bool) and isinstance(value, bool)):
            wanted = "true or false" if isinstance(current, bool) else "a number"
            return ops.diag("unit-mismatch", "error", f"{change['target']} takes {wanted}.")
        return value, value
    if isinstance(value, str):
        try:
            value = float(value)
        except ValueError:
            return ops.diag("unit-mismatch", "error", f"{change['target']} takes a number.")
    return value, value


def _faces(doc):
    parts = [(o.Name, facts.global_shape(o)) for o in facts.results(doc) + facts.surfaces(doc)]
    return sorted((name, *(facts.rnd(v, 6) for v in (face.Area, *face.CenterOfMass))) for name, shape in parts for face in shape.Faces)


def _unused(doc, sheet, cell):
    """Whether no expression and no formula names this cell or its alias. A range of cells may contain it."""
    texts = [text for obj in doc.Objects for text in facts.expressions(obj).values()]
    cells = [obj.getContents(at) for obj in doc.Objects if obj.TypeId == "Spreadsheet::Sheet" for at in obj.getUsedCells()]
    texts += [text for text in cells if text.startswith("=")]
    others = {name for obj in doc.Objects if obj.TypeId == "Spreadsheet::Sheet" and obj != sheet for name in (obj.Name, f"<<{obj.Label}>>")}
    named = re.compile(rf"(?:(<<.*?>>|\w+)\.)?(?<!\w)(?:{re.escape(sheet.getAlias(cell))}|{cell})(?!\w)")
    return not any(":" in text or any(found[1] not in others for found in named.finditer(text.replace("$", ""))) for text in texts)


def _without_effect(doc, changes, same, geometry):
    """What the user must know about a value that did not change what they see."""
    for change in changes:
        if change["before"] != change["after"]:
            if change["kind"] == "alias" and _unused(doc, *change["at"]):
                yield f"{change['target']} changed, but no expression or formula in the document uses it."
            elif same:
                others = f" Only {', '.join(item['name'] for item in geometry[:5])} changed, which the finished parts use or do not contain." if geometry else ""
                yield f"{change['target']} changed, but no face of a finished part did.{others}"


def change(doc, wanted):
    """Changes the parameters in doc and recomputes it. Returns the result without files, and the result shapes from before."""
    renewed = ops.need_current(doc)
    before_objects = {o["name"]: o for o in facts.objects(doc)}
    broken = facts.broken_keys(doc)
    before_snapshot, already, defects = facts.snapshot(doc), facts.emptied(doc), facts.defects(doc)
    before_shapes = [(o.Name, facts.global_shape(o)) for o in facts.results(doc)]
    before_faces = _faces(doc)
    before_parameters = {p["target"]: facts.text(p["value"], p["unit"]) for p in facts.parameters(doc)}
    diagnostics, resolved = [], []
    for change in wanted:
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
    result = {"freecad": facts.version(), "parameters": facts.parameters(doc)}
    if diagnostics:
        return {**result, "objects": list(before_objects.values()), "diagnostics": diagnostics, "checks": []}, before_shapes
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
        changes.append({"target": change["target"], "kind": kind, "before": facts.text(number, unit), "after": facts.text(plain, unit), "at": (obj, key)})
    doc.recompute()
    diagnostics = ops.recompute_errors(doc, broken) + ops.broken_links(doc, broken) + renewed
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
        if any(item["name"] == name for name, _shape in before_shapes):
            diagnostics.append(ops.diag("topology-changed", "info", f"{item['name']}'s faces, edges or vertices changed: references to its sub-elements by number may point elsewhere.", item["name"]))
    results = facts.results(doc)
    same = before_faces == _faces(doc)
    if not any(d["severity"] == "error" for d in diagnostics):  # after an error FreeCAD keeps the old shape
        diagnostics += [ops.diag("no-effect", "warning", f"{text} Tell the user, or change what drives the shape.") for text in _without_effect(doc, changes, same, geometry)]
    changes = [{key: value for key, value in c.items() if key != "at"} for c in changes]
    valid, warnings = ops.judge(results, defects)
    checks += valid
    diagnostics += warnings
    diagnostics += ops.emptied(doc, [name for name, _shape in before_shapes], already)
    after_parameters = {p["target"]: facts.text(p["value"], p["unit"]) for p in facts.parameters(doc)}
    result.update(objects=list(after_objects.values()), parameters=facts.parameters(doc), changes=changes, geometry=geometry,
                  topology=topology, results=[o.Name for o in results], diagnostics=diagnostics, checks=checks,
                  parameterChanges=[{"target": t, "before": before_parameters.get(t), "after": v}
                                    for t, v in after_parameters.items() if before_parameters.get(t) != v])
    return result, before_shapes


def modify(req):
    doc, started = ops.open_model(req["model"]), time.monotonic()
    result, before_shapes = change(doc, req["changes"])
    result["changeSeconds"] = round(time.monotonic() - started, 1)
    if not ops.failed(result):
        result.update(ops.outputs(req, doc, req["name"], result["diagnostics"], before_shapes))
    return result
