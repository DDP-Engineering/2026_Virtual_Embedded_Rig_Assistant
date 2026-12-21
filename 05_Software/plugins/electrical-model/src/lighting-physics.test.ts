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
    near(horizontalAt([at(0, 0, 2)], { x: 0, y: 0, z: 0 }), 250);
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
    near(standardGridSpacing(7), 0.77934, 0.0005);
    expect(standardGridSpacing(1e6)).toBe(10);
    const fine = gridOf(0.5, 0.5, 7, 5, standardGridSpacing(7), 10000);
    expect([fine.nx, fine.ny]).toEqual([9, 7]);
    const hall = gridOf(0.5, 0.5, 59, 39, 0.25, 10000);
    expect(hall.coarsened).toBe(true);
    expect(hall.points.length).toBeLessThanOrEqual(10000);
    expect(hall.points.length).toBeGreaterThan(5000);
  });
});

describe("flux transfer (N2)", () => {
  it("uses the exact view factor of parallel rectangles and conserves the flux", () => {
    near(parallelViewFactor(1, 1, 1), 0.19982, 0.0005);
    const direct = { plane: 10000, walls: 3000, ceiling: 500 };
    const room = { length: 8, width: 6, cavity: 2.25 };
    const reflectances = { ceiling: 0.7, walls: 0.5, floor: 0.2 };
    const ft = fluxTransfer({ ...room, reflectances, direct });
    const walls = 2 * (8 + 6) * 2.25;
    near(48 * 0.8 * ft.plane + walls * 0.5 * ft.walls + 48 * 0.3 * ft.ceiling, 13500, 1e-9);
    expect(ft.planeIndirect).toBeGreaterThan(0);
    const black = fluxTransfer({ ...room, reflectances: { ceiling: 0, walls: 0, floor: 0 }, direct });
    near(black.plane, 10000 / 48, 1e-9);
    expect(black.planeIndirect).toBeCloseTo(0, 9);
  });
});

describe("UGR (N13)", () => {
  it("follows CIE 117 with the Guth position index for one luminaire (hand calculation)", () => {
    near(positionIndex(0, 30), 3.34812, 0.0001);
    const luminaire = at(1.6 * Math.tan(Math.PI / 3), 0, 2.8);
    const glare = unifiedGlareRating([luminaire], { x: 0, y: 0, z: 1.2 }, 0, 10);
    near(glare.ugr, 27.48, 0.0005);
    near(glare.terms[0]?.luminance ?? 0, 25000, 0.0005);
    expect(unifiedGlareRating([luminaire], { x: 0, y: 0, z: 1.2 }, 180, 10).ugr).toBeNull();
  });
});

describe("layout (N3) and LENI (N7)", () => {
  it("lays 12 luminaires out 4 x 3 with half a spacing at the walls", () => {
    const layout = regularLayout(8, 6, 12);
    expect([layout.columns, layout.rows]).toEqual([4, 3]);
    expect(layout.positions[0]).toEqual({ x: 1, y: 1 });
    expect(layout.positions[11]).toEqual({ x: 7, y: 5 });
    const workshop = regularLayout(24, 15, 12);
    expect([workshop.columns, workshop.rows, workshop.positions.length]).toEqual([4, 3, 12]);
    expect([regularLayout(24, 15, 14).columns, regularLayout(24, 15, 14).rows]).toEqual([5, 3]);
  });

  it("gives LENI by the EN 15193-1 quick method (hand calculation)", () => {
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
