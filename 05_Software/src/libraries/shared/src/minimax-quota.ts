import { z } from "zod";
import type { PresetBinding } from "./provider-presets.js";

/** This quota contract is specific to the international subscription binding. */
export const isMiniMaxPlan = (preset: PresetBinding | undefined): boolean =>
  preset?.id === "minimax-m-plan" && preset.binding === "international";

export const miniMaxUsedPercentSchema = z.number().min(0).max(100);
export const miniMaxResetTimeSchema = z.int().positive().max(8_640_000_000_000_000);

const windowSchema = z.union([
  z.strictObject({
    status: z.enum(["active", "exhausted"]),
    usedPercent: miniMaxUsedPercentSchema.nullable(),
    resetsAt: miniMaxResetTimeSchema.nullable(),
  }),
  z.strictObject({ status: z.enum(["unlimited", "unavailable"]) }),
]);

export const miniMaxQuotaSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("loaded"), fiveHour: windowSchema, weekly: windowSchema }),
  z.strictObject({ status: z.literal("failed") }),
]);

export type MiniMaxQuotaResult = z.infer<typeof miniMaxQuotaSchema>;
