"""Writes tests/fixtures/freecad/fit-board/fit-board.kicad_pcb from KiCad 10's own footprint libraries.

    python make-freecad-fit-board.py <KiCad share/kicad folder> <output folder>

A 60 x 40 mm board (Edge.Cuts 100,100 .. 160,140) for the enclosure fixture of tests/fixtures/freecad: four M3
mounting holes 3.5 mm from the corners, a USB-C receptacle at the front edge (KiCad y = 140), a tall 8 mm radial
electrolytic capacitor and a 0603 resistor whose 3D model is left out (a component VERA cannot see in the STEP).
The header comes from tests/fixtures/kicad/board/clean.kicad_pcb (KiCad 10, version 20260206).
"""

import re
import sys
import uuid
from pathlib import Path

share, out = Path(sys.argv[1]), Path(sys.argv[2])
here = Path(__file__).resolve().parent.parent
template = (here / "fixtures/kicad/board/clean.kicad_pcb").read_text(encoding="utf-8")
header = template[: template.index("\t(footprint ")]

# (reference, library, footprint, KiCad x, KiCad y, rotation, keep the 3D model)
PARTS = [
    ("H1", "MountingHole", "MountingHole_3.2mm_M3", 103.5, 136.5, 0, True),
    ("H2", "MountingHole", "MountingHole_3.2mm_M3", 156.5, 136.5, 0, True),
    ("H3", "MountingHole", "MountingHole_3.2mm_M3", 103.5, 103.5, 0, True),
    ("H4", "MountingHole", "MountingHole_3.2mm_M3", 156.5, 103.5, 0, True),
    ("J1", "Connector_USB", "USB_C_Receptacle_GCT_USB4105-xx-A_16P_TopMnt_Horizontal", 130.0, 136.0, 180, True),
    ("C1", "Capacitor_THT", "CP_Radial_D8.0mm_P3.50mm", 143.25, 120.0, 0, True),
    ("R1", "Resistor_SMD", "R_0603_1608Metric", 120.0, 120.0, 0, False),
]


def stable_uuid(*parts: object) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "vera-freecad-fit/" + "/".join(map(str, parts))))


def footprint(ref, lib, name, x, y, rotation, model):
    text = (share / "footprints" / f"{lib}.pretty" / f"{name}.kicad_mod").read_text(encoding="utf-8")
    lines = text.splitlines()
    body = [line for line in lines[1:] if not re.match(r"\t\((version|generator|generator_version) ", line)]
    text = "\n".join(body)
    if not model:
        text = re.sub(r"\n\t\(model .*?\n\t\)", "", text, flags=re.S)
    text = text.replace('"REF**"', f'"{ref}"', 1)
    text = text.replace('\t(layer "F.Cu")', f'\t(layer "F.Cu")\n\t(uuid "{stable_uuid(ref)}")\n\t(at {x} {y}{f" {rotation}" if rotation else ""})', 1)
    # Library footprints carry no uuids on their items; KiCad assigns them on load.
    out_lines = [f'(footprint "{lib}:{name}"'] + text.splitlines()
    return "\n".join("\t" + line if line else line for line in out_lines) + "\n"


board = header + "".join(footprint(*part) for part in PARTS)
board += f'''\t(gr_rect
\t\t(start 100 100)
\t\t(end 160 140)
\t\t(stroke
\t\t\t(width 0.05)
\t\t\t(type default)
\t\t)
\t\t(fill no)
\t\t(layer "Edge.Cuts")
\t\t(uuid "{stable_uuid("outline")}")
\t)
\t(embedded_fonts no)
)
'''
out.mkdir(parents=True, exist_ok=True)
(out / "fit-board.kicad_pcb").write_text(board, encoding="utf-8", newline="\n")
(out / "fit-board.kicad_pro").write_text('{\n  "meta": {\n    "filename": "fit-board.kicad_pro",\n    "version": 3\n  }\n}\n', encoding="utf-8", newline="\n")
print(out / "fit-board.kicad_pcb")
