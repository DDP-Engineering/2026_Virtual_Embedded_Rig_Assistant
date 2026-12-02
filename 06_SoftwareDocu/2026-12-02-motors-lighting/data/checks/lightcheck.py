"""Independent lighting check: point-by-point direct illuminance plus a 3-surface radiosity (plane, walls, ceiling).

Usage: python lightcheck.py '<json>' with keys L W H plane border mf refl [c w f] lum [[x,y,z],...] kind (lambert|cos2)
flux and optionally spacing (else the EN 12464-1 grid p = 0.2 x 5^log10 d).
"""
import json
import math
import sys

a = json.loads(sys.argv[1])
L, W, H = a["L"], a["W"], a["H"]
hp, border, mf = a["plane"], a["border"], a["mf"]
rc, rw, rf = a["refl"]
lums = a["lum"]
flux = a["flux"]
kind = a["kind"]
i0 = flux / math.pi if kind == "lambert" else 3 * flux / (2 * math.pi)


def intensity(g):
    if g >= math.pi / 2:
        return 0.0
    c = math.cos(g)
    return i0 * (c if kind == "lambert" else c * c)


def e_point(x, y, z):
    e = 0.0
    for lx, ly, lz in lums:
        dz = lz - z
        if dz <= 0:
            continue
        r2 = (x - lx) ** 2 + (y - ly) ** 2 + dz * dz
        r = math.sqrt(r2)
        g = math.acos(dz / r)
        e += intensity(g) * (dz / r) / r2
    return e * mf


# EN 12464-1 grid on the task area
d = max(L - 2 * border, W - 2 * border)
p = 0.2 * 5 ** math.log10(d) if a.get("spacing") is None else a["spacing"]
nx = math.ceil((L - 2 * border) / p)
ny = math.ceil((W - 2 * border) / p)
dx = (L - 2 * border) / nx
dy = (W - 2 * border) / ny
pts = [e_point(border + (i + 0.5) * dx, border + (j + 0.5) * dy, hp) for i in range(nx) for j in range(ny)]
eavg, emin = sum(pts) / len(pts), min(pts)

# direct flux to the whole plane (fine grid)
n = 120
whole = sum(e_point((i + 0.5) * L / n, (j + 0.5) * W / n, hp) for i in range(n) for j in range(n)) / (n * n) * L * W
total = len(lums) * flux * mf
cav = H - hp


def f_parallel(X, Y, Z):
    # view factor between two equal parallel rectangles X x Y at distance Z
    x, y = X / Z, Y / Z
    t1 = math.log(math.sqrt((1 + x * x) * (1 + y * y) / (1 + x * x + y * y)))
    t2 = x * math.sqrt(1 + y * y) * math.atan(x / math.sqrt(1 + y * y))
    t3 = y * math.sqrt(1 + x * x) * math.atan(y / math.sqrt(1 + x * x))
    t4 = -x * math.atan(x) - y * math.atan(y)
    return 2 / (math.pi * x * y) * (t1 + t2 + t3 + t4)


Ap = Ac = L * W
Aw = 2 * (L + W) * cav
Fpc = f_parallel(L, W, cav)
Fpw = 1 - Fpc
Fcp, Fcw = Fpc, 1 - Fpc
Fwp = Fpw * Ap / Aw
Fwc = Fwp
Fww = 1 - Fwp - Fwc
Dp, Dc, Dw = whole, 0.0, total - whole
# radiosity: E_i = D_i/A_i + sum_j F_ij rho_j E_j  (F_ij from i to j; E_i receives from j: use reciprocity)
# Irradiance of i from j: rho_j E_j A_j F_ji / A_i = rho_j E_j F_ij
E = [Dp / Ap, Dw / Aw, Dc / Ac]
rho = [rf, rw, rc]
F = [[0, Fpw, Fpc], [Fwp, Fww, Fwc], [Fcp, Fcw, 0]]
D = [Dp / Ap, Dw / Aw, Dc / Ac]
for _ in range(500):
    E = [D[i] + sum(F[i][j] * rho[j] * E[j] for j in range(3)) for i in range(3)]
indirect = E[0] - D[0]
print(json.dumps({
    "grid": [nx, ny, round(p, 3)], "directAvg": round(eavg, 1), "directMin": round(emin, 1),
    "indirect": round(indirect, 1), "Eavg": round(eavg + indirect, 1), "Emin": round(emin + indirect, 1),
    "U0": round((emin + indirect) / (eavg + indirect), 3), "UFcomputed": round(E[0] * Ap / total, 3),
    "walls": round(E[1], 1), "ceiling": round(E[2], 1)
}))
