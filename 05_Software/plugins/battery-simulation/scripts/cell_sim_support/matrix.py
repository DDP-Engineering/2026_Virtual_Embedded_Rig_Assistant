"""The proven matrix (spec REQ-DATA-d91d48ca "Matrix"): models, thermal options and parameter sets with their cell,
citation, voltage window and declared domain. It ships as matrix.json beside plugin.yaml."""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

FILE = Path(__file__).resolve().parents[2] / "matrix.json"


@cache
def matrix() -> dict[str, Any]:
    return json.loads(FILE.read_text(encoding="utf-8"))


def parameter_set(ident: str) -> dict[str, Any] | None:
    return next((entry for entry in matrix()["sets"] if entry["id"] == ident), None)


def citation_text(entry: dict[str, Any]) -> str:
    cite = entry["citation"]
    return f"doi:{cite['doi']} - {cite['authors']}, {cite['title']}, {cite['journal']} ({cite['year']})"


def scope_statement(entry: dict[str, Any]) -> str:
    cell = entry["cell"]
    return (f"Parameter set {entry['id']} models the {cell['manufacturer']} {cell['model']} ({cell['chemistry']}, "
            f"{cell['capacityAh']:g} Ah) of its citation; it is not a model of any other cell of the same chemistry.")
