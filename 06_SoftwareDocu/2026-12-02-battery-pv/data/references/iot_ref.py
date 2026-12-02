import os, json, time
os.environ["PYBAMM_DISABLE_TELEMETRY"] = "true"
import pybamm
pybamm.set_logging_level("CRITICAL")
def values():
    v = pybamm.ParameterValues("ORegan2022")
    v.update({"Open-circuit voltage at 0% SOC [V]": 2.5, "Lower voltage cut-off [V]": 2.5,
              "Open-circuit voltage at 100% SOC [V]": 4.2, "Upper voltage cut-off [V]": 4.2,
              "Ambient temperature [K]": 298.15, "Initial temperature [K]": 298.15})
    return v
avg = (18*0.12 + 2*1.2 + 580*50e-6) / 600
out = {"avg_mA": avg*1000}
for model in ("DFN", "SPMe"):
    t0 = time.time()
    sim = pybamm.Simulation(getattr(pybamm.lithium_ion, model)(options={"thermal": "lumped"}), parameter_values=values(),
        experiment=pybamm.Experiment([pybamm.step.current(avg, duration=3_000_000, termination="< 3.0 V")], period="600 seconds"))
    s = sim.solve(initial_soc=1.0)
    out[model] = {"hours": float(s["Time [s]"].entries[-1]/3600), "Ah": float(s["Discharge capacity [A.h]"].entries[-1]), "solve_s": time.time()-t0}
# one duty cycle starting at the SOC where avg run ends minus one cycle: start from the end SOC of the DFN run + small
end_ah = out["DFN"]["Ah"]
for soc_pt in (0.10, 0.06):
    sim = pybamm.Simulation(pybamm.lithium_ion.DFN(options={"thermal": "lumped"}), parameter_values=values(),
        experiment=pybamm.Experiment([pybamm.step.current(50e-6, duration=580), pybamm.step.current(0.12, duration=18), pybamm.step.current(1.2, duration=2)], period="0.1 seconds"))
    s = sim.solve(initial_soc=soc_pt)
    v = s["Voltage [V]"].entries
    out[f"cycle_at_soc_{soc_pt}"] = {"v_rest_end": float(v[0]), "v_min": float(v.min())}
print(json.dumps(out, indent=1))
