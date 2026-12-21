from __future__ import annotations

import csv
import io
import zipfile
from pathlib import Path
from typing import Any

from .bom import _csv_cell, natural
from .netlist import key, pick

PRESETS = ("generic", "jlcpcb", "pcbway")
LCSC_FIELDS = tuple(key(name) for name in ("LCSC", "LCSC Part", "LCSC Part #", "LCSC PN", "JLCPCB Part #", "JLC", "JLCPCB"))
LIMIT = (
    "Placement rotations are KiCad's: kicad-tool applies no rotation offsets, so check the assembly preview of the "
    "board house; the BOM and placement columns follow the house's public assembly guide and may change there."
)


def _write(rows: list[list[Any]]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    for row in rows:
        writer.writerow([_csv_cell(str(cell)) if isinstance(cell, str) else cell for cell in row])
    return buffer.getvalue()


def bom(preset: str, rows: list[dict[str, Any]], instances: list[dict[str, Any]]) -> str:
    fitted = [row for row in rows if not row["dnp"]]
    if preset == "jlcpcb":
        lcsc: dict[str, str] = {}
        for item in instances:
            found = pick(item["fields"], LCSC_FIELDS)
            if found:
                lcsc[item["reference"]] = found
        out: list[list[Any]] = [["Comment", "Designator", "Footprint", "LCSC Part #"]]
        for row in fitted:
            part = next((lcsc[ref] for ref in row["references"] if ref in lcsc), "")
            out.append([row["value"], ",".join(row["references"]), row["footprint"].split(":")[-1], part])
        return _write(out)
    out = [["Item #", "Designator", "Qty", "Manufacturer", "Mfg Part #", "Description / Value", "Package/Footprint", "Type"]]
    for index, row in enumerate(fitted, 1):
        kind = "THT" if "THT" in row["footprint"] or "_TH" in row["footprint"] else "SMD"
        out.append([index, ",".join(row["references"]), row["quantity"], row.get("manufacturer") or "", row["mpn"] or "", row.get("description") or row["value"], row["footprint"].split(":")[-1], kind])
    return _write(out)


def placement(pos_csv: str) -> str:
    reader = csv.DictReader(io.StringIO(pos_csv))
    out: list[list[Any]] = [["Designator", "Mid X", "Mid Y", "Layer", "Rotation"]]
    rows = sorted(reader, key=lambda row: natural(row.get("Ref", "")))
    for row in rows:
        side = "Bottom" if (row.get("Side") or "").strip().lower().startswith("b") else "Top"
        out.append([row.get("Ref", ""), row.get("PosX", ""), row.get("PosY", ""), side, row.get("Rot", "")])
    return _write(out)


def archive(target: Path, files: list[Path], base: Path) -> None:
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED) as handle:
        for path in files:
            handle.write(path, path.relative_to(base).as_posix())
