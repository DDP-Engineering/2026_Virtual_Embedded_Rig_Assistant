# Independent hand calculation of turn 3 (compensation need, step output at 400 V, resonance orders).
import math, os
rows = []
for line in open(os.path.join(os.path.dirname(__file__), "workbench", "mdb-analyser-2026-11-23.csv"), encoding="utf-8").read().splitlines()[4:]:
    c = line.split(";")
    f = lambda i: float(c[i].replace(",", "."))
    rows.append((c[0] + " " + c[1], f(2), f(3), f(4), f(5)))
tan = math.tan(math.acos(0.95))
need = [(q - p*tan, t, p, q) for t, p, q, s, pf in rows]
print("rows", len(rows), "max need", max(need)[:4])
print("min Q1", min((q, t) for t, p, q, s, pf in rows))
print("avg pf (P sum / S sum)", sum(r[1] for r in rows)/sum(r[3] for r in rows), "energy cos (P/sqrt(P2+Q2) of sums)", sum(r[1] for r in rows)/math.hypot(sum(r[1] for r in rows), sum(r[2] for r in rows)))
ssc = math.sqrt(3)*400*14.911; sscmin = math.sqrt(3)*400*12.926
print("Ssc", ssc, sscmin, "Gh/Ssc 1/120", ssc/120)
q400 = 12.5*(400/480)**2
print("step at 400 V", q400)
for n in range(1, 6):
    Q = n*q400
    print(n, round(Q,2), "h0 max", round(math.sqrt(ssc/Q),2), "h0 min", round(math.sqrt(sscmin/Q),2))
