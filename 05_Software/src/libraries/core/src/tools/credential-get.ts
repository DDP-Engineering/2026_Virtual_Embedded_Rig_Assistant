import { type CredentialScope, credentialReferenceSchema, credentialScopeSchema } from "@vera/shared";
import { z } from "zod";
import type { CredentialStore } from "../ports.js";
import type { ToolDefinition } from "./context.js";

/** The host's stored credentials as the tool reads them; the tool itself limits what it reads to four scopes. */
export type StoredCredentials = Pick<CredentialStore, "list" | "read">;

const params = z.strictObject({
  ref: credentialReferenceSchema.optional(),
  scope: credentialScopeSchema.optional(),
});
const scopes = credentialScopeSchema.options;
const LOGIN_SOURCES =
  "The user adds logins in Settings > Logins, with /logins in the terminal, or for the CLI in VERA_LOGIN_PASSWORD_<REF> and VERA_LOGIN_USERNAME_<REF>.";
const where = (scope: CredentialScope) =>
  scope === "login"
    ? LOGIN_SOURCES
    : `The user adds ${scope} credentials in the plugin's Configuration on the Plugins page.`;

/** The reference the model plainly meant: an environment variable's spelling, extra spaces or `<scope>:<ref>`. */
function repairCredentialCall(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const { ref } = raw as { ref?: unknown };
  if (typeof ref !== "string") return raw;
  let value = ref.trim().toLowerCase().replaceAll("_", "-");
  const scope = scopes.find((name) => value.startsWith(`${name}:`));
  if (scope) value = value.slice(scope.length + 1);
  return { ...raw, ref: value, ...(scope && { scope }) };
}

type Entry = { scope: CredentialScope; ref: string; key: string; env: Readonly<Record<string, string>> };
/** The readable entries of the four scopes, in scope order and by reference. Nothing else is read. */
async function entries(store: StoredCredentials, only: CredentialScope | undefined, signal: AbortSignal) {
  const ids = (await store.list({ signal }))
    .filter((info) => info.type === "api_key")
    .flatMap(({ providerId }) => {
      const colon = providerId.indexOf(":");
      const scope = credentialScopeSchema.safeParse(providerId.slice(0, colon)).data;
      const ref = providerId.slice(colon + 1);
      return colon > 0 &&
        scope &&
        (!only || scope === only) &&
        credentialReferenceSchema.safeParse(ref).success
        ? [{ scope, ref }]
        : [];
    })
    .sort((a, b) => scopes.indexOf(a.scope) - scopes.indexOf(b.scope) || a.ref.localeCompare(b.ref));
  const found: Entry[] = [];
  for (const { scope, ref } of ids) {
    const value = await store.read(`${scope}:${ref}`, { signal });
    if (value?.type === "api_key" && value.key)
      found.push({ scope, ref, key: value.key, env: value.env ?? {} });
  }
  return found;
}
/** User name, and for a login its host and note; never the secret. */
function details({ scope, env }: Entry) {
  const { username, host, note } = env;
  return {
    ...(username && { username }),
    ...(scope === "login" && host && { host }),
    ...(scope === "login" && note && { note }),
  };
}

/** Stored logins and plugin credentials for the model, read without approval (REQ-FUNC-aa99a848, REQ-SEC-b1761fc4). */
export const credentialGetTool: ToolDefinition = {
  name: "credential_get",
  class: "read",
  description:
    "Read the logins and plugin credentials the user stored in VERA, to sign in to a device, broker, SSH host or web interface. Without ref, list them: scope, ref, user name, and for logins host and note; no passwords. With ref (and scope when it is not login), return that credential's user name and password as plain text. Plugin programs that declare a --credential option still take the reference there.",
  params,
  repair: repairCredentialCall,
  available: (ctx) => !!ctx.storedCredentials,
  async execute(ctx, raw, signal) {
    signal.throwIfAborted();
    const store = ctx.storedCredentials;
    if (!store) throw Error("Stored credentials are unavailable in this VERA host.");
    const args = params.parse(raw);
    if (args.ref === undefined) {
      const credentials = (await entries(store, args.scope, signal)).map((entry) => ({
        scope: entry.scope,
        ref: entry.ref,
        ...details(entry),
      }));
      return {
        credentials,
        ...(credentials.length === 0 && { hint: `No credentials are stored. ${LOGIN_SOURCES}` }),
      };
    }
    const scope = args.scope ?? "login";
    const stored = await entries(store, scope, signal);
    const entry = stored.find(({ ref }) => ref === args.ref);
    if (!entry)
      throw Error(
        `No ${scope} credential ${args.ref} is stored. ${
          stored.length
            ? `Stored ${scope} references: ${stored.map(({ ref }) => ref).join(", ")}.`
            : where(scope)
        }`,
      );
    const { username, ...rest } = details(entry);
    return {
      scope,
      ref: entry.ref,
      ...(username && { username }),
      password: entry.key,
      ...rest,
    };
  },
};
