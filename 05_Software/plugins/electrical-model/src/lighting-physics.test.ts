// The lighting physics (spec REQ-DATA-affb2e6b "Method") against analytic and hand-calculated references fixed before
// the comparison. Tolerance 0.1 % unless stated otherwise.
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parsePhotometry } from "../../lighting-design/src/photometry.js";
import {
  cylindricalAt,
  fluxTransfer,
  gridOf,
  horizontalAt,
  leni,
  parallelViewFactor,
  positionIndex,
  regularLayout,
  standardGridSpacing,
  unifiedGlareRating,
  upwardFlux,
  verticalAt,
} from "./lighting-physics.js";

const fixtures = new URL("../../../tests/fixtures/lighting-design/", import.meta.url);
const downlight = parsePhotometry(
  "fict-downlight.ies",
  (await readFile(new URL("fict-downlight.ies", fixtures))).toString("latin1"),
);
const near = (actual: number | null, expected: number, share = 0.001) => {
  expect(actual).not.toBeNull();
  expect(Math.abs((actual ?? Number.NaN) - expected)).toBeLessThanOrEqual(Math.abs(expected) * share + 1e-9);
};
const at = (x: number, y: number, z: number, extra: { rotation?: number; tilt?: number } = {}) => ({
  x,
  y,
  z,
  rotation: extra.rotation ?? 0,
  tilt: extra.tilt ?? 0,
  photometry: downlight,
  scale: 1,
});

describe("receivers (N5)", () => {
  it("gives horizontal, vertical and cylindrical illuminance by the point method", () => {
    // Below a Lambertian downlight I0 = 1000 cd at h = 2 m: E = 1000 / 4 = 250 lx.
    near(horizontalAt([at(0, 0, 2)], { x: 0, y: 0, z: 0 }), 250);
    // The downlight tilted 90 degrees points along +x; a receiver 2 m away on that axis gets I0 = 1000 cd:
    // vertical facing the luminaire (azimuth 180): E = I / d^2 = 250 lx; cylindrical: I / (pi d^2) = 79.577 lx.
    const sideways = [at(0, 0, 1.2, { tilt: 90 })];
    near(verticalAt(sideways, { x: 2, y: 0, z: 1.2 }, 180), 250);
    expect(verticalAt(sideways, { x: 2, y: 0, z: 1.2 }, 0)).toBe(0);
    near(cylindricalAt(sideways, { x: 2, y: 0, z: 1.2 }), 1000 / (Math.PI * 4));
  });

  it("sends no flux upward from a downlight and all of it from one turned over", () => {
    expect(upwardFlux(at(0, 0, 2))).toBeLessThan(1);
    near(upwardFlux(at(0, 0, 2, { tilt: 180 })), downlight.luminaireFlux, 0.005);
  });
});

describe("calculation grid (R5, N1)", () => {
  it("takes the EN 12464-1 spacing and coarsens a grid above the point limit", () => {
    // d = 7 m: p = 0.2 x 5^log10(7) = 0.2 x 3.8968 = 0.77934 m.
    near(standardGridSpacing(7), 0.77934, 0.0005);
    expect(standardGridSpacing(1e6)).toBe(10);
    const fine = gridOf(0.5, 0.5, 7, 5, standardGridSpacing(7), 10000);
    expect([fine.nx, fine.ny]).toEqual([9, 7]); // ceil(7 / 0.779) = 9, ceil(5 / 0.779) = 7
    // A 59 x 39 m area at 0.25 m is 236 x 156 = 36816 points: coarsened to at most 10000.
    const hall = gridOf(0.5, 0.5, 59, 39, 0.25, 10000);
    expect(hall.coarsened).toBe(true);
    expect(hall.points.length).toBeLessThanOrEqual(10000);
    expect(hall.points.length).toBeGreaterThan(5000);
  });
});

describe("flux transfer (N2)", () => {
  it("uses the exact view factor of parallel rectangles and conserves the flux", () => {
    // Unit cube, opposite faces: F = 0.19982 (tabulated 0.1998).
    near(parallelViewFactor(1, 1, 1), 0.19982, 0.0005);
    const direct = { plane: 10000, walls: 3000, ceiling: 500 };
    const room = { length: 8, width: 6, cavity: 2.25 };
    const reflectances = { ceiling: 0.7, walls: 0.5, floor: 0.2 };
    const ft = fluxTransfer({ ...room, reflectances, direct });
    // Everything emitted is absorbed: sum A (1 - rho) E = 13500 lm.
    const walls = 2 * (8 + 6) * 2.25;
    near(48 * 0.8 * ft.plane + walls * 0.5 * ft.walls + 48 * 0.3 * ft.ceiling, 13500, 1e-9);
    expect(ft.planeIndirect).toBeGreaterThan(0);
    // Black surfaces: no inter-reflection, E = D / A.
    const black = fluxTransfer({ ...room, reflectances: { ceiling: 0, walls: 0, floor: 0 }, direct });
    near(black.plane, 10000 / 48, 1e-9);
    expect(black.planeIndirect).toBeCloseTo(0, 9);
  });
});

describe("UGR (N13)", () => {
  it("follows CIE 117 with the Guth position index for one luminaire (hand calculation)", () => {
    // Eye (0, 0, 1.2) looking along +x; the downlight 1.6 m above the eye and 1.6 tan 60 = 2.7713 m ahead, so the
    // eye sees it at gamma 60: I = 500 cd, projected area 0.2 x 0.2 x cos 60 = 0.02 m^2, L = 25000 cd/m^2,
    // r^2 = 10.24 m^2, omega = 0.0019531 sr; alpha = 0, beta = 30: ln p = 33.98e-3 x 30 + 21e-5 x 900, p = 3.34812;
    // L^2 omega / p^2 = 108894.8; with Lb = 10 cd/m^2: UGR = 8 log10(0.025 x 108894.8) = 27.480.
    near(positionIndex(0, 30), 3.34812, 0.0001);
    const luminaire = at(1.6 * Math.tan(Math.PI / 3), 0, 2.8);
    const glare = unifiedGlareRating([luminaire], { x: 0, y: 0, z: 1.2 }, 0, 10);
    near(glare.ugr, 27.48, 0.0005);
    near(glare.terms[0]?.luminance ?? 0, 25000, 0.0005);
    // Behind the observer or below the eye: not in view.
    expect(unifiedGlareRating([luminaire], { x: 0, y: 0, z: 1.2 }, 180, 10).ugr).toBeNull();
  });
});

describe("layout (N3) and LENI (N7)", () => {
  it("lays 12 luminaires out 4 x 3 with half a spacing at the walls", () => {
    const layout = regularLayout(8, 6, 12);
    expect([layout.columns, layout.rows]).toEqual([4, 3]);
    expect(layout.positions[0]).toEqual({ x: 1, y: 1 });
    expect(layout.positions[11]).toEqual({ x: 7, y: 5 });
    // Squarer 5 x 3 cells would mean 3 luminaires more than needed.
    const workshop = regularLayout(24, 15, 12);
    expect([workshop.columns, workshop.rows, workshop.positions.length]).toEqual([4, 3, 12]);
    expect([regularLayout(24, 15, 14).columns, regularLayout(24, 15, 14).rows]).toEqual([5, 3]);
  });

  it("gives LENI by the EN 15193-1 quick method (hand calculation)", () => {
    // 432 W, 48 m^2, tD 2250 h, tN 250 h, FO = FD = FC = 1: W_L = 432 x 2500 / 1000 = 1080 kWh; W_P = 1 x 48 = 48
    // kWh; LENI = 1128 / 48 = 23.5 kWh/m^2 a.
    const base = {
      power: 432,
      area: 48,
      dayHours: 2250,
      nightHours: 250,
      occupancyFactor: 1,
      daylightFactor: 1,
    };
    const plain = leni({ ...base, constantIlluminanceFactor: 1, emergencyEnergy: 1, standbyEnergy: 0 });
    near(plain.leni, 23.5, 1e-9);
    // FO 0.9, FD 0.8, standby 5: W_L = 432 (2250 x 0.72 + 250 x 0.9) / 1000 = 797.04; W_P = 6 x 48 = 288;
    // LENI = 1085.04 / 48 = 22.605.
    const controlled = leni({
      ...base,
      occupancyFactor: 0.9,
      daylightFactor: 0.8,
      constantIlluminanceFactor: 1,
      emergencyEnergy: 1,
      standbyEnergy: 5,
    });
    near(controlled.lightingEnergy, 797.04, 1e-9);
    near(controlled.leni, 22.605, 1e-9);
  });
});
