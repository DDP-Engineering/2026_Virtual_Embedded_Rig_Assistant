from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from .loads import Load
from .project import Project


@dataclass
class Resolved:
    start: float
    duration: float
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
    return sum(duration * level for duration, level in segments(steps, tau, value)) / 60
