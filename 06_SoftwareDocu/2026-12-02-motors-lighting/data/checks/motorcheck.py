"""Independent motor start check (Kloss curve through the rated point, flat Tu below breakdown speed).

python motorcheck.py P n f In kIst kTst kTu kTk J JL Tload Tbreak exp
"""
import math
import sys

P, n, f, In, kI, kS, kU, kK, J, JL, TL, TB, ex = map(float, sys.argv[1:14])
pp = math.floor(60 * f / n)
ns = 60 * f / pp
Tn = P / (2 * math.pi * n / 60)
sN = (ns - n) / ns
sk = sN * (kK + math.sqrt(kK * kK - 1))
nk = ns * (1 - sk)
Tk = kK * Tn


def tm(x):
    if x < nk:
        return min(kU, kS) * Tn
    s = (ns - x) / ns
    return 2 * Tk / (s / sk + sk / s) if s > 0 else 0


def tl(x):
    return TL if ex == 0 else TB + (TL - TB) * (x / n) ** ex


def iratio(x):
    return kI if x <= nk else (1 if x >= n else kI + (1 - kI) * (x - nk) / (n - nk))


def steady(acc):
    lo, hi = nk, ns
    for _ in range(100):
        mid = (lo + hi) / 2
        if acc(mid) > 0:
            lo = mid
        else:
            hi = mid
    return lo


def accel(acc, end, start=0.0, steps=20000):
    h = (end - start) / steps
    s = 0
    for i in range(steps):
        x = start + (i + 0.5) * h
        a = acc(x)
        if a <= 0:
            return None, x
        s += h / a
    return (J + JL) * 2 * math.pi / 60 * s, None


print(f"Tn {Tn:.3f} Nm  ns {ns} rpm  nk {nk:.1f} rpm  Ist {kI*In:.2f} A")
dol = lambda x: tm(x) - tl(x)
end = 0.98 * steady(dol)
print("DOL", accel(dol, end), "end", round(end, 1))
for sw in (0.8,):
    at = sw * n
    sd = lambda x: (tm(x) / 3 if x < at else tm(x)) - tl(x)
    print(f"Y-D sw {sw}: star torque {tm(0)/3:.1f} Nm, I star {kI*In/3:.2f} A, I at switch {iratio(at)*In:.2f} A", accel(sd, max(end, at)))
for r in (2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5):
    ss = lambda x, r=r: tm(x) * min(1, (r / iratio(x)) ** 2) - tl(x)
    print(f"soft {r} x In = {r*In:.1f} A", accel(ss, end))
