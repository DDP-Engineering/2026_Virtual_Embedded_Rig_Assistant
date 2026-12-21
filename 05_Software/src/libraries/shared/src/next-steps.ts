import { z } from "zod";

export const nextStepMaxLength = 200;
export const nextStepsLimit = 3;
export const nextStepSchema = z
  .string()
  .trim()
  .min(1)
  .max(nextStepMaxLength)
  .refine((text) => !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(text));
export const nextStepsSchema = z.array(nextStepSchema).max(nextStepsLimit);
export const nextStepsPreferenceSchema = z.enum(["inherit", "on", "off"]);

export function resolveNextSteps(
  app: boolean | undefined,
  workbench: z.infer<typeof nextStepsPreferenceSchema> | undefined,
): boolean {
  return workbench === "on" || (workbench !== "off" && app === true);
}

export function projectNextSteps(steps: readonly string[]): string[] {
  return [
    ...new Set(
      steps.flatMap((step) => {
        const projected = nextStepSchema.safeParse(step.slice(0, nextStepMaxLength));
        return projected.success ? [projected.data] : [];
      }),
    ),
  ];
}
