"""PyBaMM driven directly, without the battery-simulation helper: the reference the tests compare the helper with.

Usage: pybamm-reference.py <request.json>; prints one JSON line.
Request: {"model": "DFN", "thermal": "isothermal", "set": "Chen2020", "ambientC": 25, "soc": 1.0,
          "steps": [["current"|"power", value, seconds]] or "drive": {"t": [...], "current": [...]},
          "voltageMin": 2.5, "overrides": {name: value}, "period": 10, "series": false}
Result: {"capacity": Ah, "end_s": s, "min_v": V, "termination": text, and with series t, current, voltage}.
"""

import json
import os
import sys
from pathlib import Path

os.environ["PYBAMM_DISABLE_TELEMETRY"] = "true"
import numpy as np  # noqa: E402
import pybamm  # noqa: E402


def main() -> None:
    request = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    model = getattr(pybamm.lithium_ion, request["model"])(options={"thermal": request["thermal"]})
    values = pybamm.ParameterValues(request["set"])
    values.update(request.get("overrides", {}))
    kelvin = request["ambientC"] + 273.15
    values.update({"Ambient temperature [K]": kelvin, "Initial temperature [K]": kelvin})
    stop = f"< {request.get('voltageMin', values['Lower voltage cut-off [V]'])} V"
    if "drive" in request:
        data = np.column_stack([request["drive"]["t"], request["drive"]["current"]])
        steps = [pybamm.step.current(data, termination=stop)]
    else:
        steps = [getattr(pybamm.step, mode)(value, duration=seconds, termination=stop)
                 for mode, value, seconds in request["steps"]]
    experiment = pybamm.Experiment(steps, period=f"{request.get('period', 10)} seconds")
    solution = pybamm.Simulation(model, parameter_values=values, experiment=experiment).solve(
        initial_soc=request["soc"])
    out = {"capacity": float(solution["Discharge capacity [A.h]"].entries[-1]),
           "end_s": float(solution["Time [s]"].entries[-1]),
           "min_v": float(solution["Voltage [V]"].entries.min()), "termination": solution.termination}
    if request.get("series"):
        out |= {"t": solution["Time [s]"].entries.tolist(), "current": solution["Current [A]"].entries.tolist(),
                "voltage": solution["Voltage [V]"].entries.tolist()}
    print(json.dumps(out))


if __name__ == "__main__":
    main()
