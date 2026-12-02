"""Reconciliation of the requested signals with the model (spec REQ-DATA-24a47b35 3.1; REQ-FUNC-cbabee56).

One criterion per signal and aspect: pass when the model agrees, fail when it holds another value, unknown when it
holds none. The model's answer also fills the I/O list (terminal, field device) where the request names none.
"""

from __future__ import annotations

from typing import Any

from .model import Model


def _norm(text: Any) -> str:
    return "".join(str(text).split()).casefold()


def _criterion(aspect: str, subject: str, verdict: str, title: str, note: str) -> dict[str, Any]:
    return {"id": f"reconcile-{aspect}", "title": title, "subject": subject, "verdict": verdict, "note": note[:1000]}


def reconcile(model: Model, request: Any) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]], list[dict[str, str]]]:
    """(criteria, per-tag links {terminal, device, io}, unused model io)."""
    criteria: list[dict[str, Any]] = []
    links: dict[str, dict[str, Any]] = {}
    plc = model.get(request.plc)
    assert plc is not None
    named = set()
    for sig in request.signals:
        tag = sig["tag"]
        link: dict[str, Any] = {}
        links[tag] = link
        for key in ("device", "terminal"):
            if key in sig:
                model.get(sig[key])
                link[key] = model.label(sig[key])
        if "io" not in sig:
            criteria.append(
                {"id": "model-io", "title": f"{tag} has an io object in the model", "verdict": "unknown",
                 "note": f"Signal {tag} names no model io object; add one with electrical_model_change before the schematic is drawn."}
            )
            continue
        io_id = sig["io"]
        named.add(io_id)
        io = model.get(io_id)
        assert io is not None
        link["io"] = model.label(io_id)
        attributes = io.get("attributes") or {}

        # class
        stated = attributes.get("signal")
        if stated is None:
            criteria.append(_criterion("class", io_id, "unknown", f"{tag} signal class", f"The model io {model.ref(io_id)} states no signal attribute."))
        else:
            verdict = "pass" if _norm(stated) == _norm(sig["class"]) else "fail"
            criteria.append(_criterion("class", io_id, verdict, f"{tag} signal class", f"Model {stated}, request {sig['class']}."))

        # plc
        owners = [relation["from"] for relation in model.related("contains", target=io_id)]
        if not owners:
            criteria.append(_criterion("plc", io_id, "unknown", f"{tag} belongs to the PLC", f"No object contains {model.ref(io_id)} in the model."))
        else:
            verdict = "pass" if owners[0] == request.plc else "fail"
            criteria.append(_criterion("plc", io_id, verdict, f"{tag} belongs to the PLC", f"Contained by {model.ref(owners[0])}; the request names {model.ref(request.plc)}."))

        # field device: inputs are signalled by it, outputs control it
        if sig["class"] in ("DI", "AI"):
            linked = [relation["from"] for relation in model.related("signals", target=io_id)]
        else:
            linked = [relation["to"] for relation in model.related("controls", source=io_id)]
        for entity_id in linked:
            model.get(entity_id)
        if "device" in sig:
            if not linked:
                criteria.append(_criterion("device", io_id, "unknown", f"{tag} field device", f"The model links no field device to {model.ref(io_id)}."))
            else:
                verdict = "pass" if sig["device"] in linked else "fail"
                criteria.append(_criterion("device", io_id, verdict, f"{tag} field device", f"Model {', '.join(model.ref(x) for x in linked)}; request {model.ref(sig['device'])}."))
        elif len(linked) == 1:
            link["device"] = model.label(linked[0])
            criteria.append(_criterion("device", io_id, "pass", f"{tag} field device", f"Taken from the model: {model.ref(linked[0])}."))
        else:
            criteria.append(_criterion("device", io_id, "unknown", f"{tag} field device", "Neither the request nor exactly one model relation names the field device."))

        # terminal
        wired = [relation["from"] for relation in model.related("connects", target=io_id) if (model.objects.get(relation["from"]) or {}).get("type") == "terminal"]
        for entity_id in wired:
            model.get(entity_id)
        if "terminal" in sig:
            elsewhere = [
                relation["to"]
                for relation in model.related("connects", source=sig["terminal"])
                if (model.objects.get(relation["to"]) or {}).get("type") == "io" and relation["to"] != io_id
            ]
            if sig["terminal"] in wired:
                criteria.append(_criterion("terminal", io_id, "pass", f"{tag} terminal", f"{model.ref(sig['terminal'])} connects to {model.ref(io_id)}."))
            elif elsewhere or wired:
                where = f"{model.ref(sig['terminal'])} connects to {', '.join(model.ref(x) for x in elsewhere)}" if elsewhere else f"{model.ref(io_id)} connects to {', '.join(model.ref(x) for x in wired)}"
                criteria.append(_criterion("terminal", io_id, "fail", f"{tag} terminal", f"The model disagrees: {where}."))
            else:
                criteria.append(_criterion("terminal", io_id, "unknown", f"{tag} terminal", f"The model connects no terminal to {model.ref(io_id)}."))
        elif len(wired) == 1:
            link["terminal"] = model.label(wired[0])
            criteria.append(_criterion("terminal", io_id, "pass", f"{tag} terminal", f"Taken from the model: {model.ref(wired[0])}."))
        else:
            criteria.append(_criterion("terminal", io_id, "unknown", f"{tag} terminal", "Neither the request nor exactly one model terminal names the terminal."))

        # tag name
        tag_objects = [relation["from"] for relation in model.related("tag-of", target=io_id)]
        if not tag_objects:
            criteria.append(_criterion("tag", io_id, "unknown", f"{tag} tag name", f"The model holds no tag object for {model.ref(io_id)}."))
        else:
            tag_object = model.get(tag_objects[0]) or {}
            shown = tag_object.get("ref") or tag_object.get("name") or ""
            verdict = "pass" if str(shown).casefold() == tag.casefold() else "fail"
            criteria.append(_criterion("tag", io_id, verdict, f"{tag} tag name", f"Model tag {shown or '(no name)'}, request {tag}."))

        # analog range against the field device's output
        if sig["class"] in ("AI", "AO"):
            device_id = sig.get("device") or (linked[0] if len(linked) == 1 else None)
            output = ((model.objects.get(device_id) or {}).get("attributes") or {}).get("output") if device_id else None
            if output is None:
                criteria.append(_criterion("range", io_id, "unknown", f"{tag} signal range", "The field device states no output attribute."))
            else:
                verdict = "pass" if _norm(output) == _norm(sig["range"]) else "fail"
                criteria.append(_criterion("range", io_id, verdict, f"{tag} signal range", f"Field device output {output}, request {sig['range']}."))

    unused = []
    for relation in model.related("contains", source=request.plc):
        child = model.objects.get(relation["to"])
        if child is not None and child["type"] == "io" and child["id"] not in named:
            model.use(child)
            unused.append(model.label(child["id"]))
            criteria.append(
                {"id": "unused-io", "title": f"{model.ref(child['id'])} is used by a requested signal", "subject": child["id"], "verdict": "fail",
                 "note": "The PLC holds this io in the model, but no requested signal names it."}
            )
    return criteria, links, unused
