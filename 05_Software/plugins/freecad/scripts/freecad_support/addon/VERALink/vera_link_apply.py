"""Repeats a change that VERA proved on a copy, in the open document, as one Undo step."""
import contextlib
import hashlib
import json
import os
import re
import time
import zipfile

import FreeCAD
import FreeCADGui
import Part

import vera_facts as facts
import vera_link_answers as answers
import vera_modify
import vera_ops as ops

VOLUME_TOL = 1e-5
SIZE_TOL = 1e-3  # mm
# A script leaves the Undo list, the file and the window's commands alone. Its proof on a copy cannot show what they would do here.
KEPT = re.compile(rb"\b(?:(?:open|commit|abort)Transaction|(?:set|close)ActiveTransaction|UndoMode|clearUndos)\b|\.\s*(?:undo|redo|save|saveAs|restore|runCommand|SendMsgToActiveView)\s*\(")
# What FreeCAD notes about display and recompute, and what saving changes: no change of the model.
NOTED = re.compile(rb' ProgramVersion="[^"]*"| (?:Touched|Invalid|status)="\d+"| (?:fore|back)groundColor="[^"]*"|<Property name="(?:Visibility|LastModifiedDate|LastModifiedBy)".*?</Property>', re.S)
FILE = re.compile(rb' file="([^"]+)"')


def _content(path):
    """What makes up the model in a saved document: its properties and the files that they name."""
    with zipfile.ZipFile(path) as archive:
        xml = archive.read("Document.xml")
        names = {name.decode() for name in FILE.findall(xml)} & set(archive.namelist())
        return NOTED.sub(b"", xml), {name: archive.read(name) for name in names}


def _sha256(path):
    """The hash of a file, or None without the file: the user can have moved it while the document is open."""
    try:
        with open(path, "rb") as handle:
            return hashlib.file_digest(handle, "sha256").hexdigest()
    except OSError:
        return None


def _parts(data):
    shape = Part.Shape()
    shape.importBrepFromString(data.decode())
    found = [(face.Area, *face.CenterOfMass) for face in shape.Faces] + [(edge.Length, *edge.CenterOfMass) for edge in shape.Edges] + [tuple(vertex.Point) for vertex in shape.Vertexes]
    return len(shape.Solids), sorted(tuple(facts.rnd(value, 6) for value in each) for each in found)


def _same(first, second):
    (xml, files), (other_xml, other_files) = _content(first), _content(second)
    if xml != other_xml or set(files) != set(other_files):
        return False
    # A shape that was shown is saved with its triangles, so the same shape can have other bytes.
    return all(data == other_files[name] or name.endswith(".brp") and _parts(data) == _parts(other_files[name]) for name, data in files.items())


def _copy(doc, folder, name):
    path = os.path.join(folder, name)
    doc.saveCopy(path)
    return path


def _open(plan):
    """The documents of the snapshot, the one to change first, each with a copy as it is now; refuses when one of them is not as it was."""
    docs, copies = [], []
    for number, file in enumerate(plan["files"]):
        doc = answers.find(file["document"] or file["name"])
        copy = _copy(doc, plan["folder"], f"before-{number}.FCStd")
        # Another FreeCAD version may have saved a linked file, and this one would save it differently.
        as_saved = not answers.unsaved(doc) and _sha256(doc.FileName) == _sha256(file["snapshot"])
        if not as_saved and not _same(copy, file["snapshot"]):
            raise answers.Refusal("changed", f"{doc.Label} was changed after the snapshot; take a new one and prove the change on it")
        docs.append(doc)
        copies.append(copy)
    return docs, copies


def _ready(doc):
    label = doc.Label
    if answers.editing() or answers.dialog():
        raise answers.Refusal("editing", "the user is editing a sketch or feature, or a dialog is open")
    if doc.UndoMode == 0:
        raise answers.Refusal("no-undo", f"FreeCAD keeps no Undo list for {label}, so the change could not be taken back")
    if doc.HasPendingTransaction or FreeCAD.getActiveTransaction():
        raise answers.Refusal("editing", f"another command has not finished its change of {label}")


def _change(doc, plan):
    if plan["operation"] == "modify":
        return vera_modify.change(doc, plan["changes"])[0]
    with open(plan["script"], "rb") as handle:
        text = handle.read()
    if hashlib.sha256(text).hexdigest() != plan["scriptSha256"]:
        raise answers.Refusal("message", "the script is not the one that was proven")
    found = KEPT.search(text)
    if found:
        raise ValueError(f"the script uses {found.group(0).decode().strip('.( ')}: in the open document it must leave Undo steps, saving and FreeCAD's commands alone")
    return ops.script_change(doc, {"script": plan["script"], "scriptName": plan["scriptName"], "parameters": plan["parameters"], "expect": {}})[0]


def _differences(found, proven):
    """The first differences in the objects, their volumes and their places."""
    found = {o["name"]: o for o in found}
    out = [f"{name} is {'missing' if name not in found else 'new'}" for name in sorted(set(found) ^ set(proven))]
    for name in sorted(set(found) & set(proven)):
        now, wanted = found[name], proven[name]
        if now.get("solids") != wanted.get("solids"):
            out.append(f"{name} has {now.get('solids')} solids, not {wanted.get('solids')}")
        elif abs(now.get("volume", 0) - wanted.get("volume", 0)) > VOLUME_TOL * max(abs(wanted.get("volume", 0)), 1):
            out.append(f"{name} has a volume of {now['volume']} mm^3, not {wanted['volume']}")
        elif any(abs(a - b) > SIZE_TOL for a, b in zip(now.get("bbox") or [], wanted.get("bbox") or [])):
            out.append(f"{name} reaches from {now['bbox'][:3]} to {now['bbox'][3:]}, not from {wanted['bbox'][:3]} to {wanted['bbox'][3:]}")
    return out


def _problems(result, proven):
    said = [d["message"] for d in result["diagnostics"] if d["severity"] == "error"] + [c["detail"] for c in result["checks"] if c["status"] == "fail"]
    return said or _differences(result["objects"], proven)


def _state(doc):
    gui = FreeCADGui.getDocument(doc.Name)
    return {"undo": doc.UndoNames, "modified": gui and gui.Modified, "touched": {o.Name for o in doc.Objects if "Touched" in o.State}}


def _behind(docs, before, saved, title):
    """What a change did beside its own Undo step in the document."""
    open_now = FreeCAD.listDocuments()
    for name, state in before.items():
        if name not in open_now:
            yield f"the script closed the document {name}"
            continue
        doc, pending = open_now[name], open_now[name].HasPendingTransaction
        if doc.UndoNames[int(pending):] != state["undo"]:
            yield f"the script changed the Undo list of {doc.Label}"
        elif doc not in docs and pending and doc.UndoNames[0] == title and docs[0] not in answers.linked_documents(doc):
            # An open assembly that links the changed document is updated by FreeCAD itself.
            yield f"the script changed the document {doc.Label}"
    for path, digest in saved.items():
        if _sha256(path) != digest:
            yield f"the script wrote the file {path}, which holds its change now: save the document again to replace it"


def _end_transactions(names):
    """One is still open when nothing was changed yet; the user's next edit would then belong to it."""
    FreeCAD.closeActiveTransaction(True)
    docs = [doc for name, doc in FreeCAD.listDocuments().items() if name in names]
    for doc in docs:
        doc.abortTransaction()
    return docs


def _take_back(before):
    """Ends the change so that the documents are as before, also when a script has ended the transaction itself."""
    for doc in _end_transactions(before):
        name, state = doc.Name, before[doc.Name]
        while doc.UndoCount > len(state["undo"]):
            doc.undo()
        for obj in doc.Objects:
            if obj.Name not in state["touched"]:
                obj.purgeTouched()
        gui = FreeCADGui.getDocument(name)
        if gui is not None:
            gui.Modified = state["modified"]


def apply(request):
    answers.idle()
    with open(os.path.join(request["folder"], "plan.json"), "rb") as handle:
        data = handle.read()
    if hashlib.sha256(data).hexdigest() != request["sha256"]:
        raise answers.Refusal("message", "the change is not the one that VERA sent")
    plan = {**json.loads(data), "folder": request["folder"]}
    for file in plan["files"]:
        _ready(answers.find(file["document"] or file["name"]))
    docs, copies = _open(plan)
    doc, name, active = docs[0], docs[0].Name, FreeCAD.ActiveDocument
    before = {n: _state(d) for n, d in FreeCAD.listDocuments().items()}
    saved = {d.FileName: _sha256(d.FileName) for d in docs if d.FileName}
    started, printed = time.monotonic(), ""
    FreeCAD.setActiveDocument(name)
    for each in FreeCAD.listDocuments().values():  # so that a change of another document can be taken back, too
        each.openTransaction(plan["title"])
    try:
        result = _change(doc, plan)
        problems, printed = _problems(result, plan["objects"]), result.get("printed") or ""
    except Exception as error:  # noqa: BLE001 - whatever went wrong, the document must be as before
        problems, printed = [str(error) or type(error).__name__], getattr(error, "printed", "")
    if name not in FreeCAD.listDocuments():
        _take_back(before)
        raise answers.Refusal("failed-change", f"the script closed the document: {problems[0]}", printed)
    try:
        problems = [*_behind(docs, before, saved, plan["title"]), *problems]
    except Exception as error:  # noqa: BLE001 - the change must never stay half done
        problems = [f"the documents could not be checked: {error}", *problems]
    if problems:
        _take_back(before)
        _leave(active, set(before))
        left = [d.Label for d, copy in zip(docs, copies) if not _same(_copy(d, plan["folder"], "after.FCStd"), copy)]
        state = f"the change did not give the proven result, and a part of it is still in {', '.join(left)}: close it without saving or put it right by hand" if left else \
            "the document is as before, because the change did not give the proven result"
        raise answers.Refusal("failed-change", f"{state}: " + "; ".join(problems[:5]), printed)
    doc.commitTransaction()
    linked = {d.Name for d in docs[1:]}
    _take_back({n: before[n] for n in linked})
    # Other documents, such as an open assembly with this part, keep the marks that let their next recompute follow the change.
    _end_transactions(set(before) - linked - {name})
    _leave(active, {*before, *(d.Name for d in answers.linked_documents(doc))})
    return {"document": answers.describe(doc), "undo": plan["title"], "seconds": round(time.monotonic() - started, 1), **({"printed": printed} if printed else {})}


def _leave(doc, known):
    """Closes what the script opened and shows the document that was active."""
    for name in set(FreeCAD.listDocuments()) - known:
        FreeCAD.closeDocument(name)
    with contextlib.suppress(Exception):  # the document that was active can be gone
        FreeCAD.setActiveDocument(doc.Name)


def reload(request):
    """Opens the file again after VERA has written it. FreeCAD then starts a new Undo list; the view stays."""
    answers.idle()
    doc = answers.find(request["document"])
    if answers.editing() or answers.dialog():
        raise answers.Refusal("editing", "the user is editing a sketch or feature, or a dialog is open")
    if answers.unsaved(doc):
        raise answers.Refusal("unsaved", f"{doc.Label} has unsaved changes")
    views = [view.getCamera() for view in FreeCADGui.getDocument(doc.Name).mdiViewsOfType("Gui::View3DInventor")]
    name = doc.Name
    doc.restore()
    for view, camera in zip(FreeCADGui.getDocument(name).mdiViewsOfType("Gui::View3DInventor"), views):
        view.setCamera(camera)
    return {"document": answers.describe(FreeCAD.getDocument(name))}
