"""compare: two dataset runs of the vision plugins over the same images (a byte-identical copy in vision-inspection
and edge-inference): which verdicts differ and how the rates moved."""

from __future__ import annotations

import argparse
from pathlib import Path

from . import report
from .labelled import comparison, dataset_run
from .result import Result


def compare(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    a, b = dataset_run(cwd, spelled, args.a, "--a"), dataset_run(cwd, spelled, args.b, "--b")
    found = comparison(a, b)
    result = Result("compare", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    result["inputs"] = {"a": {"path": args.a, **found.pop("a")}, "b": {"path": args.b, **found.pop("b")}}
    for key, value in found.items():
        result[key] = value
    if result["onlyA"] or result["onlyB"]:
        result.note("partial-overlap", f"Only the {result['common']} images both runs evaluated are compared.")
    return result.finish(report.compare)
