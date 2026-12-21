import { z } from "zod";

export const MACHINE_PATH_MAX = 4096;
export const MACHINE_TEXT_MAX = 200;
export const MACHINE_LIST_MAX = 64;

const text = z.string().max(MACHINE_TEXT_MAX);
const usbId = z.string().regex(/^[0-9a-f]{4}$/);

export const machineSerialPortSchema = z.strictObject({
  name: text,
  description: text.optional(),
  manufacturer: text.optional(),
  usb: z.strictObject({ vendorId: usbId, productId: usbId }).optional(),
});
export type MachineSerialPort = z.infer<typeof machineSerialPortSchema>;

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
