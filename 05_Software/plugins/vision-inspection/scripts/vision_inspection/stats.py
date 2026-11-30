"""Error rates of a labelled image set (spec REQ-DATA-945323e2 section 4).

Positive is defect. A false accept is a defect judged pass, a false reject a good part judged fail; unknown is its own
column and never an accept. Each rate carries its Wilson score 95 % interval, which stays honest for small samples
and for zero counts (0 false accepts in 10 defects is still up to about 28 %).
"""

from __future__ import annotations

import math
from typing import Any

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
