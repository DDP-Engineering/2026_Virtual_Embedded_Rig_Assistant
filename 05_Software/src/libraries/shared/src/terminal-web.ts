import { z } from "zod";
import {
  webAccessSaveSchema,
  webAccessSnapshotSchema,
  webAccessTestResultSchema,
  webAccessTestSchema,
  webProviderIdSchema,
} from "./web-access.js";

export const terminalWebRevision = z.strictObject({
  revision: z.int().nonnegative(),
  workbench: z.string().min(1),
  app: z.boolean(),
  bench: z.boolean(),
});
export const terminalWebSnapshot = terminalWebRevision.extend({
  web: webAccessSnapshotSchema,
  readOnly: z.boolean(),
});
export const terminalWebTestResult = webAccessTestResultSchema.pick({ status: true, durationMs: true });
const request = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("get") }),
  z.strictObject({
    action: z.literal("save"),
    expected: terminalWebRevision,
    web: webAccessSaveSchema.optional(),
    app: z.boolean(),
    bench: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("remove"),
    expected: terminalWebRevision,
    provider: webProviderIdSchema,
  }),
  z.strictObject({ action: z.literal("test"), options: webAccessTestSchema }),
  z.strictObject({ action: z.literal("cancel") }),
]);
export const terminalWebCall = z.strictObject({ op: z.literal("web"), request });
export type TerminalWebRequest = z.infer<typeof request>;
