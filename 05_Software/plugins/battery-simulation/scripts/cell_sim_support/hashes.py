"""Identity hashes of a run (spec REQ-DATA-d91d48ca "Engine"): the model, the resolved parameter values and the profile.
The profile hash comes from profile.resolve; this module hashes the model and the parameters."""

from __future__ import annotations

import hashlib
import json
from typing import Any


def _digest(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def model_hash(model: str, thermal: str, version: str) -> str:
    return _digest({"model": model, "thermal": thermal, "pybamm": version})


def parameter_hash(values: Any) -> str:
    """Sorted resolved parameters: numbers as their repr, functions and data by their name."""
    canonical: dict[str, str] = {}
    for name in sorted(values.keys()):
        value = values[name]
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            canonical[name] = getattr(value, "__name__", None) or type(value).__name__
        else:
            canonical[name] = repr(float(value))
    return _digest(canonical)
