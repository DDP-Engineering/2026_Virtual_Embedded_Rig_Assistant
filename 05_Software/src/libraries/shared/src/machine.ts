import { z } from "zod";

/** Longest folder path kept in a machine snapshot; longer values are cut before parsing. */
export const MACHINE_PATH_MAX = 4096;
/** Longest descriptive value (OS, CPU, port description) kept in a machine snapshot. */
export const MACHINE_TEXT_MAX = 200;
/** Most folders or serial ports kept in a machine snapshot. */
export const MACHINE_LIST_MAX = 64;

const text = z.string().max(MACHINE_TEXT_MAX);
const usbId = z.string().regex(/^[0-9a-f]{4}$/);

/** One serial port of a machine snapshot (REQ-FUNC-4f6389c5). */
export const machineSerialPortSchema = z.strictObject({
  name: text,
  description: text.optional(),
  manufacturer: text.optional(),
  usb: z.strictObject({ vendorId: usbId, productId: usbId }).optional(),
});
export type MachineSerialPort = z.infer<typeof machineSerialPortSchema>;

/**
 * The machine a session works on, recorded once at its first request when the workbench turns Environment
 * context on (REQ-FUNC-4f6389c5, `.agentic/specs/REQ-FUNC-4f6389c5.md`). A part that could not be read is
 * `unavailable`; nothing is masked.
 */
export const machineSnapshotSchema = z.strictObject({
  system: z.discriminatedUnion("state", [
    z.strictObject({
      state: z.literal("known"),
      os: text,
      version: text,
      build: text.optional(),
      arch: z.string().max(40),
      cpu: text,
      cores: z.number().int().positive().max(65_536),
      memoryBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    }),
    z.strictObject({ state: z.literal("unavailable") }),
  ]),
  folders: z.strictObject({
    workbench: z.string().max(MACHINE_PATH_MAX),
    additional: z.array(z.string().max(MACHINE_PATH_MAX)).max(MACHINE_LIST_MAX),
  }),
  git: z.discriminatedUnion("state", [
    z.strictObject({
      state: z.literal("repository"),
      branch: z.string().max(250).optional(),
      commit: z.string().max(64).optional(),
      /** Uncommitted changes to tracked files; absent when they could not be read. */
      changes: z.boolean().optional(),
    }),
    z.strictObject({ state: z.literal("none") }),
    z.strictObject({ state: z.literal("unavailable") }),
  ]),
  serial: z.discriminatedUnion("state", [
    z.strictObject({
      state: z.literal("listed"),
      ports: z.array(machineSerialPortSchema).max(MACHINE_LIST_MAX),
    }),
    z.strictObject({ state: z.literal("unavailable") }),
  ]),
});
export type MachineSnapshot = z.infer<typeof machineSnapshotSchema>;
