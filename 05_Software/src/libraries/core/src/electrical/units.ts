// The one unit table of the electrical model (spec REQ-DATA-06c0bd54 "Units"). Spellings follow electronics-calc
// (Ω U+03A9, µ U+00B5, °C); each unit has exactly one spelling and no alias.

export const unitDimensions: Readonly<Record<string, readonly string[]>> = {
  voltage: ["V", "kV", "mV"],
  current: ["A", "kA", "mA"],
  power: ["W", "kW", "MW"],
  "apparent-power": ["VA", "kVA", "MVA"],
  "reactive-power": ["var", "kvar", "Mvar"],
  energy: ["J", "Wh", "kWh", "MWh"],
  charge: ["Ah", "mAh"],
  frequency: ["Hz", "kHz"],
  resistance: ["Ω", "mΩ", "kΩ"],
  capacitance: ["F", "mF", "µF"],
  inductance: ["H", "mH", "µH"],
  length: ["mm", "m", "km"],
  area: ["mm²"],
  "floor-area": ["m²"],
  time: ["ms", "s", "min", "h"],
  temperature: ["°C", "K"],
  ratio: ["1", "%"],
  speed: ["rpm"],
  torque: ["Nm"],
  "luminous-flux": ["lm"],
  illuminance: ["lx"],
  "luminous-efficacy": ["lm/W"],
  "power-density": ["W/m²"],
  luminance: ["cd/m²"],
  "energy-density": ["kWh/m²"],
  "let-through-energy": ["A²s", "kA²s"],
  inertia: ["kg·m²"],
  rate: ["1/h"],
  memory: ["B", "kB", "MB"],
};

/** Property names whose unit must belong to one dimension; any other name takes any unit of the table. */
export const knownProperties: Readonly<Record<string, string>> = {
  ratedVoltage: "voltage",
  voltage: "voltage",
  controlVoltage: "voltage",
  ratedInsulationVoltage: "voltage",
  ratedImpulseVoltage: "voltage",
  ratedCurrent: "current",
  current: "current",
  startingCurrent: "current",
  shortCircuitCurrent: "current",
  breakingCapacity: "current",
  ultimateBreakingCapacity: "current",
  serviceBreakingCapacity: "current",
  ratedBreakingCapacity: "current",
  prospectiveCurrent: "current",
  tripCurrentMax: "current",
  selectivityLimit: "current",
  enhancedBreakingCapacity: "current",
  residualOperatingCurrent: "current",
  letThroughEnergy: "let-through-energy",
  conventionalTrippingCurrentRatio: "ratio",
  magneticTripMultiple: "ratio",
  magneticTripTolerance: "ratio",
  magneticTripTimeMax: "time",
  tripTime: "time",
  settingCurrentMin: "current",
  settingCurrentMax: "current",
  magneticTripCurrent: "current",
  fuseRating: "current",
  serviceBreakingCapacityRatio: "ratio",
  ratedPower: "power",
  power: "power",
  powerLossPerPole: "power",
  apparentPower: "apparent-power",
  reactivePower: "reactive-power",
  powerFactor: "ratio",
  efficiency: "ratio",
  startingCurrentRatio: "ratio",
  voltageDrop: "ratio",
  phases: "ratio",
  poles: "ratio",
  demandFactor: "ratio",
  frequency: "frequency",
  speed: "speed",
  torque: "torque",
  length: "length",
  crossSection: "area",
  ambientTemperature: "temperature",
  ambientTemperatureMin: "temperature",
  ambientTemperatureMax: "temperature",
  luminousFlux: "luminous-flux",
  illuminance: "illuminance",
  luminousEfficacy: "luminous-efficacy",
  resistance: "resistance",
  impedance: "resistance",
  capacitance: "capacitance",
  inductance: "inductance",
  startTime: "time",
  startingTorqueRatio: "ratio",
  pullUpTorqueRatio: "ratio",
  breakdownTorqueRatio: "ratio",
  inertia: "inertia",
  loadInertia: "inertia",
  loadTorque: "torque",
  breakawayTorque: "torque",
  lockedRotorTime: "time",
  startsPerHour: "rate",
  startsPerHourMax: "rate",
  terminals: "ratio",
  altitude: "length",
  altitudeMin: "length",
  altitudeMax: "length",
  overloadCurrent: "current",
  overloadTime: "time",
  currentMultiple: "ratio",
  tripTimeMin: "time",
  tripTimeMax: "time",
  currentLimitMax: "ratio",
  inputCurrentMax: "current",
  supplyVoltageMin: "voltage",
  supplyVoltageMax: "voltage",
  motorCableLengthMax: "length",
  ambientDeratingPerKelvin: "ratio",
  altitudeDeratingPer100m: "ratio",
  switchingFrequency: "frequency",
  reactivePowerMax: "reactive-power",
  overcurrentRatio: "ratio",
  capacitanceToleranceMax: "ratio",
  nonLinearShareMax: "ratio",
  tuningFactor: "ratio",
  harmonicOrder: "ratio",
  harmonicVoltageMax: "ratio",
  thdVoltageMax: "ratio",
  // Industrial catalog device classes (REQ-DATA-d7e27def "Vocabulary"): SPD, RCD, drives, enclosures, terminals, I/O.
  protectionLevel: "voltage",
  maxContinuousVoltage: "voltage",
  nominalDischargeCurrent: "current",
  maxDischargeCurrent: "current",
  impulseCurrent: "current",
  ratedConditionalShortCircuitCurrent: "current",
  ratedShortTimeWithstandCurrent: "current",
  outputCurrent: "current",
  outputPower: "power",
  coilPower: "power",
  heatDissipation: "power",
  conductorCrossSectionMin: "area",
  conductorCrossSectionMax: "area",
  channels: "ratio",
  inputVoltage: "voltage",
  outputVoltage: "voltage",
  operatingRateMax: "rate",
  // Batteries (catalog category battery, read by the battery-ups-sizing plugin).
  nominalVoltage: "voltage",
  ratedCapacity: "charge",
  ratedEnergy: "energy",
  dischargePower: "power",
  dischargeCurrent: "current",
  maxChargeCurrent: "current",
  endVoltagePerCell: "voltage",
  endVoltagePerCellMin: "voltage",
  floatVoltagePerCell: "voltage",
  averageVoltagePerCell: "voltage",
  cellsPerBlock: "ratio",
  capacityFactor: "ratio",
  peukertExponent: "ratio",
  referenceTemperature: "temperature",
  dischargeTemperatureMin: "temperature",
  dischargeTemperatureMax: "temperature",
};

/** Spellings a person or a spreadsheet uses for a unit of the table (compared after removing spaces). */
const unitWords: Readonly<Record<string, string>> = {
  amp: "A",
  amps: "A",
  ampere: "A",
  amperes: "A",
  volt: "V",
  volts: "V",
  watt: "W",
  watts: "W",
  ohm: "Ω",
  ohms: "Ω",
  kohm: "kΩ",
  mohm: "mΩ",
  degc: "°C",
  "°c": "°C",
  ºc: "°C",
  celsius: "°C",
  kelvin: "K",
  percent: "%",
  pct: "%",
  hertz: "Hz",
  sec: "s",
  secs: "s",
  second: "s",
  seconds: "s",
  minute: "min",
  minutes: "min",
  hour: "h",
  hours: "h",
  "1/min": "rpm",
  "min-1": "rpm",
  "min^-1": "rpm",
  lux: "lx",
  mm2: "mm²",
  "mm^2": "mm²",
  sqmm: "mm²",
  m2: "m²",
  "m^2": "m²",
  a2s: "A²s",
  "a^2s": "A²s",
  ka2s: "kA²s",
  "ka^2s": "kA²s",
  kgm2: "kg·m²",
  "kgm^2": "kg·m²",
  "kg.m2": "kg·m²",
  "kg.m²": "kg·m²",
  kgm: "kg·m²",
  "n.m": "Nm",
  n·m: "Nm",
  "lm/w": "lm/W",
  "w/m2": "W/m²",
  "w/m^2": "W/m²",
  "1/hour": "1/h",
  "/h": "1/h",
  pu: "1",
  "-": "1",
  "": "1",
};
const tableUnits = Object.values(unitDimensions).flat();

/**
 * The table's spelling of a unit written another way ("a", "KA", "kVAr", "μF" with a Greek mu, "degC", "volts"),
 * or undefined. A prefix m/M is never re-cased: "mW" is not "MW" and "MA" is not "mA".
 */
export function normalizeUnit(unit: string): string | undefined {
  if (unitScales[unit]) return unit;
  const spaced = unit
    .normalize("NFKC")
    .replace(/μ/g, "µ")
    .replace(/Ω/g, "Ω")
    .replace(/[\s_]+/g, "")
    .trim();
  // NFKC turns µ into Greek mu and ² into 2: put the table's spellings back.
  const written = spaced.replace(/μ/g, "µ");
  if (unitScales[written]) return written;
  const word = unitWords[written.toLowerCase()];
  if (word) return word;
  const squared = written.replace(/2$/, "²").replace(/2s$/, "²s");
  if (unitScales[squared]) return squared;
  const folded = tableUnits.filter((entry) => entry.toLowerCase() === written.toLowerCase());
  const only = folded.length === 1 ? folded[0] : undefined;
  if (only === undefined) return undefined;
  const prefix = (text: string) => (/^[mM]./.test(text) ? text.charAt(0) : "");
  return prefix(only) === prefix(written) ? only : undefined;
}

/** Factor (and offset, for °C) to the base unit of each unit's dimension: value * factor + offset. */
const unitScales: Readonly<Record<string, readonly [number, number?]>> = {
  V: [1],
  kV: [1e3],
  mV: [1e-3],
  A: [1],
  kA: [1e3],
  mA: [1e-3],
  W: [1],
  kW: [1e3],
  MW: [1e6],
  VA: [1],
  kVA: [1e3],
  MVA: [1e6],
  var: [1],
  kvar: [1e3],
  Mvar: [1e6],
  J: [1],
  Wh: [3600],
  kWh: [3.6e6],
  MWh: [3.6e9],
  Ah: [3600],
  mAh: [3.6],
  Hz: [1],
  kHz: [1e3],
  Ω: [1],
  mΩ: [1e-3],
  kΩ: [1e3],
  F: [1],
  mF: [1e-3],
  µF: [1e-6],
  H: [1],
  mH: [1e-3],
  µH: [1e-6],
  mm: [1e-3],
  m: [1],
  km: [1e3],
  "mm²": [1],
  "m²": [1],
  ms: [1e-3],
  s: [1],
  min: [60],
  h: [3600],
  "°C": [1, 273.15],
  K: [1],
  "1": [1],
  "%": [1e-2],
  rpm: [1],
  Nm: [1],
  lm: [1],
  lx: [1],
  "lm/W": [1],
  "W/m²": [1],
  "cd/m²": [1],
  "kWh/m²": [1],
  "A²s": [1],
  "kA²s": [1e6],
  "kg·m²": [1],
  "1/h": [1],
  B: [1],
  kB: [1e3],
  MB: [1e6],
};

/** A value of a unit of the table expressed in its dimension's base unit (A, V, W, K, ...). */
export function toBaseUnit(value: number, unit: string): number {
  const scale = unitScales[unit];
  if (!scale) throw Error(`unit ${unit} is not in the electrical unit table`);
  return value * scale[0] + (scale[1] ?? 0);
}

const dimensionOf = new Map(
  Object.entries(unitDimensions).flatMap(([dimension, units]) =>
    units.map((unit) => [unit, dimension] as const),
  ),
);

/** The dimension of a unit of the table, or undefined for any other text. */
export function unitDimension(unit: string): string | undefined {
  return dimensionOf.get(unit);
}

/** Why a unit does not fit: unknown, or of another dimension than the property's; undefined when it fits. */
export function unitProblem(unit: string, property?: string): string | undefined {
  const dimension = dimensionOf.get(unit);
  const wanted = property === undefined ? undefined : knownProperties[property];
  if (wanted !== undefined && dimension !== wanted)
    return `unit ${unit} is not a unit of ${wanted} (${unitDimensions[wanted]?.join(", ")})`;
  if (dimension === undefined) return `unit ${unit} is not in the electrical unit table`;
  return undefined;
}
