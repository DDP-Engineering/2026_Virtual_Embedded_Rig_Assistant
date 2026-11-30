"""vision-inspect: the operations of the vision-inspection plugin (spec REQ-DATA-945323e2 section 1)."""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

from . import VERSION
from .errors import Problem, Refused
from .result import emit, refusal
from .workspace import entered_directory

USAGE = """vision-inspect <operation> [options]

  validate-recipe --recipe <file>                      check a recipe and its files; writes nothing
  evaluate-image --recipe <file> --image <file>        measurements, verdict per criterion, overlay
  evaluate-dataset --recipe <file> --dataset <file> [--split tune|test|all]
                                                       verdicts, confusion matrix, false accept/reject with 95 % intervals
  compare --a <run folder> --b <run folder>            two dataset runs: verdicts that differ, rate differences
  common: [--results-dir <dir>] [--run-id <id>] for operations that write

A recipe is JSON (kind inspection-recipe): ROIs in image pixels and criteria from a closed list of measures (area,
count, diameter, angle, position, distance, mean) with one rule each. Unknown is never a pass. Offline only: no camera,
network or other program. Exit codes: 0 completed (evaluate-image: pass), 1 evaluate-image fail, 2 refused,
3 incomplete or unknown, 4 error."""

OPERATIONS = ("validate-recipe", "evaluate-image", "evaluate-dataset", "compare")


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused("request", message)


def _parser() -> argparse.ArgumentParser:
    parser = _Parser(prog="vision-inspect", allow_abbrev=False, add_help=False)
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=_Parser)
    ops = {name: sub.add_parser(name, allow_abbrev=False, add_help=False) for name in OPERATIONS}
    for name in ("validate-recipe", "evaluate-image", "evaluate-dataset"):
        ops[name].add_argument("--recipe", required=True)
    ops["evaluate-image"].add_argument("--image", required=True)
    ops["evaluate-dataset"].add_argument("--dataset", required=True)
    ops["evaluate-dataset"].add_argument("--split", choices=["tune", "test", "all"], default="all")
    ops["compare"].add_argument("--a", required=True)
    ops["compare"].add_argument("--b", required=True)
    for name in ("evaluate-image", "evaluate-dataset", "compare"):
        ops[name].add_argument("--results-dir")
        ops[name].add_argument("--run-id")
    return parser


def validate_recipe(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from . import recipe

    loaded = recipe.load(cwd, spelled, args.recipe)
    print(json.dumps({"format": 1, "kind": "recipe-check", "status": "completed", "problems": [],
                      "recipe": {"name": loaded.name, "units": loaded.units, "sha256": loaded.sha256,
                                 "rois": len(loaded.rois), "criteria": [c.id for c in loaded.criteria],
                                 "space": loaded.space.source, "calibration": loaded.inputs.get("calibration")}},
                     ensure_ascii=False), flush=True)
    return 0


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv in (["--version"], ["-V"]):
        print(f"vision-inspection {VERSION}")
        return 0
    if not argv or argv[0] in ("--help", "-h") or (len(argv) == 2 and argv[0] in OPERATIONS and argv[1] in ("--help", "-h")):
        print(f"Usage: {USAGE}")
        return 0
    if argv[0] not in OPERATIONS:
        return refusal(Refused("request", f"{argv[0][:40]!r} is not an operation of vision-inspect."))
    try:
        args = _parser().parse_args(argv)
        for name, value in vars(args).items():
            if isinstance(value, float) and not math.isfinite(value):
                raise Refused("request", f"--{name.replace('_', '-')} must be a finite number.")
        spelled = entered_directory()
        cwd = Path(spelled).resolve()
        if args.operation == "validate-recipe":
            return validate_recipe(args, cwd, spelled)
        if args.operation == "evaluate-image":
            from .evaluate import evaluate_image

            return evaluate_image(args, cwd, spelled)
        if args.operation == "evaluate-dataset":
            from .dataset import evaluate_dataset

            return evaluate_dataset(args, cwd, spelled)
        from .compare import compare

        return compare(args, cwd, spelled)
    except Refused as error:
        return refusal(error)
    except Problem as problem:
        return _unexpected(problem.code, problem.message)
    except Exception as error:  # noqa: BLE001 - never a traceback without a result: exit 4
        return _unexpected("error", f"{type(error).__name__}: {error}")


def _unexpected(code: str, message: str) -> int:
    from . import result as results

    run = results.CURRENT
    if run is not None and not run.finished and run.folder is not None:
        run.problem(code, message, "error")
        return run.finish()
    emit({"format": 1, "kind": "inspection-result", "status": "error", "problems": [{"code": code, "message": message[:400]}]})
    return 4
