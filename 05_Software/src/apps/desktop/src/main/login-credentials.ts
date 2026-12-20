import {
  credentialReferenceSchema,
  LOGIN_CREDENTIALS_MAX,
  type LoginCredentialList,
  loginCredentialId,
  loginCredentialSaveSchema,
  pluginCredentialRemoveSchema,
  type TerminalLoginsRequest,
  veraError,
  veraErrorSchema,
} from "@vera/shared";
import type { CredentialFile } from "./credentials.js";

const PREFIX = "login:";

/**
 * Main owns the user's logins (spec REQ-FUNC-aa99a848 section 2): the renderer and the terminal store, edit and
 * remove them and see every field but the password; the model reads them through credential_get.
 */
export class LoginCredentialService {
  constructor(private readonly host: { credentials: CredentialFile; changed?: () => void }) {}
  async list(): Promise<LoginCredentialList> {
    const { credentials } = this.host;
    // A saved login this computer cannot decrypt is listed too, so it can be entered again (U11).
    const refs = [
      ...new Set([
        ...(await credentials.list()).map((entry) => entry.providerId),
        ...credentials.unreadableEntries(),
      ]),
    ]
      .filter((id) => id.startsWith(PREFIX))
      .map((id) => id.slice(PREFIX.length))
      .filter((ref) => credentialReferenceSchema.safeParse(ref).success)
      .sort()
      .slice(0, LOGIN_CREDENTIALS_MAX);
    const items = [];
    for (const ref of refs) {
      const id = loginCredentialId(ref);
      const value = await credentials.read(id);
      const { username, host, note } = value?.type === "api_key" ? (value.env ?? {}) : {};
      items.push({
        ref,
        ...(username && { username }),
        ...(host && { host }),
        ...(note && { note }),
        storage: credentials.storage(id),
        ...(credentials.unreadable(id) ? { keyUnreadable: true as const } : {}),
      });
    }
    return { credentials: items, secureStorage: credentials.secureStorage };
  }
  /** Without a password, the stored login keeps its password and takes the new user name, host and note. */
  async save(request: unknown): Promise<{ status: "saved" | "consent-required" }> {
    const parsed = loginCredentialSaveSchema.safeParse(request);
    if (!parsed.success) throw veraError("INVALID");
    const { ref, username, password, host, note, storageConsent } = parsed.data;
    const { credentials } = this.host;
    const id = loginCredentialId(ref);
    const current = await credentials.read(id);
    if (password === undefined && !(current?.type === "api_key" && current.key)) throw veraError("INVALID");
    const full = async () => {
      const ids = new Set([
        ...(await credentials.list()).map((entry) => entry.providerId),
        ...credentials.unreadableEntries(),
      ]);
      return (
        !ids.has(id) && [...ids].filter((stored) => stored.startsWith(PREFIX)).length >= LOGIN_CREDENTIALS_MAX
      );
    };
    if (await full()) throw veraError("INVALID");
    if (!credentials.secureStorage && storageConsent === undefined) return { status: "consent-required" };
    try {
      await credentials.modify(
        id,
        async (latest) => {
          // Checked again inside the write queue, so two hosts saving at once cannot pass the limit together.
          if (await full()) throw veraError("INVALID");
          const key = password ?? (latest?.type === "api_key" ? latest.key : undefined);
          if (!key) throw veraError("INVALID");
          return { type: "api_key", key, env: { username, ...(host && { host }), ...(note && { note }) } };
        },
        storageConsent === undefined ? undefined : { storageConsent },
      );
    } catch (error) {
      // A refused edit or an unsaved credentials file keeps its own message.
      throw veraErrorSchema.safeParse(error).success ? error : veraError("INTERNAL");
    }
    this.notify();
    return { status: "saved" };
  }
  async remove(request: unknown): Promise<Record<string, never>> {
    const parsed = pluginCredentialRemoveSchema.safeParse(request);
    if (!parsed.success) throw veraError("INVALID");
    try {
      await this.host.credentials.delete(loginCredentialId(parsed.data.ref));
    } catch (error) {
      throw veraErrorSchema.safeParse(error).success ? error : veraError("INTERNAL");
    }
    this.notify();
    return {};
  }
  private notify() {
    try {
      this.host.changed?.();
    } catch {
      /* A stored login cannot be undone by an observer. */
    }
  }
}

/**
 * The terminal's login edits. No terminal command approves plaintext persistence: a new login on weak storage stays in
 * memory, while an edit keeps a login the user already agreed to store unprotected in its file.
 */
export async function terminalLogins(request: TerminalLoginsRequest, service: LoginCredentialService) {
  if (request.action === "save") {
    const { ref } = request.login;
    const stored = (await service.list()).credentials.find((entry) => entry.ref === ref)?.storage;
    await service.save({ ...request.login, storageConsent: stored === "unprotected" });
  } else if (request.action === "remove") await service.remove({ ref: request.ref });
  return service.list();
}
