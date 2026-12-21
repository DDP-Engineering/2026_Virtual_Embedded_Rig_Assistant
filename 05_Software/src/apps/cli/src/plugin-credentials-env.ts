import type { CredentialStore, ProgramCredentials } from "@vera/core";
import {
  credentialReferenceSchema,
  type PluginCredentialScope,
  pluginCredentialId,
  veraError,
} from "@vera/shared";

const MQTT_PASSWORD = /^VERA_MQTT_PASSWORD_([A-Z0-9_]{1,64})$/;
const WOKWI_TOKEN = /^VERA_WOKWI_TOKEN_([A-Z0-9_]{1,64})$/;
const CODESYS_PASSWORD = /^VERA_CODESYS_PASSWORD_([A-Z0-9_]{1,64})$/;
export async function pluginCredentialsFromEnvironment(
  env: Record<string, string | undefined>,
  store: CredentialStore,
): Promise<string[]> {
  const ids: string[] = [];
  const put = async (scope: PluginCredentialScope, name: string, secret: string, username?: string) => {
    const ref = name.toLowerCase().replaceAll("_", "-");
    if (!credentialReferenceSchema.safeParse(ref).success || /\p{Cc}/u.test(secret + (username ?? "")))
      throw veraError("INVALID");
    await store.modify(pluginCredentialId(scope, ref), async () => ({
      type: "api_key",
      key: secret,
      ...(username ? { env: { username } } : {}),
    }));
    ids.push(pluginCredentialId(scope, ref));
  };
  for (const [name, value] of Object.entries(env)) {
    if (!value) continue;
    const mqtt = MQTT_PASSWORD.exec(name);
    if (mqtt?.[1]) await put("mqtt", mqtt[1], value, env[`VERA_MQTT_USERNAME_${mqtt[1]}`]);
    const wokwi = WOKWI_TOKEN.exec(name);
    if (wokwi?.[1]) await put("wokwi", wokwi[1], value);
    const codesys = CODESYS_PASSWORD.exec(name);
    if (codesys?.[1]) {
      const username = env[`VERA_CODESYS_USERNAME_${codesys[1]}`];
      if (!username) throw veraError("INVALID");
      await put("codesys", codesys[1], value, username);
    }
  }
  return ids.sort();
}

export function cliProgramCredentials(store: CredentialStore): ProgramCredentials {
  const read = async (scope: PluginCredentialScope, ref: string, signal?: AbortSignal) => {
    const value = await store.read(pluginCredentialId(scope, ref), signal ? { signal } : undefined);
    if (value?.type !== "api_key" || !value.key) return undefined;
    return { password: value.key, ...(value.env?.username ? { username: value.env.username } : {}) };
  };
  return {
    has: async (scope, ref, signal) =>
      (await store.list(signal ? { signal } : undefined)).some(
        (entry) => entry.providerId === pluginCredentialId(scope, ref) && entry.type === "api_key",
      ),
    read,
  };
}
