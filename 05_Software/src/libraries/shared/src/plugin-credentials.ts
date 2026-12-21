import { z } from "zod";

export const pluginCredentialScopeSchema = z.enum(["mqtt", "wokwi", "codesys"]);
export type PluginCredentialScope = z.infer<typeof pluginCredentialScopeSchema>;
export const credentialReferenceSchema = z
  .string()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/, "Use 1-64 lowercase letters, digits and dashes.");
export function pluginCredentialId(scope: PluginCredentialScope, ref: string): string {
  return `${scope}:${ref}`;
}
const noControl = (value: string) => !/\p{Cc}/u.test(value);
export const mqttCredentialSaveSchema = z.strictObject({
  ref: credentialReferenceSchema,
  username: z.string().max(256).refine(noControl, "No control characters.").optional(),
  password: z.string().min(1).max(1024).refine(noControl, "No control characters."),
});
export const wokwiCredentialSaveSchema = z.strictObject({
  ref: credentialReferenceSchema,
  token: z.string().min(1).max(1024).refine(noControl, "No control characters."),
});
export const codesysCredentialSaveSchema = z.strictObject({
  ref: credentialReferenceSchema,
  username: z.string().min(1).max(256).refine(noControl, "No control characters."),
  password: z.string().min(1).max(1024).refine(noControl, "No control characters."),
});
export const pluginCredentialSaveResultSchema = z.strictObject({
  status: z.literal("saved"),
});
export const pluginCredentialRemoveSchema = z.strictObject({ ref: credentialReferenceSchema });
export const pluginCredentialListSchema = z.strictObject({
  credentials: z
    .array(
      z.strictObject({
        ref: credentialReferenceSchema,
        storage: z.enum(["encrypted", "unprotected"]).nullable(),
        keyUnreadable: z.literal(true).optional(),
      }),
    )
    .max(64),
  secureStorage: z.boolean(),
});
export type PluginCredentialList = z.infer<typeof pluginCredentialListSchema>;
export const PLUGIN_CREDENTIALS_MAX = 64;

export const scopedPluginCredentialSaveSchema = z.discriminatedUnion("scope", [
  mqttCredentialSaveSchema.extend({ scope: z.literal("mqtt") }),
  wokwiCredentialSaveSchema.extend({ scope: z.literal("wokwi") }),
  codesysCredentialSaveSchema.extend({ scope: z.literal("codesys") }),
]);
