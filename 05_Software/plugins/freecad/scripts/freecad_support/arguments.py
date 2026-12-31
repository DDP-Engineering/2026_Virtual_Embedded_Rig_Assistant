from __future__ import annotations

import argparse
import re

from . import TOOL, VERSION, workspace

DEFAULT_RESULTS = "mechanical-results"
HELP = """
models: .FCStd, .step/.stp or .brep/.brp, at most 256 MiB; modify takes .FCStd only. FreeCAD runs in safe mode on a
copy, with the FCStd files that the model links. Of an object from a FreeCAD add-on, inspect, export, compare and clearance use the
saved shape; the other operations refuse such a document.
script: --script FILE.py (--new NAME | --model FILE.FCStd). The script gets doc, parameters, App and Part, builds or changes doc and does not
  save it. It runs with your user's rights. Optional request {"parameters": {"width": "40 mm", "holes": 4, ...},
  "expect": {"size": [x, y, z], "volume": mm3, "solids": n, "holes": [{"id"?, "diameter", "axis": "x"|"y"|"z"|[x,y,z],
  "position": [x, y, z]}], "tolerance"?: 0.01}}: the dimensions the result must have, in mm.
modify request: {"changes": [{"target": "Parameters.<alias>" | "<Object>.<Property>" | "<Sketch>.Constraints.<name>",
  "value": "14 mm" | number | true | false}]}   (lengths and angles need a unit)
freshness --run DIR: whether the sources an earlier run recorded changed (prints only).
clearance: --model FILE [--model FILE]..., up to 16; overlap and distance of every pair of parts. Optional request {"distance": 0.2,
  "tolerance": 0.05, "place": {"<model>": {"position": [x, y, z], "axis": "z", "angle": 90}}, "only"/"leaveOut": ["<part>" |
  ["<part>", "<part>"]], "touching"/"overlapping": [["<part>", "<part>"]], "holes": [{"id"?, "first": {"part", "position"
  | "face"}, "second": {...}, "tolerance"?}]}, in mm. A model is called by its file name without the ending (-2 when it comes
  again), a part <object>, or <model>.<object> with several models.
fea: --model FILE, request {"analysis": "static"|"thermal", "material": {name, source, youngsModulus, poissonRatio |
  thermalConductivity}, "supports"/"loads" (static) or "temperatures"/"heatFlux"/"convection" (thermal) with "faces":
  {plane, at} | {box} | {face, center, area}, "mesh": {size, order}, "refinement"?: 3, "probes"?, "limits"?}.
Each run writes <results-dir>/<run-id>/ with result.json and report.md; script and modify add candidate/<name>.FCStd,
its STEP, drawing.svg, views/ and, when the verdict passes, state.json for apply_candidate.
Exit codes: 0 completed (the verdict may fail), 2 refused, 3 failed (FreeCAD or the script failed or timed out, an input changed).
"""


class _Once(argparse.Action):
    def __call__(self, parser, namespace, values, option_string=None):  # type: ignore[no-untyped-def]
        if self.dest in ("models", "objects"):
            setattr(namespace, self.dest, [*(getattr(namespace, self.dest, None) or []), values])
            return
        if getattr(namespace, f"_seen_{self.dest}", False):
            parser.error(f"{option_string} was given more than once")
        setattr(namespace, f"_seen_{self.dest}", True)
        setattr(namespace, self.dest, values)


def _run_id(value: str) -> str:
    if not workspace.valid_run_id(value):
        raise argparse.ArgumentTypeError("use 1..64 letters, digits, '.', '_' or '-', starting and ending with a letter or digit")
    return value


def _model_name(value: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", value):
        raise argparse.ArgumentTypeError("use 1..64 letters, digits, '_' or '-', starting with a letter or digit")
    return value


def _seconds(value: str) -> float:
    try:
        seconds = float(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError("give seconds as a number") from error
    if not 5 <= seconds <= 1800:
        raise argparse.ArgumentTypeError("the time limit is 5..1800 s")
    return seconds


def parser() -> argparse.ArgumentParser:
    formatter = argparse.RawDescriptionHelpFormatter
    root = argparse.ArgumentParser(prog=TOOL, description="Mechanical models with FreeCAD: inspect, validate, script, modify, export, compare, measure clearance, analyse.",
                                     allow_abbrev=False, formatter_class=formatter, epilog=HELP)
    root.add_argument("--version", action="version", version=f"{TOOL} {VERSION}")
    commands = root.add_subparsers(dest="operation", metavar="operation", required=True)
    helps = {"inspect": "list a model's objects, shapes and parameters", "validate": "recompute a copy and report errors, invalid shapes and sketch conflicts",
             "modify": "change parameters on a copy and write a candidate",
             "script": "run your FreeCAD Python script on a new document or a copy of a model and write a candidate",
             "export": "export objects to STEP, STL, BREP or an SVG drawing", "compare": "compare two versions of a model",
             "clearance": "judge overlap, distance and aligned holes between the parts of one or several models",
             "freshness": "report whether the sources of an earlier run changed",
             "fea": "linear static or steady thermal finite element analysis with CalculiX over a mesh refinement study"}
    for name, text in helps.items():
        command = commands.add_parser(name, help=text, description=text, epilog=HELP, allow_abbrev=False, formatter_class=formatter)
        if name == "freshness":
            command.add_argument("--run", action=_Once, required=True, metavar="DIR")
            continue
        if name == "script":
            command.add_argument("--script", action=_Once, required=True, metavar="FILE")
            subject = command.add_mutually_exclusive_group(required=True)
            subject.add_argument("--new", action=_Once, type=_model_name, metavar="NAME")
            subject.add_argument("--model", dest="models", action=_Once, metavar="FILE")
            source = command.add_mutually_exclusive_group(required=False)
            source.add_argument("--json", action=_Once, metavar="TEXT")
            source.add_argument("--input", action=_Once, metavar="FILE")
        else:
            command.add_argument("--model", dest="models", action=_Once, required=True, metavar="FILE")
        if name in ("modify", "clearance", "fea"):
            source = command.add_mutually_exclusive_group(required=name != "clearance")
            source.add_argument("--json", action=_Once, metavar="TEXT")
            source.add_argument("--input", action=_Once, metavar="FILE")
        if name == "inspect":
            command.add_argument("--views", action="store_true", help="also write drawing.svg and views/ (SVG and PNG)")
        if name == "export":
            command.add_argument("--format", action=_Once, required=True, choices=("step", "stl", "brep", "svg"))
            command.add_argument("--object", dest="objects", action=_Once, metavar="NAME")
        command.add_argument("--run-id", action=_Once, type=_run_id, metavar="ID")
        command.add_argument("--results-dir", action=_Once, default=DEFAULT_RESULTS, metavar="DIR")
        command.add_argument("--time-limit", action=_Once, type=_seconds, default=300.0, metavar="SECONDS")
    return root
