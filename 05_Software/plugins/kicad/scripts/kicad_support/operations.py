"""The operations over a project's work copy (spec REQ-DATA-c32834e3 §6).

Each operation runs kicad-cli through `Run.call` (inside the work copy, outputs in the work folder), keeps the
files the run folder will hold through `Run.keep`, and returns its summary. Nothing here writes into the working
directory.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import (
    board,
    bom,
    checks,
    diff,
    exports,
    fab,
    jobset,
    kicad,
    netlist,
    pinmap,
    review,
    sexpr,
)
from .discovery import Kicad
from .project import Project


@dataclass
class Run:
    project: Project
    kicad: Kicad | None  # None: KiCad 10 was not found (inspect only).
    copy: Path  # The work copy (the project folder, or the common folder of its files).
    out: Path  # Where kicad-cli writes.
    run_rel: str  # The run folder relative to the working directory.
    variant: str | None = None
    keeps: list[tuple[Path, str, str]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    assumptions: list[str] = field(default_factory=list)
    limits: list[str] = field(default_factory=list)

    @property
    def folder(self) -> Path:
        return self.project.folder_copy(self.copy)

    @property
    def schematic(self) -> Path:
        assert self.project.schematic is not None
        return self.project.copy_of(self.project.schematic, self.copy)

    @property
    def board(self) -> Path:
        assert self.project.board is not None
        return self.project.copy_of(self.project.board, self.copy)

    def call(self, args: list[str], expected: list[Path], allowed_codes: tuple[int, ...] = (0,)) -> str:
        assert self.kicad is not None
        return kicad.execute(self.kicad, args, self.folder, expected, allowed_codes)

    def keep(self, path: Path, name: str, kind: str) -> str:
        """Marks a work file for the run folder; returns its path relative to the working directory."""
        self.keeps.append((path, name, kind))
        return f"{self.run_rel}/{name}"

    def write(self, name: str, data: Any, kind: str) -> str:
        path = self.out / name
        path.parent.mkdir(parents=True, exist_ok=True)
        text = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
        path.write_text(text, encoding="utf-8", newline="\n")
        return self.keep(path, name, kind)


def _json(path: Path) -> dict[str, Any]:
    try:
        loaded = json.loads(path.read_text("utf-8"))
    except (OSError, ValueError, UnicodeDecodeError) as error:
        raise kicad.RunFailure(f"kicad-cli wrote '{path.name}' that is not JSON: {error}") from error
    if not isinstance(loaded, dict):
        raise kicad.RunFailure(f"kicad-cli wrote '{path.name}' without a JSON object")
    return loaded


def netlist_data(run: Run, keep: bool = False) -> dict[str, Any]:
    target = run.out / "netlist.net"
    if not target.exists():
        run.call(kicad.netlist(run.schematic, target, run.variant), [target])
        if keep:
            run.keep(target, "netlist.net", "kicad-netlist")
    try:
        data = netlist.read(sexpr.parse(target.read_text("utf-8")))
    except (sexpr.SexprError, UnicodeDecodeError) as error:
        raise kicad.RunFailure(f"kicad-cli wrote a netlist that cannot be read: {error}") from error
    netlist.apply(data, run.project.units, run.project.overrides, run.variant)
    return data


def _empty() -> dict[str, Any]:
    return {"instances": [], "components": [], "nets": []}


def _hierarchy(run: Run) -> list[dict[str, Any]]:
    return [{"path": sheet.path, "uuidPath": sheet.uuid_path, "file": sheet.file.rel, "sheetName": sheet.name, "page": sheet.page} for sheet in run.project.sheets]


def _board_facts(run: Run, nets: list[dict[str, Any]]) -> dict[str, Any] | None:
    facts = run.project.board_facts
    if run.project.board is None or facts is None:
        return None
    if run.kicad is None:
        return board.facts(facts, None, run.project.settings, nets)
    target = run.out / "stats.json"
    run.call(kicad.stats(run.board, target), [target])
    run.keep(target, "stats.json", "kicad-stats")
    return board.facts(facts, _json(target), run.project.settings, nets)


def _from_files(run: Run) -> dict[str, Any]:
    """Instances as the schematic files give them, without nets: inspect without KiCad."""
    data = {"instances": [dict(item, fields=dict(item["fields"])) for item in run.project.placed], "components": [], "nets": []}
    netlist.apply(data, run.project.units, run.project.overrides, run.variant)
    seen: dict[str, dict[str, Any]] = {}
    for item in data["instances"]:
        seen.setdefault(item["reference"], item)
    data["components"] = list(seen.values())
    return data


def inspect(run: Run) -> dict[str, Any]:
    if run.project.schematic is None:
        data = _empty()
    elif run.kicad is None:
        data = _from_files(run)
    else:
        data = netlist_data(run, keep=True)
    facts = _board_facts(run, data["nets"])
    hierarchy = _hierarchy(run)
    return {
        "counts": {
            "sheets": len(hierarchy),
            "instances": len(data["instances"]),
            "parts": len(data["components"]),
            "nets": len(data["nets"]),
            "footprints": len(facts["footprints"]) if facts is not None else 0,
        },
        "variants": run.project.variant_names,
        "missingSheets": run.project.missing_sheets,
        "hierarchy": hierarchy,
        "instances": data["instances"],
        "nets": data["nets"],
        "board": facts,
    }


def netlist_operation(run: Run) -> dict[str, Any]:
    data = netlist_data(run, keep=True)
    run.write("nets.json", {"nets": data["nets"], "components": data["components"]}, "nets")
    return {"counts": {"nets": len(data["nets"]), "components": len(data["components"])}, "missingSheets": run.project.missing_sheets, "nets": data["nets"]}


def bom_operation(run: Run, extra: list[str]) -> dict[str, Any]:
    data = netlist_data(run)
    built = bom.build(data["instances"], extra)
    run.write("bom.csv", bom.csv_text(built["rows"], extra), "bom-csv")
    run.write("bom.json", {"rows": built["rows"], "excluded": built["excluded"], "instances": built["instances"]}, "bom-json")
    return {
        "counts": {"rows": len(built["rows"]), "parts": built["included"], "excluded": len({item["reference"] for item in built["excluded"]}), "dnp": sum(row["quantity"] for row in built["rows"] if row["dnp"])},
        "variant": run.variant,
        "fields": extra,
        "missingSheets": run.project.missing_sheets,
        "rows": built["rows"],
    }


def erc(run: Run) -> dict[str, Any]:
    target = run.out / "erc.json"
    run.call(kicad.erc(run.schematic, target), [target])
    run.keep(target, "erc.json", "kicad-erc")
    summary = checks.erc(_json(target))
    summary["duplicateReferences"] = run.project.duplicates()
    summary["duplicateCount"] = len(summary["duplicateReferences"])
    summary["missingSheets"] = run.project.missing_sheets
    return summary


def drc(run: Run, refill: bool) -> dict[str, Any]:
    target = run.out / "drc.json"
    parity = run.project.schematic is not None
    run.call(kicad.drc(run.board, target, parity, refill), [target])
    run.keep(target, "drc.json", "kicad-drc")
    run.limits.append(checks.DRC_LIMIT)
    if refill:
        run.assumptions.append("DRC refilled the zones of the work copy first, as KiCad's DRC dialog does by default (--no-refill-zones skips it); the board is never saved.")
    else:
        run.assumptions.append("DRC ran without refilling zones (--no-refill-zones): stale zone fills can hide or add violations.")
    return checks.drc(_json(target), parity, refill)


def _exporter(run: Run) -> exports.Export:
    project = run.project
    sheets = [(sheet.page, sheet.path) for sheet in project.sheets]
    return exports.Export(
        stem=project.name,
        schematic=run.schematic if project.schematic is not None else None,
        board=run.board if project.board is not None else None,
        facts=project.board_facts,
        sheets=sheets,
        out=run.out,
        call=run.call,
        keep=run.keep,
        variant=run.variant,
    )


def export(run: Run, kind: str, requested: list[str] | None, include_dnp: bool, per_sheet: bool, preset: str) -> dict[str, Any]:
    tool = _exporter(run)
    summary: dict[str, Any] = {"kind": kind}
    if run.variant:
        summary["variant"] = run.variant
    layers: list[str] = []
    common: list[str] = []
    if kind in exports.LAYER_KINDS:
        assert run.project.board_facts is not None
        layers, common, warnings, assumptions = exports.choose_layers(run.project.board_facts, kind, requested)
        run.warnings += warnings
        run.assumptions += assumptions
        summary["layers"] = layers
        if common:
            summary["commonLayers"] = common
    if kind == "sch-pdf":
        summary.update(tool.sch_pdf(per_sheet))
    elif kind == "sch-svg":
        summary.update(tool.sch_svg())
    elif kind == "pcb-pdf":
        summary.update(tool.pcb_pdf(layers, common))
    elif kind == "pcb-svg":
        summary.update(tool.pcb_svg(layers, common))
    elif kind == "gerbers":
        summary.update(tool.gerbers(layers))
    elif kind == "drill":
        summary.update(tool.drill())
    elif kind == "pos":
        found = tool.pos(include_dnp)
        found.pop("_path")
        summary.update(found)
        if not include_dnp:
            run.assumptions.append("The position file leaves out parts marked DNP (an assembler would place them); --include-dnp keeps them.")
    elif kind == "dxf":
        summary.update(tool.dxf(layers))
    elif kind == "fab":
        summary.update(_fab(run, tool, layers, include_dnp, preset))
    else:
        summary.update(tool.model(kind))
    return summary


def _fab(run: Run, tool: exports.Export, layers: list[str], include_dnp: bool, preset: str) -> dict[str, Any]:
    gerbers = tool.gerbers(layers, "fab/gerbers")
    drill = tool.drill("fab/gerbers")
    placed = tool.pos(include_dnp, "fab/pos.csv")
    files = [*gerbers["files"], *drill["files"]]
    checks_ = [*gerbers["checks"], *drill["checks"], *placed["checks"]]
    stem = run.project.name
    zipped = tool.folder / "fab" / f"{stem}-{preset}-gerbers.zip"
    sources = sorted(path for path in (tool.folder / "fab" / "gerbers").iterdir() if path.is_file())
    fab.archive(zipped, sources, tool.folder / "fab" / "gerbers")
    files.append({"path": run.keep(zipped, f"exports/fab/{zipped.name}", "export-fab-zip"), "check": "pass", "contains": len(sources)})
    pos_path: Path = placed.pop("_path")
    if preset == "generic":
        files += placed["files"]
    else:
        target = tool.folder / "fab" / f"{stem}-{preset}-cpl.csv"
        target.write_text(fab.placement(pos_path.read_text("utf-8", "replace")), encoding="utf-8", newline="\n")
        files.append({"path": run.keep(target, f"exports/fab/{target.name}", "export-placement"), "check": "pass"})
    if run.project.schematic is not None:
        data = netlist_data(run)
        built = bom.build(data["instances"])
        target = tool.folder / "fab" / f"{stem}-{preset}-bom.csv"
        text = bom.csv_text(built["rows"]) if preset == "generic" else fab.bom(preset, built["rows"], data["instances"])
        target.write_text(text, encoding="utf-8", newline="\n")
        files.append({"path": run.keep(target, f"exports/fab/{target.name}", "export-bom"), "check": "pass", "rows": len([row for row in built["rows"] if preset == "generic" or not row["dnp"]])})
    else:
        run.warnings.append("The project has no schematic: the fabrication package holds no BOM.")
    if preset != "generic":
        run.limits.append(fab.LIMIT)
    if not include_dnp:
        run.assumptions.append("The fabrication package leaves DNP parts out of the placement file and the preset BOM.")
    return {"preset": preset, "options": {"gerbers": gerbers["options"], "drill": drill["options"], "positions": placed["options"]}, "counts": {**drill["counts"], **{f"pos{key.capitalize()}": value for key, value in placed["counts"].items()}}, "checks": checks_, "files": files}


def review_report(run: Run, refill: bool) -> dict[str, Any]:
    inspected = inspect(run)
    found_erc = erc(run) if run.project.schematic is not None else None
    found_drc = drc(run, refill) if run.project.board is not None else None
    return {
        "counts": inspected["counts"],
        "missingSheets": run.project.missing_sheets,
        "erc": found_erc,
        "drc": found_drc,
        "facts": review.facts(inspected["nets"], inspected["instances"]),
        "hierarchy": inspected["hierarchy"],
        "instances": inspected["instances"],
        "nets": inspected["nets"],
        "board": inspected["board"],
    }


def pinmap_operation(run: Run, references: list[str], header: bool) -> dict[str, Any]:
    data = netlist_data(run)
    if not references:
        chosen = pinmap.choose(data["nets"])
        references = [chosen] if chosen else []
        if chosen:
            run.assumptions.append(f"No --ref: kicad-tool took {chosen}, the IC with the most pins; name parts with --ref U1,U2.")
    known = {item["reference"].casefold(): item["reference"] for item in data["components"]}
    missing = [ref for ref in references if ref.casefold() not in known]
    if missing:
        run.warnings.append(f"The schematic has no part {', '.join(missing)}; the pin map leaves it out.")
    references = [known[ref.casefold()] for ref in references if ref.casefold() in known]
    table = pinmap.pins(data["nets"], references)
    run.write("pinmap.csv", pinmap.csv_text(table), "pinmap-csv")
    run.write("pinmap.json", {"pins": table}, "pinmap-json")
    power = {net["name"] for net in data["nets"] if any(node.get("pinType") in ("power_in", "power_out") for node in net["nodes"]) and len(net["nodes"]) > 2}
    values = {item["reference"]: item["value"] for item in data["components"]}
    headers = []
    if header:
        for ref in references:
            name = f"pinmap_{ref.lower()}.h"
            headers.append(run.write(name, pinmap.header(ref, values.get(ref, ""), f"{run.project.folder_rel}/{run.project.name}", table, power), "pinmap-header"))
    return {
        "counts": {"parts": len(references), "pins": len(table), "unconnected": sum(1 for pin in table if pin["unconnected"])},
        "parts": [f"{ref} {values.get(ref, '')}" for ref in references],
        "header": headers,
        "pins": table,
    }


def _project_files(run: Run) -> dict[str, tuple[str, str | None]]:
    """Each project file by its path inside the project folder (a library outside it by its workbench path)."""
    files: dict[str, tuple[str, str | None]] = {}
    for source in run.project.files:
        try:
            name = source.path.relative_to(run.project.folder).as_posix()
        except ValueError:
            name = source.rel
        files[name] = (source.role, source.sha256)
    return files


def diff_operation(run: Run, other: Run, against: str) -> dict[str, Any]:
    old = netlist_data(other) if other.project.schematic is not None else None
    new = netlist_data(run) if run.project.schematic is not None else None
    changes = diff.schematic(old, new)
    schematic_changes = len(changes)
    moved, totals = diff.layout(other.project.board_facts, run.project.board_facts)
    changes += moved
    counted: dict[str, int] = {}
    for item in changes:
        counted[item["change"]] = counted.get(item["change"], 0) + 1
    # Which files differ, by SHA-256: a schematic change whose board file is the same is not on the PCB yet.
    before, after = _project_files(other), _project_files(run)
    file_changes = []
    for name in sorted(set(before) | set(after), key=str.casefold):
        if name not in before:
            file_changes.append({"file": name, "role": after[name][0], "change": "added"})
        elif name not in after:
            file_changes.append({"file": name, "role": before[name][0], "change": "removed"})
        elif None not in (before[name][1], after[name][1]) and before[name][1] != after[name][1]:
            file_changes.append({"file": name, "role": after[name][0], "change": "changed"})
    boards = [name for name, (role, _) in after.items() if role == "board"]
    if schematic_changes and boards and all(name in before and before[name][1] == after[name][1] for name in boards):
        run.warnings.append("The schematic changed but the board file is the same as in the other revision: the PCB does not have these changes yet (update the PCB from the schematic).")
    return {"against": against, "counts": {"changes": len(changes), **counted, "filesChanged": len(file_changes)}, "boardTotals": totals,
            "changes": changes, "fileChanges": file_changes}


def jobset_operation(run: Run, file: Path, data: dict[str, Any], only: str | None) -> dict[str, Any]:
    rewritten, notes = jobset.rewrite(data)
    copy = run.folder / f"kicad-tool-{file.name}"
    copy.write_text(json.dumps(rewritten, indent=2), encoding="utf-8")
    before = jobset.snapshot(run.folder)
    project_file = run.folder / f"{run.project.name}.kicad_pro"
    args = kicad.jobset(copy, project_file if project_file.exists() else run.board if run.project.board else run.schematic)
    if only:
        args[3:3] = ["--output", only]
    output = run.call(args, [], allowed_codes=(0, 6))  # KiCad exits 6 when some jobs failed (observed).
    names = jobset.produced(run.folder, before)
    files = []
    for name in names:
        relative = name[len(jobset.OUT) + 1 :] if name.startswith(jobset.OUT + "/") else name
        files.append({"path": run.keep(run.folder / name, f"exports/jobset/{relative}", "export-jobset"), "check": "pass"})
    failed = output.count("Job failed")
    if failed:
        run.warnings.append(f"{failed} job(s) of the jobset failed in KiCad; see jobset-log.txt.")
    run.write("jobset-log.txt", output, "jobset-log")
    return {"jobset": file.name, "counts": {"files": len(files), "failedJobs": failed, "jobs": len(rewritten.get("jobs") or [])}, "rewritten": notes, "files": files}
