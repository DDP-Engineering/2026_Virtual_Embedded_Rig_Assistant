"""Labelled image sets, their error rates and the comparison of two runs - shared by the vision plugins.

A byte-identical copy lives in vision-inspection and edge-inference (a test compares them). A dataset file lists images
labelled good or defect in a tune or a test split (spec REQ-DATA-945323e2 section 3). Positive is defect: a false
accept is a defect judged pass, a false reject a good part judged fail; unknown is its own column and never an accept.
Each rate carries its Wilson score 95 % interval, which stays honest for small samples and zero counts. A run that
evaluates the test split notes `test-reused` when the results folder holds a completed run of the same test images
with another method (recipe or model) of the same kind: its test numbers no longer come from images unseen while tuning.
"""

from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any

from . import images as imageset
from .errors import Refused
from .workspace import PathRefused, confined, regular_file

LIMIT_IMAGES = 2000
LIMIT_BYTES = 4 * 1024 * 1024
# The dataset runs of the vision plugins: (kind, operation).
DATASET_RUNS = {("inspection-result", "evaluate-dataset"), ("inference-result", "infer-dataset")}
RATES_NOTE = ("False accept: defect judged pass; false reject: good judged fail; unknown is never an accept. "
              "Intervals: Wilson 95 %. A classifier's confidence is not a measurement uncertainty.")


def _invalid(message: str) -> Refused:
    return Refused("dataset-invalid", message)


def load(cwd: Path, spelled: Path, raw: str) -> tuple[list[dict[str, Any]], imageset.ImageSet, str]:
    """The entries (with resolved item), the image set and the dataset file's SHA-256."""
    try:
        path = regular_file(cwd, raw, "--dataset", spelled)
    except PathRefused as error:
        raise Refused("request", str(error)) from error
    data = path.read_bytes()[: LIMIT_BYTES + 1]
    if len(data) > LIMIT_BYTES:
        raise _invalid("The dataset is larger than 4 MiB.")
    try:
        document = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as error:
        raise _invalid(f"The dataset is not valid UTF-8 JSON: {error}") from error
    if not (isinstance(document, dict) and document.get("format") == 1 and document.get("kind") == "inspection-dataset"
            and set(document) <= {"format", "kind", "images", "note"}):
        raise _invalid("The dataset needs format 1, kind inspection-dataset and an images list, nothing else.")
    listed = document.get("images")
    if not (isinstance(listed, list) and 1 <= len(listed) <= LIMIT_IMAGES):
        raise _invalid(f"The dataset lists 1-{LIMIT_IMAGES} images.")
    entries, items, seen, contents = [], [], set(), {}
    for index, entry in enumerate(listed):
        where = f"images[{index}]"
        if not (isinstance(entry, dict) and set(entry) <= {"file", "label", "defect", "split", "note"}
                and isinstance(entry.get("file"), str)):
            raise _invalid(f"{where} needs file, label and split, and no other field.")
        if entry.get("label") not in ("good", "defect"):
            raise _invalid(f"{where} ({entry['file'][:80]}) has label {str(entry.get('label'))[:20]!r}; use good or defect.")
        if entry.get("split") not in ("tune", "test"):
            raise _invalid(f"{where} ({entry['file'][:80]}) has split {str(entry.get('split'))[:20]!r}; use tune or test.")
        raw_file = entry["file"] if Path(entry["file"]).is_absolute() else str(Path(raw).parent / entry["file"])
        try:
            file = regular_file(cwd, raw_file, f"--dataset {where}", spelled)
        except PathRefused as error:
            raise _invalid(f"{where}: {error}") from error
        key = str(file).casefold()
        if key in seen:
            raise _invalid(f"{where} names {entry['file'][:80]} a second time.")
        seen.add(key)
        if file.stat().st_size > imageset.MAX_BYTES:
            raise _invalid(f"{where} ({entry['file'][:80]}) is larger than 64 MiB.")
        item = imageset.Item(entry["file"], file, hashlib.sha256(file.read_bytes()).hexdigest())
        if item.sha256 in contents:
            raise _invalid(f"{where} ({entry['file'][:80]}) is the same image as {contents[item.sha256][:80]}: one "
                           "image counted twice, or in both splits, would bias the rates.")
        contents[item.sha256] = entry["file"]
        items.append(item)
        entries.append({**{k: entry[k] for k in ("file", "label", "split") }, **(
            {"defect": entry["defect"]} if isinstance(entry.get("defect"), str) else {}), "_item": item})
    return entries, imageset.ImageSet("dataset", path.parent, raw, items), hashlib.sha256(data).hexdigest()


def test_set(entries: list[dict[str, Any]]) -> str | None:
    hashes = sorted(entry["_item"].sha256 for entry in entries if entry["split"] == "test")
    return hashlib.sha256("\n".join(hashes).encode()).hexdigest() if hashes else None


def chosen(entries: list[dict[str, Any]], split: str) -> list[dict[str, Any]]:
    picked = [entry for entry in entries if split == "all" or entry["split"] == split]
    if not picked:
        raise _invalid(f"The dataset has no image in split {split}.")
    return picked


def earlier_test_runs(base: Path, own: str, test: str, kind: str, method: str) -> list[str]:
    """Run ids of completed dataset runs in `base` on the same test images with another method of the same kind."""
    found = []
    for path in sorted(base.glob("*/result.json")):
        if path.parent.name == own:
            continue
        try:
            document = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, ValueError):
            continue
        inputs = document.get("inputs") if isinstance(document, dict) else None
        if (isinstance(inputs, dict) and (document.get("kind"), document.get("operation")) in DATASET_RUNS
                and document.get("status") == "completed" and inputs.get("testSet") == test
                and inputs.get("split") in ("test", "all") and inputs.get("methodKind") == kind
                and inputs.get("methodSha256") != method):
            found.append(str(document.get("runId")))
    return found


def conclude(result: Any, rows: list[dict[str, Any]], test: str | None, kind: str, method: str) -> None:
    """Metrics per split, the test-reuse note and the rates note of a dataset run."""
    result["images"] = rows
    result["metrics"] = {split: metrics([r for r in rows if r["split"] == split])
                         for split in ("tune", "test") if any(r["split"] == split for r in rows)}
    if test is not None and result.folder is not None:
        reused = earlier_test_runs(result.folder.parent, str(result["runId"]), test, kind, method)
        if reused:
            result.note("test-reused", f"The test images were already evaluated with another {kind} in run(s) "
                                       f"{', '.join(reused[:10])}: these test metrics no longer come from images unseen "
                                       "while tuning.")
    result.note("rates", RATES_NOTE)


Z95 = 1.959963984540054


def wilson(count: int, total: int) -> list[float] | None:
    if total == 0:
        return None
    p = count / total
    denominator = 1 + Z95 ** 2 / total
    centre = (p + Z95 ** 2 / (2 * total)) / denominator
    half = Z95 * math.sqrt(p * (1 - p) / total + Z95 ** 2 / (4 * total ** 2)) / denominator
    return [round(max(0.0, centre - half), 6), round(min(1.0, centre + half), 6)]


def rate(count: int, total: int) -> dict[str, Any]:
    return {"count": count, "of": total, "rate": round(count / total, 6) if total else None,
            "ci95": wilson(count, total)}


def metrics(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Confusion and rates over rows `{label, verdict}`."""
    confusion = {label: {"pass": 0, "fail": 0, "unknown": 0} for label in ("good", "defect")}
    for row in rows:
        confusion[row["label"]][row["verdict"]] += 1
    goods = sum(confusion["good"].values())
    defects = sum(confusion["defect"].values())
    return {
        "n": len(rows),
        "confusion": confusion,
        "falseAccept": rate(confusion["defect"]["pass"], defects),
        "falseReject": rate(confusion["good"]["fail"], goods),
        "unknownRate": {"good": rate(confusion["good"]["unknown"], goods),
                        "defect": rate(confusion["defect"]["unknown"], defects)},
    }


def dataset_run(cwd: Path, spelled: Path, raw: str, option: str) -> dict[str, Any]:
    """The result.json of a dataset run of either vision plugin."""
    try:
        folder = confined(cwd, raw, option, spelled)
    except PathRefused as error:
        raise Refused("request", str(error)) from error
    try:
        document = json.loads((folder / "result.json").read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError) as error:
        raise Refused("request", f"{option} '{raw[:120]}' holds no readable result.json.") from error
    if not (isinstance(document, dict) and document.get("format") == 1
            and (document.get("kind"), document.get("operation")) in DATASET_RUNS
            and isinstance(document.get("images"), list)):
        raise Refused("request", f"{option} '{raw[:120]}' is not an evaluate-dataset or infer-dataset run.")
    return document


def comparison(a: dict[str, Any], b: dict[str, Any]) -> dict[str, Any]:
    """Common images with both verdicts, the differing ones and the rate differences per split."""
    rows_a = {row["sha256"]: row for row in a["images"]}
    rows_b = {row["sha256"]: row for row in b["images"]}
    common = [sha for sha in rows_a if sha in rows_b]
    if not common:
        raise Refused("request", "The two runs evaluated no image in common.")
    images = [{"file": rows_a[sha]["file"], "sha256": sha, "label": rows_a[sha]["label"], "split": rows_a[sha]["split"],
               "a": rows_a[sha]["verdict"], "b": rows_b[sha]["verdict"]} for sha in common]

    def delta(x: Any, y: Any) -> float | None:
        return None if x is None or y is None else round(y - x, 6)

    deltas = {}
    for split in ("tune", "test"):
        shas = [sha for sha in common if rows_a[sha]["split"] == split]
        if not shas:
            continue
        ma = metrics([rows_a[sha] for sha in shas])
        mb = metrics([rows_b[sha] for sha in shas])
        deltas[split] = {
            "n": len(shas), "a": ma, "b": mb,
            "falseAccept": delta(ma["falseAccept"]["rate"], mb["falseAccept"]["rate"]),
            "falseReject": delta(ma["falseReject"]["rate"], mb["falseReject"]["rate"]),
            "unknownGood": delta(ma["unknownRate"]["good"]["rate"], mb["unknownRate"]["good"]["rate"]),
            "unknownDefect": delta(ma["unknownRate"]["defect"]["rate"], mb["unknownRate"]["defect"]["rate"]),
        }

    def side(document: dict[str, Any]) -> dict[str, Any]:
        inputs = document.get("inputs", {})
        return {"runId": document.get("runId"), "kind": document.get("kind"), "methodKind": inputs.get("methodKind"),
                "methodSha256": inputs.get("methodSha256")}

    return {"a": side(a), "b": side(b), "common": len(common), "onlyA": len(rows_a) - len(common),
            "onlyB": len(rows_b) - len(common), "images": images,
            "disagreements": [row for row in images if row["a"] != row["b"]], "deltas": deltas}
