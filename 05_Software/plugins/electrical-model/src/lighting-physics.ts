import { intensityAt, type Photometry } from "../../lighting-design/src/photometry.js";

const deg = Math.PI / 180;
export type Point = { x: number; y: number; z: number };
export type Placement = Point & { rotation: number; tilt: number };
export interface Placed extends Placement {
  id?: string;
  photometry: Photometry;
  scale: number;
}

export function anglesFor(luminaire: Placement, v: Point): { c: number; gamma: number } {
  const psi = luminaire.rotation * deg;
  const tau = luminaire.tilt * deg;
  const x1 = Math.cos(psi) * v.x + Math.sin(psi) * v.y;
  const y1 = -Math.sin(psi) * v.x + Math.cos(psi) * v.y;
  const a = x1 * Math.cos(tau) + v.z * Math.sin(tau);
  const c = x1 * Math.sin(tau) - v.z * Math.cos(tau);
  return { gamma: Math.atan2(Math.hypot(a, y1), c) / deg, c: Math.atan2(y1, a) / deg };
}

function toward(luminaire: Placed, point: Point) {
  const v = { x: point.x - luminaire.x, y: point.y - luminaire.y, z: point.z - luminaire.z };
  const r2 = v.x * v.x + v.y * v.y + v.z * v.z;
  if (r2 === 0) return { v, r2, intensity: 0 };
  const { c, gamma } = anglesFor(luminaire, v);
  return { v, r2, intensity: intensityAt(luminaire.photometry, c, gamma) * luminaire.scale };
}

export function horizontalAt(luminaires: readonly Placed[], point: Point): number {
  let e = 0;
  for (const luminaire of luminaires) {
    const { v, r2, intensity } = toward(luminaire, point);
    if (v.z < 0 && r2 > 0) e += (intensity * (-v.z / Math.sqrt(r2))) / r2;
  }
  return e;
}

export function verticalAt(luminaires: readonly Placed[], point: Point, azimuth: number): number {
  const n = { x: Math.cos(azimuth * deg), y: Math.sin(azimuth * deg) };
  let e = 0;
  for (const luminaire of luminaires) {
    const { v, r2, intensity } = toward(luminaire, point);
    const cosine = -(v.x * n.x + v.y * n.y) / Math.sqrt(r2);
    if (r2 > 0 && cosine > 0) e += (intensity * cosine) / r2;
  }
  return e;
}

export function cylindricalAt(luminaires: readonly Placed[], point: Point): number {
  let e = 0;
  for (const luminaire of luminaires) {
    const { v, r2, intensity } = toward(luminaire, point);
    if (r2 > 0) e += (intensity * (Math.hypot(v.x, v.y) / Math.sqrt(r2))) / (Math.PI * r2);
  }
  return e;
}

export function standardGridSpacing(d: number): number {
  return Math.min(10, 0.2 * 5 ** Math.log10(Math.max(d, 0.01)));
}

export function gridOf(
  x0: number,
  y0: number,
  length: number,
  width: number,
  spacing: number,
  limit: number,
): { points: { x: number; y: number }[]; nx: number; ny: number; spacing: number; coarsened: boolean } {
  let s = spacing;
  let coarsened = false;
  const count = (step: number) => [
    Math.max(1, Math.ceil(length / step - 1e-9)),
    Math.max(1, Math.ceil(width / step - 1e-9)),
  ];
  let [nx, ny] = count(s) as [number, number];
  while (nx * ny > limit) {
    s *= Math.max(1.05, Math.sqrt((nx * ny) / limit));
    coarsened = true;
    [nx, ny] = count(s) as [number, number];
  }
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i < nx; i += 1)
    for (let j = 0; j < ny; j += 1)
      points.push({ x: x0 + ((i + 0.5) * length) / nx, y: y0 + ((j + 0.5) * width) / ny });
  return { points, nx, ny, spacing: s, coarsened };
}

export function parallelViewFactor(a: number, b: number, c: number): number {
  const x = a / c;
  const y = b / c;
  const x2 = 1 + x * x;
  const y2 = 1 + y * y;
  return (
    (2 / (Math.PI * x * y)) *
    (Math.log(Math.sqrt((x2 * y2) / (x2 + y2 - 1))) +
      x * Math.sqrt(y2) * Math.atan(x / Math.sqrt(y2)) +
      y * Math.sqrt(x2) * Math.atan(y / Math.sqrt(x2)) -
      x * Math.atan(x) -
      y * Math.atan(y))
  );
}

export function upwardFlux(luminaire: Placed): number {
  let flux = 0;
  const steps = 45;
  const ring = 72;
  for (let i = 0; i < steps; i += 1) {
    const t0 = (i * 90) / steps;
    const t1 = ((i + 1) * 90) / steps;
    const zone = ((Math.cos(t0 * deg) - Math.cos(t1 * deg)) * 2 * Math.PI) / ring;
    const theta = ((t0 + t1) / 2) * deg;
    for (let k = 0; k < ring; k += 1) {
      const phi = ((k + 0.5) * 360 * deg) / ring;
      const v = {
        x: Math.sin(theta) * Math.cos(phi),
        y: Math.sin(theta) * Math.sin(phi),
        z: Math.cos(theta),
      };
      const { c, gamma } = anglesFor(luminaire, v);
      flux += intensityAt(luminaire.photometry, c, gamma) * luminaire.scale * zone;
    }
  }
  return flux;
}

export interface FluxTransfer {
  plane: number;
  walls: number;
  ceiling: number;
  planeIndirect: number;
  meanExitance: number;
  direct: { plane: number; walls: number; ceiling: number };
}

export function fluxTransfer(options: {
  length: number;
  width: number;
  cavity: number;
  reflectances: { ceiling: number; walls: number; floor: number };
  direct: { plane: number; walls: number; ceiling: number };
}): FluxTransfer {
  const { length, width, reflectances, direct } = options;
  const cavity = Math.max(options.cavity, 0.01);
  const a = length * width;
  const aw = 2 * (length + width) * cavity;
  const fpc = parallelViewFactor(length, width, cavity);
  const fpw = 1 - fpc;
  const fwp = (a * fpw) / aw;
  const fww = Math.max(0, 1 - 2 * fwp);
  const f = [
    [0, fpw, fpc],
    [fwp, fww, fwp],
    [fpc, fpw, 0],
  ];
  const rho = [reflectances.floor, reflectances.walls, reflectances.ceiling];
  const area = [a, aw, a];
  const d = [direct.plane / a, direct.walls / aw, direct.ceiling / a];
  const m = f.map((row, i) => [
    ...row.map((value, j) => (i === j ? 1 : 0) - value * (rho[j] ?? 0)),
    d[i] ?? 0,
  ]);
  for (let col = 0; col < 3; col += 1) {
    const pivot = m[col] as number[];
    for (let row = 0; row < 3; row += 1) {
      if (row === col) continue;
      const target = m[row] as number[];
      const factor = (target[col] ?? 0) / (pivot[col] ?? 1);
      for (let k = col; k < 4; k += 1) target[k] = (target[k] ?? 0) - factor * (pivot[k] ?? 0);
    }
  }
  const e = m.map((row, i) => (row[3] ?? 0) / (row[i] ?? 1));
  const [plane, walls, ceiling] = e as [number, number, number];
  const exitance = e.reduce((sum, value, i) => sum + (area[i] ?? 0) * (rho[i] ?? 0) * value, 0);
  return {
    plane,
    walls,
    ceiling,
    planeIndirect: plane - (d[0] ?? 0),
    meanExitance: exitance / (a + aw + a),
    direct,
  };
}

export function positionIndex(alpha: number, beta: number): number {
  return Math.exp(
    (35.2 - 0.31889 * alpha - 1.22 * Math.exp((-2 * alpha) / 9)) * 1e-3 * beta +
      (21 + 0.26667 * alpha - 0.002963 * alpha * alpha) * 1e-5 * beta * beta,
  );
}

export interface GlareTerm {
  luminance: number;
  solidAngle: number;
  positionIndex: number;
}
export function unifiedGlareRating(
  luminaires: readonly Placed[],
  eye: Point,
  azimuth: number,
  backgroundLuminance: number,
): { ugr: number | null; terms: GlareTerm[]; outside: number } {
  const ux = Math.cos(azimuth * deg);
  const uy = Math.sin(azimuth * deg);
  const terms: GlareTerm[] = [];
  let outside = 0;
  let sum = 0;
  for (const luminaire of luminaires) {
    const d = { x: luminaire.x - eye.x, y: luminaire.y - eye.y, z: luminaire.z - eye.z };
    const r = d.x * ux + d.y * uy;
    const t = -d.x * uy + d.y * ux;
    const h = d.z;
    if (r <= 0 || h <= 0) continue;
    const r2 = d.x * d.x + d.y * d.y + d.z * d.z;
    const { c, gamma } = anglesFor(luminaire, { x: -d.x, y: -d.y, z: -d.z });
    const cosine = Math.cos(gamma * deg);
    const { length, width, round } = luminaire.photometry.luminous;
    const areaSeen = (round ? (Math.PI * length * length) / 4 : length * width) * cosine;
    if (cosine <= 0 || areaSeen <= 0) continue;
    const intensity = intensityAt(luminaire.photometry, c, gamma) * luminaire.scale;
    if (intensity <= 0) continue;
    const solidAngle = areaSeen / r2;
    if (solidAngle < 3e-4 || solidAngle > 0.1) outside += 1;
    const beta = Math.atan2(Math.hypot(t, h), r) / deg;
    const alpha = Math.atan2(Math.abs(t), h) / deg;
    const p = positionIndex(alpha, beta);
    const luminance = intensity / areaSeen;
    sum += (luminance * luminance * solidAngle) / (p * p);
    terms.push({ luminance, solidAngle, positionIndex: p });
  }
  if (!terms.length || backgroundLuminance <= 0) return { ugr: null, terms, outside };
  return { ugr: 8 * Math.log10((0.25 / backgroundLuminance) * sum), terms, outside };
}

export function regularLayout(
  length: number,
  width: number,
  count: number,
): { columns: number; rows: number; positions: { x: number; y: number }[] } {
  const n = Math.max(1, Math.ceil(count));
  let columns = 1;
  let best = Number.POSITIVE_INFINITY;
  for (let c = 1; c <= n; c += 1) {
    const r = Math.ceil(n / c);
    const score = Math.abs(Math.log(length / c / (width / r))) + (c * r - n) / n;
    if (score < best - 1e-12) {
      best = score;
      columns = c;
    }
  }
  const rows = Math.ceil(n / columns);
  const positions: { x: number; y: number }[] = [];
  for (let j = 0; j < rows; j += 1)
    for (let i = 0; i < columns; i += 1)
      positions.push({ x: ((i + 0.5) * length) / columns, y: ((j + 0.5) * width) / rows });
  return { columns, rows, positions };
}

export interface LeniInput {
  power: number;
  area: number;
  dayHours: number;
  nightHours: number;
  occupancyFactor: number;
  daylightFactor: number;
  constantIlluminanceFactor: number;
  emergencyEnergy: number;
  standbyEnergy: number;
}
export function leni(input: LeniInput): { lightingEnergy: number; parasiticEnergy: number; leni: number } {
  const lightingEnergy =
    (input.power *
      input.constantIlluminanceFactor *
      (input.dayHours * input.occupancyFactor * input.daylightFactor +
        input.nightHours * input.occupancyFactor)) /
    1000;
  const parasiticEnergy = (input.emergencyEnergy + input.standbyEnergy) * input.area;
  return { lightingEnergy, parasiticEnergy, leni: (lightingEnergy + parasiticEnergy) / input.area };
}

export function alongRoute(
  points: readonly [number, number][],
  step: number,
  offset = 0,
): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let k = 0; k + 1 < points.length; k += 1) {
    const [x0, y0] = points[k] as [number, number];
    const [x1, y1] = points[k + 1] as [number, number];
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (length === 0) continue;
    const nx = -(y1 - y0) / length;
    const ny = (x1 - x0) / length;
    const n = Math.max(1, Math.ceil(length / step));
    for (let i = k === 0 ? 0 : 1; i <= n; i += 1)
      out.push({ x: x0 + ((x1 - x0) * i) / n + nx * offset, y: y0 + ((y1 - y0) * i) / n + ny * offset });
  }
  return out;
}
