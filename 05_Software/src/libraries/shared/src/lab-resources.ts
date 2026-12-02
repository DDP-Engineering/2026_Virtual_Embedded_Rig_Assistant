import { z } from "zod";

/**
 * The workbench registry of bench resources, `lab/resources.json` (spec REQ-DATA-f2cbfc23 §1). One file per
 * workbench: the host reads its identity fields to reserve resources, plugin helpers read the whole entry. Identity
 * kinds are data: `visa` (instruments, LAB-01), `probe` (debug probes, LAB-04, spec REQ-DATA-d7da2a71 §4),
 * `power-monitor` (Joulescope energy analyzers, LAB-05, spec REQ-DATA-dd3e4fe1 §4), `bus-adapter`, `ble-device` and
 * `linux-board` (IoT plugins), `modbus-device` (the modbus plugin), `opcua-server` (the opcua plugin), `codesys-runtime`
 * (the codesys plugin) and `camera` (vision-camera, spec REQ-DATA-2be517ef §2); later kinds (NIC, endpoint, lab host) add
 * a branch here and a key function below.
 */
export const LAB_REGISTRY_PATH = "lab/resources.json";
export const LAB_REGISTRY_BYTES = 256 * 1024;

const printable = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[\x20-\x7e]+$/, "Use printable ASCII.");
const positive = z.number().positive();

const visaEntrySchema = z
  .strictObject({
    alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
    kind: z.literal("visa"),
    resource: printable(256),
    serial: printable(64).optional(),
    profile: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    backend: z.enum(["py", "ivi"]).optional(),
    limits: z
      .record(
        z.string().regex(/^[A-Za-z0-9_-]{1,16}$/),
        z
          .record(z.string().regex(/^[a-z][a-z0-9-]{0,31}$/), positive)
          .refine((value) => Object.keys(value).length <= 8, "Declare at most 8 quantities."),
      )
      .refine((value) => Object.keys(value).length <= 16, "Declare at most 16 channels.")
      .optional(),
    note: z.string().max(256).optional(),
  })
  .superRefine((entry, ctx) => {
    try {
      visaResourceKeys(entry.resource);
    } catch (error) {
      ctx.addIssue({ code: "custom", path: ["resource"], message: (error as Error).message });
    }
  });
/** A probe's USB VID:PID and serial; the serial reaches OpenOCD inside a Tcl command, so it has no Tcl metacharacter. */
const PROBE = /^([0-9A-Fa-f]{4}):([0-9A-Fa-f]{4}):([A-Za-z0-9._-]{1,64})$/;
const probeEntrySchema = z.strictObject({
  alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  kind: z.literal("probe"),
  resource: z.string().regex(PROBE, "Use VID:PID:SERIAL: four hex digits each and the probe's serial."),
  profile: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  note: z.string().max(256).optional(),
});
/** A Joulescope as pyjoulescope_driver names it: backend `u`, model, serial (only the JS220 has a profile). */
const POWER_MONITOR = /^u\/(js220)\/([A-Za-z0-9_-]{1,32})$/;
const powerMonitorEntrySchema = z.strictObject({
  alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  kind: z.literal("power-monitor"),
  resource: z.string().regex(POWER_MONITOR, "Use the device path u/js220/<serial>."),
  profile: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  note: z.string().max(256).optional(),
});
/** A serial port as a bus adapter entry names it: `COM<n>` or a `/dev/` path. */
const serialPort = z
  .string()
  .regex(/^(?:[Cc][Oo][Mm][1-9]\d{0,2}|\/dev\/[\x21-\x7e]{1,250})$/, "Use COM<n> or a /dev/ path.");
/**
 * Kind `bus-adapter` (spec REQ-DATA-f2cbfc23 §1): a bus adapter reached on its binary serial port (`resource`) with a
 * second port (`terminal`) of the same device; `identity` is its USB key as the bus-tools plugin lists it.
 */
const busAdapterEntrySchema = z
  .strictObject({
    alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
    kind: z.literal("bus-adapter"),
    backend: z.literal("bus-pirate-bpio2"),
    resource: serialPort,
    terminal: serialPort,
    identity: z
      .string()
      .regex(
        /^usb:[0-9A-Fa-f]{4}:[0-9A-Fa-f]{4}:[\x21-\x39\x3b-\x7e]{1,64}$/,
        "Use usb:<vid>:<pid>:<serial>.",
      ),
    power: z
      .strictObject({
        maxMv: z.number().int().min(800).max(5000),
        maxMa: z.number().int().min(1).max(500),
      })
      .optional(),
    note: z.string().max(256).optional(),
  })
  .refine((entry) => serialPortKey(entry.resource) !== serialPortKey(entry.terminal), {
    path: ["terminal"],
    message: "The terminal port must differ from the resource port.",
  });
/**
 * Kind `ble-device` (spec REQ-DATA-f2cbfc23 §1): a Bluetooth Low Energy device the ble-tools plugin reaches by its
 * identity address. A random address must be static (first octet's two most significant bits set): private addresses
 * change. `profile` names the device profile the unit follows; `serial` is the value its identity characteristic reports.
 */
const bleDeviceEntrySchema = z
  .strictObject({
    alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
    kind: z.literal("ble-device"),
    address: z
      .string()
      .regex(/^[0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5}$/, "Use six colon-separated hex octets."),
    addressType: z.enum(["public", "random"]),
    profile: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    serial: printable(64).optional(),
    adapter: z
      .string()
      .regex(/^hci(?:[0-9]|[1-9][0-9])$/, "Use a BlueZ adapter name hci0 to hci99.")
      .optional(),
    note: z.string().max(256).optional(),
  })
  .refine(
    (entry) =>
      entry.addressType === "public" || (Number.parseInt(entry.address.slice(0, 2), 16) & 0xc0) === 0xc0,
    { path: ["address"], message: "A random address must be static; private addresses change." },
  );
/** A SHA-256 key fingerprint as OpenSSH prints it (`SHA256:` and 43 unpadded base64 characters). */
const fingerprint = z.string().regex(/^SHA256:[A-Za-z0-9+/]{43}$/, "Use SHA256:<43 base64 characters>.");
const rootSegment = /^[A-Za-z0-9._-]+$/;
/**
 * Kind `linux-board` (spec REQ-DATA-f2cbfc23 §1): a Linux board (a Raspberry Pi) the raspberry-pi-linux plugin reaches
 * over SSH as an unprivileged `user`. `host` and `user` are enough: the port is 22, the host key is learned on first
 * use as `ssh` learns it and projects go to `~/vera-projects`. `hostKeys` pins the key by fingerprint instead,
 * `identity` makes the plugin check which board answers, and `root` names another absolute projects folder.
 */
const linuxBoardEntrySchema = z.strictObject({
  alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  kind: z.literal("linux-board"),
  host: z
    .string()
    .regex(
      /^(?:[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252})|[0-9A-Fa-f:.]{2,45})$/,
      "Use a host name, an IPv4 address or an IPv6 address without brackets.",
    ),
  port: z.number().int().min(1).max(65_535).optional(),
  user: z
    .string()
    .regex(/^[a-z_][a-z0-9_-]{0,31}$/, "Use a lower-case login name.")
    .refine((user) => user !== "root", "Use an unprivileged user; root is refused."),
  hostKeys: z.array(fingerprint).max(4).optional(),
  agentKey: fingerprint.optional(),
  identity: z
    .strictObject({
      serial: z
        .string()
        .regex(/^[0-9A-Fa-f]{8,32}$/)
        .optional(),
      machineId: z
        .string()
        .regex(/^[0-9a-f]{32}$/)
        .optional(),
      model: printable(128).optional(),
    })
    .optional(),
  root: z
    .string()
    .max(256)
    .refine((root) => {
      const segments = root.split("/");
      return (
        segments[0] === "" &&
        segments.length >= 3 &&
        segments.length <= 17 &&
        segments.slice(1).every((segment) => rootSegment.test(segment) && segment !== "." && segment !== "..")
      );
    }, "Use an absolute path of 2 to 16 segments of letters, digits, dot, underscore and dash, without . or ...")
    .optional(),
  note: z.string().max(256).optional(),
});
/** A host as a linux-board or modbus-device entry names it: a name, an IPv4 address or an IPv6 address without brackets. */
const hostName = z
  .string()
  .regex(
    /^(?:[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252})|[0-9A-Fa-f:.]{2,45})$/,
    "Use a host name, an IPv4 address or an IPv6 address without brackets.",
  );
/** Serial line speeds a modbus-device entry may declare. */
const MODBUS_BAUD = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200] as const;
/**
 * Kind `modbus-device` (spec REQ-DATA-f2cbfc23 §1, fields in REQ-DATA-50e0a9b5 §3): a Modbus server the modbus plugin
 * reaches over TCP (`host`, `port` 502) or as an RTU unit on a serial line (`resource`, `baud`, `parity` even,
 * `stopBits` 1). `unit` never 0 (broadcast). `identity` names the basic device identification the unit must report.
 */
const modbusDeviceEntrySchema = z
  .strictObject({
    alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
    kind: z.literal("modbus-device"),
    transport: z.enum(["tcp", "rtu"]),
    host: hostName.optional(),
    port: z.number().int().min(1).max(65_535).optional(),
    resource: serialPort.optional(),
    baud: z
      .number()
      .int()
      .refine(
        (baud) => (MODBUS_BAUD as readonly number[]).includes(baud),
        `Use one of ${MODBUS_BAUD.join(", ")}.`,
      )
      .optional(),
    parity: z.enum(["none", "even", "odd"]).optional(),
    stopBits: z.union([z.literal(1), z.literal(2)]).optional(),
    unit: z.number().int().min(1).max(255),
    identity: z
      .strictObject({
        vendor: printable(64).optional(),
        product: printable(64).optional(),
        revision: printable(64).optional(),
      })
      .refine((identity) => Object.keys(identity).length > 0, "Declare at least one identity field.")
      .optional(),
    note: z.string().max(256).optional(),
  })
  .superRefine((entry, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (entry.transport === "tcp") {
      if (entry.host === undefined) issue("host", "A tcp device needs a host.");
      for (const key of ["resource", "baud", "parity", "stopBits"] as const)
        if (entry[key] !== undefined) issue(key, "Only an rtu device has serial line settings.");
    } else {
      if (entry.resource === undefined) issue("resource", "An rtu device needs its serial port.");
      if (entry.baud === undefined) issue("baud", "An rtu device needs its baud rate.");
      for (const key of ["host", "port"] as const)
        if (entry[key] !== undefined) issue(key, "Only a tcp device has a host and port.");
      if (entry.unit > 247) issue("unit", "An rtu unit is 1 to 247.");
    }
  });
/**
 * An `opc.tcp` endpoint URL as an `opcua-server` entry names it: a host name, an IPv4 address or a bracketed IPv6
 * address, an optional port (4840) and path; no user info, query or fragment.
 */
const OPCUA_ENDPOINT =
  /^opc\.tcp:\/\/(\[[0-9A-Fa-f:.]{2,45}\]|[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252}))(?::(\d{1,5}))?(\/[\x21\x22\x24-\x3e\x40-\x7e]{0,200})?$/;
/** The host (lower-case, without brackets) and port of an `opc.tcp` endpoint the schema accepted. */
export function opcuaEndpointAddress(endpoint: string): { host: string; port: number } {
  const match = OPCUA_ENDPOINT.exec(endpoint);
  if (!match?.[1]) throw Error(`Not an opc.tcp endpoint: ${endpoint}`);
  return { host: match[1].replace(/^\[|\]$/g, "").toLowerCase(), port: match[2] ? Number(match[2]) : 4840 };
}
/**
 * Kind `opcua-server` (spec REQ-DATA-f2cbfc23 §1, fields in REQ-DATA-cc17ab09 §3): an OPC UA server the opcua plugin
 * reaches at its `endpoint`; security, identity and nodes live in the plugin's profile.
 */
const opcuaServerEntrySchema = z.strictObject({
  alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  kind: z.literal("opcua-server"),
  endpoint: z
    .string()
    .max(256)
    .regex(OPCUA_ENDPOINT, "Use opc.tcp://<host>[:<port>][/<path>] without user info, query or fragment.")
    .refine((endpoint) => {
      const port = OPCUA_ENDPOINT.exec(endpoint)?.[2];
      return port === undefined || (Number(port) >= 1 && Number(port) <= 65_535);
    }, "Use a port from 1 to 65535."),
  note: z.string().max(256).optional(),
});
/**
 * Kind `codesys-runtime` (spec REQ-DATA-8443e166 §6): a CODESYS Control soft PLC in the lab that the codesys plugin
 * reaches through the named CODESYS gateway at the device `address`; `deviceName` is the node name it must report.
 */
const codesysRuntimeEntrySchema = z.strictObject({
  alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  kind: z.literal("codesys-runtime"),
  gateway: z
    .string()
    .regex(
      /^[A-Za-z0-9._-](?:[A-Za-z0-9 ._-]{0,62}[A-Za-z0-9._-])?$/,
      "Use the CODESYS gateway name (1-64 characters).",
    ),
  /** Where the runtime listens (default 127.0.0.1:11740); the gateway finds its device address from it. */
  host: hostName.optional(),
  port: z.number().int().min(1).max(65_535).optional(),
  /** A device address that replaces the gateway's lookup by host and port. */
  address: z
    .string()
    .regex(
      /^[0-9A-Fa-f]{1,4}(?:\.[0-9A-Fa-f]{1,4}){0,15}$/,
      "Use a device address of hex groups joined by '.'.",
    )
    .optional(),
  runtime: z.enum(["control-win", "control-linux"]),
  deviceName: z.string().regex(/^[ -~]{1,64}$/, "Use 1 to 64 printable ASCII characters."),
  /**
   * Declares a soft PLC without field I/O for tests: only then may codesys-tool test (plc-testing, spec
   * REQ-DATA-1c345177 §9) write its inputs. Real HIL with field I/O needs its own explicit setup.
   */
  injection: z.literal("simulated-io").optional(),
  note: z.string().max(256).optional(),
});
/**
 * Kind `camera` (spec REQ-DATA-f2cbfc23 §1): a video device the vision-camera plugin selects by identity, never by
 * index - `usb:VVVV:PPPP` (USB vendor and product id) or `name:<device name>` for a camera without a USB identity (a
 * virtual camera). `match` is a text the operating system's device path must contain, to tell identical models apart.
 */
const CAMERA = /^(?:usb:([0-9A-Fa-f]{4}):([0-9A-Fa-f]{4})|name:([ -~]{1,128}))$/;
const cameraEntrySchema = z.strictObject({
  alias: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
  kind: z.literal("camera"),
  resource: z.string().regex(CAMERA, "Use usb:VVVV:PPPP (four hex digits each) or name:<device name>."),
  match: printable(128).optional(),
  note: z.string().max(256).optional(),
});
export const labResourceSchema = z.union([
  visaEntrySchema,
  probeEntrySchema,
  powerMonitorEntrySchema,
  busAdapterEntrySchema,
  bleDeviceEntrySchema,
  linuxBoardEntrySchema,
  modbusDeviceEntrySchema,
  opcuaServerEntrySchema,
  codesysRuntimeEntrySchema,
  cameraEntrySchema,
]);
export type LabResource = z.infer<typeof labResourceSchema>;
export const labResourceKindSchema = z.enum([
  "visa",
  "probe",
  "power-monitor",
  "bus-adapter",
  "ble-device",
  "linux-board",
  "modbus-device",
  "opcua-server",
  "codesys-runtime",
  "camera",
]);
export type LabResourceKind = z.infer<typeof labResourceKindSchema>;

export const labRegistrySchema = z
  .strictObject({
    format: z.literal(1),
    resources: z.array(labResourceSchema).min(1).max(64),
  })
  .superRefine((registry, ctx) => {
    const seen = new Set<string>();
    for (const [index, resource] of registry.resources.entries()) {
      if (seen.has(resource.alias))
        ctx.addIssue({
          code: "custom",
          path: ["resources", index, "alias"],
          message: "Use each alias once.",
        });
      seen.add(resource.alias);
    }
  });
export type LabRegistry = z.infer<typeof labRegistrySchema>;

const BOARD = "(\\d*)";
const HOST = "([A-Za-z0-9](?:[A-Za-z0-9.-]{0,252})|\\[[0-9A-Fa-f:.]{2,45}\\])";
const NUMBER = "(0x[0-9A-Fa-f]{1,4}|\\d{1,5})";
const ASRL = /^ASRL(?:(\d{1,3})|COM(\d{1,3})|(\/dev\/[\x21-\x7e]+?))::INSTR$/i;
const USB = new RegExp(
  `^USB${BOARD}::${NUMBER}::${NUMBER}::([\\x21-\\x39\\x3b-\\x7e]{1,64})(?:::(\\d{1,3}))?::(?:INSTR|RAW)$`,
  "i",
);
const TCPIP = new RegExp(`^TCPIP${BOARD}::${HOST}(?:::([A-Za-z0-9,_.-]{1,64}))?::INSTR$`, "i");
const SOCKET = new RegExp(`^TCPIP${BOARD}::${HOST}::(\\d{1,5})::SOCKET$`, "i");
const GPIB = new RegExp(`^GPIB${BOARD}::(\\d{1,2})(?:::(\\d{1,3}))?::INSTR$`, "i");

function word(text: string): number {
  const value = text.toLowerCase().startsWith("0x") ? Number.parseInt(text.slice(2), 16) : Number(text);
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) throw Error("A USB id is a 16-bit number.");
  return value;
}
const hex4 = (value: number) => value.toString(16).padStart(4, "0");

/** The key of a serial port as the runner's serial-port guard names it (COMn upper-cased, /dev paths verbatim). */
export function serialPortKey(port: string): string {
  return `serial:${/^com\d+$/i.test(port) ? port.toUpperCase() : port}`;
}

/**
 * Identity keys of a VISA resource name (spec REQ-DATA-f2cbfc23 §2): spellings of one connection share a key;
 * a declared serial number adds `serial-number:<value>`. Throws for any other syntax.
 */
export function visaResourceKeys(resource: string, serial?: string): string[] {
  const keys = [connectionKey(resource)];
  if (serial !== undefined) keys.push(`serial-number:${serial.toLowerCase()}`);
  return keys;
}

/** The key of the connection a VISA resource name opens. */
function connectionKey(resource: string): string {
  const asrl = ASRL.exec(resource);
  if (asrl) return asrl[3] ? serialPortKey(asrl[3]) : `serial:COM${Number(asrl[1] ?? asrl[2])}`;
  const usb = USB.exec(resource);
  if (usb)
    return `usb:${hex4(word(usb[2] as string))}:${hex4(word(usb[3] as string))}:${(usb[4] as string).toLowerCase()}`;
  const socket = SOCKET.exec(resource);
  if (socket) {
    const port = Number(socket[3]);
    if (port < 1 || port > 65_535) throw Error("A SOCKET resource needs a port from 1 to 65535.");
    return `tcpip:${(socket[2] as string).toLowerCase()}`;
  }
  const tcpip = TCPIP.exec(resource);
  if (tcpip) {
    const host = (tcpip[2] as string).toLowerCase();
    const device = tcpip[3]?.toLowerCase();
    return device === undefined || /^(?:inst|hislip)\d+$/.test(device)
      ? `tcpip:${host}`
      : `tcpip:${host}/${device}`;
  }
  const gpib = GPIB.exec(resource);
  if (gpib) {
    const primary = Number(gpib[2]);
    const secondary = gpib[3] === undefined ? undefined : Number(gpib[3]);
    if (primary > 30 || (secondary !== undefined && (secondary < 96 || secondary > 126)))
      throw Error("A GPIB address is 0..30, a secondary address 96..126.");
    return `gpib:${Number(gpib[1] || 0)}:${primary}${secondary === undefined ? "" : `:${secondary}`}`;
  }
  throw Error("Use a VISA resource name of the form ASRL, USB, TCPIP (INSTR or SOCKET) or GPIB.");
}

/**
 * Identity keys of a debug probe `VID:PID:SERIAL`: `probe:<vid>:<pid>:<serial>` and `probe:<vid>:<pid>`, lower-cased,
 * as the runner keys probe-rs `--probe` selectors, so a selector naming the probe, or only its model, is BUSY too.
 */
export function probeResourceKeys(resource: string): string[] {
  const found = PROBE.exec(resource);
  if (!found) throw Error("Use a probe resource VID:PID:SERIAL.");
  const model = `${(found[1] as string).toLowerCase()}:${(found[2] as string).toLowerCase()}`;
  return [`probe:${model}:${(found[3] as string).toLowerCase()}`, `probe:${model}`];
}

/** The identity key of a power monitor `u/<model>/<serial>`: `power-monitor:<model>:<serial>`, lower-cased. */
export function powerMonitorResourceKeys(resource: string): string[] {
  const found = POWER_MONITOR.exec(resource);
  if (!found) throw Error("Use a power monitor resource u/js220/<serial>.");
  return [`power-monitor:${found[1] as string}:${(found[2] as string).toLowerCase()}`];
}

/**
 * The identity key of a camera: `camera:usb:<vvvv>:<pppp>` or `camera:name:<lower-case name>`. A `match` text does not
 * enter the key, so two cameras of one model are one reservation (as two probes of one model are).
 */
export function cameraResourceKeys(resource: string): string[] {
  const found = CAMERA.exec(resource);
  if (!found) throw Error("Use a camera resource usb:VVVV:PPPP or name:<device name>.");
  if (found[3] !== undefined) return [`camera:name:${found[3].toLowerCase()}`];
  return [`camera:usb:${(found[1] as string).toLowerCase()}:${(found[2] as string).toLowerCase()}`];
}

/** The identity keys of a registry entry. */
export function labResourceKeys(entry: LabResource): string[] {
  if (entry.kind === "probe") return probeResourceKeys(entry.resource);
  if (entry.kind === "power-monitor") return powerMonitorResourceKeys(entry.resource);
  if (entry.kind === "bus-adapter")
    return [serialPortKey(entry.resource), serialPortKey(entry.terminal), entry.identity.toLowerCase()];
  if (entry.kind === "ble-device") return [`ble:${entry.address.toLowerCase()}`];
  if (entry.kind === "camera") return cameraResourceKeys(entry.resource);
  if (entry.kind === "linux-board") return [`ssh:${entry.host.toLowerCase()}:${entry.port ?? 22}`];
  if (entry.kind === "opcua-server") {
    const { host, port } = opcuaEndpointAddress(entry.endpoint);
    return [`opcua:${host}:${port}`];
  }
  if (entry.kind === "codesys-runtime")
    return [`codesys:${(entry.host ?? "127.0.0.1").toLowerCase()}:${entry.port ?? 11_740}`];
  if (entry.kind === "modbus-device")
    return entry.transport === "tcp"
      ? [`modbus-tcp:${(entry.host as string).toLowerCase()}:${entry.port ?? 502}`]
      : [serialPortKey(entry.resource as string)];
  return visaResourceKeys(entry.resource, entry.serial);
}
