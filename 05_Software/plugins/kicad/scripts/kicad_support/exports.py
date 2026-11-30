"""Inspection, fabrication and 3D exports with their checks (spec REQ-DATA-c32834e3 §6.6).

Layers are taken as kicad-cli takes them: canonical (`F.SilkS`), standard (`F.Silkscreen`) or the board's own
user name, in any letter case. kicad-cli plots a layer list partially when one name is unknown (observed with
KiCad 10.0.8), so an unknown name is dropped with a warning before plotting. Without `--layers` each kind has a
default set: every copper layer with masks, silkscreens, pastes and the outline for Gerbers; copper,
silkscreens and fabrication layers over the outline for PDF and SVG; the outline and fabrication layers for DXF.
A check that fails is reported, never hidden.
"""

from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ElementTree
import zipfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

from . import kicad
from .board import STANDARD_NAMES, Board

KINDS = {
    "sch-pdf": ("schematic", "the schematic as one PDF (every sheet a page); --per-sheet adds one PDF per sheet"),
    "sch-svg": ("schematic", "one SVG per sheet instance"),
    "pcb-pdf": ("board", "board layers as one multi-page PDF (default: copper, silkscreen and fab layers over the outline)"),
    "pcb-svg": ("board", "one SVG per board layer (same default layers as pcb-pdf)"),
    "gerbers": ("board", "Gerber X2 files (default: every copper layer, masks, silkscreens, pastes, outline) and the job file"),
    "drill": ("board", "Excellon drill files in mm, plated and non-plated holes apart, with the drill report"),
    "pos": ("board", "the component position file as CSV in mm, both sides, DNP parts left out (--include-dnp keeps them)"),
    "fab": ("board", "a fabrication package: Gerbers, drill, position file, BOM and a zip (--preset generic, jlcpcb or pcbway)"),
    "step": ("board", "a STEP model of the board with components, tracks, pads and zones (3D models copied)"),
    "glb": ("board", "a binary glTF model of the board for viewers (3D models copied)"),
    "ipc2581": ("board", "an IPC-2581 file in mm"),
    "odb": ("board", "an ODB++ archive (zip) in mm"),
    "dxf": ("board", "one DXF per layer in mm (default: outline and fab layers)"),
}
LAYER_KINDS = frozenset({"pcb-pdf", "pcb-svg", "gerbers", "dxf", "fab"})
MODEL_KINDS = frozenset({"step", "glb"})
VARIANT_KINDS = frozenset({"sch-pdf", "sch-svg", "pcb-pdf", "pcb-svg", "gerbers", "pos", "fab", "step", "glb", "ipc2581", "odb"})
POS_HEADER = "Ref,Val,Package,PosX,PosY,Rot,Side"
_TOOL = re.compile(r"^T(\d+)C([\d.]+)")
_PAGE = re.compile(rb"/Type\s*/Page(?![a-zA-Z])")
# A hole: a coordinate line, or the start of a slot (G00 in KiCad's "alternate" oval format, G85 in one line).
_HIT = re.compile(r"^(?:G00)?(?:X-?[\d.]+)?(?:Y-?[\d.]+)?(?:G85(?:X-?[\d.]+)?(?:Y-?[\d.]+)?)?$")
FAB_LAYERS = ("F.Mask", "B.Mask", "F.SilkS", "B.SilkS", "F.Paste", "B.Paste", "Edge.Cuts")
VIEW_LAYERS = ("F.SilkS", "B.SilkS", "F.Fab", "B.Fab")
DXF_LAYERS = ("Edge.Cuts", "F.Fab", "B.Fab")


def layer_list(text: str) -> list[str]:
    names = []
    for name in (part.strip() for part in text.split(",")):
        if name and name not in names:
            names.append(name)
    return names


def choose_layers(board: Board, kind: str, requested: list[str] | None) -> tuple[list[str], list[str], list[str], list[str]]:
    """(layers, common layers, warnings, assumptions) for a plot of `kind`."""
    present = board.layer_names()
    warnings: list[str] = []
    assumptions: list[str] = []
    copper = board.copper()
    if kind in ("gerbers", "fab"):
        default = [*copper, *(name for name in FAB_LAYERS if name in present)]
    elif kind == "dxf":
        default = [name for name in DXF_LAYERS if name in present]
    else:
        default = [*copper, *(name for name in VIEW_LAYERS if name in present)]
    common = ["Edge.Cuts"] if kind in ("pcb-pdf", "pcb-svg") and "Edge.Cuts" in present else []
    if requested is None:
        assumptions.append(f"No --layers: kicad-tool plotted its default set for {kind}: {', '.join(default)}{' over Edge.Cuts' if common else ''}.")
        return default, common, warnings, assumptions
    chosen: list[str] = []
    unknown: list[str] = []
    for name in requested:
        found = board.resolve(name)
        if found is None:
            unknown.append(name)
        elif found not in chosen:
            chosen.append(found)
    if unknown:
        warnings.append(f"The board has no layer {', '.join(repr(name) for name in unknown)}; it was left out (layers: {', '.join(sorted(present))[:400]}).")
    if not chosen:
        assumptions.append(f"None of the requested layers exists: kicad-tool plotted its default set for {kind}: {', '.join(default)}.")
        return default, common, warnings, assumptions
    return chosen, [], warnings, assumptions


def _pdf(data: bytes) -> str | None:
    if not data.startswith(b"%PDF-"):
        return "the file does not start with %PDF-"
    return None if b"%%EOF" in data[-2048:] else "the file does not end with %%EOF"


def pdf_pages(data: bytes) -> int:
    return len(_PAGE.findall(data))


def _svg(path: Path) -> str | None:
    try:
        for _, element in ElementTree.iterparse(path, events=("start",)):
            return None if element.tag.rsplit("}", 1)[-1] == "svg" else f"the root element is {element.tag}, not svg"
    except ElementTree.ParseError as error:
        return f"not well-formed XML: {error}"
    return "the file holds no element"


def _gerber(text: str) -> tuple[str | None, str | None]:
    function = None
    for line in text.splitlines():
        if line.startswith("%TF.FileFunction,"):
            function = line[len("%TF.FileFunction,") :].rstrip("*%")
            break
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if function is None:
        return "no %TF.FileFunction attribute", None
    if not lines or lines[-1] != "M02*":
        return "the file does not end with M02*", function
    return None, function


def _excellon(text: str) -> tuple[str | None, int, int]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    tools = sum(1 for line in lines if _TOOL.match(line))
    holes = 0
    body = False
    for line in lines:
        if line in ("%", "G90", "G05") or re.fullmatch(r"T\d+", line):
            body = True
            continue
        if body and line.startswith(("X", "Y", "G00X", "G00Y")) and _HIT.match(line):
            holes += 1
    if not lines or lines[0] != "M48":
        return "the file does not start with M48", tools, holes
    if lines[-1] != "M30":
        return "the file does not end with M30", tools, holes
    return None, tools, holes


_FUNCTIONS = {
    "F.Cu": ("Copper,", ",Top"), "B.Cu": ("Copper,", ",Bot"), "F.Mask": ("Soldermask,Top", ""),
    "B.Mask": ("Soldermask,Bot", ""), "F.Paste": ("Paste,Top", ""), "B.Paste": ("Paste,Bot", ""),
    "F.SilkS": ("Legend,Top", ""), "B.SilkS": ("Legend,Bot", ""), "Edge.Cuts": ("Profile", ""),
}  # fmt: skip
_FUNCTION_TEXT = {
    "F.Cu": "Copper ... Top", "B.Cu": "Copper ... Bot", "F.Mask": "Soldermask,Top", "B.Mask": "Soldermask,Bot",
    "F.Paste": "Paste,Top", "B.Paste": "Paste,Bot", "F.SilkS": "Legend,Top", "B.SilkS": "Legend,Bot",
    "Edge.Cuts": "Profile", "inner": "Copper ... Inr",
}  # fmt: skip


def _function(layer: str) -> Callable[[str], bool] | None:
    """What the Gerber X2 file function of a layer must look like, when KiCad's layer fixes it."""
    if layer in _FUNCTIONS:
        start, end = _FUNCTIONS[layer]
        return lambda function: function.startswith(start) and function.endswith(end)
    if re.fullmatch(r"In\d+\.Cu", layer):
        return lambda function: function.startswith("Copper,") and function.endswith(",Inr")
    return None


def _count(check: str, found: int, expected: int, what: str, of: str) -> dict[str, Any]:
    return {"id": check, "status": "pass" if found == expected else "fail", "detail": f"{found} {what} for {expected} {of}"}


def _key(name: str) -> str:
    return re.sub(r"[^0-9a-z]+", "_", name.casefold())


def _entry(path: str, reason: str | None, **more: Any) -> dict[str, Any]:
    entry: dict[str, Any] = {"path": path, "check": "pass" if reason is None else "fail"}
    if reason is not None:
        entry["reason"] = reason
    entry.update(more)
    return entry


class Export:
    """The inputs one export needs; `call` runs kicad-cli, `keep` marks a file for the run folder."""

    def __init__(self, *, stem: str, schematic: Path | None, board: Path | None, facts: Board | None, sheets: list[tuple[str, str]], out: Path, call: Callable[..., str], keep: Callable[[Path, str, str], str], variant: str | None) -> None:
        self.stem, self.schematic, self.board, self.facts = stem, schematic, board, facts
        self.sheets, self.out, self.call, self.keep, self.variant = sheets, out, call, keep, variant
        self.folder = out / "exports"
        self.folder.mkdir(parents=True, exist_ok=True)

    def sch_pdf(self, per_sheet: bool) -> dict[str, Any]:
        assert self.schematic is not None
        target = self.folder / f"{self.stem}.pdf"
        self.call(kicad.sch_pdf(self.schematic, target, self.variant), [target])
        data = target.read_bytes()
        pages = pdf_pages(data)
        files = [_entry(self.keep(target, f"exports/{target.name}", "export-pdf"), _pdf(data), pages=pages)]
        checks = [_count("pages", pages, len(self.sheets), "PDF pages", "sheet instances")]
        if per_sheet:
            folder = self.folder / "sheets"
            folder.mkdir()
            for index, (page, path) in enumerate(self.sheets, 1):
                number = page or str(index)
                label = _key(path.strip("/")) or "root"
                single = folder / f"{self.stem}-p{number}-{label}.pdf"
                self.call(kicad.sch_pdf(self.schematic, single, self.variant, number), [single])
                data = single.read_bytes()
                files.append(_entry(self.keep(single, f"exports/sheets/{single.name}", "export-pdf"), _pdf(data), sheet=path, page=number, pages=pdf_pages(data)))
        return {"options": {"pages": "all", "perSheet": per_sheet, "drawingSheet": "the project's"}, "checks": checks, "files": files}

    def sch_svg(self) -> dict[str, Any]:
        assert self.schematic is not None
        target = self.folder / "sch-svg"
        target.mkdir()
        self.call(kicad.sch_svg(self.schematic, target, self.variant), [target])
        produced = sorted(target.glob("*.svg"))
        files = [_entry(self.keep(path, f"exports/sch-svg/{path.name}", "export-svg"), _svg(path)) for path in produced]
        return {"options": {"pages": "all", "drawingSheet": "the project's"}, "checks": [_count("files", len(produced), len(self.sheets), "SVG files", "sheet instances")], "files": files}

    def pcb_pdf(self, layers: list[str], common: list[str]) -> dict[str, Any]:
        assert self.board is not None
        target = self.folder / f"{self.stem}-pcb.pdf"
        self.call(kicad.pcb_pdf(self.board, layers, common, target, self.variant), [target])
        data = target.read_bytes()
        pages = pdf_pages(data)
        return {
            "options": {"mode": "multipage", "scale": 1, "commonLayers": common},
            "checks": [_count("pages", pages, len(layers), "PDF pages", "layers")],
            "files": [_entry(self.keep(target, f"exports/{target.name}", "export-pdf"), _pdf(data), pages=pages)],
        }

    def pcb_svg(self, layers: list[str], common: list[str]) -> dict[str, Any]:
        assert self.board is not None
        target = self.folder / "pcb-svg"
        target.mkdir()
        self.call(kicad.pcb_svg(self.board, layers, common, target, self.variant), [target])
        produced = sorted(target.glob("*.svg"))
        files = [_entry(self.keep(path, f"exports/pcb-svg/{path.name}", "export-svg"), _svg(path)) for path in produced]
        return {"options": {"mode": "one file per layer", "scale": 1, "commonLayers": common}, "checks": [_count("files", len(produced), len(layers), "SVG files", "layers")], "files": files}

    def gerbers(self, layers: list[str], folder_name: str = "gerbers") -> dict[str, Any]:
        assert self.board is not None and self.facts is not None
        target = self.folder / folder_name
        target.mkdir(parents=True, exist_ok=True)
        self.call(kicad.gerbers(self.board, layers, target, self.variant), [target])
        produced = {path.name: path for path in target.iterdir() if path.is_file()}
        table = {layer["name"]: layer for layer in self.facts.layers}
        used: set[str] = set()
        files: list[dict[str, Any]] = []
        for layer in layers:
            labels = {_key(f"{self.stem}-{label}") for label in (table.get(layer, {}).get("userName"), STANDARD_NAMES.get(layer), layer) if label}
            match = next((name for name in sorted(produced) if _key(Path(name).stem) in labels and name not in used), None)
            if match is None:
                files.append(_entry(f"exports/{folder_name}/<{layer}>", f"kicad-cli wrote no Gerber file for {layer}", layer=layer))
                continue
            used.add(match)
            reason, function = _gerber(produced[match].read_text("utf-8", "replace"))
            expected = _function(layer)
            if reason is None and function is not None and expected is not None and not expected(function):
                reason = f"its %TF.FileFunction is {function}, not the {_FUNCTION_TEXT[layer if layer in _FUNCTION_TEXT else 'inner']} of {layer}"
            more: dict[str, Any] = {"layer": layer}
            if function is not None:
                more["fileFunction"] = function
            files.append(_entry(self.keep(produced[match], f"exports/{folder_name}/{match}", "export-gerber"), reason, **more))
        if not any(name.endswith(".gbrjob") for name in produced):
            files.append(_entry(f"exports/{folder_name}/<job>", "kicad-cli wrote no Gerber job file"))
        for name in sorted(set(produced) - used):
            path = produced[name]
            reason = None
            if path.suffix == ".gbrjob":
                try:
                    json.loads(path.read_text("utf-8"))
                except (ValueError, UnicodeDecodeError) as error:
                    reason = f"the job file is not JSON: {error}"
            files.append(_entry(self.keep(path, f"exports/{folder_name}/{name}", "export-gerber-job" if path.suffix == ".gbrjob" else "export-gerber"), reason))
        missing = [name for name in self.facts.copper() if name not in layers]
        checks = [
            {
                "id": "copper",
                "status": "fail" if missing else "pass",
                "detail": f"every copper layer of the board ({len(self.facts.copper())}) exported" if not missing else f"copper layers not exported: {', '.join(missing)}",
            },
            {"id": "outline", "status": "pass" if "Edge.Cuts" in layers else "fail", "detail": "Edge.Cuts exported" if "Edge.Cuts" in layers else "Edge.Cuts (the board outline) not exported"},
        ]
        return {"options": dict(kicad.GERBER_OPTIONS), "checks": checks, "files": files}

    def drill(self, folder_name: str = "drill") -> dict[str, Any]:
        assert self.board is not None and self.facts is not None
        target = self.folder / folder_name
        target.mkdir(parents=True, exist_ok=True)
        before = {path.name for path in target.iterdir()}
        self.call(kicad.drill(self.board, target), [target])
        counts = {"plated": 0, "nonPlated": 0}
        files = []
        for path in sorted(item for item in target.iterdir() if item.name not in before):
            if path.suffix == ".drl":
                reason, tools, holes = _excellon(path.read_text("utf-8", "replace"))
                counts["nonPlated" if path.stem.upper().endswith("NPTH") else "plated"] += holes
                files.append(_entry(self.keep(path, f"exports/{folder_name}/{path.name}", "export-drill"), reason, tools=tools, holes=holes))
            else:
                files.append(_entry(self.keep(path, f"exports/{folder_name}/{path.name}", "export-drill-report"), None if path.stat().st_size else "the file is empty"))
        expected = self.facts.holes()
        same = counts["plated"] == expected["plated"] and counts["nonPlated"] == expected["nonPlated"]
        detail = f"drill files {counts['plated']} plated and {counts['nonPlated']} non-plated holes; the board has {expected['plated']} and {expected['nonPlated']}"
        return {
            "options": dict(kicad.DRILL_OPTIONS),
            "counts": {**counts, "boardPlated": expected["plated"], "boardNonPlated": expected["nonPlated"]},
            "checks": [{"id": "holes", "status": "pass" if same else "fail", "detail": detail}],
            "files": files,
        }

    def pos(self, include_dnp: bool, name: str | None = None) -> dict[str, Any]:
        assert self.board is not None and self.facts is not None
        target = self.folder / (name or f"{self.stem}-pos.csv")
        target.parent.mkdir(parents=True, exist_ok=True)
        self.call(kicad.pos(self.board, target, include_dnp, self.variant), [target])
        lines = [line for line in target.read_text("utf-8", "replace").splitlines() if line.strip()]
        reason = None if lines and lines[0] == POS_HEADER else f"the header is not {POS_HEADER}"
        rows = max(len(lines) - 1, 0)
        footprints = sum(1 for item in self.facts.footprints if not item["excludeFromPos"] and (include_dnp or not item["dnp"]))
        dnp = sum(1 for item in self.facts.footprints if item["dnp"] and not item["excludeFromPos"])
        files = [_entry(self.keep(target, f"exports/{target.name}", "export-position"), reason)]
        what = "footprints not excluded from position files" + ("" if include_dnp else " or marked DNP")
        return {
            "options": kicad.pos_options(include_dnp),
            "counts": {"rows": rows, "footprints": footprints, "dnp": dnp},
            "checks": [{"id": "rows", "status": "pass" if rows == footprints else "fail", "detail": f"{rows} rows for {footprints} {what}"}],
            "files": files,
            "_path": target,
        }

    def model(self, kind: str) -> dict[str, Any]:
        assert self.board is not None
        suffix = {"step": ".step", "glb": ".glb", "ipc2581": ".xml", "odb": ".zip"}[kind]
        target = self.folder / f"{self.stem}{suffix}"
        if kind in MODEL_KINDS:
            args = kicad.step(self.board, target, kind, self.variant)
        elif kind == "ipc2581":
            args = kicad.ipc2581(self.board, target, self.variant)
        else:
            args = kicad.odb(self.board, target, self.variant)
        self.call(args, [target])
        data = target.read_bytes()
        if kind == "step":
            reason = None if data.lstrip().startswith(b"ISO-10303-21;") else "the file does not start with ISO-10303-21;"
        elif kind == "glb":
            reason = None if data[:4] == b"glTF" else "the file does not start with the glTF magic"
        elif kind == "ipc2581":
            try:
                root = ElementTree.fromstring(data)
                reason = None if root.tag.rsplit("}", 1)[-1] == "IPC-2581" else f"the root element is {root.tag}, not IPC-2581"
            except ElementTree.ParseError as error:
                reason = f"not well-formed XML: {error}"
        else:
            reason = None if zipfile.is_zipfile(target) else "the file is not a zip archive"
        options = {"units": "mm"} if kind in ("ipc2581", "odb") else {"tracks": True, "pads": True, "zones": True, "substituteModels": True}
        return {"options": options, "files": [_entry(self.keep(target, f"exports/{target.name}", f"export-{kind}"), reason)]}

    def dxf(self, layers: list[str]) -> dict[str, Any]:
        assert self.board is not None
        target = self.folder / "dxf"
        target.mkdir()
        self.call(kicad.dxf(self.board, layers, target), [target])
        produced = sorted(target.glob("*.dxf"))
        files = []
        for path in produced:
            text = path.read_text("utf-8", "replace")
            reason = None if "SECTION" in text and text.rstrip().endswith("EOF") else "the file is no complete DXF (SECTION ... EOF)"
            files.append(_entry(self.keep(path, f"exports/dxf/{path.name}", "export-dxf"), reason))
        return {"options": {"units": "mm", "mode": "one file per layer"}, "checks": [_count("files", len(produced), len(layers), "DXF files", "layers")], "files": files}
