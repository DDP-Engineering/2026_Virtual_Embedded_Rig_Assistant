"""The load profile as steps of known (or unknown) active and apparent power; the last step holds until the battery is
exhausted (spec REQ-DATA-1f9962ef "Sizing project file", Step)."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from .loads import Load
from .project import Project


@dataclass
class Resolved:
    start: float  # min
    duration: float  # min
    watts: float | None
    va: float | None
    label: str


def resolve(project: Project, loads: dict[str, Load]) -> list[Resolved]:
    steps: list[Resolved] = []
    start = 0.0
    for step in project.steps:
        members = [loads[ident] for ident in step.loads]
        watts: float | None = None
        if all(member.watts is not None for member in members):
            watts = sum(member.watts or 0.0 for member in members) + (step.power or 0.0)
        explicit_va = step.apparent_power if step.apparent_power is not None else (0.0 if not step.power else None)
        va: float | None = None
        if explicit_va is not None and all(member.va is not None for member in members):
            va = sum(member.va or 0.0 for member in members) + explicit_va
        steps.append(Resolved(start, step.duration, watts, va, step.label))
        start += step.duration
    return steps


def known(steps: list[Resolved]) -> bool:
    return all(step.watts is not None for step in steps)


def segments(steps: list[Resolved], tau: float, value: Callable[[float], float]) -> list[tuple[float, float]]:
    """(duration, value(watts)) of the profile cut at `tau` minutes, the last step extended when `tau` lies beyond."""
    out: list[tuple[float, float]] = []
    for index, step in enumerate(steps):
        if step.start >= tau:
            break
        last = index == len(steps) - 1
        end = tau if last else min(step.start + step.duration, tau)
        if end > step.start:
            out.append((end - step.start, value(step.watts or 0.0)))
    return out


def energy(steps: list[Resolved], tau: float, value: Callable[[float], float]) -> float:
    """Wh of value(watts) over the first `tau` minutes."""
    return sum(duration * level for duration, level in segments(steps, tau, value)) / 60
