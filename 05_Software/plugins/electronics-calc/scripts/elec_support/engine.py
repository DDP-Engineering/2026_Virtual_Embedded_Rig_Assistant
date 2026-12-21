from __future__ import annotations

from typing import Any, Callable

from . import battery, converter, electrical, i2c, losses, thermal, tolerance
from .contract import NOT_FINITE, Reader, Result, refuse

MODELS: dict[str, dict[str, Callable[[Reader, Result], None]]] = {
    **electrical.MODELS,
    **losses.MODELS,
    **thermal.MODELS,
    **converter.MODELS,
    **i2c.MODELS,
    **battery.MODELS,
}
MODEL_OPERATIONS = tuple(MODELS)
OPERATIONS = (*MODEL_OPERATIONS, "tolerance")


def run_model(operation: str, document: dict[str, Any], record: bool = True) -> Result:
    reader = Reader(document, record=record)
    model = reader.choice("model", MODELS[operation])
    reader.check()
    assert model is not None
    result = Result(operation, model)
    try:
        MODELS[operation][model](reader, result)
    except ArithmeticError as error:
        raise refuse("domain", "", NOT_FINITE) from error
    result.inputs = reader.inputs
    return result


def run_operation(operation: str, document: dict[str, Any]) -> Result:
    if operation != "tolerance":
        return run_model(operation, document)
    try:
        return tolerance.run(document, MODEL_OPERATIONS, run_model)
    except ArithmeticError as error:
        raise refuse("domain", "", NOT_FINITE) from error
