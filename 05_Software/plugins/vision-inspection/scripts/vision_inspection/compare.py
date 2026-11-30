"""Two dataset runs over the same images: where the verdicts differ, and how the rates moved (spec §4)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from . import report, stats
from .errors import Refused
from .result import Result
from .workspace import PathRefused, confined


def _run(cwd: Path, spelled: Path, raw: str, option: str) -> dict[str, Any]:
    try:
        folder = confined(cwd, raw, option, spelled)
    except PathRefused as error:
        raise Refused("request", str(error)) from error
    try:
        document = json.loads((folder / "result.json").read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError) as error:
        raise Refused("request", f"{option} '{raw[:120]}' holds no readable result.json.") from error
    if not (isinstance(document, dict) and document.get("format") == 1 and document.get("kind") == "inspection-result"
            and document.get("operation") == "evaluate-dataset" and isinstance(document.get("images"), list)):
        raise Refused("request", f"{option} '{raw[:120]}' is not an evaluate-dataset run.")
    return document


def compare(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    a, b = _run(cwd, spelled, args.a, "--a"), _run(cwd, spelled, args.b, "--b")
    rows_a = {row["sha256"]: row for row in a["images"]}
    rows_b = {row["sha256"]: row for row in b["images"]}
    common = [sha for sha in rows_a if sha in rows_b]
    if not common:
        raise Refused("request", "The two runs evaluated no image in common.")
    result = Result("compare", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    result["inputs"] = {"a": {"path": args.a, "runId": a.get("runId"), "recipe": a["inputs"].get("recipe")},
                        "b": {"path": args.b, "runId": b.get("runId"), "recipe": b["inputs"].get("recipe")}}
    result["common"] = len(common)
    result["onlyA"] = len(rows_a) - len(common)
    result["onlyB"] = len(rows_b) - len(common)
    result["images"] = [{"file": rows_a[sha]["file"], "sha256": sha, "label": rows_a[sha]["label"],
                         "split": rows_a[sha]["split"], "a": rows_a[sha]["verdict"], "b": rows_b[sha]["verdict"]}
                        for sha in common]
    result["disagreements"] = [{"file": rows_a[sha]["file"], "sha256": sha, "label": rows_a[sha]["label"],
                                "split": rows_a[sha]["split"], "a": rows_a[sha]["verdict"], "b": rows_b[sha]["verdict"]}
                               for sha in common if rows_a[sha]["verdict"] != rows_b[sha]["verdict"]]
    deltas = {}
    for split in ("tune", "test"):
        shas = [sha for sha in common if rows_a[sha]["split"] == split]
        if not shas:
            continue
        ma = stats.metrics([rows_a[sha] for sha in shas])
        mb = stats.metrics([rows_b[sha] for sha in shas])

        def delta(x: Any, y: Any) -> float | None:
            return None if x is None or y is None else round(y - x, 6)

        deltas[split] = {
            "n": len(shas), "a": ma, "b": mb,
            "falseAccept": delta(ma["falseAccept"]["rate"], mb["falseAccept"]["rate"]),
            "falseReject": delta(ma["falseReject"]["rate"], mb["falseReject"]["rate"]),
            "unknownGood": delta(ma["unknownRate"]["good"]["rate"], mb["unknownRate"]["good"]["rate"]),
            "unknownDefect": delta(ma["unknownRate"]["defect"]["rate"], mb["unknownRate"]["defect"]["rate"]),
        }
    result["deltas"] = deltas
    if result["onlyA"] or result["onlyB"]:
        result.note("partial-overlap", f"Only the {len(common)} images both runs evaluated are compared.")
    return result.finish(report.compare)
