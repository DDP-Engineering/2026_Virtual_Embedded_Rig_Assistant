import type { ProgramCredentials } from "@vera/core";
import {
  codesysCredentialSaveSchema,
  credentialReferenceSchema,
  mqttCredentialSaveSchema,
  PLUGIN_CREDENTIALS_MAX,
  type PluginCredentialList,
  type PluginCredentialScope,
  pluginCredentialId,
  pluginCredentialRemoveSchema,
  veraError,
  wokwiCredentialSaveSchema,
} from "@vera/shared";
import type { CredentialFile } from "./credentials.js";

function parseSave(
  scope: PluginCredentialScope,
  request: unknown,
): { ref: string; secret: string; username?: string | undefined } | undefined {
  if (scope === "mqtt") {
    const parsed = mqttCredentialSaveSchema.safeParse(request);
    return parsed.success ? { ...parsed.data, secret: parsed.data.password } : undefined;
  }
  if (scope === "codesys") {
    const parsed = codesysCredentialSaveSchema.safeParse(request);
    return parsed.success ? { ...parsed.data, secret: parsed.data.password } : undefined;
  }
  const parsed = wokwiCredentialSaveSchema.safeParse(request);
  return parsed.success ? { ...parsed.data, secret: parsed.data.token } : undefined;
}

export class PluginCredentialService {
  private readonly prefix: string;
  constructor(
    private readonly scope: PluginCredentialScope,
    private readonly host: { credentials: CredentialFile; changed?: () => void },
  ) {
    this.prefix = `${scope}:`;
  }
  async list(): Promise<PluginCredentialList> {
    const { credentials } = this.host;
    const refs = [
      ...(await credentials.list()).map((entry) => entry.providerId),
      ...credentials.unreadableEntries(),
    ]
      .filter((id) => id.startsWith(this.prefix))
      .map((id) => id.slice(this.prefix.length))
      .filter((ref) => credentialReferenceSchema.safeParse(ref).success)
      .sort()
      .slice(0, PLUGIN_CREDENTIALS_MAX);
    return {
      credentials: refs.map((ref) => ({
        ref,
        storage: credentials.storage(this.prefix + ref),
        ...(credentials.unreadable(this.prefix + ref) ? { keyUnreadable: true as const } : {}),
      })),
      secureStorage: credentials.secureStorage,
    };
  }
  async save(request: unknown): Promise<{ status: "saved" }> {
    const parsed = parseSave(this.scope, request);
    if (!parsed) throw veraError("INVALID");
    const { ref, secret, username } = parsed;
    const { credentials } = this.host;
    const id = pluginCredentialId(this.scope, ref);
    const existing = (await credentials.list()).filter((entry) => entry.providerId.startsWith(this.prefix));
    if (existing.length >= PLUGIN_CREDENTIALS_MAX && !existing.some((entry) => entry.providerId === id))
      throw veraError("INVALID");
    try {
      await credentials.modify(id, async () => ({
        type: "api_key",
        key: secret,
        ...(username ? { env: { username } } : {}),
      }));
    } catch {
      throw veraError("INTERNAL");
    }
    this.notify();
    return { status: "saved" };
  }
  async remove(request: unknown): Promise<Record<string, never>> {
    const parsed = pluginCredentialRemoveSchema.safeParse(request);
    if (!parsed.success) throw veraError("INVALID");
    try {
      await this.host.credentials.delete(pluginCredentialId(this.scope, parsed.data.ref));
    } catch {
      throw veraError("INTERNAL");
    }
    this.notify();
    return {};
  }
  private notify() {
    try {
      this.host.changed?.();
    } catch {}
  }
}

export function programCredentials(credentials: CredentialFile): ProgramCredentials {
  return {
    has: async (scope, ref, signal) =>
      (await credentials.list(signal ? { signal } : undefined)).some(
        (entry) => entry.providerId === pluginCredentialId(scope, ref) && entry.type === "api_key",
      ),
    read: async (scope, ref, signal) => {
      const value = await credentials.read(pluginCredentialId(scope, ref), signal ? { signal } : undefined);
      if (value?.type !== "api_key" || !value.key) return undefined;
      return { password: value.key, ...(value.env?.username ? { username: value.env.username } : {}) };
    },
  };
}
