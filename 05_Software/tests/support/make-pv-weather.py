# SPDX-FileCopyrightText: 2026 DDP Engineering
# SPDX-License-Identifier: LicenseRef-PolyForm-Noncommercial-1.0.0
"""Weather years and closed-form expectations for the photovoltaic-design tests - numpy only, independent of pvlib.

Writes into --out: overcast.csv (DNI 0, GHI = DHI following an approximate sun), clear.csv (a Haurwitz clear sky),
shifted.csv (overcast moved by 3 hours), naive.csv, repeated.csv, irregular.csv, site.epw (a typical year at the
site), pvgis.json (the overcast year as a PVGIS TMY), far.epw (the same year with the header 10 degrees north) and expected.json, the overcast closed form for the
reference arrays: POA (isotropic sky, albedo ground), SAPM cell temperature, PVWatts DC with losses and the PVWatts
inverter curve, summed over the intervals with data.
"""

import argparse
import json
import math
from pathlib import Path

import numpy as np

LAT, LON = 44.43, 26.10
YEAR = 2025


def sun_cos_zenith(times_utc: np.ndarray) -> np.ndarray:
    """Cosine of the solar zenith from Spencer's declination and equation of time (accurate to a few minutes)."""
    day = np.array([t.astype("datetime64[D]") for t in times_utc])
    doy = (day - day.astype("datetime64[Y]")).astype(int) + 1
    hours = (times_utc - day).astype("timedelta64[s]").astype(float) / 3600
    g = 2 * math.pi / 365 * (doy - 1 + (hours - 12) / 24)
    decl = (0.006918 - 0.399912 * np.cos(g) + 0.070257 * np.sin(g) - 0.006758 * np.cos(2 * g)
            + 0.000907 * np.sin(2 * g) - 0.002697 * np.cos(3 * g) + 0.00148 * np.sin(3 * g))
    eot = 229.18 * (0.000075 + 0.001868 * np.cos(g) - 0.032077 * np.sin(g) - 0.014615 * np.cos(2 * g)
                    - 0.040849 * np.sin(2 * g))
    solar_time = hours * 60 + eot + 4 * LON
    hour_angle = np.radians(solar_time / 4 - 180)
    lat = math.radians(LAT)
    return np.sin(lat) * np.sin(decl) + np.cos(lat) * np.cos(decl) * np.cos(hour_angle)


def year_starts() -> np.ndarray:
    start = np.datetime64(f"{YEAR}-01-01T00:00")
    return start + np.arange(8760) * np.timedelta64(60, "m")


def iso(times: np.ndarray, offset: str = "+00:00") -> list[str]:
    return [str(t.astype("datetime64[s]")) + offset for t in times]


def write_csv(path: Path, stamps: list[str], ghi, dni, dhi, temp, wind) -> None:
    lines = ["time,ghi,dni,dhi,temp_air,wind_speed"]
    for row in zip(stamps, ghi, dni, dhi, temp, wind):
        lines.append(",".join([row[0], *(f"{value:.3f}" for value in row[1:])]))
    path.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")


def temperature(times: np.ndarray) -> np.ndarray:
    day = (times - times.astype("datetime64[Y]")).astype("timedelta64[h]").astype(float) / 24
    hour = (times - times.astype("datetime64[D]")).astype("timedelta64[m]").astype(float) / 60
    return 12 - 14 * np.cos(2 * math.pi * (day - 15) / 365) + 5 * np.sin(2 * math.pi * (hour - 9) / 24)


def write_epw(path: Path, ghi, dni, dhi, temp, wind, latitude: float) -> None:
    """A minimal EPW: 8 header lines, 8760 rows labelled at the hour's end in local standard time (UTC+2)."""
    header = [
        f"LOCATION,Bucharest,-,ROU,VERA test,000000,{latitude:.2f},{LON:.2f},2.0,80.0",
        "DESIGN CONDITIONS,0", "TYPICAL/EXTREME PERIODS,0", "GROUND TEMPERATURES,0",
        "HOLIDAYS/DAYLIGHT SAVINGS,No,0,0,0", "COMMENTS 1,VERA test year", "COMMENTS 2,generated",
        "DATA PERIODS,1,1,Data,Sunday, 1/ 1,12/31",
    ]
    # Row i covers UTC [i-2, i-1) hours: local standard hour ending at (i % 24) + 1 is UTC two hours earlier.
    rows = []
    start = np.datetime64(f"{YEAR}-01-01T00:00")
    for i in range(8760):
        local_end = start + np.timedelta64(i + 1, "h")
        utc_index = (i - 2) % 8760  # the UTC interval this local hour covers
        stamp = local_end - np.timedelta64(1, "m")
        day = stamp.astype(object)
        hour = (i % 24) + 1
        fields = [YEAR, day.month, day.day, hour, 60, "?9?9?9?9E0?9?9?9?9?9?9?9?9?9?9?9?9?9?9?9*9*9?9?9?9",
                  f"{temp[utc_index]:.1f}", "0.0", "70", "101325", "0", "0", "300",
                  f"{ghi[utc_index]:.0f}", f"{dni[utc_index]:.0f}", f"{dhi[utc_index]:.0f}",
                  "0", "0", "0", "0", "180", f"{wind[utc_index]:.1f}", "5", "5", "20000", "77777", "9",
                  "999999999", "0", "0.1", "0", "88", "0.2", "0", "1"]
        rows.append(",".join(str(field) for field in fields))
    path.write_text("\n".join(header + rows) + "\n", encoding="utf-8", newline="\n")


def write_pvgis(path: Path, starts: np.ndarray, ghi, dni, dhi, temp, wind) -> None:
    """A PVGIS TMY JSON in the layout of the PVGIS API (v5.3): UTC stamps 'YYYYMMDD:HHMM', variables G(h), Gb(n),
    Gd(h), T2m, WS10m; the location under inputs."""
    rows = []
    for t, g, b, d, ta, w in zip(starts, ghi, dni, dhi, temp, wind):
        moment = t.astype("datetime64[m]").astype(object)
        rows.append({"time(UTC)": moment.strftime("%Y%m%d:%H%M"), "T2m": round(float(ta), 2), "RH": 70.0,
                     "G(h)": round(float(g), 2), "Gb(n)": round(float(b), 2), "Gd(h)": round(float(d), 2),
                     "IR(h)": 300.0, "WS10m": round(float(w), 2), "WD10m": 180.0, "SP": 101325.0})
    doc = {"inputs": {"location": {"latitude": LAT, "longitude": LON, "elevation": 80.0}, "meteo_data": {}},
           "outputs": {"months_selected": [{"month": m, "year": YEAR} for m in range(1, 13)], "tmy_hourly": rows},
           "meta": {"inputs": {"location": {}}, "outputs": {}}}
    path.write_text(json.dumps(doc), encoding="utf-8")


def pvwatts_ac(pdc: np.ndarray, pdc0: float, eta_nom: float) -> tuple[np.ndarray, np.ndarray]:
    """The PVWatts inverter (Dobos 2014): efficiency curve, clipped at pac0 = eta_nom * pdc0. Returns (ac, clipped)."""
    eta_ref = 0.9637
    zeta = np.where(pdc > 0, pdc / pdc0, 1.0)
    eta = eta_nom / eta_ref * (-0.0162 * zeta - 0.0059 / zeta + 0.9858)
    unclipped = np.where(pdc > 0, eta * pdc, 0.0)
    pac0 = eta_nom * pdc0
    ac = np.maximum(np.minimum(unclipped, pac0), 0.0)
    return ac, np.maximum(unclipped - pac0, 0.0)


def expected_overcast(ghi, temp, wind, arrays: list[dict]) -> dict:
    """Closed form for DNI 0: POA = DHI (1+cos b)/2 + GHI rho (1-cos b)/2; SAPM cell temperature; PVWatts DC and AC."""
    sapm = {"open_rack_glass_polymer": (-3.56, -0.075, 3.0), "close_mount_glass_glass": (-2.98, -0.0471, 1.0)}
    albedo = 0.2
    losses = 1 - (1 - 0.02) * (1 - 0.02)  # soiling 2 %, wiring 2 %
    out = {"arrays": {}, "inverterAcKwh": 0.0, "inverterDcKwh": 0.0}
    dc_total = np.zeros_like(ghi)
    for array in arrays:
        tilt = math.radians(array["tilt"])
        poa = ghi * (1 + math.cos(tilt)) / 2 + ghi * albedo * (1 - math.cos(tilt)) / 2
        a, b, dt = sapm[array["mounting"]]
        tcell = temp + poa * np.exp(a + b * wind) + poa / 1000 * dt
        pdc0 = array["pmax"] * array["modules"]
        dc = pdc0 * poa / 1000 * (1 + array["gamma"] / 100 * (tcell - 25)) * (1 - losses)
        dc_total += dc
        out["arrays"][array["id"]] = {"poaKwhM2": float(poa.sum() / 1000), "dcKwh": float(dc.sum() / 1000),
                                      "tcellMax": float(tcell[poa > 200].max()) if (poa > 200).any() else None}
    ac, clipped = pvwatts_ac(dc_total, 5000 / 0.965, 0.965)
    out["inverterDcKwh"] = float(dc_total.sum() / 1000)
    out["inverterAcKwh"] = float(ac.sum() / 1000)
    out["inverterClippedKwh"] = float(clipped.sum() / 1000)
    return out


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    out = Path(parser.parse_args().out)
    out.mkdir(parents=True, exist_ok=True)
    starts = year_starts()
    centers = starts + np.timedelta64(30, "m")
    cosz = sun_cos_zenith(centers)
    temp = temperature(centers)
    wind = 2 + np.cos(np.arange(8760) / 37.0)
    overcast = 400 * np.clip(cosz, 0, None)
    zero = np.zeros(8760)
    write_csv(out / "overcast.csv", iso(starts), overcast, zero, overcast, temp, wind)
    write_csv(out / "shifted.csv", iso(starts + np.timedelta64(3, "h")), overcast, zero, overcast, temp, wind)
    up = np.clip(cosz, 0.0, None)
    clear = np.where(up > 0.02, 1098 * up * np.exp(-0.057 / np.maximum(up, 0.02)), 0.0)
    diffuse = 0.15 * clear
    beam = np.where(up > 0.02, (clear - diffuse) / np.maximum(up, 0.02), 0.0)
    write_csv(out / "clear.csv", iso(starts), clear, beam, diffuse, temp, wind)
    naive = [stamp.replace("+00:00", "") for stamp in iso(starts[:48])]
    write_csv(out / "naive.csv", naive, overcast[:48], zero[:48], overcast[:48], temp[:48], wind[:48])
    repeated = iso(starts[:48])
    repeated[30] = repeated[29]
    write_csv(out / "repeated.csv", repeated, overcast[:48], zero[:48], overcast[:48], temp[:48], wind[:48])
    irregular = list(starts[:48])
    irregular[20] = irregular[20] - np.timedelta64(30, "m")
    write_csv(out / "irregular.csv", iso(np.array(irregular)), overcast[:48], zero[:48], overcast[:48], temp[:48],
              wind[:48])
    write_epw(out / "site.epw", clear, beam, diffuse, temp, wind, LAT)
    write_pvgis(out / "pvgis.json", starts, overcast, zero, overcast, temp, wind)
    write_epw(out / "far.epw", clear, beam, diffuse, temp, wind, LAT + 10)
    arrays = [
        {"id": "pva-south", "tilt": 30, "mounting": "open_rack_glass_polymer", "pmax": 450, "modules": 11,
         "gamma": -0.34},
        {"id": "pva-flat", "tilt": 10, "mounting": "close_mount_glass_glass", "pmax": 450, "modules": 4,
         "gamma": -0.34},
    ]
    expected: dict = {"overcast": expected_overcast(overcast, temp, wind, arrays)}
    # The gap case: two daylight hours of 1 June and one temperature value removed (see the test).
    june = int((np.datetime64(f"{YEAR}-06-01T10:00") - starts[0]).astype("timedelta64[h]").astype(int))
    expected["gapRows"] = [june, june + 1]
    expected["blankTempRow"] = june + 48
    keep = np.ones(8760, dtype=bool)
    keep[[june, june + 1, june + 48]] = False
    expected["overcastGaps"] = expected_overcast(overcast[keep], temp[keep], wind[keep], arrays)
    (out / "expected.json").write_text(json.dumps(expected, indent=1), encoding="utf-8", newline="\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
