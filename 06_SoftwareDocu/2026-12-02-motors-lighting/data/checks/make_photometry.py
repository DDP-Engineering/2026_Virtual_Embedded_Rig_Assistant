"""Fictional photometry with known closed forms: a Lambertian 3600 lm panel (IES) and a cos^2 20000 lm high-bay (LDT)."""
import math
import os
import sys

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
gam = list(range(0, 91, 5))

# Panel: I = I0 cos(g), flux = pi * I0 over the lower hemisphere.
i0 = 3600 / math.pi
cd = [round(i0 * math.cos(math.radians(g)), 1) for g in gam]
lines = [
    "IESNA:LM-63-2002",
    "[TEST] Fictional test file for the VERA review",
    "[MANUFAC] Fictional Lighting Co.",
    "[LUMCAT] FL-PNL-3600",
    "[LUMINAIRE] LED panel 600x600 recessed, 3600 lm, 30 W, Ra 80, 4000 K",
    "TILT=NONE",
    # lamps, lumens/lamp (-1 absolute), multiplier, n vert, n horiz, photometric type, units (2=m), width, length, height
    f"1 -1 1 {len(gam)} 1 1 2 0.6 0.6 0.05",
    # ballast factor, future use, input watts
    "1 1 30",
    " ".join(str(g) for g in gam),
    "0",
    " ".join(str(c) for c in cd),
]
with open(os.path.join(out, "panel-3600.ies"), "w", encoding="latin-1", newline="\n") as f:
    f.write("\n".join(lines) + "\n")

# High-bay: I = I0 cos^2(g), flux = 2 pi I0 / 3; LDT in cd/klm of the lamp flux.
flux = 20000
i0 = 3 * flux / (2 * math.pi)
cdklm = [round(i0 * math.cos(math.radians(g)) ** 2 / (flux / 1000), 2) for g in gam]
ldt = [
    "Fictional Lighting Co.",
    "1",  # Ityp point source with rotational symmetry
    "1",  # Isym rotational
    "1",  # Mc
    "0",  # Dc
    str(len(gam)),  # Ng
    "5",  # Dg
    "FL-TEST-HB",
    "LED high-bay 20000 lm 140 W (fictional)",
    "FL-HB-20K",
    "HB-20k.ldt",
    "2026-12-02 VERA review",
    "420",  # length/diameter mm
    "0",  # width (round)
    "160",  # height mm
    "380",  # luminous area diameter
    "0",
    "0", "0", "0", "0",
    "100",  # DFF
    "100",  # LORL
    "1",  # conversion factor
    "0",  # tilt
    "1",  # lamp sets
    "1",  # lamps
    "LED module",
    "20000",
    "4000",
    "80",
    "140",
    *["0.6", "0.7", "0.75", "0.8", "0.85", "0.88", "0.9", "0.92", "0.94", "0.95"],
    "0",
    *[str(g) for g in gam],
    *[str(c) for c in cdklm],
]
with open(os.path.join(out, "HB-20k.ldt"), "w", encoding="latin-1", newline="\n") as f:
    f.write("\n".join(ldt) + "\n")
print("I0 panel", 3600 / math.pi, "I0 highbay", i0)
