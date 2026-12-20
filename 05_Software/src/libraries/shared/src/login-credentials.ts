import { z } from "zod";
import { credentialReferenceSchema, pluginCredentialScopeSchema } from "./plugin-credentials.js";

/**
 * Logins the user stores for the model to sign in to a device, broker, SSH host or web interface (spec
 * REQ-FUNC-aa99a848). The reference is the login's name; the entry is `login:<ref>` holding
 * `{type: "api_key", key: <password>, env: {username, host?, note?}}`.
 */

/** The stored credential scopes `credential_get` reads: logins and the plugin credentials. */
export const credentialScopeSchema = z.enum(["login", ...pluginCredentialScopeSchema.options]);
export type CredentialScope = z.infer<typeof credentialScopeSchema>;
/** At most this many logins are stored. */
export const LOGIN_CREDENTIALS_MAX = 64;
/** The CredentialStore id of a login. */
export function loginCredentialId(ref: string): string {
  return `login:${ref}`;
}
const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => !/\p{Cc}/u.test(value), "No control characters.");
/** A login as the user enters it; without a password, a save keeps the stored one. */
export const loginCredentialSchema = z.strictObject({
  ref: credentialReferenceSchema,
  username: text(256).pipe(z.string().min(1)),
  password: text(1024).pipe(z.string().min(1)).optional(),
  host: text(2048).optional(),
  note: text(1024).optional(),
});
export type LoginCredential = z.infer<typeof loginCredentialSchema>;
export const loginCredentialSaveSchema = loginCredentialSchema.extend({
  storageConsent: z.boolean().optional(),
});
export const loginCredentialListSchema = z.strictObject({
  credentials: z
    .array(
      z.strictObject({
        ref: credentialReferenceSchema,
        /** Absent only on a saved login that cannot be decrypted on this computer. */
        username: z.string().optional(),
        host: z.string().optional(),
        note: z.string().optional(),
        storage: z.enum(["encrypted", "unprotected", "memory"]).nullable(),
        keyUnreadable: z.literal(true).optional(),
      }),
    )
    .max(LOGIN_CREDENTIALS_MAX),
  secureStorage: z.boolean(),
});
export type LoginCredentialList = z.infer<typeof loginCredentialListSchema>;
