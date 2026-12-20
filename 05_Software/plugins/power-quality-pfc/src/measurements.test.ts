import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { columnKey, parseMeasurements, readMeasurementFile } from "./measurements.js";
import { powerMeasurementsDir } from "./power-measurements-schema.js";

const fixtures = join(import.meta.dirname, "../../../tests/fixtures/power-quality-pfc");
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const base = () => ({
  kind: "vera-power-measurements",
  format: 1,
  id: "meas-test",
  title: "Test profile",
  origin: "fictional",
  source: { title: "Made-up rows", license: "CC0-1.0", readAt: "2026-11-15" },
  board: "brd-main",
  interval: { value: 15, unit: "min" },
  conventions: {
    power: "load",
    reactive: "fundamental",
    reactiveSign: "inductive-positive",
    powerFactor: "unsigned",
  },
  nominalVoltage: { value: 400, unit: "V" },
  frequency: { value: 50, unit: "Hz" },
  columns: [
    { name: "time", quantity: "time" },
    { name: "P", quantity: "activePower", unit: "kW" },
    { name: "Q", quantity: "reactivePower", unit: "var" },
    { name: "U5", quantity: "harmonicVoltage", order: 5, unit: "%" },
  ],
});
const rows = [
  ["2026-11-02T00:00:00+01:00", 20, 15000, 1.5],
  ["2026-11-02T00:15:00+01:00", 22.5, null, 2],
  ["2026-11-02T01:00:00+01:00", 30, 20000, 2.5],
];
const csv =
  "time,P,Q,U5\r\n2026-11-02T00:00:00+01:00,20,15000,1.5\n2026-11-02T00:15:00+01:00,22.5,,2\n2026-11-02T01:00:00+01:00,30,20000,2.5\n";
const csvFile = () => ({ ...base(), csv: "meas-test.csv" });
const problem = (raw: unknown, text?: string) => {
  try {
    parseMeasurements(JSON.stringify(raw), text, "meas-test");
  } catch (error) {
    return (error as Error).message;
  }
  return "parsed";
};
const read = (text: string, raw: unknown = csvFile()) =>
  parseMeasurements(JSON.stringify(raw), text, "meas-test");

it("reads inline rows and a CSV file to the same series in fixed units, empty cells unknown", () => {
  const inline = parseMeasurements(JSON.stringify({ ...base(), rows }), undefined, "meas-test");
  const fromCsv = read(csv);
  expect(fromCsv.times).toEqual(inline.times);
  expect([...fromCsv.values.entries()]).toEqual([...inline.values.entries()]);
  expect(inline.values.get("activePower")).toEqual([20, 22.5, 30]);
  expect(inline.values.get("reactivePower")).toEqual([15, null, 20]); // kvar
  expect(inline.values.get(columnKey({ quantity: "harmonicVoltage", order: 5 }))).toEqual([
    0.015, 0.02, 0.025,
  ]);
  expect(inline.gaps).toBe(1); // 00:15 -> 01:00 is 3 intervals
  expect(inline.intervalSeconds).toBe(900);
  expect(inline.notes).toEqual([]);
  expect(inline.assumed).toEqual([]);
});

it("reads an export with the date and the time of day in two columns", () => {
  const columns = [
    { name: "Datum", quantity: "date" },
    ...base().columns.map((column, index) => (index === 0 ? { name: "Uhrzeit", quantity: "time" } : column)),
  ];
  const split = read(
    [
      "Datum;Uhrzeit;P;Q;U5",
      "02.11.2026;00:00;20;15000;1,5",
      "02.11.2026;00:15;22,5;;2",
      "02.11.2026;01:00;30;20000;2,5",
    ].join("\n"),
    { ...csvFile(), columns },
  );
  expect(split.times).toEqual(["2026-11-02T00:00:00", "2026-11-02T00:15:00", "2026-11-02T01:00:00"]);
  expect(split.values.get("activePower")).toEqual([20, 22.5, 30]);
  expect(split.values.get("reactivePower")).toEqual([15, null, 20]);
  expect(problem({ ...csvFile(), columns: [columns[1], columns[0], ...columns.slice(2)] }, "")).toMatch(
    "only the first column can be a date column",
  );
});

it("reads a CSV as an analyser exports it: ; or tab, decimal comma, quotes, padding and local times", () => {
  const semicolon = read(
    [
      "Device;PQ-Box;;",
      "",
      '"time" ; "P" ;Q; U5 ;Ea',
      "02.11.2026 00:00:00; 20 ;15000;1,5;7",
      "",
      '02.11.2026 00:15:00;"22,5";---;2;7',
      "02.11.2026 00:30:00;NaN;1.234,5;2;7",
      "02.11.2026 00:30:00;99;99;9;7",
    ].join("\n"),
  );
  expect(semicolon.times).toEqual(["2026-11-02T00:00:00", "2026-11-02T00:15:00", "2026-11-02T00:30:00"]);
  expect(semicolon.values.get("activePower")).toEqual([20, 22.5, null]);
  expect(semicolon.values.get("reactivePower")).toEqual([15, null, 1.2345]);
  expect(semicolon.values.get("harmonicVoltage@5")).toEqual([0.015, 0.02, 0.02]);
  const notes = semicolon.notes.join("\n");
  expect(notes).toMatch(/1 line above the CSV header skipped/);
  expect(notes).toMatch(/1 CSV column not declared in the file and skipped: Ea/);
  expect(notes).toMatch(/4 times without a UTC offset: taken as local time/);
  expect(notes).toMatch(/1 row with a repeated timestamp skipped, the first row of each kept/);

  const tab = read("time\tP\tQ\tU5\n2026-11-02 00:00\t20\t15000\t1.5\n2026-11-02T00:15:00\t22,5\t\t2\n");
  expect(tab.times).toEqual(["2026-11-02T00:00:00", "2026-11-02T00:15:00"]);
  expect(tab.values.get("activePower")).toEqual([20, 22.5]);
  // An offset keeps the instant; month-first dates are recognised by a second field above 12.
  const american = read(
    "time,P,Q,U5\n11/13/2026 11:45:00 PM,20,15000,1.5\n11/14/2026 12:00:00 AM,21,15000,1.5\n",
  );
  expect(american.times).toEqual(["2026-11-13T23:45:00", "2026-11-14T00:00:00"]);
  expect(read("time,P,Q,U5\n03/04/2026 10:00,20,15000,1.5\n").notes.join("\n")).toMatch(/read day first/);
});

it("sorts rows that are not in time order and reads unreadable cells and rows as missing, with a note", () => {
  const series = read(
    "time,P,Q,U5\n2026-11-02T00:15:00+01:00,22.5,2x,2\n2026-11-02T00:00:00+01:00,20,15000,-1\nAverage,21,15000,2\n",
  );
  expect(series.times).toEqual(["2026-11-02T00:00:00+01:00", "2026-11-02T00:15:00+01:00"]);
  expect(series.values.get("activePower")).toEqual([20, 22.5]);
  expect(series.values.get("reactivePower")).toEqual([15, null]);
  expect(series.values.get("harmonicVoltage@5")).toEqual([null, 0.02]);
  const notes = series.notes.join("\n");
  expect(notes).toMatch(/not in time order and were sorted/);
  expect(notes).toMatch(/1 row without a readable time skipped \(first row 3: "Average"\)/);
  expect(notes).toMatch(/Q: cells that are not numbers are read as missing: 1 \(first row 1: "2x"\)/);
  expect(notes).toMatch(/U5: negative values are read as missing: 1/);
  const factor = parseMeasurements(
    JSON.stringify({
      ...base(),
      columns: [...base().columns.slice(0, 3), { name: "PF", quantity: "powerFactor", unit: "1" }],
      rows: [[rows[0]?.[0], 1, 2, 1.2]],
    }),
    undefined,
    "meas-test",
  );
  expect(factor.values.get("powerFactor")).toEqual([null]);
  expect(factor.notes.join("\n")).toMatch(/PF: values outside -1..1 are read as missing: 1/);
});

it("converts energy per interval to the average power and reads a year of 15-minute data", () => {
  const energy = {
    ...csvFile(),
    columns: [
      { name: "time", quantity: "time" },
      { name: "Ea", quantity: "activePower", unit: "kWh" },
      { name: "Er", quantity: "reactivePower", unit: "kvarh" },
    ],
  };
  const lines = ["time;Ea;Er"];
  const start = Date.parse("2026-01-01T00:00:00Z");
  for (let index = 0; index < 35040; index += 1)
    lines.push(`${new Date(start + index * 900_000).toISOString()};5;2,5`);
  const year = read(lines.join("\n"), energy);
  expect(year.times).toHaveLength(35040);
  expect(year.values.get("activePower")?.[0]).toBeCloseTo(20, 9); // 5 kWh in 15 min
  expect(year.values.get("reactivePower")?.[35039]).toBeCloseTo(10, 9);
  expect(year.notes.join("\n")).toMatch(/Ea is energy per interval \(kWh\): converted to the average power/);
  expect(
    problem(
      { ...energy, columns: [energy.columns[0], { name: "Ea", quantity: "voltage", unit: "kWh" }] },
      "",
    ),
  ).toMatch(/columns\[1\]\.unit/);
});

it("fills what the file does not state with defaults and lists them", () => {
  const { origin: _origin, conventions: _conventions, frequency: _frequency, ...rest } = base();
  const bare = parseMeasurements(
    JSON.stringify({ ...rest, source: { title: "My analyser export" }, rows }),
    undefined,
    "meas-test",
  );
  expect(bare.file.origin).toBe("measured");
  expect(bare.file.frequency).toBeUndefined();
  expect(bare.file.conventions).toEqual({
    power: "load",
    reactive: "undeclared",
    reactiveSign: "inductive-positive",
    powerFactor: "unsigned",
  });
  expect(bare.assumed.join("\n")).toMatch(/states no origin: it is taken as measured/);
  expect(bare.assumed.join("\n")).toMatch(
    /power: load .*reactive sign: inductive Q is positive.*power factor: unsigned/,
  );
});

it("refuses a file whose columns, header or rows cannot be read, saying what was found", () => {
  const withColumn = (column: Record<string, unknown>) => ({
    ...base(),
    columns: [...base().columns.slice(0, 3), column],
    rows,
  });
  expect(problem(withColumn({ name: "U5", quantity: "harmonicVoltage", order: 5, unit: "kW" }))).toMatch(
    /columns\[3\]\.unit/,
  );
  expect(problem(withColumn({ name: "U5", quantity: "harmonicVoltage", unit: "%" }))).toMatch(/order/);
  expect(problem(withColumn({ name: "S", quantity: "apparentPower", unit: "kvar" }))).toMatch(
    /apparent-power/,
  );
  expect(problem(withColumn({ name: "P", quantity: "voltage", unit: "V" }))).toMatch(/twice/);
  expect(problem({ ...base(), columns: [base().columns[1], base().columns[0]], rows })).toMatch(
    /first column/,
  );
  // The header that was found and the names that are expected.
  expect(problem(csvFile(), csv.replace("time,P,Q,U5", "Zeit,P,Q,U7"))).toMatch(
    /Header found: "Zeit,P,Q,U7"\. Column names expected: time, P, Q, U5 \(not found: time, U5\)/,
  );
  // A decimal comma in a comma-separated file cannot be assigned to the columns.
  expect(problem(csvFile(), "time,P,Q,U5\n2026-11-02T00:00:00+01:00,22,5,15000,1,5\n")).toMatch(
    /every row has more cells than the header \(row 1 has 6 cells, the header 4\).*decimal comma/,
  );
  expect(problem({ ...base(), rows: [["not a time", 1, 2, 3]] })).toMatch(
    /no row has a readable time \(row 1: "not a time"\)/,
  );
  expect(problem({ ...base(), rows: [[rows[0]?.[0], 1, 2]] })).toMatch(/row 1.*4 cells/);
  expect(problem({ ...base(), rows, source: { ...base().source, uri: "https://x.test/?token=1" } })).toBe(
    "parsed",
  );
  expect(problem({ ...base(), rows, source: { ...base().source, uri: "file:///C:/x" } })).toMatch(
    /source\.uri/,
  );
  expect(problem({ ...base(), rows, extra: 1 })).toMatch(/extra|Unrecognized/);
  expect(problem({ ...base(), rows }, undefined)).toBe("parsed");
  expect(problem({ ...base(), id: "meas-other", rows })).toMatch(/file name/);
  expect(problem({ ...base(), rows, csv: "meas-test.csv" })).toMatch(/either rows or csv/);
  expect(problem({ ...base(), nominalVoltage: { value: 400, unit: "kW" }, rows })).toMatch(/nominalVoltage/);
});

it("reads the fixture through the workbench folder and stamps both files", async () => {
  const root = await mkdtemp(join(tmpdir(), "vera-meas-"));
  roots.push(root);
  await mkdir(join(root, powerMeasurementsDir));
  for (const name of ["meas-fictional-mdb-day.json", "meas-fictional-mdb-day.csv"])
    await writeFile(join(root, powerMeasurementsDir, name), await readFile(join(fixtures, name)));
  const { series, stamp } = await readMeasurementFile(root, "meas-fictional-mdb-day");
  expect(series.file.origin).toBe("fictional");
  expect(series.times).toHaveLength(96);
  expect(series.notes).toEqual([]);
  expect(stamp).toMatchObject({ id: "meas-fictional-mdb-day", rows: 96, origin: "fictional" });
  expect(stamp.sha256).toMatch(/^[0-9a-f]{64}$/);
  await expect(readMeasurementFile(root, "meas-missing")).rejects.toThrow(/does not exist/);
  await expect(readMeasurementFile(root, "../x")).rejects.toThrow(/not a valid id/);
  await rm(join(root, powerMeasurementsDir, "meas-fictional-mdb-day.csv"));
  await expect(readMeasurementFile(root, "meas-fictional-mdb-day")).rejects.toThrow(/csv.*does not exist/);
});
