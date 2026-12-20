import type { CredentialStore } from "@vera/core";
import { LOGIN_CREDENTIALS_MAX, loginCredentialId, loginCredentialSchema, veraError } from "@vera/shared";

const LOGIN_PASSWORD = /^VERA_LOGIN_PASSWORD_([A-Z0-9_]{1,64})$/;
/**
 * Puts logins from the environment into memory-only entries (spec REQ-FUNC-aa99a848 section 4):
 * `VERA_LOGIN_PASSWORD_<REF>` with the required `VERA_LOGIN_USERNAME_<REF>` and the optional `VERA_LOGIN_HOST_<REF>`
 * and `VERA_LOGIN_NOTE_<REF>` as `login:<ref>`, where `<REF>` is the reference upper-cased with `-` as `_`. Every
 * variable is checked before anything is stored, and more than 64 logins are INVALID. Only upper-case names count,
 * so each reference has one spelling. Returns the stored ids, sorted.
 */
export async function loginCredentialsFromEnvironment(
  env: Record<string, string | undefined>,
  store: CredentialStore,
): Promise<string[]> {
  const logins = Object.entries(env).flatMap(([name, password]) => {
    const suffix = LOGIN_PASSWORD.exec(name)?.[1];
    if (!suffix || !password) return [];
    const parsed = loginCredentialSchema.safeParse({
      ref: suffix.toLowerCase().replaceAll("_", "-"),
      username: env[`VERA_LOGIN_USERNAME_${suffix}`] ?? "",
      password,
      ...(env[`VERA_LOGIN_HOST_${suffix}`] && { host: env[`VERA_LOGIN_HOST_${suffix}`] }),
      ...(env[`VERA_LOGIN_NOTE_${suffix}`] && { note: env[`VERA_LOGIN_NOTE_${suffix}`] }),
    });
    if (!parsed.success) throw veraError("INVALID");
    return [parsed.data];
  });
  if (logins.length > LOGIN_CREDENTIALS_MAX) throw veraError("INVALID");
  for (const { ref, username, password, host, note } of logins)
    await store.modify(loginCredentialId(ref), async () => ({
      type: "api_key",
      key: password ?? "",
      env: { username, ...(host && { host }), ...(note && { note }) },
    }));
  return logins.map(({ ref }) => loginCredentialId(ref)).sort();
}
