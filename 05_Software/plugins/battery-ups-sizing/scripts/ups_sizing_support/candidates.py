"""Candidate sizing on one UPS (spec REQ-DATA-1f9962ef "size-candidates"): the series count from the DC bus, the
strings the requirement needs, the criteria at those strings, an outcome and a ranking."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from . import constraints, engine
from .profile import Resolved
from .project import Battery, Project, Ups

RANK = {"eligible": 0, "conditional": 1, "eliminated": 2}


@dataclass
class Candidate:
    battery: Battery
    estimate: engine.Estimate
    criteria: list[dict[str, Any]]
    outcome: str
    reason: str
    strings_known: bool

    @property
    def blocks(self) -> int:
        return self.estimate.blocks_per_string * self.estimate.strings


def size(project: Project, ups: Ups, batteries: list[Battery], steps: list[Resolved],
         max_strings: int) -> list[Candidate]:
    found: list[Candidate] = []
    for battery in batteries:
        ns, ratio = constraints.series_count(ups, battery)
        blocks = ns if ns is not None else max(1, round(ratio or 1))
        probe = engine.estimate(project, ups, battery, blocks, 1, steps, subject=battery.id, autonomy=False)
        strings = probe.strings_required
        result = engine.estimate(project, ups, battery, blocks, strings or 1, steps, subject=battery.id)
        verdict = engine.autonomy_verdict(result, project.required)
        criteria = constraints.evaluate(project, ups, battery, result, steps, max_strings=max_strings,
                                        include_autonomy=True, autonomy=verdict)
        if ns is None:  # the DC bus is not a whole number of these blocks: no string fits it
            for entry in criteria:
                if entry["id"] == "series-voltage":
                    entry["verdict"] = "fail"
                    entry["note"] = (f"{ups.dc_nominal:g} V / {battery.nominal_voltage:g} V = {ratio:.4g} blocks is "
                                     "not a whole number of blocks.")
        failed = next((entry for entry in criteria if entry["verdict"] == "fail"), None)
        if failed:
            outcome, reason = "eliminated", f"{failed['id']}: {failed['note']}"
        elif result.conditional or strings is None or probe.sized_to_horizon or verdict[0] != "pass":
            causes = list(result.causes[:3])
            if probe.sized_to_horizon:
                causes.append("the requirement lies beyond the tabulated durations; strings sized for the longest one")
            if strings is None:
                causes.append("the required strings are unknown")
            outcome, reason = "conditional", "; ".join(causes) or verdict[1]
        else:
            outcome, reason = "eligible", "Every evaluated criterion passes."
        found.append(Candidate(battery, result, criteria, outcome, reason, strings is not None))
    found.sort(key=lambda item: (RANK[item.outcome], item.blocks if item.strings_known else math.inf,
                                 item.estimate.installed_energy if item.estimate.installed_energy is not None
                                 else math.inf, item.battery.id))
    return found
