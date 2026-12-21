import { z } from "zod";
import { noControlCharacters } from "./hil-plan.js";

export type HilAttemptStatus = "pass" | "fail" | "blocked" | "error" | "incomplete";
export interface HilFirmware {
  readonly path: string;
  readonly format: "elf" | "hex" | "bin";
  readonly address?: string | undefined;
}
export interface HilBuildContext {
  readonly firmware: HilFirmware | undefined;
  readonly folder: string;
}
// biome-ignore lint/suspicious/noExplicitAny: each adapter types its own parameters.
export interface HilAdapter<P = any> {
  readonly use: string;
  readonly program?: string;
  readonly params: z.ZodType<P>;
  args(params: P, context: HilBuildContext): string[];
  repeatable(params: P): boolean;
  readonly background: boolean;
  readonly flashes: boolean;
  resets(params: P): boolean;
  readonly formats?: readonly HilFirmware["format"][];
  readonly readsFirmware?: boolean;
  probes(params: P): string[];
  readonly folders: boolean;
  readonly captures?: boolean;
  outcome(exitCode: number | null, output: string): HilAttemptStatus;
}

const registry = new Map<string, HilAdapter>();
export function registerHilAdapter<P>(adapter: HilAdapter<P>): void {
  if (registry.has(adapter.use)) throw Error(`HIL adapter ${adapter.use} is already registered.`);
  registry.set(adapter.use, adapter as HilAdapter);
}
export function hilAdapter(use: string): HilAdapter | undefined {
  return registry.get(use);
}
export function hilAdapterNames(): string[] {
  return [...registry.keys()].sort();
}
export function hilNeedsFirmware(adapter: HilAdapter): boolean {
  return adapter.formats !== undefined || adapter.readsFirmware === true;
}
function image(firmware: HilFirmware | undefined): HilFirmware {
  if (!firmware) throw Error("This step needs the plan's firmware.");
  return firmware;
}

const noOption = "A value must not start with '-'.";
const plain = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine(noControlCharacters, "Use no control characters.")
    .refine((value) => !value.startsWith("-"), noOption);
const probe = z
  .string()
  .regex(
    /^[0-9A-Fa-f]{4}:[0-9A-Fa-f]{4}(?:[:-][A-Za-z0-9_.]{1,64})?$/,
    "Use VID:PID[:SERIAL] or VID:PID-INTERFACE.",
  );
const chip = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/);
const port = z
  .string()
  .regex(
    /^(?:COM[1-9][0-9]{0,2}|\/dev\/tty[A-Za-z0-9._-]{1,64}|\/dev\/serial\/by-id\/[A-Za-z0-9._:+-]{1,200})$/,
    "Use COMn, /dev/tty* or /dev/serial/by-id/*.",
  );
const baud = z.number().int().min(1).max(4_000_000);
const duration = z.number().min(0.1).max(3600);
const alias = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/, "Use a lab/resources.json alias.");
const channel = z.string().regex(/^[A-Za-z0-9_]{1,16}$/);
const quantity = z.number().positive().max(1e6);

const zeroPasses = (code: number | null): HilAttemptStatus => (code === 0 ? "pass" : "error");
const probeVerifyOutcome = (code: number | null, output: string): HilAttemptStatus =>
  code !== 0 ? "error" : output.includes("Verification successful") ? "pass" : "fail";
const serialOutcome = (code: number | null): HilAttemptStatus =>
  code === 0 ? "pass" : code === 4 ? "fail" : "error";
const scpiOutcome = (code: number | null): HilAttemptStatus =>
  code === 0 ? "pass" : code === 1 ? "fail" : code === 2 ? "blocked" : "error";
const validateOutcome = (code: number | null): HilAttemptStatus =>
  code === 0 ? "pass" : code === 1 ? "fail" : code === 3 ? "incomplete" : "error";

const never = () => false;
const always = () => true;
const none = () => [];
const base = {
  background: false,
  flashes: false,
  folders: false,
  captures: false,
  resets: never,
  probes: none,
} as const;

const target = z.strictObject({ probe, chip });
type Target = z.infer<typeof target>;
const targetArgs = (params: Target) => ["--probe", params.probe, "--chip", params.chip, "--non-interactive"];
const imageArgs = (firmware: HilFirmware) => [
  "--binary-format",
  firmware.format,
  ...(firmware.address ? ["--base-address", firmware.address] : []),
  firmware.path,
];
registerHilAdapter({
  ...base,
  use: "probe-rs.list",
  program: "probe-rs",
  params: z.strictObject({}),
  args: () => ["list"],
  repeatable: always,
  outcome: zeroPasses,
});
registerHilAdapter<Target>({
  ...base,
  use: "probe-rs.flash",
  program: "probe-rs",
  params: target,
  args: (params, { firmware }) => ["download", ...targetArgs(params), ...imageArgs(image(firmware))],
  repeatable: never,
  flashes: true,
  formats: ["elf", "hex", "bin"],
  probes: (params) => [params.probe],
  outcome: zeroPasses,
});
registerHilAdapter<Target>({
  ...base,
  use: "probe-rs.verify",
  program: "probe-rs",
  params: target,
  args: (params, { firmware }) => ["verify", ...targetArgs(params), ...imageArgs(image(firmware))],
  repeatable: always,
  formats: ["elf", "hex", "bin"],
  probes: (params) => [params.probe],
  outcome: probeVerifyOutcome,
});
registerHilAdapter<Target>({
  ...base,
  use: "probe-rs.reset",
  program: "probe-rs",
  params: target,
  args: (params) => ["reset", ...targetArgs(params)],
  repeatable: never,
  resets: always,
  probes: (params) => [params.probe],
  outcome: zeroPasses,
});

const espPort = z.strictObject({ port });
const espTarget = z.strictObject({ port, chip });
type EspTarget = z.infer<typeof espTarget>;
const address = (firmware: HilFirmware) => firmware.address ?? "0x0";
registerHilAdapter<z.infer<typeof espPort>>({
  ...base,
  use: "esptool.identify",
  program: "esptool",
  params: espPort,
  args: (params) => ["--port", params.port, "chip-id"],
  repeatable: always,
  resets: always,
  outcome: zeroPasses,
});
registerHilAdapter<EspTarget>({
  ...base,
  use: "esptool.flash",
  program: "esptool",
  params: espTarget,
  args: (params, { firmware }) => [
    "--chip",
    params.chip,
    "--port",
    params.port,
    "write-flash",
    address(image(firmware)),
    image(firmware).path,
  ],
  repeatable: never,
  flashes: true,
  resets: always,
  formats: ["bin"],
  outcome: zeroPasses,
});
registerHilAdapter<EspTarget>({
  ...base,
  use: "esptool.verify",
  program: "esptool",
  params: espTarget,
  args: (params, { firmware }) => [
    "--chip",
    params.chip,
    "--port",
    params.port,
    "verify-flash",
    address(image(firmware)),
    image(firmware).path,
  ],
  repeatable: always,
  resets: always,
  formats: ["bin"],
  outcome: zeroPasses,
});

const capture = z.strictObject({
  port,
  baud,
  duration,
  until: plain(256).optional(),
  reset: z.boolean().optional(),
});
type Capture = z.infer<typeof capture>;
registerHilAdapter<Capture>({
  ...base,
  use: "serial.capture",
  program: "serial",
  params: capture,
  args: (params) => [
    "capture",
    "--port",
    params.port,
    "--baud",
    String(params.baud),
    "--duration",
    String(params.duration),
    ...(params.until === undefined ? [] : ["--until", params.until]),
    ...(params.reset ? ["--reset"] : []),
  ],
  repeatable: (params) => params.reset !== true,
  background: true,
  resets: (params) => params.reset === true,
  outcome: serialOutcome,
});
const send = z.strictObject({
  port,
  baud,
  duration,
  text: plain(512),
  eol: z.enum(["crlf", "lf", "cr", "none"]).optional(),
  until: plain(256).optional(),
});
type Send = z.infer<typeof send>;
registerHilAdapter<Send>({
  ...base,
  use: "serial.send",
  program: "serial",
  params: send,
  args: (params) => [
    "send",
    "--port",
    params.port,
    "--baud",
    String(params.baud),
    "--duration",
    String(params.duration),
    "--text",
    params.text,
    "--eol",
    params.eol ?? "crlf",
    ...(params.until === undefined ? [] : ["--until", params.until]),
  ],
  repeatable: always,
  outcome: serialOutcome,
});

const micropythonOutcome = (code: number | null, output: string): HilAttemptStatus =>
  code === 0
    ? "pass"
    : code === 1
      ? "fail"
      : code === 2
        ? "blocked"
        : /"status":\s*"incomplete"/.test(output)
          ? "incomplete"
          : "error";
const micropythonRun = z.strictObject({
  port,
  identity: plain(300),
  script: plain(512),
  timeout: z.number().int().min(1).max(3500).optional(),
});
type MicropythonRun = z.infer<typeof micropythonRun>;
registerHilAdapter<MicropythonRun>({
  ...base,
  use: "micropython.run",
  program: "micropython-tool",
  params: micropythonRun,
  args: (params, { folder }) => [
    "run-file",
    "--port",
    params.port,
    "--identity",
    params.identity,
    "--source",
    params.script,
    "--timeout",
    String(params.timeout ?? 60),
    "--results-dir",
    folder,
  ],
  repeatable: always,
  resets: always,
  folders: true,
  outcome: micropythonOutcome,
});

const instrument = z.strictObject({ instrument: alias });
type Instrument = z.infer<typeof instrument>;
const results = (folder: string) => ["--results-dir", folder];
for (const operation of ["identify", "status"] as const)
  registerHilAdapter<Instrument>({
    ...base,
    use: `scpi.${operation}`,
    program: "scpi",
    params: instrument,
    args: (params, { folder }) => [operation, "--instrument", params.instrument, ...results(folder)],
    repeatable: always,
    folders: true,
    outcome: scpiOutcome,
  });
const reading = z.strictObject({ instrument: alias, channel: channel.optional() });
registerHilAdapter<z.infer<typeof reading>>({
  ...base,
  use: "scpi.read",
  program: "scpi",
  params: reading,
  args: (params, { folder }) => [
    "read",
    "--instrument",
    params.instrument,
    ...(params.channel ? ["--channel", params.channel] : []),
    ...results(folder),
  ],
  repeatable: always,
  folders: true,
  outcome: scpiOutcome,
});
const channelOf = z.strictObject({ instrument: alias, channel });
registerHilAdapter<z.infer<typeof channelOf>>({
  ...base,
  use: "scpi.capture",
  program: "scpi",
  params: channelOf,
  args: (params, { folder }) => [
    "capture",
    "--instrument",
    params.instrument,
    "--channel",
    params.channel,
    ...results(folder),
  ],
  repeatable: always,
  folders: true,
  captures: true,
  outcome: scpiOutcome,
});
const configure = z.strictObject({
  instrument: alias,
  set: z
    .array(z.string().regex(/^[A-Za-z0-9_.]{1,64}=[A-Za-z0-9_.+-]{1,64}$/, "Use NAME=VALUE."))
    .min(1)
    .max(16),
});
registerHilAdapter<z.infer<typeof configure>>({
  ...base,
  use: "scpi.configure",
  program: "scpi",
  params: configure,
  args: (params, { folder }) => [
    "configure",
    "--instrument",
    params.instrument,
    ...params.set.flatMap((setting) => ["--set", setting]),
    ...results(folder),
  ],
  repeatable: never,
  folders: true,
  outcome: scpiOutcome,
});
const output = z.strictObject({
  instrument: alias,
  channel,
  voltage: quantity,
  current: quantity,
  hold: z.number().int().min(1).max(3500),
});
registerHilAdapter<z.infer<typeof output>>({
  ...base,
  use: "scpi.output",
  program: "scpi",
  params: output,
  args: (params, { folder }) => [
    "output",
    "--instrument",
    params.instrument,
    "--channel",
    params.channel,
    "--voltage",
    String(params.voltage),
    "--current",
    String(params.current),
    "--hold",
    String(params.hold),
    ...results(folder),
  ],
  repeatable: never,
  background: true,
  folders: true,
  outcome: scpiOutcome,
});
registerHilAdapter<Instrument>({
  ...base,
  use: "scpi.close",
  program: "scpi",
  params: instrument,
  args: (params, { folder }) => ["close", "--instrument", params.instrument, ...results(folder)],
  repeatable: never,
  folders: true,
  outcome: scpiOutcome,
});

const powerOutcome = (code: number | null): HilAttemptStatus =>
  code === 0 ? "pass" : code === 2 ? "blocked" : code === 3 ? "incomplete" : "error";
const meter = z.strictObject({ meter: alias });
registerHilAdapter<z.infer<typeof meter>>({
  ...base,
  use: "power.identify",
  program: "power-profile",
  params: meter,
  args: (params, { folder }) => ["identify", "--meter", params.meter, ...results(folder)],
  repeatable: always,
  folders: true,
  outcome: powerOutcome,
});
const conditionName = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/);
const powerCapture = z.strictObject({
  meter: alias,
  duration: z.number().min(0.01).max(3500),
  rate: z.number().int().positive().max(1_000_000),
  currentRange: plain(16).optional(),
  voltageRange: plain(16).optional(),
  markers: z
    .array(z.number().int().min(0).max(3))
    .max(4)
    .refine((value) => new Set(value).size === value.length, "List each marker input once.")
    .optional(),
  conditions: z
    .record(conditionName, z.string().regex(/^[ -~]{1,120}$/))
    .refine((value) => Object.keys(value).length <= 16, "Declare at most 16 conditions.")
    .optional(),
});
registerHilAdapter<z.infer<typeof powerCapture>>({
  ...base,
  use: "power.capture",
  program: "power-profile",
  params: powerCapture,
  args: (params, { firmware, folder }) => [
    "capture",
    "--meter",
    params.meter,
    "--duration",
    String(params.duration),
    "--rate",
    String(params.rate),
    ...(params.currentRange === undefined ? [] : ["--current-range", params.currentRange]),
    ...(params.voltageRange === undefined ? [] : ["--voltage-range", params.voltageRange]),
    ...(params.markers === undefined || params.markers.length === 0
      ? []
      : ["--markers", params.markers.join(",")]),
    ...Object.entries(params.conditions ?? {}).flatMap(([name, value]) => [
      "--condition",
      `${name}=${value}`,
    ]),
    "--firmware",
    image(firmware).path,
    ...results(folder),
  ],
  repeatable: always,
  background: true,
  folders: true,
  captures: true,
  readsFirmware: true,
  outcome: powerOutcome,
});

const evaluate = z.strictObject({ request: z.record(z.string(), z.unknown()) });
export type HilEvaluateParams = z.infer<typeof evaluate>;
registerHilAdapter<HilEvaluateParams>({
  ...base,
  use: "lab-validate.compare",
  program: "lab-validate",
  params: evaluate,
  args: (_params, { folder }) => ["compare", "--request", `${folder}.request.json`, ...results(folder)],
  repeatable: never,
  folders: true,
  outcome: validateOutcome,
});

const awaited = z.strictObject({ step: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/) });
export type HilAwaitParams = z.infer<typeof awaited>;
registerHilAdapter<HilAwaitParams>({
  ...base,
  use: "await",
  params: awaited,
  args: () => [],
  repeatable: never,
  outcome: zeroPasses,
});
